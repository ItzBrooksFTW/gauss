import type { HidLink, HidTransactRequest } from '../desktopHid';
import { decodeMacroSlot, encodeMacroSlot } from '../macroCodec';
import type {
  BatteryStatus,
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
} from '../types';
import {
  RONGYUAN_MATRIX_SLOTS,
  akkoCodeToTuple,
  buildSlotsFromDefaultMatrix,
  decodeMatrixToKeymap,
  tupleToAkkoCode,
} from './matrix';
import {
  buildRongyuanPacket,
  decodeRgbResponse,
  encodeRgbArgs,
  parseUsbVersionResponse,
  translateColorPresetFromWire,
} from './packets';
import type { RongyuanBoardProfile, RongyuanMatrixSlot } from './types';
import { getLinkConnectionType } from './wirelessLink';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function toHex(bytes: Uint8Array, limit = 20): string {
  const slice = bytes.slice(0, limit);
  const str = Array.from(slice, (b) => b.toString(16).padStart(2, '0')).join(' ');
  return bytes.length > limit ? `${str} …` : str;
}

/**
 * Config-only KeyboardTransport for legacy Rongyuan `yc3121` Hall-Effect boards
 * (e.g. MOD007B V3 HE, MOD007B HE PC, MOD007PC-CX, MOD007B HE Rev B/C,
 * MonsGeek M1W HE, MonsGeek MG75S HE).
 *
 * Protocol notes:
 * - Device ID discovery still uses GET_USB_VERSION (0x8F) res[1..4] uint32 LE.
 * - Firmware version uses GET_REV (0x80 base, 0xF0 class l) -> res[2]<<8 | res[1].
 * - Profile index is multiplied by 4 on HE boards (SET_PROFILE=0x05, GET_PROFILE=0x85).
 * - Hall parameters are 1-byte uint8 per key (2 pages/subOp), fixed x10 (0.1 mm step):
 *   travel=(raw+1)/10, dks=(raw+2)/10, bottomDeadzone=(40-(raw+1))/10.
 * - Keymaps use GET_KEYMATRIX=0x89 / SET_KEYMATRIX_SIMPLE=0x13 (layer = profile*4 + subLayer),
 *   Fn layers use GET_FN=0x90 / SET_FN_SIMPLE=0x15.
 * - Calibration polls GET_MAGNETISM_CALMAX (0x9E) and GET_MAGNETISM_CAL (0x9C).
 * - SAFETY INVARIANT: Never exposes flash erase (0xAC) or bootloader entry (0x7F).
 */
export class Yc3121ConfigTransport implements KeyboardTransport {
  readonly isSimulator: boolean;
  readonly profile: RongyuanBoardProfile;
  private readonly slots: RongyuanMatrixSlot[];
  private readonly activeKeyIndices: number[];
  private readonly defaultBaseMap: Record<number, number>;
  private readonly defaultFnWinMap: Record<number, number>;
  private readonly defaultFnMacMap: Record<number, number>;

  private link: HidLink;
  private queue: Promise<unknown> = Promise.resolve();
  private logListeners = new Set<(entry: PacketLogEntry) => void>();
  private hwEventListeners = new Set<(ev: DeviceHardwareEvent) => void>();
  private logSeq = 1;
  private telemetryCb: ((ev: TelemetryEvent) => void) | null = null;
  private lastWriteAt = 0;
  private lastFlashCommitAt = 0;
  private cachedProfile = 0;
  private cachedKbOptionFlags = 0;
  private cachedActiveFnLayer: 0 | 1 = 0;
  private cachedKbOptionByte4 = 0;
  private cachedFwVersionNum = 0;
  private cachedMagnetismMode: number | null = null;
  private cachedSupportsPollingRate = false;
  private cachedKeys: Record<number, KeyHallConfig> = {};

  private static readonly TRAVEL_MULTIPLIER = 10; // 0.1 mm per unit

  private static readonly ECHO_READ_CMDS = new Set([
    0x80, 0x84, 0x85, 0x86, 0x87, 0x8f, 0x9d, 0xf0,
  ]);

  private static isFlashCommitWrite(cmd: number, args: number[]): boolean {
    if (cmd === 0x65) return args[3] === 1;
    if (cmd === 0x16) return args[3] === 1;
    if (cmd === 0x1c || cmd === 0x1e) return args[0] === 0;
    return (
      cmd === 0x02 ||
      cmd === 0x04 ||
      cmd === 0x05 ||
      cmd === 0x06 ||
      cmd === 0x07 ||
      cmd === 0x08 ||
      cmd === 0x0c ||
      cmd === 0x13 ||
      cmd === 0x15 ||
      cmd === 0x1d
    );
  }

  constructor(
    profile: RongyuanBoardProfile,
    link: HidLink,
    opts?: { isSimulator?: boolean }
  ) {
    this.profile = profile;
    this.link = link;
    this.isSimulator = Boolean(opts?.isSimulator);
    this.slots = buildSlotsFromDefaultMatrix(profile.defaultMatrix);
    this.activeKeyIndices = this.slots.map((s) => s.keyIdx);
    this.defaultBaseMap = decodeMatrixToKeymap(profile.defaultMatrix);
    this.defaultFnWinMap = profile.defaultFnMatrix
      ? decodeMatrixToKeymap(profile.defaultFnMatrix)
      : {};
    this.defaultFnMacMap = profile.defaultFnMacMatrix
      ? decodeMatrixToKeymap(profile.defaultFnMacMatrix)
      : this.defaultFnWinMap;
  }

  get isConnected(): boolean {
    return this.link.isOpen;
  }

  onPacketLog(cb: (entry: PacketLogEntry) => void): () => void {
    this.logListeners.add(cb);
    return () => this.logListeners.delete(cb);
  }

  onHardwareEvent(cb: (ev: DeviceHardwareEvent) => void): () => void {
    this.hwEventListeners.add(cb);
    return () => this.hwEventListeners.delete(cb);
  }

  async getBatteryStatus(): Promise<BatteryStatus | null> {
    const src = this.link.batterySource;
    if (!src) return null;
    return src.refreshBattery();
  }

  onBatteryChange(cb: (status: BatteryStatus) => void): () => void {
    const src = this.link.batterySource;
    if (!src) return () => {};
    return src.onBatteryChange(cb);
  }

  private emitHwEvent(ev: DeviceHardwareEvent) {
    for (const cb of this.hwEventListeners) cb(ev);
  }

