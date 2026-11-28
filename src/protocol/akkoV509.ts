import { KNOB_ACTIONS, UK_ISO_KEYS } from '../data/ukIsoLayout';
import { decodeMacroSlot, encodeMacroSlot } from './macroCodec';
import type {
  DeviceHardwareEvent,
  DeviceInfo,
  DeviceSettings,
  HardwareStateDelta,
  KeyActionMode,
  KeyHallConfig,
  KeymapLayerId,
  KeyboardSnapshot,
  KeyboardTransport,
  MacroEvent,
  MacroSlot,
  PacketLogEntry,
  RgbColor,
  RgbSettings,
  TelemetryEvent,
} from './types';

export const AKKO_VID = 0x3151;
export const AKKO_PID = 0x5029;
export const CONFIG_USAGE_PAGE = 0xffff;
export const CONFIG_USAGE = 0x02;
export const TELEMETRY_USAGE = 0x01;
export const TELEMETRY_REPORT_ID = 5;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function toHex(bytes: Uint8Array, limit = 20): string {
  const slice = bytes.slice(0, limit);
  const str = Array.from(slice, (b) => b.toString(16).padStart(2, '0')).join(' ');
  return bytes.length > limit ? `${str} …` : str;
}

export function buildAkkoPacket(
  cmd: number,
  args: number[] = [],
  dataOffset8: number[] = []
): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(new ArrayBuffer(64));
  buf[0] = cmd & 0xff;
  for (let i = 0; i < args.length && i < 7; i++) {
    buf[1 + i] = args[i] & 0xff;
  }
  for (let i = 0; i < dataOffset8.length && 8 + i < 64; i++) {
    buf[8 + i] = dataOffset8[i] & 0xff;
  }
  if (cmd === 0x07 || cmd === 0x08) {
    let s = 0;
    for (let i = 0; i < 8; i++) s += buf[i];
    buf[8] = (0xff - (s & 0xff)) & 0xff;
  } else if (cmd !== 0x0d && cmd !== 0x0e) {
    let s = 0;
    for (let i = 0; i < 7; i++) s += buf[i];
    buf[7] = (0xff - (s & 0xff)) & 0xff;
  }
  return buf;
}

export class AkkoV509Transport implements KeyboardTransport {
  private configDev: HIDDevice | null = null;
  private telemetryDev: HIDDevice | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private logListeners = new Set<(entry: PacketLogEntry) => void>();
  private hwEventListeners = new Set<(ev: DeviceHardwareEvent) => void>();
  private logSeq = 1;
  private telemetryCb: ((ev: TelemetryEvent) => void) | null = null;
  private boundInputHandler: ((ev: HIDInputReportEvent) => void) | null = null;
  private lastWriteAt = 0;

  private static readonly ECHO_READ_CMDS = new Set([
    0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8f, 0x91,
  ]);

  private static isFlashCommitWrite(cmd: number, args: number[]): boolean {
    if (cmd === 0x65) return args[3] === 1;
    if (cmd === 0x0a) return args[4] === 1;
    if (cmd === 0x0b) return args[3] === 1;
    if (cmd === 0x0c) return args[4] === 1;
    if (cmd === 0x10) return args[5] === 1;
    if (cmd === 0x1c || cmd === 0x1e) return args[0] === 0;
    return (
      cmd === 0x01 ||
      cmd === 0x02 ||
      cmd === 0x03 ||
      cmd === 0x04 ||
      cmd === 0x05 ||
      cmd === 0x06 ||
      cmd === 0x07 ||
      cmd === 0x08 ||
      cmd === 0x09
    );
  }

  readonly isSimulator = false;

  get isConnected(): boolean {
    return this.configDev !== null && this.configDev.opened;
  }

  onPacketLog(cb: (entry: PacketLogEntry) => void): () => void {
    this.logListeners.add(cb);
    return () => this.logListeners.delete(cb);
  }

  onHardwareEvent(cb: (ev: DeviceHardwareEvent) => void): () => void {
    this.hwEventListeners.add(cb);
    return () => this.hwEventListeners.delete(cb);
  }

  private emitHwEvent(ev: DeviceHardwareEvent) {
    for (const cb of this.hwEventListeners) cb(ev);
  }

