import type { HidLink } from '../desktopHid';
import type { BatteryStatus, KeyboardTransport } from '../types';
import { buildSlotsFromDefaultMatrix, decodeMatrixToKeymap, tupleToAkkoCode } from './matrix';
import { AKKO_5087V5_HE_3900 } from './profiles/akko-5087v5-he-3900';
import { RongyuanConfigTransport } from './transport';
import type { RongyuanBoardProfile } from './types';
import type { WirelessBatterySource } from './wirelessLink';
import { Yc3121ConfigTransport } from './yc3121Transport';

function createMockWirelessBatterySource(enabled: boolean): WirelessBatterySource | undefined {
  if (!enabled) return undefined;
  let powerSave = false;
  const listeners = new Set<(status: BatteryStatus) => void>();
  const build = (): BatteryStatus => ({
    level: 86,
    online: true,
    powerSave,
    connectionType: '24g',
    updatedAt: Date.now(),
  });
  return {
    connectionType: '24g',
    getLatestBattery() {
      return build();
    },
    async refreshBattery() {
      const s = build();
      for (const cb of listeners) cb(s);
      return s;
    },
    onBatteryChange(cb: (status: BatteryStatus) => void) {
      listeners.add(cb);
      cb(build());
      return () => listeners.delete(cb);
    },
    setPowerSave(active: boolean) {
      if (powerSave !== active) {
        powerSave = active;
        const s = build();
        for (const cb of listeners) cb(s);
      }
    },
    startPolling() {},
    stopPolling() {},
  };
}

export interface MockRongyuanOptions {
  /** Class Z precision code returned by GET_FEATURE_LIST (0xE6): 0=100(0.01mm), 1=200(0.005mm), 2=1000(0.001mm) */
  classZPrecisionCode?: 0 | 1 | 2;
  /** Simulated firmware version integer returned in 0x8F res[7..8] */
  fwVersionNum?: number;
}

export interface MockHidLink extends HidLink {
  setDemoInteractiveMode(interactive: boolean): void;
  setDemoKeyPressed(keyIdx: number, pressed: boolean): void;
}

/**
 * In-memory Rongyuan HID firmware emulator implementing HidLink.
 * Validates Bit7 / Bit8 checksums and responds to real RongyuanConfigTransport packets so
 * Demo Mode (e.g. Akko 5087V5 HE) exercises the full transport protocol end-to-end.
 */