  private handleReport5(bytes: Uint8Array) {
    const code = bytes[0];
    if (code === 0x1b) {
      if (this.telemetryCb) {
        // travelMultiplier === 10 uses 1-byte travel at bytes[1]
        const travelUnits = bytes[1] ?? 0;
        const keyIdx = bytes[3] ?? 0;
        this.telemetryCb({ keyIdx, travelUnits });
      }
      return;
    }

    const val = bytes[1] ?? 0;
    const sub = bytes[2] ?? 0;
    if (code === 0x01) {
      const maxProf = Math.max(1, Math.min(4, this.profile.layers || 4));
      const prof = Math.max(0, Math.min(maxProf - 1, Math.floor(val / 4) & 3));
      this.cachedProfile = prof;
      this.emitLog('IN', '0x01', bytes, `Hardware Profile -> P${prof + 1}`);
      this.emitHwEvent({ kind: 'profile', profile: prof });
    } else if (code === 0x03) {
      if (sub === 8) {
        const fnLayer = (val & 1) as 0 | 1;
        this.cachedActiveFnLayer = fnLayer;
        this.emitLog('IN', '0x03', bytes, `Hardware Fn Layer -> Fn ${fnLayer + 1}`);
        this.emitHwEvent({ kind: 'fnLayer', activeFnLayer: fnLayer });
      } else if (sub === 1) {
        this.emitLog('IN', '0x03', bytes, `Hardware Win Lock -> ${val & 1 ? 'ON' : 'OFF'}`);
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
      const colorPreset = translateColorPresetFromWire(val & 0x0f, this.profile.rgbConstants);
      const direction = (val >> 4) & 0x0f;
      this.emitLog('IN', '0x07', bytes, `Hardware RGB Option -> color=${colorPreset} dir=${direction}`);
      this.emitHwEvent({ kind: 'rgbColorPreset', colorPreset, direction });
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

  private async waitForFlashCooldown(): Promise<void> {
    if (this.isSimulator) return;
    const elapsed = Date.now() - this.lastFlashCommitAt;
    if (elapsed < 75) {
      await sleep(75 - elapsed);
    }
  }

  private async transact(
    cmd: number,
    args: number[] = [],
    dataOffset8: number[] = [],
    waitMs = 10,
    note?: string,
    silent = false
  ): Promise<Uint8Array> {
    return this.enqueue(async () => {
      if (!this.link.isOpen) throw new Error('Keyboard not connected');
      await this.waitForFlashCooldown();
      const pkt = buildRongyuanPacket(cmd, args, dataOffset8);
      const cmdHex = `0x${cmd.toString(16).toUpperCase().padStart(2, '0')}`;
      if (!silent) this.emitLog('TX', cmdHex, pkt, note);
      const expectEcho = Yc3121ConfigTransport.ECHO_READ_CMDS.has(cmd) ? cmd : null;

      if (this.link.transactFeatureReport) {
        const res = await this.link.transactFeatureReport(0, pkt, waitMs, expectEcho);
        if (!silent) this.emitLog('RX', cmdHex, res);
        return res;
      }

      let res: Uint8Array = new Uint8Array(64);
      for (let attempt = 1; attempt <= 4; attempt++) {
        await this.link.sendFeatureReport(0, pkt);
        await sleep(attempt === 1 ? waitMs : 28);
        res = await this.link.receiveFeatureReport(0);
        if (expectEcho === null || res[0] === expectEcho) break;
        await sleep(30);
      }
      if (!silent) this.emitLog('RX', cmdHex, res);
      return res;
    });
  }

  private async transactBatch(
    items: Array<{
      cmd: number;
      args?: number[];
      dataOffset8?: number[];
      waitMs?: number;
      note?: string;
    }>,
    silent = false
  ): Promise<Uint8Array[]> {
    if (items.length === 0) return [];
    return this.enqueue(async () => {
      if (!this.link.isOpen) throw new Error('Keyboard not connected');
      await this.waitForFlashCooldown();

      const packets = items.map((it) =>
        buildRongyuanPacket(it.cmd, it.args ?? [], it.dataOffset8 ?? [])
      );
      if (!silent && this.logListeners.size > 0) {
        items.forEach((it, idx) => {
          const cmdHex = `0x${it.cmd.toString(16).toUpperCase().padStart(2, '0')}`;
          this.emitLog('TX', cmdHex, packets[idx], it.note);
        });
      }

      let results: Uint8Array[];
      if (this.link.transactFeatureBatch) {
        const reqs: HidTransactRequest[] = items.map((it, idx) => ({
          data: packets[idx],
          waitMs: it.waitMs ?? 10,
          expectEchoCmd: Yc3121ConfigTransport.ECHO_READ_CMDS.has(it.cmd) ? it.cmd : null,
        }));
        results = await this.link.transactFeatureBatch(0, reqs);
      } else {
        results = [];
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const pkt = packets[i];
          const expectEcho = Yc3121ConfigTransport.ECHO_READ_CMDS.has(it.cmd) ? it.cmd : null;
          let res: Uint8Array = new Uint8Array(64);
          for (let attempt = 1; attempt <= 4; attempt++) {
            await this.link.sendFeatureReport(0, pkt);
            await sleep(attempt === 1 ? (it.waitMs ?? 10) : 28);
            res = await this.link.receiveFeatureReport(0);
            if (expectEcho === null || res[0] === expectEcho) break;
            await sleep(30);
          }
          results.push(res);
        }
      }

      if (!silent && this.logListeners.size > 0) {
        items.forEach((it, idx) => {
          const cmdHex = `0x${it.cmd.toString(16).toUpperCase().padStart(2, '0')}`;
          this.emitLog('RX', cmdHex, results[idx]);
        });
      }
      return results;
    });
  }

  private async sendOnly(
    cmd: number,
    args: number[] = [],
    note?: string,
    dataOffset8: number[] = [],
    afterDelayMs?: number
  ): Promise<void> {
    return this.enqueue(async () => {
      if (!this.link.isOpen) throw new Error('Keyboard not connected');
      await this.waitForFlashCooldown();
      const pkt = buildRongyuanPacket(cmd, args, dataOffset8);
      const cmdHex = `0x${cmd.toString(16).toUpperCase().padStart(2, '0')}`;
      this.emitLog('TX', cmdHex, pkt, note);
      await this.link.sendFeatureReport(0, pkt);
      const now = Date.now();
      this.lastWriteAt = now;
      const isFlash = Yc3121ConfigTransport.isFlashCommitWrite(cmd, args);
      if (isFlash) this.lastFlashCommitAt = now;
      const delay = this.isSimulator ? 0 : (afterDelayMs ?? (isFlash ? 70 : 10));
      if (delay > 0) await sleep(delay);
    });
  }

  private async sendBatch(
    items: Array<{ cmd: number; args?: number[]; dataOffset8?: number[]; note?: string }>,
    interDelayMs = 4,
    finalDelayMs = 70
  ): Promise<void> {
    if (items.length === 0) return;
    return this.enqueue(async () => {
      if (!this.link.isOpen) throw new Error('Keyboard not connected');
      await this.waitForFlashCooldown();
      const packets = items.map((it) =>
        buildRongyuanPacket(it.cmd, it.args ?? [], it.dataOffset8 ?? [])
      );
      if (this.logListeners.size > 0) {
        items.forEach((it, idx) => {
          const cmdHex = `0x${it.cmd.toString(16).toUpperCase().padStart(2, '0')}`;
          this.emitLog('TX', cmdHex, packets[idx], it.note);
        });
      }
      const effInter = this.isSimulator ? 0 : interDelayMs;
      const effFinal = this.isSimulator ? 0 : finalDelayMs;
      if (this.link.sendFeatureBatch) {
        await this.link.sendFeatureBatch(0, packets, effInter, effFinal);
      } else {
        for (let i = 0; i < packets.length; i++) {
          await this.link.sendFeatureReport(0, packets[i]);
          const d = i === packets.length - 1 ? effFinal : effInter;
          if (d > 0) await sleep(d);
        }
      }
      const now = Date.now();
      this.lastWriteAt = now;
      this.lastFlashCommitAt = now;
    });
  }

  private buildDeviceInfo(devId: number, fwLabel: string, fwVersionNum: number): DeviceInfo {
    const brand =
      this.profile.company.charAt(0).toUpperCase() + this.profile.company.slice(1);
    const fullName = this.profile.displayName.toLowerCase().startsWith(brand.toLowerCase())
      ? this.profile.displayName
      : `${brand} ${this.profile.displayName}`;
    return {
      deviceId: devId,
      firmwareVersion: fwLabel,
      protocolType: this.isSimulator ? 'simulator' : 'rongyuan-config',
      productName: fullName,
      travelMultiplier: Yc3121ConfigTransport.TRAVEL_MULTIPLIER,
      layoutMode: 'matrix-fallback',
      boardTier: this.profile.tier,
      company: this.profile.company,
      keyLayout: this.profile.keyLayout,
      vid: this.profile.vid,
      pid: this.profile.pid,
      connectionType: getLinkConnectionType(this.link),
      profileMaxTravelMm: this.profile.travelSetting.maxTravelMm,
      precisionStepMm: this.profile.travelSetting.precisionStepMm ?? 0.1,
      capabilities: {
        allowBootloader: false,
        requiresCalibrationWarning: true,
        classZ: false,
        classO8: false,
        classH: false,
        usbWiredOnly: !this.profile.capabilities.supportsWireless,
        supportsWireless: Boolean(this.profile.capabilities.supportsWireless),
        supportsMechanicalSwitch: this.profile.capabilities.supportsMechanicalSwitch,
        yc500: true,
        yc500ClassL: Boolean(this.profile.capabilities.yc500ClassL),
        supportsSocd: fwVersionNum >= 0x300,
        supportsTopDeadzone: false,
        supportsSwitchTypes: false,
        supportsRtStabilizer: false,
        supportsFalsetouchGuard: false,
        supportsPollingRate: Boolean(
          this.profile.capabilities.yc500ClassL || this.cachedSupportsPollingRate
        ),
        maxProfiles: Math.max(1, Math.min(4, this.profile.layers || 4)),
        fnLayerCount: Math.max(1, Math.min(2, this.profile.fnSysLayers?.win ?? 2)),
        supportsSideLed: false,
        supportsRawAdc: true,
        calibrationAdcThreshold: 260,
        calibrationTopDwellMs: 2000,
        supportsPerKeyRgb: true,
        modTapTickMs: 10,
        ...(this.profile.rgbConstants.commonColor
          ? { rgbCommonColor: this.profile.rgbConstants.commonColor }
          : {}),
      },
    };
  }

  private async readFirmwareVersion(): Promise<{ fwNum: number; fwLabel: string }> {
    const cmds = this.profile.capabilities.yc500ClassL ? [0xf0, 0x80] : [0x80, 0xf0];
    for (const revCmd of cmds) {
      try {
        const res = await this.transact(revCmd, [], [], 12, 'Get YC3121 FW Rev');
        if (res[0] === revCmd) {
          const ver = ((res[1] ?? 0) | ((res[2] ?? 0) << 8)) >>> 0;
          if (ver > 0) return { fwNum: ver, fwLabel: `V${ver.toString(16).toUpperCase()}` };
        }
      } catch {
        // try fallback opcode
      }
    }
    return { fwNum: 0, fwLabel: 'V0' };
  }

  async connect(): Promise<DeviceInfo> {
    if (!this.link.isOpen) {
      await this.link.open((bytes) => this.handleReport5(bytes));
    } else {
      this.link.setReportHandler?.((bytes) => this.handleReport5(bytes));
    }

    const rVer = await this.transact(0x8f, [], [], 12, 'Get Device ID (0x8F)');
    const parsed = parseUsbVersionResponse(rVer);
    if (!parsed.valid || parsed.devId !== this.profile.id) {
      await this.link.close().catch(() => {});
      throw new Error(
        `Device ID mismatch: expected ${this.profile.id} (${this.profile.displayName}), got ${parsed.devId}.`
      );
    }

    const { fwNum, fwLabel } = await this.readFirmwareVersion();
    this.cachedFwVersionNum = fwNum;
    return this.buildDeviceInfo(parsed.devId, fwLabel, fwNum);
  }

  async disconnect(): Promise<void> {
    try {
      if (this.link.isOpen) {
        await this.sendOnly(0x1b, [0], 'Stop travel stream');
      }
    } catch {
      // ignore
    }
    await this.link.close();
  }

  private decodeKbOption(res: Uint8Array): {
    winLock: boolean;
    osMode: 'win' | 'mac';
    wasdArrowSwap: boolean;
    ledPowerOff: boolean;
    activeFnLayer: 0 | 1;
    rawFlags: number;
    byte4: number;
  } {
    const flags = res[2] ?? 0;
    const fnByte = res[3] ?? 0;
    return {
      winLock: (flags & 1) !== 0,
      osMode: (flags & 2) !== 0 || (flags & 4) !== 0 ? 'mac' : 'win',
      wasdArrowSwap: (flags & 8) !== 0,
      ledPowerOff: (flags & 16) !== 0,
      activeFnLayer: (fnByte & 1) as 0 | 1,
      rawFlags: flags,
      byte4: res[4] ?? 0,
    };
  }

  async pollHardwareStateSilent(): Promise<HardwareStateDelta | null> {
    if (!this.link.isOpen) return null;
    if (!this.isSimulator && Date.now() - this.lastWriteAt < 1800) return null;
    try {
      const [rProf, rOpt, rRgb] = await this.transactBatch(
        [
          { cmd: 0x85, waitMs: 16 },
          { cmd: 0x86, args: [this.cachedProfile], waitMs: 16 },
          { cmd: 0x87, waitMs: 16 },
        ],
        true
      );
      if (!this.isSimulator && Date.now() - this.lastWriteAt < 1800) return null;
      if (rProf[0] !== 0x85 || rOpt[0] !== 0x86 || rRgb[0] !== 0x87 || rRgb[1] > 25) {
        return null;
      }

      const profile = Math.floor((rProf[1] ?? 0) / 4) & 3;
      this.cachedProfile = profile;
      const opt = this.decodeKbOption(rOpt);
      this.cachedKbOptionFlags = opt.rawFlags;
      this.cachedActiveFnLayer = opt.activeFnLayer;
      this.cachedKbOptionByte4 = opt.byte4;
      this.link.batterySource?.setPowerSave?.(opt.ledPowerOff);

      return {
        profile,
        osMode: opt.osMode,
        activeFnLayer: opt.activeFnLayer,
        antiJitter: false,
        stabilizerLevel: 0,
        wasdArrowSwap: opt.wasdArrowSwap,
        ledPowerOff: opt.ledPowerOff,
        winLock: opt.winLock,
        rgb: decodeRgbResponse(rRgb, this.profile.rgbConstants),
      };
    } catch {
      return null;
    }
  }

  private decodeKeymapChunks(
    chunks: Uint8Array[],
    defaults?: Record<number, number>
  ): Record<number, number> {
    const map: Record<number, number> = {};
    for (const idx of this.activeKeyIndices) {
      map[idx] = defaults?.[idx] ?? 0;
    }
    for (let c = 0; c < chunks.length && c < 8; c++) {
      const res = chunks[c];
      if (!res || res.length === 0) continue;
      for (let i = 0; i < 16; i++) {
        const keyIdx = c * 16 + i;
        if (keyIdx >= RONGYUAN_MATRIX_SLOTS) break;
        const off = i * 4;
        const code = tupleToAkkoCode(
          res[off] ?? 0,
          res[off + 1] ?? 0,
          res[off + 2] ?? 0,
          res[off + 3] ?? 0
        );
        if (code !== 0 || map[keyIdx] !== undefined) {
          map[keyIdx] = code;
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
      const wireLayer = (profile & 3) * 4;
      const reqs = Array.from({ length: 8 }, (_, page) => ({
        cmd: 0x89,
        args: [wireLayer, page],
        note: `Get YC3121 Base Keymap P${profile + 1} #${page}`,
      }));
      const chunks = await this.transactBatch(reqs);
      return this.decodeKeymapChunks(chunks, this.defaultBaseMap);
    }

    const fnLayerCount = Math.max(1, Math.min(2, this.profile.fnSysLayers?.win ?? 2));
    if (layer === 'fn2' && fnLayerCount < 2) return {};
    const fnLayerIdx = layer === 'fn2' ? 1 : 0;
    const reqs = Array.from({ length: 8 }, (_, page) => ({
      cmd: 0x90,
      args: [fnLayerIdx, page],
      note: `Get YC3121 Fn${fnLayerIdx + 1} #${page}`,
    }));
    const chunks = await this.transactBatch(reqs);
    const defaults =
      fnLayerIdx === 0
        ? osMode === 'mac'
          ? this.defaultFnMacMap
          : this.defaultFnWinMap
        : undefined;
    return this.decodeKeymapChunks(chunks, defaults);
  }

  private async readMultiMagnetismBytes(subOp: number, pages: number, label: string): Promise<Uint8Array> {
    const reqs = Array.from({ length: pages }, (_, page) => ({
      cmd: 0xe5,
      args: [subOp, 1, page],
      note: `Get YC3121 ${label} #${page}`,
    }));
    const chunks = await this.transactBatch(reqs);
    const out = new Uint8Array(pages * 64);
    for (let i = 0; i < pages; i++) {
      out.set(chunks[i].subarray(0, 64), i * 64);
    }
    return out;
  }

  async readFullSnapshot(): Promise<KeyboardSnapshot> {
    const revCmd = this.profile.capabilities.yc500ClassL ? 0xf0 : 0x80;
    const headerReqs: Array<{ cmd: number; args?: number[]; note: string }> = [
      { cmd: 0x8f, note: 'Get Device ID (0x8F)' },
      { cmd: revCmd, note: 'Get YC3121 FW Rev' },
      { cmd: 0x85, note: 'Get YC3121 Profile' },
      { cmd: 0x87, note: 'Get RGB Settings' },
      { cmd: 0x84, args: [0], note: 'Get YC3121 Polling Rate' },
      { cmd: 0x9d, note: 'Get YC3121 Magnetism Mode' },
    ];

    const headerRes = await this.transactBatch(headerReqs);
    const parsedVer = parseUsbVersionResponse(headerRes[0]);
    const revRes = headerRes[1];
    let fwNum = revRes[0] === revCmd ? ((revRes[1] ?? 0) | ((revRes[2] ?? 0) << 8)) >>> 0 : 0;
    if (fwNum === 0) {
      const altCmd = revCmd === 0xf0 ? 0x80 : 0xf0;
      try {
        const altRes = await this.transact(altCmd, [], [], 12, 'Get YC3121 FW Rev (fallback)');
        if (altRes[0] === altCmd) {
          fwNum = ((altRes[1] ?? 0) | ((altRes[2] ?? 0) << 8)) >>> 0;
        }
      } catch {
        // ignore fallback failure
      }
    }
    const fwLabel = fwNum > 0 ? `V${fwNum.toString(16).toUpperCase()}` : 'V0';
    const profile = Math.floor((headerRes[2][1] ?? 0) / 4) & 3;
    this.cachedProfile = profile;
    const rgb = decodeRgbResponse(headerRes[3], this.profile.rgbConstants);

    let pollingRateCode = 3; // 1000 Hz default for base yc3121
    if (headerRes[4]?.[0] === 0x84) {
      this.cachedSupportsPollingRate = true;
      const wireRate = headerRes[4][2] ?? 3;
      // yc3121 uses 5 for 125 Hz; map to canonical Gauss code 6
      pollingRateCode = wireRate === 5 ? 6 : wireRate;
    }
    if (headerRes[5]?.[0] === 0x9d) {
      this.cachedMagnetismMode = headerRes[5][1] ?? null;
    }

    const rOpt = await this.transact(0x86, [profile], [], 12, 'Get YC3121 KB Options');
    const opt = this.decodeKbOption(rOpt);
    this.cachedKbOptionFlags = opt.rawFlags;
    this.cachedActiveFnLayer = opt.activeFnLayer;
    this.cachedKbOptionByte4 = opt.byte4;
    this.cachedFwVersionNum = fwNum;

    const info = this.buildDeviceInfo(
      parsedVer.valid ? parsedVer.devId : this.profile.id,
      fwLabel,
      fwNum
    );
    const settings: DeviceSettings = {
      profile,
      pollingRateCode,
      osMode: opt.osMode,
      activeFnLayer: opt.activeFnLayer,
      antiJitter: false,
      stabilizerLevel: 0,
      wasdArrowSwap: opt.wasdArrowSwap,
      ledPowerOff: opt.ledPowerOff,
      winLock: opt.winLock,
      debounceMisc: 0,
    };

    // 2. Per-key Hall tables (1-byte uint8 per key, 2 pages = 128 bytes each)
    const [modeT, actT, relT, botT] = await Promise.all([
      this.readMultiMagnetismBytes(7, 2, 'Key Modes'),
      this.readMultiMagnetismBytes(0, 2, 'Actuation'),
      this.readMultiMagnetismBytes(1, 2, 'Release'),
      this.readMultiMagnetismBytes(6, 2, 'Bottom Deadzone'),
    ]);

    let hasRt = false;
    const dksKeyIndices: number[] = [];
    const mtKeyIndices: number[] = [];
    const socdKeyIndices: number[] = [];
    for (const idx of this.activeKeyIndices) {
      const b = modeT[idx] ?? 0;
      if ((b & 0x80) !== 0) hasRt = true;
      const m = b & 0x7f;
      if (m === 2) dksKeyIndices.push(idx);
      if (m === 3) mtKeyIndices.push(idx);
      if (m === 7) socdKeyIndices.push(idx);
    }
    const hasDks = dksKeyIndices.length > 0;
    const hasMt = mtKeyIndices.length > 0;
    const hasSocd = socdKeyIndices.length > 0;

    // Bulk tables (a[2]=1) for RT press/release; per-key queries (a[2]=0) for DKS/MT/SOCD
    const [rtPressT, rtRelT] = await Promise.all([
      hasRt ? this.readMultiMagnetismBytes(2, 2, 'RT Press') : Promise.resolve(new Uint8Array(128)),
      hasRt ? this.readMultiMagnetismBytes(3, 2, 'RT Release') : Promise.resolve(new Uint8Array(128)),
    ]);

    const perKeyReqs: Array<{
      kind: 'dksStart' | 'dksActions' | 'mt' | 'socd';
      keyIdx: number;
      req: { cmd: number; args: number[]; note: string };
    }> = [];
    for (const idx of dksKeyIndices) {
      perKeyReqs.push({
        kind: 'dksStart',
        keyIdx: idx,
        req: { cmd: 0xe5, args: [4, 0, idx & 0x7f], note: `Get YC3121 DKS Start k${idx}` },
      });
      perKeyReqs.push({
        kind: 'dksActions',
        keyIdx: idx,
        req: { cmd: 0xe5, args: [8, 0, idx & 0x7f], note: `Get YC3121 DKS Actions k${idx}` },
      });
    }
    for (const idx of mtKeyIndices) {
      perKeyReqs.push({
        kind: 'mt',
        keyIdx: idx,
        req: { cmd: 0xe5, args: [5, 0, idx & 0x7f], note: `Get YC3121 Mod-Tap k${idx}` },
      });
    }
    for (const idx of socdKeyIndices) {
      perKeyReqs.push({
        kind: 'socd',
        keyIdx: idx,
        req: { cmd: 0xe5, args: [9, 0, idx & 0x7f], note: `Get YC3121 SOCD k${idx}` },
      });
    }

    const dksStartMap = new Map<number, number>();
    const dksActionsMap = new Map<number, [number, number, number, number]>();
    const mtMap = new Map<number, number>();
    const socdMap = new Map<number, number>();
    if (perKeyReqs.length > 0) {
      const perKeyRes = await this.transactBatch(perKeyReqs.map((r) => r.req));
      perKeyReqs.forEach((item, i) => {
        const buf = perKeyRes[i];
        if (!buf) return;
        if (item.kind === 'dksStart') {
          dksStartMap.set(item.keyIdx, buf[0] ?? 0);
        } else if (item.kind === 'dksActions') {
          dksActionsMap.set(item.keyIdx, [
            buf[0] ?? 0,
            buf[1] ?? 0,
            buf[2] ?? 0,
            buf[3] ?? 0,
          ]);
        } else if (item.kind === 'mt') {
          mtMap.set(item.keyIdx, buf[0] ?? 20);
        } else if (item.kind === 'socd') {
          socdMap.set(item.keyIdx, buf[0] ?? 0xff);
        }
      });
    }

    const mult = Yc3121ConfigTransport.TRAVEL_MULTIPLIER;
    const maxUnits = Math.round(this.profile.travelSetting.maxTravelMm * mult);
    const defaultActUnits = Math.round(this.profile.travelSetting.defaultActuationMm * mult);
    const defaultRtUnits = Math.round(this.profile.travelSetting.defaultRtMm * mult);

    const keys: Record<number, KeyHallConfig> = {};
    for (const idx of this.activeKeyIndices) {
      const modeByte = modeT[idx] ?? 0;
      const modeVal = (modeByte & 0x7f) as KeyActionMode;
      const validMode: KeyActionMode =
        modeVal === 0 || modeVal === 2 || modeVal === 3 || modeVal === 4 || modeVal === 5 || modeVal === 7
          ? modeVal
          : 0;
      const rawAct = (actT[idx] ?? 19) + 1;
      const rawRel = (relT[idx] ?? 19) + 1;
      const rawRtP = (rtPressT[idx] ?? 2) + 1;
      const rawRtR = (rtRelT[idx] ?? 2) + 1;
      const rawDks = (dksStartMap.get(idx) ?? 1) + 2;
      const rawBot = Math.max(0, 40 - ((botT[idx] ?? 36) + 1));

      keys[idx] = {
        keyIdx: idx,
        actuationUnits: rawAct >= 1 && rawAct <= maxUnits ? rawAct : defaultActUnits,
        releaseUnits: rawRel >= 1 && rawRel <= maxUnits ? rawRel : defaultActUnits,
        rtPressUnits: hasRt && rawRtP >= 1 && rawRtP <= maxUnits ? rawRtP : defaultRtUnits,
        rtReleaseUnits: hasRt && rawRtR >= 1 && rawRtR <= maxUnits ? rawRtR : defaultRtUnits,
        rtEnabled: (modeByte & 0x80) !== 0,
        mode: validMode,
        topDeadzoneUnits: 0,
        bottomDeadzoneUnits: rawBot <= maxUnits ? rawBot : 0,
        socdPartnerIdx: hasSocd ? (socdMap.get(idx) ?? 0xff) : 0xff,
        dksActuationUnits: hasDks && rawDks >= 1 && rawDks <= maxUnits ? rawDks : defaultActUnits,
        dksActions: dksActionsMap.get(idx) ?? [0, 0, 0, 0],
        modTapDelay: hasMt ? (mtMap.get(idx) ?? 20) : 20,
        switchTypeId: 0x18,
      };
    }
    this.cachedKeys = { ...keys };

    // 3. Per-key custom RGB (GET_USERPIC = 0x8C, 6 chunks = 384 bytes)
    const rgbPicChunks = await this.transactBatch(
      Array.from({ length: 6 }, (_, c) => ({
        cmd: 0x8c,
        args: [0, c],
        note: `Get Per-Key RGB #${c}`,
      }))
    );
    const rgbRaw = new Uint8Array(384);
    for (let c = 0; c < 6; c++) {
      rgbRaw.set(rgbPicChunks[c].subarray(0, 64), c * 64);
    }
    const perKeyRgb: Record<number, RgbColor> = {};
    for (const idx of this.activeKeyIndices) {
      const off = idx * 3;
      if (off + 2 < rgbRaw.length) {
        perKeyRgb[idx] = {
          r: rgbRaw[off],
          g: rgbRaw[off + 1],
          b: rgbRaw[off + 2],
        };
      }
    }

    // 4. Keymaps (Base + Fn1 + optional Fn2)
    const fnLayerCount = info.capabilities?.fnLayerCount ?? 2;
    const [baseMap, fn1Map, fn2Map] = await Promise.all([
      this.readKeymapLayer(profile, opt.osMode, 'base'),
      this.readKeymapLayer(profile, opt.osMode, 'fn1'),
      fnLayerCount >= 2 ? this.readKeymapLayer(profile, opt.osMode, 'fn2') : Promise.resolve({}),
    ]);

    // 4b. Conditionally read DKS / Mod-Tap action sub-layers 1..3 via 0x89 (profile * 4 + slot)
    const readActionSubLayer = async (slot: 1 | 2 | 3): Promise<Record<number, number>> => {
      const wireLayer = (profile & 3) * 4 + slot;
      const reqs = Array.from({ length: 8 }, (_, page) => ({
        cmd: 0x89,
        args: [wireLayer, page],
        note: `Get YC3121 Action Slot S${slot} P${profile + 1} #${page}`,
      }));
      const chunks = await this.transactBatch(reqs);
      return this.decodeKeymapChunks(chunks);
    };
    const [slot1Map, slot2Map, slot3Map] = await Promise.all([
      hasDks || hasMt ? readActionSubLayer(1) : Promise.resolve<Record<number, number>>({}),
      hasDks ? readActionSubLayer(2) : Promise.resolve<Record<number, number>>({}),
      hasDks ? readActionSubLayer(3) : Promise.resolve<Record<number, number>>({}),
    ]);

    return {
      info,
      settings,
      rgb,
      perKeyRgb,
      keys,
      keymaps: { base: baseMap, fn1: fn1Map, fn2: fn2Map },
      actionSlots: { 0: baseMap, 1: slot1Map, 2: slot2Map, 3: slot3Map },
      slots: this.slots,
      defaultFnKeymaps: { win: this.defaultFnWinMap, mac: this.defaultFnMacMap },
    };
  }

  async setProfile(profile: number): Promise<void> {
    const maxProf = Math.max(1, Math.min(4, this.profile.layers || 4));
    const p = Math.max(0, Math.min(maxProf - 1, Math.trunc(profile)));
    this.cachedProfile = p;
    // Legacy yc3121 HE boards multiply profile index by 4
    await this.sendOnly(0x05, [p * 4], `Set YC3121 Profile P${p + 1} (wire ${p * 4})`);
  }

  async setPollingRate(code: number): Promise<void> {
    if (!this.profile.capabilities.yc500ClassL && !this.cachedSupportsPollingRate) return;
    // yc3121 uses 5 for 125 Hz (canonical Gauss code 6)
    const wireCode = code === 6 ? 5 : code & 0xff;
    await this.sendOnly(0x04, [0, wireCode], `Set YC3121 Polling Rate wire=${wireCode}`);
  }

  private buildKbOptionArgs(s: {
    profile: number;
    winLock: boolean;
    osMode: 'win' | 'mac';
    wasdArrowSwap: boolean;
    ledPowerOff: boolean;
    activeFnLayer: 0 | 1;
  }): number[] {
    const preservedUpper = this.cachedKbOptionFlags & 0xe0; // preserve sLedOff / kbMode / kbLock
    const flags =
      (s.winLock ? 1 : 0) |
      (s.osMode === 'mac' ? 4 : 0) |
      (s.wasdArrowSwap ? 8 : 0) |
      (s.ledPowerOff ? 16 : 0) |
      preservedUpper;
    this.cachedKbOptionFlags = flags;
    this.cachedActiveFnLayer = (s.activeFnLayer & 1) as 0 | 1;
    return [s.profile & 3, flags, this.cachedActiveFnLayer, this.cachedKbOptionByte4 & 0xff];
  }

  async setKeyboardSettings(s: DeviceSettings): Promise<void> {
    const args = this.buildKbOptionArgs(s);
    await this.sendOnly(0x06, args, 'Set YC3121 KB Options (0x06)');
  }

  async setPowerFlags(ledPowerOff: boolean, winLock: boolean): Promise<void> {
    const cur = this.cachedKbOptionFlags;
    const osMode: 'win' | 'mac' = (cur & 2) !== 0 || (cur & 4) !== 0 ? 'mac' : 'win';
    const wasdArrowSwap = (cur & 8) !== 0;
    const args = this.buildKbOptionArgs({
      profile: this.cachedProfile,
      winLock,
      osMode,
      wasdArrowSwap,
      ledPowerOff,
      activeFnLayer: this.cachedActiveFnLayer,
    });
    await this.sendOnly(0x06, args, `Set YC3121 Power/WinLock (LED off=${ledPowerOff}, WinLock=${winLock})`);
  }

  async setRgb(rgb: RgbSettings): Promise<void> {
    const args = encodeRgbArgs(rgb, this.profile.rgbConstants);
    await this.sendOnly(
      0x07,
      args,
      `Set RGB mode=${rgb.mode} spd=${rgb.speed} br=${rgb.brightness} dir=${rgb.direction ?? 0}`
    );
  }

  async writePerKeyRgb(colors: Record<number, RgbColor>): Promise<void> {
    // Read-modify-write on GET_USERPIC (0x8C)
    const existing = await this.transactBatch(
      Array.from({ length: 6 }, (_, c) => ({
        cmd: 0x8c,
        args: [0, c],
        note: `RMW Read Per-Key RGB #${c}`,
      }))
    );
    const raw = new Uint8Array(384);
    for (let c = 0; c < 6; c++) {
      raw.set(existing[c].subarray(0, 64), c * 64);
    }
    for (const [kStr, c] of Object.entries(colors)) {
      const idx = Number(kStr);
      const off = idx * 3;
      if (idx >= 0 && off + 2 < raw.length) {
        raw[off] = c.r & 0xff;
        raw[off + 1] = c.g & 0xff;
        raw[off + 2] = c.b & 0xff;
      }
    }

    // Legacy per-key RGB write: buf[0]=0x0C, buf[1]=0, buf[2..3]=totalLen LE (384), buf[4]=chunk (0..6)
    const totalLen = 384;
    const batch: Array<{ cmd: number; args: number[]; dataOffset8: number[]; note: string }> = [];
    for (let chunk = 0; chunk < 7; chunk++) {
      const start = chunk * 56;
      const slice = Array.from(raw.subarray(start, Math.min(start + 56, raw.length)));
      while (slice.length < 56) slice.push(0);
      batch.push({
        cmd: 0x0c,
        args: [0, totalLen & 0xff, (totalLen >> 8) & 0xff, chunk],
        dataOffset8: slice,
        note: `Write YC3121 Per-Key RGB #${chunk}`,
      });
    }
    await this.sendBatch(batch, 6, 80);
  }

  private encodeTravelByte(units: number): number {
    return Math.max(0, Math.min(255, Math.round(units) - 1));
  }

  private encodeDksByte(units: number): number {
    return Math.max(0, Math.min(255, Math.round(units) - 2));
  }

  private encodeBottomDeadzoneByte(units: number): number {
    return Math.max(0, Math.min(255, 40 - Math.round(units) - 1));
  }

  private buildHallOpsForKey(
    keyIdx: number,
    base: KeyHallConfig,
    next: KeyHallConfig
  ): Array<{ subOp: number; payload: number[] }> {
    const ops: Array<{ subOp: number; payload: number[] }> = [];
    const supportsSocd = this.cachedFwVersionNum >= 0x300;
    const effectiveMode = !supportsSocd && next.mode === 7 ? base.mode : next.mode;
    if (effectiveMode !== base.mode || next.rtEnabled !== base.rtEnabled) {
      const modeByte = (effectiveMode & 0x7f) | (next.rtEnabled ? 0x80 : 0);
      ops.push({ subOp: 7, payload: [modeByte] });
    }
    if (next.actuationUnits !== base.actuationUnits) {
      ops.push({ subOp: 0, payload: [this.encodeTravelByte(next.actuationUnits)] });
    }
    if (next.releaseUnits !== base.releaseUnits) {
      ops.push({ subOp: 1, payload: [this.encodeTravelByte(next.releaseUnits)] });
    }
    if (next.rtPressUnits !== base.rtPressUnits || (next.rtEnabled && !base.rtEnabled)) {
      ops.push({ subOp: 2, payload: [this.encodeTravelByte(next.rtPressUnits)] });
    }
    if (next.rtReleaseUnits !== base.rtReleaseUnits || (next.rtEnabled && !base.rtEnabled)) {
      ops.push({ subOp: 3, payload: [this.encodeTravelByte(next.rtReleaseUnits)] });
    }
    if (next.dksActuationUnits !== base.dksActuationUnits || (effectiveMode === 2 && base.mode !== 2)) {
      ops.push({ subOp: 4, payload: [this.encodeDksByte(next.dksActuationUnits)] });
    }
    if (next.modTapDelay !== base.modTapDelay || (effectiveMode === 3 && base.mode !== 3)) {
      ops.push({ subOp: 5, payload: [Math.max(0, Math.min(255, Math.round(next.modTapDelay)))] });
    }
    if (next.bottomDeadzoneUnits !== base.bottomDeadzoneUnits) {
      ops.push({ subOp: 6, payload: [this.encodeBottomDeadzoneByte(next.bottomDeadzoneUnits)] });
    }
    const dksChanged =
      next.dksActions[0] !== base.dksActions[0] ||
      next.dksActions[1] !== base.dksActions[1] ||
      next.dksActions[2] !== base.dksActions[2] ||
      next.dksActions[3] !== base.dksActions[3];
    if (dksChanged) {
      ops.push({ subOp: 8, payload: [...next.dksActions] });
    }
    if (supportsSocd && next.socdPartnerIdx !== base.socdPartnerIdx) {
      ops.push({ subOp: 9, payload: [next.socdPartnerIdx & 0xff] });
    }
    void keyIdx;
    return ops;
  }

  async writeKeyHallConfig(
    keyIndices: number[],
    patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>,
    currentKeys: Record<number, KeyHallConfig>
  ): Promise<void> {
    const entries = keyIndices
      .map((keyIdx) => {
        const base = currentKeys[keyIdx];
        if (!base) return null;
        return { keyIdx, base, next: { ...base, ...patch } };
      })
      .filter((e): e is { keyIdx: number; base: KeyHallConfig; next: KeyHallConfig } => e !== null);
    await this.writeKeyHallBatch(entries);
  }

  async writeKeyHallBatch(
    entries: { keyIdx: number; base: KeyHallConfig; next: KeyHallConfig }[]
  ): Promise<void> {
    if (entries.length === 0) return;

    // Ensure board is in Custom magnetism mode (0x1D mode=3) so per-key Hall writes take effect
    if (this.cachedMagnetismMode !== 3) {
      await this.sendOnly(0x1d, [3, 0, 0], 'Set YC3121 Magnetism Mode -> Custom');
      this.cachedMagnetismMode = 3;
    }

    // Track which bulk subOps (0, 1, 2, 3, 6, 7) and per-key subOps (4, 5, 8, 9) changed
    const bulkTouchedKeys = new Map<number, Set<number>>();
    const perKeyOps: Array<{ keyIdx: number; subOp: number; payload: number[] }> = [];

    for (const { keyIdx, base, next } of entries) {
      const ops = this.buildHallOpsForKey(keyIdx, base, next);
      this.cachedKeys[keyIdx] = { ...next };
      for (const op of ops) {
        if (op.subOp === 4 || op.subOp === 5 || op.subOp === 8 || op.subOp === 9) {
          perKeyOps.push({ keyIdx, subOp: op.subOp, payload: op.payload });
        } else {
          let set = bulkTouchedKeys.get(op.subOp);
          if (!set) {
            set = new Set<number>();
            bulkTouchedKeys.set(op.subOp, set);
          }
          set.add(keyIdx);
        }
      }
    }

    const packets: Array<{ cmd: number; args: number[]; dataOffset8: number[]; note: string }> = [];
    const defaultAct = this.encodeTravelByte(
      Math.round(this.profile.travelSetting.defaultActuationMm * Yc3121ConfigTransport.TRAVEL_MULTIPLIER)
    );
    const defaultRt = this.encodeTravelByte(
      Math.round(this.profile.travelSetting.defaultRtMm * Yc3121ConfigTransport.TRAVEL_MULTIPLIER)
    );
    const defaultBot = this.encodeBottomDeadzoneByte(3);

    // Emit 56-byte bulk page packets (o[2]=1, o[3]=page 0..2) for subOps 0, 1, 2, 3, 6, 7
    for (const [subOp, touched] of bulkTouchedKeys.entries()) {
      let minIdx = 125;
      let maxIdx = 0;
      for (const idx of touched) {
        if (idx < minIdx) minIdx = idx;
        if (idx > maxIdx) maxIdx = idx;
      }
      const minPage = Math.min(2, Math.floor(minIdx / 56));
      const maxPage = Math.min(2, Math.floor(maxIdx / 56));
      const fillVal =
        subOp === 0 || subOp === 1
          ? defaultAct
          : subOp === 2 || subOp === 3
            ? defaultRt
            : subOp === 6
              ? defaultBot
              : 0;
      const table = new Array<number>(168).fill(fillVal);
      for (const k of Object.values(this.cachedKeys)) {
        if (k.keyIdx < 0 || k.keyIdx >= 126) continue;
        if (subOp === 0) table[k.keyIdx] = this.encodeTravelByte(k.actuationUnits);
        else if (subOp === 1) table[k.keyIdx] = this.encodeTravelByte(k.releaseUnits);
        else if (subOp === 2) table[k.keyIdx] = this.encodeTravelByte(k.rtPressUnits);
        else if (subOp === 3) table[k.keyIdx] = this.encodeTravelByte(k.rtReleaseUnits);
        else if (subOp === 6) table[k.keyIdx] = this.encodeBottomDeadzoneByte(k.bottomDeadzoneUnits);
        else if (subOp === 7) table[k.keyIdx] = (k.mode & 0x7f) | (k.rtEnabled ? 0x80 : 0);
      }
      for (let page = minPage; page <= maxPage; page++) {
        packets.push({
          cmd: 0x65,
          args: [subOp, 1, page, 0],
          dataOffset8: table.slice(page * 56, page * 56 + 56),
          note: `Set YC3121 Hall bulk sub=${subOp} p${page}`,
        });
      }
    }

    // Emit per-key packets (o[2]=0, o[3]=keyIdx) for subOps 4, 5, 8, 9
    for (const item of perKeyOps) {
      packets.push({
        cmd: 0x65,
        args: [item.subOp, 0, item.keyIdx & 0x7f, 0],
        dataOffset8: item.payload,
        note: `Set YC3121 Hall k${item.keyIdx} sub=${item.subOp}`,
      });
    }

    if (packets.length === 0) return;
    // Set flash-commit flag (o[4]=1) on the final packet in the batch
    packets[packets.length - 1].args[3] = 1;
    await this.sendBatch(packets, 4, 70);
  }

  async writeKeymapEntry(
    profile: number,
    _osMode: 'win' | 'mac',
    layer: KeymapLayerId,
    keyIdx: number,
    code: number
  ): Promise<void> {
    const tuple = akkoCodeToTuple(code);
    if (layer === 'base') {
      const wireLayer = (profile & 3) * 4;
      await this.sendOnly(
        0x13,
        [wireLayer, keyIdx & 0x7f],
        `Set YC3121 Base Key k${keyIdx} = 0x${code.toString(16)}`,
        tuple,
        70
      );
      return;
    }

    const fnLayerCount = Math.max(1, Math.min(2, this.profile.fnSysLayers?.win ?? 2));
    if (layer === 'fn2' && fnLayerCount < 2) return;
    const fnLayerIdx = layer === 'fn2' ? 1 : 0;
    await this.sendOnly(
      0x15,
      [fnLayerIdx, keyIdx & 0x7f],
      `Set YC3121 Fn${fnLayerIdx + 1} Key k${keyIdx} = 0x${code.toString(16)}`,
      tuple,
      70
    );
  }

  async writeActionSlotKey(
    profile: number,
    slot: 0 | 1 | 2 | 3,
    keyIdx: number,
    code: number
  ): Promise<void> {
    const wireLayer = (profile & 3) * 4 + (slot & 3);
    const tuple = akkoCodeToTuple(code);
    await this.sendOnly(
      0x13,
      [wireLayer, keyIdx & 0x7f],
      `Set YC3121 Action Slot ${slot} k${keyIdx} = 0x${code.toString(16)}`,
      tuple,
      70
    );
  }

  async readDksKeyConfig(
    profile: number,
    keyIdx: number
  ): Promise<{
    dksActions: [number, number, number, number];
    slots: Record<1 | 2 | 3, number>;
  }> {
    const dksRes = await this.transact(
      0xe5,
      [8, 0, keyIdx & 0x7f],
      [],
      10,
      `Get YC3121 DKS Actions k${keyIdx}`
    );
    const dksActions: [number, number, number, number] = [
      dksRes[0] ?? 0,
      dksRes[1] ?? 0,
      dksRes[2] ?? 0,
      dksRes[3] ?? 0,
    ];

    const page = Math.floor(keyIdx / 16);
    const off = (keyIdx % 16) * 4;
    const slotReqs = ([1, 2, 3] as const).map((slot) => ({
      cmd: 0x89,
      args: [(profile & 3) * 4 + slot, page],
      note: `Get YC3121 DKS Slot ${slot} k${keyIdx}`,
    }));
    const res = await this.transactBatch(slotReqs);
    const readCode = (buf: Uint8Array) =>
      tupleToAkkoCode(buf[off] ?? 0, buf[off + 1] ?? 0, buf[off + 2] ?? 0, buf[off + 3] ?? 0);

    return {
      dksActions,
      slots: {
        1: readCode(res[0]),
        2: readCode(res[1]),
        3: readCode(res[2]),
      },
    };
  }

  async readMacroSlot(slot: number): Promise<MacroSlot> {
    const reqs = Array.from({ length: 4 }, (_, page) => ({
      cmd: 0x8b,
      args: [slot & 0x0f, page],
      note: `Get YC3121 Macro M${slot + 1} #${page}`,
    }));
    const chunks = await this.transactBatch(reqs);
    const raw = new Uint8Array(256);
    for (let i = 0; i < 4; i++) {
      raw.set(chunks[i].subarray(0, 64), i * 64);
    }
    return decodeMacroSlot(slot, raw);
  }

  async writeMacroSlot(
    slot: number,
    repeatCount: number,
    events: MacroEvent[]
  ): Promise<void> {
    const encoded = encodeMacroSlot(repeatCount, events);
    const padded = new Uint8Array(56 * 5);
    padded.set(encoded.subarray(0, Math.min(encoded.length, padded.length)));
    const batch = Array.from({ length: 5 }, (_, chunk) => ({
      cmd: 0x16,
      args: [slot & 0x0f, chunk, 56, chunk === 4 ? 1 : 0],
      dataOffset8: Array.from(padded.subarray(chunk * 56, (chunk + 1) * 56)),
      note: `Write YC3121 Macro M${slot + 1} #${chunk}`,
    }));
    await this.sendBatch(batch, 6, 80);
  }

  async setLiveTravelStream(
    enabled: boolean,
    onEvent?: (ev: TelemetryEvent) => void
  ): Promise<void> {
    if (enabled && getLinkConnectionType(this.link) !== 'usb') {
      this.telemetryCb = null;
      return;
    }
    this.telemetryCb = enabled && onEvent ? onEvent : null;
    if (enabled && this.link.ensureTelemetry && !this.link.hasTelemetry) {
      await this.link.ensureTelemetry((bytes) => this.handleReport5(bytes));
    }
    await this.sendOnly(0x1b, [enabled ? 1 : 0], `Live travel stream ${enabled ? 'ON' : 'OFF'}`, [], 12);
  }

  async readLiveAdcSnapshot(): Promise<Record<number, number>> {
    const chunks = await this.transactBatch(
      Array.from({ length: 4 }, (_, page) => ({
        cmd: 0x9c,
        args: [page],
        waitMs: 6,
        note: `Get YC3121 Cal Current #${page}`,
      })),
      true
    );
    const out: Record<number, number> = {};
    for (let p = 0; p < 4; p++) {
      const buf = chunks[p];
      for (let i = 0; i < 32; i++) {
        const idx = p * 32 + i;
        out[idx] = (buf[i * 2] ?? 0) | ((buf[i * 2 + 1] ?? 0) << 8);
      }
    }
    return out;
  }

  async readLiveTravelSnapshot(): Promise<Record<number, number>> {
    const [maxChunks, curChunks] = await Promise.all([
      this.transactBatch(
        Array.from({ length: 4 }, (_, page) => ({
          cmd: 0x9e,
          args: [page],
          waitMs: 6,
          note: `Get YC3121 Cal Max #${page}`,
        })),
        true
      ),
      this.transactBatch(
        Array.from({ length: 4 }, (_, page) => ({
          cmd: 0x9c,
          args: [page],
          waitMs: 6,
          note: `Get YC3121 Cal Current #${page}`,
        })),
        true
      ),
    ]);
    const maxUnits = Math.round(
      this.profile.travelSetting.maxTravelMm * Yc3121ConfigTransport.TRAVEL_MULTIPLIER
    );
    const out: Record<number, number> = {};
    for (let p = 0; p < 4; p++) {
      const mBuf = maxChunks[p];
      const cBuf = curChunks[p];
      for (let i = 0; i < 32; i++) {
        const idx = p * 32 + i;
        const maxVal = (mBuf[i * 2] ?? 0) | ((mBuf[i * 2 + 1] ?? 0) << 8);
        const curVal = (cBuf[i * 2] ?? 0) | ((cBuf[i * 2 + 1] ?? 0) << 8);
        const ratio = Math.min(1, Math.max(0, Math.abs(maxVal - curVal) / 400));
        out[idx] = Math.round(ratio * maxUnits);
      }
    }
    return out;
  }

  async setTopCalibration(active: boolean): Promise<void> {
    await this.sendOnly(0x1c, [active ? 1 : 0], `YC3121 Top Calibration ${active ? 'START' : 'COMMIT'}`, [], active ? 20 : 120);
  }

  async setBottomCalibration(active: boolean): Promise<void> {
    await this.sendOnly(0x1e, [active ? 1 : 0], `YC3121 Bottom Calibration ${active ? 'START' : 'COMMIT'}`, [], active ? 20 : 120);
  }

  async factoryReset(): Promise<void> {
    // Legacy yc3121 factory reset uses opcode 0x02
    await this.sendOnly(0x02, [], 'YC3121 Factory Reset (0x02)', [], 2000);
  }

  async rebootToBootloader(): Promise<void> {
    throw new Error('Bootloader entry is disabled on config-only Rongyuan/YC3121 board profiles.');
  }
}