  private handleReport5(bytes: Uint8Array) {
    const code = bytes[0];
    if (code === 0x1b) {
      if (this.telemetryCb) {
        const travelUnits = bytes[1] | (bytes[2] << 8);
        const keyIdx = bytes[3];
        this.telemetryCb({ keyIdx, travelUnits });
      }
      return;
    }

    // Hardware push notifications from FUN_0801251c(type, val, subType) on Report ID 5
    const val = bytes[1] ?? 0;
    const sub = bytes[2] ?? 0;
    if (code === 0x01) {
      this.emitLog('IN', '0x01', bytes, `Hardware Profile -> P${(val & 3) + 1}`);
      this.emitHwEvent({ kind: 'profile', profile: val & 3 });
    } else if (code === 0x03) {
      if (sub === 8) {
        const fnLayer = (val & 1) as 0 | 1;
        this.emitLog('IN', '0x03', bytes, `Hardware Fn Layer -> Fn ${fnLayer + 1}`);
        this.emitHwEvent({ kind: 'fnLayer', activeFnLayer: fnLayer });
      } else if (sub === 1) {
        this.emitLog('IN', '0x03', bytes, `Hardware Win Lock -> ${(val & 1) ? 'ON' : 'OFF'}`);
        this.emitHwEvent({ kind: 'winLock', winLock: (val & 1) !== 0 });
      } else if (sub === 2) {
        const osMode: 'win' | 'mac' = ((val & 6) >> 1) === 1 ? 'mac' : 'win';
        this.emitLog('IN', '0x03', bytes, `Hardware OS Mode -> ${osMode.toUpperCase()}`);
        this.emitHwEvent({ kind: 'osMode', osMode });
      } else {
        this.emitLog('IN', '0x03', bytes, `Hardware System Flag sub=${sub}`);
        this.emitHwEvent({ kind: 'sysSync' });
      }
    } else if (code === 0x04) {
      this.emitLog('IN', '0x04', bytes, `Hardware RGB Mode -> ${val}`);
      this.emitHwEvent({ kind: 'rgbMode', mode: val });
    } else if (code === 0x05) {
      this.emitLog('IN', '0x05', bytes, `Hardware RGB Speed -> ${Math.min(4, val)}`);
      this.emitHwEvent({ kind: 'rgbSpeed', speed: Math.min(4, val) });
    } else if (code === 0x06) {
      this.emitLog('IN', '0x06', bytes, `Hardware RGB Brightness -> ${Math.min(4, val)}`);
      this.emitHwEvent({ kind: 'rgbBrightness', brightness: Math.min(4, val) });
    } else if (code === 0x07) {
      this.emitLog('IN', '0x07', bytes, `Hardware RGB Color -> ${val & 0x0f}`);
      this.emitHwEvent({ kind: 'rgbColorPreset', colorPreset: val & 0x0f });
    }
  }