export function createMockRongyuanHidLink(
  profile: RongyuanBoardProfile = AKKO_5087V5_HE_3900,
  opts?: MockRongyuanOptions
): MockHidLink {
  const precisionCode = opts?.classZPrecisionCode ?? 2; // 2 = 0.001mm (1000 units/mm) for class Z testing
  const fwVersionNum = opts?.fwVersionNum ?? 0x0502;
  const travelMultiplier = profile.capabilities.classZ
    ? precisionCode === 2
      ? 1000
      : precisionCode === 1
        ? 200
        : 100
    : fwVersionNum >= 1280
      ? 200
      : 100;

  let opened = false;
  let reportHandler: (bytes: Uint8Array) => void = () => {};
  let lastReply: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(64));
  let streamTimer: ReturnType<typeof setInterval> | null = null;
  let rampTimer: ReturnType<typeof setInterval> | null = null;
  let streamRequested = false;
  let demoInteractive = false;
  let autoPrevKeyIdx = -1;
  const interactivePressed = new Set<number>();
  const interactiveTravel: Record<number, number> = {};
  let bottomCalActive = false;
  let calTick = 0;

  // Per-profile state (4 onboard profiles)
  let activeProfile = 0;
  let pollingRateCode = 0; // 8000 Hz
  let osMode = 0; // 0 = win, 1 = mac
  let activeFnLayer = 0;
  let antiJitter = 0;
  let stabilizerLevel = 0;
  let wasdArrowSwap = 0;
  let ledPowerOff = 0;
  let winLock = 0;

  const rgbState = {
    mode: 1,
    speed: 2,
    brightness: 3,
    optionByte: (0 << 4) | (profile.rgbConstants.dazzle & 0x0f),
    r: 245,
    g: 158,
    b: 11,
  };
  const sideRgbState = {
    mode: 4, // Wave
    speed: 2,
    brightness: 3,
    optionByte: (0 << 4) | (profile.rgbConstants.dazzle & 0x0f),
    r: 56,
    g: 189,
    b: 248,
  };

  const perKeyRgb = new Uint8Array(384);
  const macros = Array.from({ length: 16 }, () => new Uint8Array(256));

  const slots = buildSlotsFromDefaultMatrix(profile.defaultMatrix);
  const defaultBase = decodeMatrixToKeymap(profile.defaultMatrix);
  const defaultFnWin = profile.defaultFnMatrix
    ? decodeMatrixToKeymap(profile.defaultFnMatrix)
    : {};
  const defaultFnMac = profile.defaultFnMacMatrix
    ? decodeMatrixToKeymap(profile.defaultFnMacMatrix)
    : defaultFnWin;

  // Base keymaps + sub-slots 0..3 per profile (4 profiles x 4 sub-layers x 128 slots)
  const keymaps = Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, (_, sub) => {
      const arr = new Uint32Array(128);
      if (sub === 0) {
        for (const [k, v] of Object.entries(defaultBase)) {
          arr[Number(k)] = v >>> 0;
        }
      }
      return arr;
    })
  );

  // Fn layers: [osIdx 0..1][fnLayer 0..1][128]
  const fnLayers = [0, 1].map((os) =>
    [0, 1].map((fnIdx) => {
      const arr = new Uint32Array(128);
      if (fnIdx === 0) {
        const src = os === 1 ? defaultFnMac : defaultFnWin;
        for (const [k, v] of Object.entries(src)) arr[Number(k)] = v >>> 0;
      }
      return arr;
    })
  );

  // Hall tables per profile
  interface HallTables {
    u16: Map<number, Uint16Array>;
    u8: Map<number, Uint8Array>;
    dks: Uint8Array; // 128 x 4
  }

  const createProfileHall = (): HallTables => {
    const defAct = Math.round(profile.travelSetting.defaultActuationMm * travelMultiplier);
    const defRt = Math.round(profile.travelSetting.defaultRtMm * travelMultiplier);
    const u16 = new Map<number, Uint16Array>();
    const u8 = new Map<number, Uint8Array>();

    const act = new Uint16Array(128).fill(defAct);
    const rel = new Uint16Array(128).fill(defAct);
    const rtP = new Uint16Array(128).fill(defRt);
    const rtR = new Uint16Array(128).fill(defRt);
    const dks = new Uint16Array(128).fill(Math.round(1.0 * travelMultiplier));
    const bot = new Uint16Array(128).fill(Math.round(0.1 * travelMultiplier));
    const top16 = new Uint16Array(128).fill(0);

    const mt = new Uint8Array(128).fill(40);
    const mode = new Uint8Array(128).fill(0);
    const socd = new Uint8Array(128).fill(0xff);
    const sw = new Uint8Array(128).fill(0x18);
    const top8 = new Uint8Array(128).fill(0);

    // Enable RT on WASD by default in demo so users immediately see RT badges in Matrix Grid
    for (const s of slots) {
      if (s.hidUsage === 0x1a || s.hidUsage === 0x04 || s.hidUsage === 0x16 || s.hidUsage === 0x07) {
        act[s.keyIdx] = Math.round(0.4 * travelMultiplier);
        rel[s.keyIdx] = Math.round(0.4 * travelMultiplier);
        rtP[s.keyIdx] = Math.round(0.1 * travelMultiplier);
        rtR[s.keyIdx] = Math.round(0.1 * travelMultiplier);
        mode[s.keyIdx] = 0x80; // RT ON, Normal mode
      }
    }

    u16.set(0x00, act);
    u16.set(0x01, rel);
    u16.set(0x02, rtP);
    u16.set(0x03, rtR);
    u16.set(0x04, dks);
    u16.set(0x06, bot);
    if (profile.capabilities.classZ) {
      u16.set(0xfb, top16);
    } else {
      u8.set(0xfb, top8);
    }
    u8.set(0x05, mt);
    u8.set(0x07, mode);
    u8.set(0x09, socd);
    u8.set(0xfc, sw);

    return { u16, u8, dks: new Uint8Array(128 * 4) };
  };

  const hallByProfile = Array.from({ length: 4 }, () => createProfileHall());

  // Seed nice warm amber gradient on per-key RGB
  for (const s of slots) {
    const off = s.keyIdx * 3;
    if (off + 2 < 378) {
      perKeyRgb[off] = 245;
      perKeyRgb[off + 1] = Math.max(80, 180 - s.col * 4);
      perKeyRgb[off + 2] = 20 + s.row * 18;
    }
  }

  const verifyChecksum = (pkt: Uint8Array) => {
    const op = pkt[0];
    if (op === 0x07 || op === 0x08) {
      let s = 0;
      for (let i = 0; i < 8; i++) s += pkt[i];
      const expected = (0xff - (s & 0xff)) & 0xff;
      if (pkt[8] !== expected) {
        throw new Error(`MockRongyuan Bit8 checksum mismatch on 0x${op.toString(16)}: got ${pkt[8]}, expected ${expected}`);
      }
    } else if (op !== 0x0d && op !== 0x0e) {
      let s = 0;
      for (let i = 0; i < 7; i++) s += pkt[i];
      const expected = (0xff - (s & 0xff)) & 0xff;
      if (pkt[7] !== expected) {
        throw new Error(`MockRongyuan Bit7 checksum mismatch on 0x${op.toString(16)}: got ${pkt[7]}, expected ${expected}`);
      }
    }
  };

  const emitTravelReport = (keyIdx: number, travelUnits: number) => {
    const report = new Uint8Array(64);
    report[0] = 0x1b;
    report[1] = travelUnits & 0xff;
    report[2] = (travelUnits >> 8) & 0xff;
    report[3] = keyIdx & 0xff;
    reportHandler(report);
  };

  const stopRamp = () => {
    if (rampTimer !== null) {
      clearInterval(rampTimer);
      rampTimer = null;
    }
  };

  const stopAutoStream = () => {
    if (streamTimer !== null) {
      clearInterval(streamTimer);
      streamTimer = null;
    }
    if (autoPrevKeyIdx !== -1) {
      emitTravelReport(autoPrevKeyIdx, 0);
      autoPrevKeyIdx = -1;
    }
  };

  const stopStream = () => {
    streamRequested = false;
    stopAutoStream();
    stopRamp();
  };

  const startAutoStream = () => {
    stopAutoStream();
    if (!streamRequested || demoInteractive) return;
    const demoKeys = slots.filter(
      (s) => s.hidUsage === 0x1a || s.hidUsage === 0x04 || s.hidUsage === 0x16 || s.hidUsage === 0x07
    );
    const pool = demoKeys.length > 0 ? demoKeys : slots.slice(0, 4);
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    autoPrevKeyIdx = -1;
    streamTimer = setInterval(() => {
      if (!opened || pool.length === 0) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const phase = ((nowMs - startMs) / 1000) * 4.2; // ~1.5s smooth press+rest cycle per key
      const target = pool[Math.floor(phase / (Math.PI * 2)) % pool.length];
      if (autoPrevKeyIdx !== -1 && autoPrevKeyIdx !== target.keyIdx) {
        emitTravelReport(autoPrevKeyIdx, 0);
      }
      autoPrevKeyIdx = target.keyIdx;
      const wave = Math.max(0, Math.sin(phase));
      const travelUnits = Math.round(wave * profile.travelSetting.maxTravelMm * travelMultiplier);
      emitTravelReport(target.keyIdx, travelUnits);
    }, 16);
  };

  const startStream = () => {
    streamRequested = true;
    if (!demoInteractive) startAutoStream();
  };

  const ensureRampLoop = () => {
    if (rampTimer !== null) return;
    const maxUnits = Math.max(10, Math.round(profile.travelSetting.maxTravelMm * travelMultiplier));
    const step = Math.max(10, Math.round(maxUnits / 3));
    rampTimer = setInterval(() => {
      if (!opened) {
        stopRamp();
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) return;
      let anyMoving = false;
      const keysToCheck = new Set<number>(interactivePressed);
      for (const [k, v] of Object.entries(interactiveTravel)) {
        if (v > 0) keysToCheck.add(Number(k));
      }
      for (const keyIdx of keysToCheck) {
        const cur = interactiveTravel[keyIdx] ?? 0;
        const target = interactivePressed.has(keyIdx) ? maxUnits : 0;
        if (cur === target) continue;
        const next = cur < target ? Math.min(target, cur + step) : Math.max(target, cur - step);
        interactiveTravel[keyIdx] = next;
        if (streamRequested) emitTravelReport(keyIdx, next);
        if (next !== target) anyMoving = true;
      }
      if (!anyMoving && interactivePressed.size === 0) {
        stopRamp();
      }
    }, 16);
  };

  const handlePacket = (pkt: Uint8Array): Uint8Array => {
    verifyChecksum(pkt);
    const op = pkt[0];
    const reply = new Uint8Array(64);
    const hall = hallByProfile[activeProfile];

    switch (op) {
      case 0x8f: {
        // GET_USB_VERSION
        reply[0] = 0x8f;
        reply[1] = profile.id & 0xff;
        reply[2] = (profile.id >>> 8) & 0xff;
        reply[3] = (profile.id >>> 16) & 0xff;
        reply[4] = (profile.id >>> 24) & 0xff;
        reply[7] = fwVersionNum & 0xff;
        reply[8] = (fwVersionNum >>> 8) & 0xff;
        reply[10] = 0;
        break;
      }
      case 0xe6: {
        // GET_FEATURE_LIST (class Z precision)
        reply[0] = 0xe6;
        reply[1] = 0xaa;
        reply[2] = precisionCode;
        break;
      }
      case 0x84:
        reply[0] = 0x84;
        reply[1] = activeProfile;
        break;
      case 0x04:
        activeProfile = pkt[1] & 3;
        break;
      case 0x83:
        reply[0] = 0x83;
        reply[2] = pollingRateCode;
        break;
      case 0x03:
        pollingRateCode = pkt[2] & 0xff;
        break;
      case 0x85:
        reply[0] = 0x85;
        if (profile.capabilities.classO8) {
          reply[3] = ledPowerOff;
        } else {
          reply[1] = ledPowerOff;
        }
        reply[2] = winLock;
        break;
      case 0x05:
        if (profile.capabilities.classO8) {
          ledPowerOff = pkt[3] ? 1 : 0;
        } else {
          ledPowerOff = pkt[1] ? 1 : 0;
        }
        break;
      case 0x89:
        reply[0] = 0x89;
        reply[1] = osMode;
        reply[2] = activeFnLayer;
        reply[3] = antiJitter;
        reply[4] = stabilizerLevel;
        reply[5] = wasdArrowSwap;
        break;
      case 0x09:
        osMode = pkt[1] ? 1 : 0;
        activeFnLayer = pkt[2] & 1;
        antiJitter = pkt[3] ? 1 : 0;
        stabilizerLevel = pkt[4] & 0xff;
        wasdArrowSwap = pkt[5] ? 1 : 0;
        break;
      case 0x87:
        reply[0] = 0x87;
        reply[1] = rgbState.mode;
        reply[2] = rgbState.speed;
        reply[3] = rgbState.brightness;
        reply[4] = rgbState.optionByte;
        reply[5] = rgbState.r;
        reply[6] = rgbState.g;
        reply[7] = rgbState.b;
        break;
      case 0x07:
        rgbState.mode = pkt[1];
        rgbState.speed = pkt[2];
        rgbState.brightness = pkt[3];
        rgbState.optionByte = pkt[4];
        rgbState.r = pkt[5];
        rgbState.g = pkt[6];
        rgbState.b = pkt[7];
        break;
      case 0x8c: {
        if (pkt[2] === 0xff) {
          const chunk = pkt[3] & 7;
          const start = chunk * 64;
          reply.set(perKeyRgb.subarray(start, Math.min(384, start + 64)), 0);
        } else {
          const off = (pkt[2] & 0x7f) * 3;
          if (off + 2 < perKeyRgb.length) {
            reply[0] = perKeyRgb[off];
            reply[1] = perKeyRgb[off + 1];
            reply[2] = perKeyRgb[off + 2];
          }
        }
        break;
      }
      case 0x0c: {
        const chunk = pkt[3] & 7;
        const len = Math.min(56, pkt[4] & 0xff);
        const start = chunk * 56;
        for (let i = 0; i < len && start + i < 384; i++) {
          perKeyRgb[start + i] = pkt[8 + i];
        }
        break;
      }
      case 0x8a: {
        const prof = pkt[1] & 3;
        const target = pkt[2] & 0xff;
        const page = pkt[3] & 7;
        const sub = pkt[4] & 3;
        const arr = keymaps[prof][sub];
        if (target === 0xff) {
          for (let i = 0; i < 16; i++) {
            const idx = page * 16 + i;
            const code = arr[idx] ?? 0;
            reply[i * 4] = code & 0xff;
            reply[i * 4 + 1] = (code >>> 8) & 0xff;
            reply[i * 4 + 2] = (code >>> 16) & 0xff;
            reply[i * 4 + 3] = (code >>> 24) & 0xff;
          }
        } else if (target < 128) {
          const code = arr[target] ?? 0;
          reply[8] = code & 0xff;
          reply[9] = (code >>> 8) & 0xff;
          reply[10] = (code >>> 16) & 0xff;
          reply[11] = (code >>> 24) & 0xff;
        }
        break;
      }
      case 0x0a: {
        const prof = pkt[1] & 3;
        const target = pkt[2] & 0xff;
        const sub = pkt[6] & 3;
        if (target < 128) {
          keymaps[prof][sub][target] = tupleToAkkoCode(pkt[8], pkt[9], pkt[10], pkt[11]);
        }
        break;
      }
      case 0x90: {
        const os = pkt[1] ? 1 : 0;
        const fn = pkt[2] & 1;
        const target = pkt[3] & 0xff;
        const arr = fnLayers[os][fn];
        if (target === 0xff) {
          const page = pkt[4] & 7;
          for (let i = 0; i < 16; i++) {
            const idx = page * 16 + i;
            const code = arr[idx] ?? 0;
            reply[i * 4] = code & 0xff;
            reply[i * 4 + 1] = (code >>> 8) & 0xff;
            reply[i * 4 + 2] = (code >>> 16) & 0xff;
            reply[i * 4 + 3] = (code >>> 24) & 0xff;
          }
        } else if (target < 128) {
          const code = arr[target] ?? 0;
          reply[8] = code & 0xff;
          reply[9] = (code >>> 8) & 0xff;
          reply[10] = (code >>> 16) & 0xff;
          reply[11] = (code >>> 24) & 0xff;
        }
        break;
      }
      case 0x10: {
        const os = pkt[1] ? 1 : 0;
        const fn = pkt[2] & 1;
        const target = pkt[3] & 0xff;
        if (target < 128) {
          fnLayers[os][fn][target] = tupleToAkkoCode(pkt[8], pkt[9], pkt[10], pkt[11]);
        }
        break;
      }
      case 0x8b: {
        const slot = pkt[1] & 0x0f;
        const page = pkt[2] & 3;
        reply.set(macros[slot].subarray(page * 64, page * 64 + 64), 0);
        break;
      }
      case 0x0b: {
        const slot = pkt[1] & 0x0f;
        const chunk = pkt[2] & 7;
        const len = Math.min(56, pkt[3] & 0xff);
        const start = chunk * 56;
        for (let i = 0; i < len && start + i < 256; i++) {
          macros[slot][start + i] = pkt[8 + i];
        }
        break;
      }
      case 0xe5: {
        const sub = pkt[1];
        const bulk = pkt[2];
        const arg3 = pkt[3];
        if (sub === 0x08 && bulk === 0 && arg3 < 128) {
          const off = arg3 * 4;
          reply[0] = hall.dks[off];
          reply[1] = hall.dks[off + 1];
          reply[2] = hall.dks[off + 2];
          reply[3] = hall.dks[off + 3];
        } else if (sub === 0x0a && bulk === 1) {
          // Bulk DKS trigger modes: 8 pages = 4 planes x 128 bytes
          const page = arg3 & 7;
          const plane = page >> 1;
          const baseIdx = (page & 1) * 64;
          for (let i = 0; i < 64; i++) {
            reply[i] = hall.dks[(baseIdx + i) * 4 + plane] ?? 0;
          }
        } else if (sub === 0xfe) {
          // Calibration live travel snapshot (4 pages, u16 LE)
          calTick++;
          const page = arg3 & 3;
          const maxUnits = Math.round(profile.travelSetting.maxTravelMm * travelMultiplier);
          for (let i = 0; i < 32; i++) {
            const idx = page * 32 + i;
            const v = bottomCalActive && (idx + calTick) % 5 === 0 ? maxUnits : 0;
            reply[i * 2] = v & 0xff;
            reply[i * 2 + 1] = (v >> 8) & 0xff;
          }
        } else if (hall.u16.has(sub)) {
          const table = hall.u16.get(sub)!;
          const page = arg3 & 3;
          for (let i = 0; i < 32; i++) {
            const v = table[page * 32 + i] ?? 0;
            reply[i * 2] = v & 0xff;
            reply[i * 2 + 1] = (v >> 8) & 0xff;
          }
        } else if (hall.u8.has(sub)) {
          const table = hall.u8.get(sub)!;
          const page = arg3 & 1;
          for (let i = 0; i < 64; i++) {
            reply[i] = table[page * 64 + i] ?? 0;
          }
        }
        break;
      }
      case 0x65: {
        const sub = pkt[1];
        const keyIdx = pkt[3] & 0x7f;
        if (sub === 0x08) {
          const off = keyIdx * 4;
          hall.dks[off] = pkt[8];
          hall.dks[off + 1] = pkt[9];
          hall.dks[off + 2] = pkt[10];
          hall.dks[off + 3] = pkt[11];
        } else if (hall.u16.has(sub)) {
          hall.u16.get(sub)![keyIdx] = pkt[8] | (pkt[9] << 8);
        } else if (hall.u8.has(sub)) {
          hall.u8.get(sub)![keyIdx] = pkt[8];
        }
        break;
      }
      case 0x08:
        sideRgbState.mode = pkt[1];
        sideRgbState.speed = pkt[2];
        sideRgbState.brightness = pkt[3];
        sideRgbState.optionByte = pkt[4];
        sideRgbState.r = pkt[5];
        sideRgbState.g = pkt[6];
        sideRgbState.b = pkt[7];
        break;
      case 0x88:
        reply[0] = 0x88;
        reply[1] = sideRgbState.mode;
        reply[2] = sideRgbState.speed;
        reply[3] = sideRgbState.brightness;
        reply[4] = sideRgbState.optionByte;
        reply[5] = sideRgbState.r;
        reply[6] = sideRgbState.g;
        reply[7] = sideRgbState.b;
        break;
      case 0xa5:
        // Screen TFT handshake ready
        reply[0] = 0xa5;
        reply[1] = 1;
        break;
      case 0x25:
      case 0x27:
      case 0x28:
        break;
      case 0x1b:
        if (pkt[1]) startStream();
        else stopStream();
        break;
      case 0x1c:
        break;
      case 0x1e:
        bottomCalActive = pkt[1] !== 0;
        break;
      case 0x01:
        // Factory reset active profile Hall settings (FEA_CMD_SET_RESERT = 1)
        hallByProfile[activeProfile] = createProfileHall();
        break;
      default:
        break;
    }

    lastReply = reply;
    return reply;
  };

  return {
    get isOpen() {
      return opened;
    },
    get productName() {
      return profile.displayName;
    },
    get hasTelemetry() {
      return opened;
    },
    get vid() {
      return profile.vid;
    },
    get pid() {
      return profile.pid;
    },
    get devId() {
      return profile.id;
    },
    batterySource: createMockWirelessBatterySource(Boolean(profile.capabilities.supportsWireless)),

    setReportHandler(onReport5) {
      reportHandler = onReport5;
    },

    async open(onReport5) {
      reportHandler = onReport5;
      opened = true;
    },

    async ensureTelemetry(onReport5) {
      reportHandler = onReport5;
    },

    async sendFeatureReport(_reportId, data) {
      if (!opened) throw new Error('Mock keyboard not connected');
      handlePacket(data);
    },

    async receiveFeatureReport(_reportId) {
      if (!opened) throw new Error('Mock keyboard not connected');
      return lastReply.slice();
    },

    async transactFeatureReport(_reportId, data) {
      if (!opened) throw new Error('Mock keyboard not connected');
      return handlePacket(data).slice();
    },

    async transactFeatureBatch(_reportId, requests) {
      if (!opened) throw new Error('Mock keyboard not connected');
      return requests.map((r) => handlePacket(r.data).slice());
    },

    async sendFeatureBatch(_reportId, packets) {
      if (!opened) throw new Error('Mock keyboard not connected');
      for (const p of packets) {
        handlePacket(p);
      }
    },

    setDemoInteractiveMode(interactive) {
      if (demoInteractive === interactive) return;
      demoInteractive = interactive;
      interactivePressed.clear();
      if (interactive) {
        stopAutoStream();
      } else {
        stopRamp();
        for (const [k, v] of Object.entries(interactiveTravel)) {
          if (v > 0) {
            const idx = Number(k);
            interactiveTravel[idx] = 0;
            if (streamRequested) emitTravelReport(idx, 0);
          }
        }
        if (streamRequested) startAutoStream();
      }
    },

    setDemoKeyPressed(keyIdx, pressed) {
      if (!demoInteractive || !opened) return;
      if (pressed) {
        if (interactivePressed.has(keyIdx)) return;
        interactivePressed.add(keyIdx);
      } else {
        interactivePressed.delete(keyIdx);
      }
      ensureRampLoop();
    },

    async close() {
      stopStream();
      interactivePressed.clear();
      demoInteractive = false;
      opened = false;
    },
  };
}

/**
 * In-memory legacy `yc3121` HID emulator implementing HidLink
 * so Demo Mode exercises the real Yc3121ConfigTransport end-to-end.
 */
export function createMockYc3121HidLink(profile: RongyuanBoardProfile): MockHidLink {
  let opened = false;
  let reportHandler: (bytes: Uint8Array) => void = () => {};
  let lastReply: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(64));
  let streamTimer: ReturnType<typeof setInterval> | null = null;
  let rampTimer: ReturnType<typeof setInterval> | null = null;
  let streamRequested = false;
  let demoInteractive = false;
  let autoPrevKeyIdx = -1;
  const interactivePressed = new Set<number>();
  let activeProfileWire = 0; // profile * 4
  let pollingRateWire = 3; // 1000 Hz
  let kbOptionFlags = 0;
  let activeFnLayer = 0;
  const fwVersionNum = 0x0305; // >= 0x0300 enables SOCD testing in Demo Mode

  const rgbState = {
    mode: 1,
    speed: 2,
    brightness: 3,
    optionByte: (0 << 4) | (profile.rgbConstants.dazzle & 0x0f),
    r: 245,
    g: 158,
    b: 11,
  };

  const perKeyRgb = new Uint8Array(384);
  const resetPerKeyRgb = () => {
    for (let i = 0; i < 128; i++) {
      perKeyRgb[i * 3] = 245;
      perKeyRgb[i * 3 + 1] = 158;
      perKeyRgb[i * 3 + 2] = 11;
    }
  };
  resetPerKeyRgb();

  // Per-profile 1-byte per key Hall tables (4 profiles, x10 = 0.1mm step)
  interface YcProfileHall {
    actBytes: Uint8Array;
    relBytes: Uint8Array;
    rtPressBytes: Uint8Array;
    rtRelBytes: Uint8Array;
    dksBytes: Uint8Array;
    mtBytes: Uint8Array;
    botBytes: Uint8Array;
    modeBytes: Uint8Array;
    socdBytes: Uint8Array;
    dksActions: Uint8Array;
  }
  const makeYcProfileHall = (): YcProfileHall => ({
    actBytes: new Uint8Array(128).fill(19), // 2.0mm
    relBytes: new Uint8Array(128).fill(19),
    rtPressBytes: new Uint8Array(128).fill(2), // 0.3mm
    rtRelBytes: new Uint8Array(128).fill(2),
    dksBytes: new Uint8Array(128).fill(1), // 0.3mm
    mtBytes: new Uint8Array(128).fill(20), // 200ms
    botBytes: new Uint8Array(128).fill(36), // 0.3mm inverted from 40
    modeBytes: new Uint8Array(128).fill(0),
    socdBytes: new Uint8Array(128).fill(0xff),
    dksActions: new Uint8Array(512),
  });
  let hallByProfile: YcProfileHall[] = [0, 1, 2, 3].map(() => makeYcProfileHall());
  const currentHall = (): YcProfileHall => hallByProfile[(activeProfileWire >> 2) & 3];

  // 16 keymap layers (4 profiles x 4 sub-layers) + 2 Fn layers
  const makeBaseLayers = () =>
    Array.from({ length: 16 }, (_, idx) => {
      const buf = new Uint8Array(512);
      if (idx % 4 === 0) buf.set(profile.defaultMatrix.slice(0, 512));
      return buf;
    });
  const makeFnLayers = () =>
    Array.from({ length: 2 }, () => {
      const buf = new Uint8Array(512);
      if (profile.defaultFnMatrix) buf.set(profile.defaultFnMatrix.slice(0, 512));
      return buf;
    });
  let baseLayers: Uint8Array[] = makeBaseLayers();
  let fnLayers: Uint8Array[] = makeFnLayers();
  let macros: Uint8Array[] = Array.from({ length: 16 }, () => new Uint8Array(256));
  const liveTravelUnits = new Uint8Array(128);

  const slots = buildSlotsFromDefaultMatrix(profile.defaultMatrix);

  const emitYcTravel = (keyIdx: number, travelUnits: number) => {
    liveTravelUnits[keyIdx & 127] = travelUnits & 0xff;
    const ev = new Uint8Array(64);
    ev[0] = 0x1b;
    ev[1] = travelUnits & 0xff;
    ev[2] = (travelUnits >> 8) & 0xff;
    ev[3] = keyIdx & 0xff;
    reportHandler(ev);
  };

  const stopRamp = () => {
    if (rampTimer) {
      clearInterval(rampTimer);
      rampTimer = null;
    }
  };

  const stopAutoStream = () => {
    if (streamTimer) {
      clearInterval(streamTimer);
      streamTimer = null;
    }
    if (autoPrevKeyIdx !== -1) {
      emitYcTravel(autoPrevKeyIdx, 0);
      autoPrevKeyIdx = -1;
    }
  };

  const stopStream = () => {
    streamRequested = false;
    stopAutoStream();
    stopRamp();
    liveTravelUnits.fill(0);
  };

  const startAutoStream = () => {
    stopAutoStream();
    if (!streamRequested || demoInteractive) return;
    const wasdSlots = slots.filter(
      (s) => s.hidUsage === 0x1a || s.hidUsage === 0x04 || s.hidUsage === 0x16 || s.hidUsage === 0x07
    );
    const pool = wasdSlots.length > 0 ? wasdSlots : slots.slice(0, 4);
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    autoPrevKeyIdx = -1;
    streamTimer = setInterval(() => {
      if (!opened || pool.length === 0) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const phase = ((nowMs - startMs) / 1000) * 4.2; // ~1.5s smooth press+rest cycle per key
      const target = pool[Math.floor(phase / (Math.PI * 2)) % pool.length];
      if (autoPrevKeyIdx !== -1 && autoPrevKeyIdx !== target.keyIdx) {
        emitYcTravel(autoPrevKeyIdx, 0);
      }
      autoPrevKeyIdx = target.keyIdx;
      const wave = Math.max(0, Math.sin(phase));
      const travelUnits = Math.round(wave * profile.travelSetting.maxTravelMm * 10);
      emitYcTravel(target.keyIdx, travelUnits);
    }, 16);
  };

  const startStream = () => {
    streamRequested = true;
    if (!demoInteractive) startAutoStream();
  };

  const ensureRampLoop = () => {
    if (rampTimer) return;
    const maxUnits = Math.max(10, Math.round(profile.travelSetting.maxTravelMm * 10));
    const step = Math.max(4, Math.round(maxUnits / 3));
    rampTimer = setInterval(() => {
      if (!opened) {
        stopRamp();
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) return;
      let anyMoving = false;
      const keysToCheck = new Set<number>(interactivePressed);
      for (let i = 0; i < liveTravelUnits.length; i++) {
        if (liveTravelUnits[i] > 0) keysToCheck.add(i);
      }
      for (const keyIdx of keysToCheck) {
        const idx = keyIdx & 127;
        const cur = liveTravelUnits[idx];
        const target = interactivePressed.has(keyIdx) ? maxUnits : 0;
        if (cur === target) continue;
        const next = cur < target ? Math.min(target, cur + step) : Math.max(target, cur - step);
        if (streamRequested) emitYcTravel(idx, next);
        else liveTravelUnits[idx] = next & 0xff;
        if (next !== target) anyMoving = true;
      }
      if (!anyMoving && interactivePressed.size === 0) {
        stopRamp();
      }
    }, 16);
  };

  const handlePacket = (pkt: Uint8Array): Uint8Array<ArrayBuffer> => {
    const res = new Uint8Array(new ArrayBuffer(64));
    const cmd = pkt[0];
    res[0] = cmd;

    switch (cmd) {
      case 0x8f: {
        res[1] = profile.id & 0xff;
        res[2] = (profile.id >> 8) & 0xff;
        res[3] = (profile.id >> 16) & 0xff;
        res[4] = (profile.id >> 24) & 0xff;
        break;
      }
      case 0x80:
      case 0xf0: {
        res[1] = fwVersionNum & 0xff;
        res[2] = (fwVersionNum >> 8) & 0xff;
        break;
      }
      case 0x85: {
        res[1] = activeProfileWire;
        break;
      }
      case 0x05: {
        activeProfileWire = pkt[1] & 0x0f;
        break;
      }
      case 0x84: {
        res[2] = pollingRateWire;
        break;
      }
      case 0x04: {
        pollingRateWire = pkt[2];
        break;
      }
      case 0x86: {
        res[2] = kbOptionFlags;
        res[3] = activeFnLayer;
        break;
      }
      case 0x06: {
        kbOptionFlags = pkt[2];
        activeFnLayer = pkt[3] & 1;
        break;
      }
      case 0x87: {
        res[1] = rgbState.mode;
        res[2] = rgbState.speed;
        res[3] = rgbState.brightness;
        res[4] = rgbState.optionByte;
        res[5] = rgbState.r;
        res[6] = rgbState.g;
        res[7] = rgbState.b;
        break;
      }
      case 0x07: {
        rgbState.mode = pkt[1];
        rgbState.speed = pkt[2];
        rgbState.brightness = pkt[3];
        rgbState.optionByte = pkt[4];
        rgbState.r = pkt[5];
        rgbState.g = pkt[6];
        rgbState.b = pkt[7];
        break;
      }
      case 0x8c: {
        const page = pkt[2] & 7;
        const start = page * 64;
        if (start < perKeyRgb.length) {
          res.set(perKeyRgb.subarray(start, Math.min(start + 64, perKeyRgb.length)), 0);
        }
        break;
      }
      case 0x0c: {
        const chunk = pkt[4] & 7;
        const start = chunk * 56;
        const len = Math.min(56, perKeyRgb.length - start);
        if (len > 0) perKeyRgb.set(pkt.subarray(8, 8 + len), start);
        break;
      }
      case 0x89: {
        const layer = pkt[1] & 15;
        const page = pkt[2] & 7;
        res.set(baseLayers[layer].subarray(page * 64, (page + 1) * 64), 0);
        break;
      }
      case 0x13: {
        const layer = pkt[1] & 15;
        const idx = pkt[2] & 127;
        baseLayers[layer].set(pkt.subarray(8, 12), idx * 4);
        break;
      }
      case 0x90: {
        const fnIdx = pkt[1] & 1;
        const page = pkt[2] & 7;
        res.set(fnLayers[fnIdx].subarray(page * 64, (page + 1) * 64), 0);
        break;
      }
      case 0x15: {
        const fnIdx = pkt[1] & 1;
        const idx = pkt[2] & 127;
        fnLayers[fnIdx].set(pkt.subarray(8, 12), idx * 4);
        break;
      }
      case 0x8b: {
        const slot = pkt[1] & 15;
        const page = pkt[2] & 3;
        res.set(macros[slot].subarray(page * 64, (page + 1) * 64), 0);
        break;
      }
      case 0x16: {
        const slot = pkt[1] & 15;
        const chunk = pkt[2] & 7;
        const reqLen = pkt[3] & 0xff;
        const start = chunk * 56;
        const len = Math.min(reqLen || 56, 256 - start);
        if (len > 0) macros[slot].set(pkt.subarray(8, 8 + len), start);
        break;
      }
      case 0x02: {
        // Factory reset: restore all per-profile Hall tables, keymaps, Fn layers, macros, and RGB
        activeProfileWire = 0;
        pollingRateWire = 3;
        kbOptionFlags = 0;
        activeFnLayer = 0;
        rgbState.mode = 1;
        rgbState.speed = 2;
        rgbState.brightness = 3;
        rgbState.optionByte = (0 << 4) | (profile.rgbConstants.dazzle & 0x0f);
        rgbState.r = 245;
        rgbState.g = 158;
        rgbState.b = 11;
        resetPerKeyRgb();
        hallByProfile = [0, 1, 2, 3].map(() => makeYcProfileHall());
        baseLayers = makeBaseLayers();
        fnLayers = makeFnLayers();
        macros = Array.from({ length: 16 }, () => new Uint8Array(256));
        break;
      }
      case 0x1c:
      case 0x1e: {
        // Top / bottom Hall calibration start/commit acknowledged cleanly
        break;
      }
      case 0x9d: {
        res[0] = 0x9d;
        res[1] = 3; // custom magnetism mode
        res[2] = 0;
        res[3] = 0;
        break;
      }
      case 0x1d: {
        // Set magnetism preset/custom mode acknowledged
        break;
      }
      case 0xe5: {
        const sub = pkt[1];
        const isBulk = pkt[2] === 1;
        const h = currentHall();
        if (!isBulk) {
          const keyIdx = pkt[3] & 127;
          if (sub === 4) res[0] = h.dksBytes[keyIdx] ?? 0;
          else if (sub === 5) res[0] = h.mtBytes[keyIdx] ?? 20;
          else if (sub === 8) {
            res[0] = h.dksActions[keyIdx] ?? 0;
            res[1] = h.dksActions[128 + keyIdx] ?? 0;
            res[2] = h.dksActions[256 + keyIdx] ?? 0;
            res[3] = h.dksActions[384 + keyIdx] ?? 0;
          } else if (sub === 9) res[0] = h.socdBytes[keyIdx] ?? 0xff;
          break;
        }
        const page = pkt[3] & 7;
        const src =
          sub === 0 ? h.actBytes :
          sub === 1 ? h.relBytes :
          sub === 2 ? h.rtPressBytes :
          sub === 3 ? h.rtRelBytes :
          sub === 4 ? h.dksBytes :
          sub === 5 ? h.mtBytes :
          sub === 6 ? h.botBytes :
          sub === 7 ? h.modeBytes :
          sub === 9 ? h.socdBytes :
          sub === 10 ? h.dksActions :
          new Uint8Array(128);
        const start = page * 64;
        if (start < src.length) {
          res.set(src.subarray(start, Math.min(start + 64, src.length)), 0);
        }
        break;
      }
      case 0x65: {
        const sub = pkt[1];
        const isBulk = pkt[2] === 1;
        const h = currentHall();
        if (isBulk) {
          const page = pkt[3] & 3;
          const dst =
            sub === 0 ? h.actBytes :
            sub === 1 ? h.relBytes :
            sub === 2 ? h.rtPressBytes :
            sub === 3 ? h.rtRelBytes :
            sub === 6 ? h.botBytes :
            sub === 7 ? h.modeBytes :
            null;
          if (dst) {
            const baseIdx = page * 56;
            for (let i = 0; i < 56 && baseIdx + i < dst.length; i++) {
              dst[baseIdx + i] = pkt[8 + i];
            }
          }
          break;
        }
        const keyIdx = pkt[3] & 127;
        if (sub === 0) h.actBytes[keyIdx] = pkt[8];
        else if (sub === 1) h.relBytes[keyIdx] = pkt[8];
        else if (sub === 2) h.rtPressBytes[keyIdx] = pkt[8];
        else if (sub === 3) h.rtRelBytes[keyIdx] = pkt[8];
        else if (sub === 4) h.dksBytes[keyIdx] = pkt[8];
        else if (sub === 5) h.mtBytes[keyIdx] = pkt[8];
        else if (sub === 6) h.botBytes[keyIdx] = pkt[8];
        else if (sub === 7) h.modeBytes[keyIdx] = pkt[8];
        else if (sub === 8) {
          h.dksActions[keyIdx] = pkt[8];
          h.dksActions[128 + keyIdx] = pkt[9];
          h.dksActions[256 + keyIdx] = pkt[10];
          h.dksActions[384 + keyIdx] = pkt[11];
        } else if (sub === 9) h.socdBytes[keyIdx] = pkt[8];
        break;
      }
      case 0x9e: {
        for (let i = 0; i < 32; i++) {
          res[i * 2] = 2200 & 0xff;
          res[i * 2 + 1] = 2200 >> 8;
        }
        break;
      }
      case 0x9c: {
        const page = pkt[1] & 3;
        const maxU = Math.max(10, Math.round(profile.travelSetting.maxTravelMm * 10));
        for (let i = 0; i < 32; i++) {
          const keyIdx = page * 32 + i;
          const t = liveTravelUnits[keyIdx] ?? 0;
          const adcDrop = Math.round((t / maxU) * 700);
          const val = Math.max(1100, 2200 - adcDrop);
          res[i * 2] = val & 0xff;
          res[i * 2 + 1] = (val >> 8) & 0xff;
        }
        break;
      }
      case 0x1b: {
        if (pkt[1] === 1) startStream();
        else stopStream();
        break;
      }
      default:
        break;
    }
    return res;
  };

  return {
    get isOpen() {
      return opened;
    },
    get productName() {
      return `${profile.displayName} (Demo)`;
    },
    get hasTelemetry() {
      return opened;
    },
    get vid() {
      return profile.vid;
    },
    get pid() {
      return profile.pid;
    },
    get devId() {
      return profile.id;
    },
    batterySource: createMockWirelessBatterySource(Boolean(profile.capabilities.supportsWireless)),
    setReportHandler(cb) {
      reportHandler = cb;
    },
    async open(cb) {
      reportHandler = cb;
      opened = true;
    },
    async ensureTelemetry(cb) {
      reportHandler = cb;
    },
    async sendFeatureReport(_reportId, data) {
      if (!opened) throw new Error('Mock keyboard not connected');
      lastReply = handlePacket(data);
    },
    async receiveFeatureReport() {
      if (!opened) throw new Error('Mock keyboard not connected');
      return lastReply.slice();
    },
    async transactFeatureReport(_reportId, data) {
      if (!opened) throw new Error('Mock keyboard not connected');
      return handlePacket(data).slice();
    },
    async transactFeatureBatch(_reportId, requests) {
      if (!opened) throw new Error('Mock keyboard not connected');
      return requests.map((r) => handlePacket(r.data).slice());
    },
    async sendFeatureBatch(_reportId, packets) {
      if (!opened) throw new Error('Mock keyboard not connected');
      for (const p of packets) handlePacket(p);
    },
    setDemoInteractiveMode(interactive) {
      if (demoInteractive === interactive) return;
      demoInteractive = interactive;
      interactivePressed.clear();
      if (interactive) {
        stopAutoStream();
      } else {
        stopRamp();
        for (let i = 0; i < liveTravelUnits.length; i++) {
          if (liveTravelUnits[i] > 0) {
            if (streamRequested) emitYcTravel(i, 0);
            else liveTravelUnits[i] = 0;
          }
        }
        if (streamRequested) startAutoStream();
      }
    },
    setDemoKeyPressed(keyIdx, pressed) {
      if (!demoInteractive || !opened) return;
      if (pressed) {
        if (interactivePressed.has(keyIdx)) return;
        interactivePressed.add(keyIdx);
      } else {
        interactivePressed.delete(keyIdx);
      }
      ensureRampLoop();
    },
    async close() {
      stopStream();
      interactivePressed.clear();
      demoInteractive = false;
      opened = false;
    },
  };
}

/**
 * Convenience helper to create a full Demo Mode transport for any Rongyuan / YC3121 board profile
 * (defaulting to Akko 5087V5 HE, id: 3900) backed by the real config transport.
 */
export function createMockRongyuanTransport(
  profile: RongyuanBoardProfile = AKKO_5087V5_HE_3900,
  opts?: MockRongyuanOptions
): KeyboardTransport {
  const link = profile.capabilities.yc500
    ? createMockYc3121HidLink(profile)
    : createMockRongyuanHidLink(profile, opts);
  const transport: KeyboardTransport = profile.capabilities.yc500
    ? new Yc3121ConfigTransport(profile, link, { isSimulator: true })
    : new RongyuanConfigTransport(profile, link, { isSimulator: true });
  transport.setDemoInteractiveMode = (interactive) => link.setDemoInteractiveMode(interactive);
  transport.setDemoKeyPressed = (keyIdx, pressed) => link.setDemoKeyPressed(keyIdx, pressed);
  return transport;
}