  private emitLog(dir: 'TX' | 'RX' | 'IN', cmd: string, data: Uint8Array, note?: string) {
    if (this.logListeners.size === 0) return;
    const entry: PacketLogEntry = {
      id: this.logSeq++,
      ts: Date.now(),
      dir,
      cmd,
      hex: toHex(data),
      note,
    };
    for (const cb of this.logListeners) cb(entry);
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async connect(): Promise<DeviceInfo> {
    if (!('hid' in navigator)) {
      throw new Error('WebHID is not supported in this browser. Use Chrome, Edge, or Opera.');
    }

    const granted = await navigator.hid.requestDevice({
      filters: [
        { vendorId: AKKO_VID, productId: AKKO_PID, usagePage: CONFIG_USAGE_PAGE, usage: CONFIG_USAGE },
        { vendorId: AKKO_VID, productId: AKKO_PID, usagePage: CONFIG_USAGE_PAGE, usage: TELEMETRY_USAGE },
        { vendorId: AKKO_VID, productId: AKKO_PID },
      ],
    });

    const allDevices = await navigator.hid.getDevices();
    const candidates = [...new Set([...granted, ...allDevices])].filter(
      (d) => d.vendorId === AKKO_VID && d.productId === AKKO_PID
    );

    const cfg = candidates.find((d) =>
      d.collections.some((c) => c.usagePage === CONFIG_USAGE_PAGE && c.usage === CONFIG_USAGE)
    );
    if (!cfg) {
      throw new Error(
        'Could not find Akko MOD007S V3 HE Vendor Config interface (VID 3151 / PID 5029, UsagePage 0xFFFF Usage 0x02). Make sure the official Akko Cloud Driver is completely closed.'
      );
    }

    const tel = candidates.find((d) =>
      d.collections.some((c) => c.usagePage === CONFIG_USAGE_PAGE && c.usage === TELEMETRY_USAGE)
    );

    if (!cfg.opened) await cfg.open();
    this.configDev = cfg;

    if (tel) {
      try {
        if (!tel.opened) await tel.open();
        this.telemetryDev = tel;
        if (this.boundInputHandler) {
          tel.removeEventListener('inputreport', this.boundInputHandler);
        }
        this.boundInputHandler = (ev: HIDInputReportEvent) => {
          if (ev.reportId !== TELEMETRY_REPORT_ID) return;
          const bytes = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
          this.handleReport5(bytes);
        };
        tel.addEventListener('inputreport', this.boundInputHandler);
      } catch {
        this.telemetryDev = null;
      }
    }

    return this.readDeviceInfo();
  }

  async disconnect(): Promise<void> {
    if (this.telemetryDev && this.boundInputHandler) {
      this.telemetryDev.removeEventListener('inputreport', this.boundInputHandler);
      this.boundInputHandler = null;
    }
    try {
      if (this.configDev?.opened) {
        await this.sendOnly(0x1b, [0], 'Stop travel stream');
        await this.configDev.close();
      }
    } catch {
      // ignore
    }
    try {
      if (this.telemetryDev?.opened) await this.telemetryDev.close();
    } catch {
      // ignore
    }
    this.configDev = null;
    this.telemetryDev = null;
  }

  private async sendOnly(
    cmd: number,
    args: number[] = [],
    note?: string,
    dataOffset8: number[] = []
  ): Promise<void> {
    return this.enqueue(async () => {
      if (!this.configDev?.opened) throw new Error('Keyboard not connected');
      const pkt = buildAkkoPacket(cmd, args, dataOffset8);
      const isCommit = AkkoV509Transport.isFlashCommitWrite(cmd, args);
      this.lastWriteAt = Date.now();
      this.emitLog('TX', `0x${cmd.toString(16).toUpperCase().padStart(2, '0')}`, pkt, note);
      await this.configDev.sendFeatureReport(0, pkt);
      // AT32F405 flash page erase+write pauses USB command handling for ~40-80ms; wait it out cleanly
      await sleep(isCommit ? 80 : 12);
      this.lastWriteAt = Date.now();
    });
  }

  private async transact(
    cmd: number,
    args: number[] = [],
    note?: string,
    waitMs = 18,
    silent = false
  ): Promise<Uint8Array> {
    return this.enqueue(async () => {
      if (!this.configDev?.opened) throw new Error('Keyboard not connected');
      const pkt = buildAkkoPacket(cmd, args);
      const expectEcho = AkkoV509Transport.ECHO_READ_CMDS.has(cmd);
      const maxAttempts = expectEcho ? 4 : 1;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (!silent && attempt === 1) {
          this.emitLog('TX', `0x${cmd.toString(16).toUpperCase().padStart(2, '0')}`, pkt, note);
        }
        await this.configDev.sendFeatureReport(0, pkt);
        await sleep(attempt === 1 ? waitMs : 35);
        const dv = await this.configDev.receiveFeatureReport(0);
        const out = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);

        if (!expectEcho || out[0] === cmd) {
          if (!silent) {
            this.emitLog('RX', `0x${cmd.toString(16).toUpperCase().padStart(2, '0')}`, out, note);
          }
          return out;
        }
        // Firmware was likely busy committing flash and returned a stale feature report; wait and retry
        await sleep(40);
      }

      throw new Error(`Stale HID response for 0x${cmd.toString(16).toUpperCase()}`);
    });
  }

  async pollHardwareStateSilent(): Promise<HardwareStateDelta | null> {
    if (!this.configDev?.opened) return null;
    // Skip background polling right after writes so flash erase/commit cycles never race with polls
    if (Date.now() - this.lastWriteAt < 1800) return null;
    try {
      const rProf = await this.transact(0x84, [], undefined, 16, true);
      if (Date.now() - this.lastWriteAt < 1800) return null;
      const rPwr = await this.transact(0x85, [], undefined, 16, true);
      const rSys = await this.transact(0x89, [], undefined, 16, true);
      const rRgb = await this.transact(0x87, [], undefined, 16, true);

      // Strict header + bounds validation so a stale/partial packet can never trigger fake state changes
      if (
        rProf[0] !== 0x84 ||
        rPwr[0] !== 0x85 ||
        rSys[0] !== 0x89 ||
        rRgb[0] !== 0x87 ||
        rProf[1] > 3 ||
        rSys[1] > 2 ||
        rSys[2] > 1 ||
        rSys[4] > 5 ||
        rRgb[1] > 20
      ) {
        return null;
      }

      return {
        profile: rProf[1] & 3,
        osMode: rSys[1] === 1 ? 'mac' : 'win',
        activeFnLayer: (rSys[2] & 1) as 0 | 1,
        antiJitter: rSys[3] !== 0,
        stabilizerLevel: rSys[4],
        wasdArrowSwap: rSys[5] !== 0,
        ledPowerOff: rPwr[1] !== 0,
        rgb: {
          mode: rRgb[1],
          speed: Math.min(4, rRgb[2]),
          brightness: Math.min(4, rRgb[3]),
          colorPreset: rRgb[4] & 0x0f,
          r: rRgb[5],
          g: rRgb[6],
          b: rRgb[7],
        },
      };
    } catch {
      return null;
    }
  }

  private async readDeviceInfo(): Promise<DeviceInfo> {
    const r = await this.transact(0x8f, [], 'Get Device Info');
    const deviceId = r[1] | (r[2] << 8);
    const resolvedId = deviceId || 2704;
    const fwVerNum = r[7] | (r[8] << 8);
    const validVer = r[0] === 0x8f && fwVerNum >= 0x100 && fwVerNum <= 0x9999;

    // Akko USB HID descriptors generically report "Akko Keyboard"; resolve exact model via CMD 0x8F deviceId
    const KNOWN_MODELS: Record<number, string> = {
      2704: 'Akko MOD007S V3 HE / YOTD V2',
    };
    const usbName = this.configDev?.productName?.trim();
    const isGenericUsbName = !usbName || /^akko(\s+keyboard)?$/i.test(usbName);
    const productName =
      KNOWN_MODELS[resolvedId] ?? (!isGenericUsbName ? usbName : `Akko HE Keyboard (ID ${resolvedId})`);

    return {
      deviceId: resolvedId,
      firmwareVersion: validVer ? `V${fwVerNum.toString(16).toUpperCase()}` : 'V509',
      protocolType: 'akko-v509',
      productName,
    };
  }

  private async readProfileSubLayer(profile: number, subLayer: 0 | 1 | 2 | 3): Promise<Record<number, number>> {
    const map: Record<number, number> = {};
    for (const k of UK_ISO_KEYS) map[k.keyIdx] = subLayer === 0 ? k.defaultCode : 0;
    if (subLayer === 0) {
      for (const knob of KNOB_ACTIONS) map[knob.keyIdx] = knob.defaultCode;
    }
    for (let chunk = 0; chunk < 6; chunk++) {
      const res = await this.transact(
        0x8a,
        [profile & 3, 0xff, chunk, subLayer & 3],
        `Read Keymap P${profile + 1} S${subLayer} #${chunk}`
      );
      for (let i = 0; i < 16; i++) {
        const idx = chunk * 16 + i;
        if (idx < 96) {
          const code =
            (res[i * 4] |
              (res[i * 4 + 1] << 8) |
              (res[i * 4 + 2] << 16) |
              (res[i * 4 + 3] << 24)) >>>
            0;
          if (code !== 0xffffffff) map[idx] = code;
        }
      }
    }
    return map;
  }

  async readKeymapLayer(
    profile: number,
    osMode: 'win' | 'mac',
    layer: KeymapLayerId
  ): Promise<Record<number, number>> {
    if (layer === 'base') {
      return this.readProfileSubLayer(profile, 0);
    }

    const map: Record<number, number> = {};
    for (const k of UK_ISO_KEYS) map[k.keyIdx] = 0;
    for (const knob of KNOB_ACTIONS) map[knob.keyIdx] = 0;

    // Fn Layer 1 (fnLayer=0) & Fn Layer 2 (fnLayer=1): CMD 0x90 -> 0x0802A800 + osIdx*0x400 + fnLayer*0x200
    const osIdx = osMode === 'mac' ? 1 : 0;
    const fnLayerIdx = layer === 'fn2' ? 1 : 0;
    for (let chunk = 0; chunk < 6; chunk++) {
      const res = await this.transact(
        0x90,
        [osIdx, fnLayerIdx, 0xff, chunk],
        `Read ${osMode.toUpperCase()} Fn${fnLayerIdx + 1} #${chunk}`
      );
      for (let i = 0; i < 16; i++) {
        const idx = chunk * 16 + i;
        if (idx < 96) {
          const code =
            (res[i * 4] |
              (res[i * 4 + 1] << 8) |
              (res[i * 4 + 2] << 16) |
              (res[i * 4 + 3] << 24)) >>>
            0;
          if (code !== 0xffffffff) map[idx] = code;
        }
      }
    }
    return map;
  }

  async readFullSnapshot(): Promise<KeyboardSnapshot> {
    const info = await this.readDeviceInfo();

    const rProf = await this.transact(0x84, [], 'Get Profile');
    const rPoll = await this.transact(0x83, [], 'Get Polling Rate');
    const rPwr = await this.transact(0x85, [], 'Get Power/Lock Flags');
    const rSys = await this.transact(0x89, [], 'Get System/RT Settings');
    const rMisc = await this.transact(0x82, [], 'Get Misc Settings');
    const rRgb = await this.transact(0x87, [], 'Get Main RGB');

    const settings: DeviceSettings = {
      profile: rProf[1] & 3,
      pollingRateCode: rPoll[2],
      osMode: rSys[1] === 1 ? 'mac' : 'win',
      activeFnLayer: (rSys[2] & 1) as 0 | 1,
      antiJitter: rSys[3] !== 0,
      stabilizerLevel: rSys[4],
      wasdArrowSwap: rSys[5] !== 0,
      ledPowerOff: rPwr[1] !== 0,
      winLock: false,
      debounceMisc: rMisc[3],
    };

    // CMD 0x87 layout (FUN_08012ee4):
    // r[1]=mode, r[2]=speed (+0x22), r[3]=brightness (+0x42), r[4]=option/color (+0x62), r[5..7]=R,G,B
    const rgb: RgbSettings = {
      mode: rRgb[1],
      speed: Math.min(4, rRgb[2]),
      brightness: Math.min(4, rRgb[3]),
      colorPreset: rRgb[4] & 0x0f,
      r: rRgb[5],
      g: rRgb[6],
      b: rRgb[7],
    };

    const readU16Array = async (sub: number, label: string): Promise<number[]> => {
      const vals = new Array<number>(96).fill(0);
      for (let chunk = 0; chunk < 3; chunk++) {
        const res = await this.transact(0xe5, [sub & 0xff, 1, chunk], `Read ${label} #${chunk}`);
        for (let i = 0; i < 32; i++) {
          vals[chunk * 32 + i] = res[i * 2] | (res[i * 2 + 1] << 8);
        }
      }
      return vals;
    };

    const readU8Array = async (sub: number, label: string): Promise<number[]> => {
      const vals = new Array<number>(128).fill(0);
      for (let chunk = 0; chunk < 2; chunk++) {
        const res = await this.transact(0xe5, [sub & 0xff, 1, chunk], `Read ${label} #${chunk}`);
        for (let i = 0; i < 64; i++) {
          vals[chunk * 64 + i] = res[i];
        }
      }
      return vals;
    };

    const actuation = await readU16Array(0x00, 'Actuation');
    const release = await readU16Array(0x01, 'Release');
    const rtPress = await readU16Array(0x02, 'RT Press');
    const rtRelease = await readU16Array(0x03, 'RT Release');
    const dks2 = await readU16Array(0x04, 'DKS2');
    const mtDelay = await readU8Array(0x05, 'MT Delay');
    const bottomDz = await readU16Array(0x06, 'Bottom DZ');
    const modes = await readU8Array(0x07, 'Key Modes');
    const socdPartner = await readU8Array(0x09, 'SOCD Partner');
    const topDz = await readU8Array(0xfb, 'Top DZ');
    const switchTypes = await readU8Array(0xfc, 'Switch Types');

    const keys: Record<number, KeyHallConfig> = {};
    for (const k of UK_ISO_KEYS) {
      const idx = k.keyIdx;
      const modeByte = modes[idx] ?? 0;
      keys[idx] = {
        keyIdx: idx,
        actuationUnits: Math.max(20, actuation[idx] || 400),
        releaseUnits: Math.max(20, release[idx] || 400),
        rtPressUnits: Math.max(2, rtPress[idx] || 40),
        rtReleaseUnits: Math.max(2, rtRelease[idx] || 40),
        rtEnabled: (modeByte & 0x80) !== 0,
        mode: ((modeByte & 0x07) as KeyActionMode) || 0,
        topDeadzoneUnits: topDz[idx] ?? 0,
        bottomDeadzoneUnits: bottomDz[idx] ?? 0,
        socdPartnerIdx: socdPartner[idx] ?? 0xff,
        dksPoint2Units: dks2[idx] || 600,
        dksActions: [0, 0, 0, 0],
        modTapDelay: mtDelay[idx] || 40,
        switchTypeId: switchTypes[idx] ?? 0x3f,
      };
      if (keys[idx].mode === 2) {
        // Read exact 4-byte DKS action matrix via CMD 0xE5 sub 0x08 (FUN_0800634c)
        const dksRes = await this.transact(0xe5, [0x08, 0, idx], `Read DKS Actions k${idx}`);
        keys[idx].dksActions = [dksRes[0] ?? 0, dksRes[1] ?? 0, dksRes[2] ?? 0, dksRes[3] ?? 0];
      }
    }

    const baseMap = await this.readProfileSubLayer(settings.profile, 0);
    const slot1Map = await this.readProfileSubLayer(settings.profile, 1);
    const slot2Map = await this.readProfileSubLayer(settings.profile, 2);
    const slot3Map = await this.readProfileSubLayer(settings.profile, 3);
    const fn1Map = await this.readKeymapLayer(settings.profile, settings.osMode, 'fn1');
    const fn2Map = await this.readKeymapLayer(settings.profile, settings.osMode, 'fn2');

    // Read per-key custom RGB slot 0 via CMD 0x8C (6 chunks x 64B = 384B = 128 x 3 RGB)
    const perKeyBuf = new Uint8Array(384);
    for (let chunk = 0; chunk < 6; chunk++) {
      const res = await this.transact(0x8c, [0, 0xff, chunk], `Read Per-Key RGB #${chunk}`);
      perKeyBuf.set(res.slice(0, 64), chunk * 64);
    }
    const perKeyRgb: Record<number, RgbColor> = {};
    for (const k of UK_ISO_KEYS) {
      const off = k.keyIdx * 3;
      perKeyRgb[k.keyIdx] = {
        r: perKeyBuf[off] ?? 0,
        g: perKeyBuf[off + 1] ?? 0,
        b: perKeyBuf[off + 2] ?? 0,
      };
    }

    return {
      info,
      settings,
      rgb,
      perKeyRgb,
      keys,
      keymaps: { base: baseMap, fn1: fn1Map, fn2: fn2Map },
      actionSlots: { 0: baseMap, 1: slot1Map, 2: slot2Map, 3: slot3Map },
    };
  }

  async setProfile(profile: number): Promise<void> {
    await this.sendOnly(0x04, [profile & 3], `Set Profile ${profile}`);
  }

  async setPollingRate(code: number): Promise<void> {
    await this.sendOnly(0x03, [0, code & 0xff], `Set Polling Rate code=${code}`);
  }

  async setKeyboardSettings(s: DeviceSettings): Promise<void> {
    await this.sendOnly(
      0x09,
      [
        s.osMode === 'mac' ? 1 : 0,
        s.activeFnLayer & 1,
        s.antiJitter ? 1 : 0,
        s.stabilizerLevel & 0xff,
        s.wasdArrowSwap ? 1 : 0,
      ],
      'Set System / Fn Layer / RT Guard Settings'
    );
  }

  async setPowerFlags(ledPowerOff: boolean, _winLock: boolean): Promise<void> {
    // CMD 0x05 byte 1 = config[4] bit 4 (LED power rail cut); byte 2 is unused bit 5 on MOD007S V3 HE
    await this.sendOnly(
      0x05,
      [ledPowerOff ? 1 : 0, 0],
      `Set LED Power Cut (${ledPowerOff ? 'ON' : 'OFF'})`
    );
  }

  async setRgb(rgb: RgbSettings): Promise<void> {
    // CMD 0x07 (FUN_08012ee4 case 7): [mode, speed (+0x22), brightness (+0x42), colorPreset (+0x62), r, g, b]
    await this.sendOnly(
      0x07,
      [
        rgb.mode & 0xff,
        rgb.speed & 0xff,
        rgb.brightness & 0xff,
        rgb.colorPreset & 0xff,
        rgb.r & 0xff,
        rgb.g & 0xff,
        rgb.b & 0xff,
      ],
      `Set RGB mode=${rgb.mode} spd=${rgb.speed} br=${rgb.brightness}`
    );
  }

  async writePerKeyRgb(colors: Record<number, RgbColor>, slot = 0): Promise<void> {
    // FUN_08012ee4 case 0x0C + FUN_080136a4:
    // Batch upload 384 bytes (0x180) in 7 chunks: chunks 0..5 = 56 bytes (0x38), chunk 6 = 48 bytes (commit=1)
    const raw = new Uint8Array(384);
    for (const k of UK_ISO_KEYS) {
      const c = colors[k.keyIdx];
      if (!c) continue;
      const off = k.keyIdx * 3;
      raw[off] = c.r & 0xff;
      raw[off + 1] = c.g & 0xff;
      raw[off + 2] = c.b & 0xff;
    }
    for (let chunk = 0; chunk <= 6; chunk++) {
      const start = chunk * 56;
      const len = chunk === 6 ? 48 : 56;
      const commit = chunk === 6 ? 1 : 0;
      const slice = Array.from(raw.slice(start, start + len));
      await this.sendOnly(
        0x0c,
        [slot & 3, 0xff, chunk, len, commit],
        `Write Per-Key RGB #${chunk}${commit ? ' (commit)' : ''}`,
        slice
      );
    }
  }

  async writeKeyHallConfig(
    keyIndices: number[],
    patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>,
    currentKeys: Record<number, KeyHallConfig>
  ): Promise<void> {
    if (keyIndices.length === 0) return;

    const ops: { sub: number; keyIdx: number; bytes: number[]; label: string }[] = [];

    for (const keyIdx of keyIndices) {
      const base = currentKeys[keyIdx];
      if (!base) continue;
      const merged: KeyHallConfig = { ...base, ...patch };

      if (patch.actuationUnits !== undefined) {
        ops.push({
          sub: 0x00,
          keyIdx,
          bytes: [merged.actuationUnits & 0xff, (merged.actuationUnits >> 8) & 0xff],
          label: `Actuation k${keyIdx}`,
        });
      }
      if (patch.releaseUnits !== undefined) {
        ops.push({
          sub: 0x01,
          keyIdx,
          bytes: [merged.releaseUnits & 0xff, (merged.releaseUnits >> 8) & 0xff],
          label: `Release k${keyIdx}`,
        });
      }
      if (patch.rtPressUnits !== undefined) {
        ops.push({
          sub: 0x02,
          keyIdx,
          bytes: [merged.rtPressUnits & 0xff, (merged.rtPressUnits >> 8) & 0xff],
          label: `RT Press k${keyIdx}`,
        });
      }
      if (patch.rtReleaseUnits !== undefined) {
        ops.push({
          sub: 0x03,
          keyIdx,
          bytes: [merged.rtReleaseUnits & 0xff, (merged.rtReleaseUnits >> 8) & 0xff],
          label: `RT Release k${keyIdx}`,
        });
      }
      if (patch.dksPoint2Units !== undefined) {
        ops.push({
          sub: 0x04,
          keyIdx,
          bytes: [merged.dksPoint2Units & 0xff, (merged.dksPoint2Units >> 8) & 0xff],
          label: `DKS2 k${keyIdx}`,
        });
      }
      if (patch.modTapDelay !== undefined) {
        ops.push({
          sub: 0x05,
          keyIdx,
          bytes: [merged.modTapDelay & 0xff],
          label: `MT Delay k${keyIdx}`,
        });
      }
      if (patch.bottomDeadzoneUnits !== undefined) {
        ops.push({
          sub: 0x06,
          keyIdx,
          bytes: [merged.bottomDeadzoneUnits & 0xff, (merged.bottomDeadzoneUnits >> 8) & 0xff],
          label: `Bottom DZ k${keyIdx}`,
        });
      }
      if (patch.rtEnabled !== undefined || patch.mode !== undefined) {
        const modeByte = (merged.mode & 0x07) | (merged.rtEnabled ? 0x80 : 0);
        ops.push({
          sub: 0x07,
          keyIdx,
          bytes: [modeByte],
          label: `Mode k${keyIdx} = 0x${modeByte.toString(16)}`,
        });
      }
      if (patch.dksActions !== undefined) {
        ops.push({
          sub: 0x08,
          keyIdx,
          bytes: [...merged.dksActions],
          label: `DKS Actions k${keyIdx}`,
        });
      }
      if (patch.socdPartnerIdx !== undefined) {
        ops.push({
          sub: 0x09,
          keyIdx,
          bytes: [merged.socdPartnerIdx & 0xff],
          label: `SOCD Partner k${keyIdx} -> k${merged.socdPartnerIdx}`,
        });
      }
      if (patch.topDeadzoneUnits !== undefined) {
        ops.push({
          sub: 0xfb,
          keyIdx,
          bytes: [merged.topDeadzoneUnits & 0xff],
          label: `Top DZ k${keyIdx}`,
        });
      }
      if (patch.switchTypeId !== undefined) {
        ops.push({
          sub: 0xfc,
          keyIdx,
          bytes: [merged.switchTypeId & 0xff],
          label: `Switch Type k${keyIdx}`,
        });
      }
    }

    const lastSwitchIdx = ops.map((o) => o.sub).lastIndexOf(0xfc);
    const lastHallIdx = ops.reduce((acc, o, i) => (o.sub !== 0xfc ? i : acc), -1);

    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      const commit = i === lastHallIdx || i === lastSwitchIdx ? 1 : 0;
      await this.sendOnly(0x65, [op.sub, 0, op.keyIdx, commit], op.label, op.bytes);
    }
  }

  async writeActionSlotKey(
    profile: number,
    slot: 0 | 1 | 2 | 3,
    keyIdx: number,
    code: number
  ): Promise<void> {
    await this.sendOnly(
      0x0a,
      [profile & 3, keyIdx & 0xff, 0, 4, 1, slot & 3],
      `Action Slot S${slot} k${keyIdx} -> 0x${(code >>> 0).toString(16)}`,
      [code & 0xff, (code >> 8) & 0xff, (code >> 16) & 0xff, (code >> 24) & 0xff]
    );
  }

  async writeKeymapEntry(
    profile: number,
    osMode: 'win' | 'mac',
    layer: KeymapLayerId,
    keyIdx: number,
    code: number,
    currentLayerMap: Record<number, number>
  ): Promise<void> {
    if (layer === 'base') {
      await this.sendOnly(
        0x0a,
        [profile & 3, keyIdx & 0xff, 0, 4, 1, 0],
        `Remap Base k${keyIdx} -> 0x${(code >>> 0).toString(16)}`,
        [code & 0xff, (code >> 8) & 0xff, (code >> 16) & 0xff, (code >> 24) & 0xff]
      );
      return;
    }

    // Fn Layer 1 / Fn Layer 2: CMD 0x10 (FUN_08006c58 + FUN_08007530)
    // Always upload full 512-byte (128x4B) layer in 10 chunks (chunks 0..8 = 56B, chunk 9 = 8B commit=1)
    // so editing the non-active Fn layer never clobbers it with the active Fn layer's RAM buffer.
    const osIdx = osMode === 'mac' ? 1 : 0;
    const fnLayerIdx = layer === 'fn2' ? 1 : 0;
    const raw = new Uint8Array(512);
    for (let idx = 0; idx < 128; idx++) {
      const val = idx === keyIdx ? code >>> 0 : (currentLayerMap[idx] ?? 0) >>> 0;
      const off = idx * 4;
      raw[off] = val & 0xff;
      raw[off + 1] = (val >>> 8) & 0xff;
      raw[off + 2] = (val >>> 16) & 0xff;
      raw[off + 3] = (val >>> 24) & 0xff;
    }
    for (let chunk = 0; chunk <= 9; chunk++) {
      const start = chunk * 56;
      const len = chunk === 9 ? 8 : 56;
      const commit = chunk === 9 ? 1 : 0;
      const slice = Array.from(raw.slice(start, start + len));
      await this.sendOnly(
        0x10,
        [osIdx, fnLayerIdx, 0xff, chunk, len, commit],
        `Write ${osMode.toUpperCase()} Fn${fnLayerIdx + 1} #${chunk}${commit ? ' (commit)' : ''}`,
        slice
      );
    }
  }

  async readMacroSlot(slot: number): Promise<MacroSlot> {
    // CMD 0x8B (FUN_08012ee4 line 12386): flash addr = arg0 * 0x200 + arg1 * 0x40 + 0x0802B800
    // Each macro slot is 256B (0x100) => pair = slot >> 1, chunkBase = (slot & 1) * 4, 4 chunks x 64B
    const raw = new Uint8Array(256);
    const pair = (slot >> 1) & 0x1f;
    const chunkBase = (slot & 1) * 4;
    for (let c = 0; c < 4; c++) {
      const res = await this.transact(
        0x8b,
        [pair, chunkBase + c],
        `Read Macro M${slot + 1} #${c}`
      );
      raw.set(res.slice(0, 64), c * 64);
    }
    return decodeMacroSlot(slot, raw);
  }

  async writeMacroSlot(slot: number, repeatCount: number, events: MacroEvent[]): Promise<void> {
    // CMD 0x0B (FUN_08006ec4 + FUN_0800d1f4): slot is in 256B units!
    // Upload 256 bytes in 5 chunks: chunks 0..3 = 56B (0x38), chunk 4 = 32B (commit=1)
    const raw = encodeMacroSlot(repeatCount, events);
    for (let chunk = 0; chunk <= 4; chunk++) {
      const start = chunk * 56;
      const len = chunk === 4 ? 32 : 56;
      const commit = chunk === 4 ? 1 : 0;
      const slice = Array.from(raw.slice(start, start + len));
      await this.sendOnly(
        0x0b,
        [slot & 0x3f, chunk, len, commit],
        `Write Macro M${slot + 1} #${chunk}${commit ? ' (commit)' : ''}`,
        slice
      );
    }
  }

  async setLiveTravelStream(enabled: boolean, onEvent?: (ev: TelemetryEvent) => void): Promise<void> {
    this.telemetryCb = enabled ? onEvent ?? null : null;
    // If user didn't grant the 0xFFFF:0x01 telemetry collection on initial connect, prompt for it now
    if (enabled && !this.telemetryDev?.opened) {
      try {
        const granted = await navigator.hid.requestDevice({
          filters: [
            { vendorId: AKKO_VID, productId: AKKO_PID, usagePage: CONFIG_USAGE_PAGE, usage: TELEMETRY_USAGE },
          ],
        });
        const tel = granted.find((d) =>
          d.collections.some((c) => c.usagePage === CONFIG_USAGE_PAGE && c.usage === TELEMETRY_USAGE)
        );
        if (tel) {
          if (!tel.opened) await tel.open();
          this.telemetryDev = tel;
          this.boundInputHandler = (ev: HIDInputReportEvent) => {
            if (ev.reportId !== TELEMETRY_REPORT_ID) return;
            const bytes = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
            this.handleReport5(bytes);
          };
          tel.addEventListener('inputreport', this.boundInputHandler);
        }
      } catch {
        // user dismissed picker
      }
    }
    await this.sendOnly(0x1b, [enabled ? 1 : 0], enabled ? 'Enable Travel Stream' : 'Disable Travel Stream');
  }

  async readLiveAdcSnapshot(): Promise<Record<number, number>> {
    const out: Record<number, number> = {};
    for (let chunk = 0; chunk < 3; chunk++) {
      const res = await this.transact(0xe5, [0xff, 1, chunk], undefined, 3, true);
      for (let i = 0; i < 32; i++) {
        const idx = chunk * 32 + i;
        if (idx < 90) out[idx] = res[i * 2] | (res[i * 2 + 1] << 8);
      }
    }
    return out;
  }

  async readLiveTravelSnapshot(): Promise<Record<number, number>> {
    const out: Record<number, number> = {};
    for (let chunk = 0; chunk < 3; chunk++) {
      const res = await this.transact(0xe5, [0xfe, 1, chunk], undefined, 3, true);
      for (let i = 0; i < 32; i++) {
        const idx = chunk * 32 + i;
        if (idx < 90) out[idx] = res[i * 2] | (res[i * 2 + 1] << 8);
      }
    }
    return out;
  }

  async setTopCalibration(active: boolean): Promise<void> {
    await this.sendOnly(0x1c, [active ? 1 : 0], active ? 'Start Top Calibration' : 'Commit Top Calibration');
  }

  async setBottomCalibration(active: boolean): Promise<void> {
    await this.sendOnly(0x1e, [active ? 1 : 0], active ? 'Start Bottom Calibration' : 'Commit Bottom Calibration');
  }

  async factoryReset(): Promise<void> {
    await this.sendOnly(0x01, [], 'Factory Reset');
  }

  async rebootToBootloader(): Promise<void> {
    await this.sendOnly(0x7f, [0x55, 0xaa, 0x55, 0xaa], 'Reboot to Akko IAP Bootloader');
  }
}
