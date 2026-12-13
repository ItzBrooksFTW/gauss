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
  parseClassZFeatureList,
  parseUsbVersionResponse,
  resolveFallbackTravelMultiplier,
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
 * Shared, config-only KeyboardTransport for Akko / MonsGeek Rongyuan Hall-Effect boards
 * (base class t + class Z + class o8 + class H capability flags).
 *
 * SAFETY INVARIANTS:
 * - Strictly matches firmware dev_id from GET_USB_VERSION (0x8F) against profile.id.
 * - Dynamically resolves travelMultiplier on class Z via GET_FEATURE_LIST (0xE6).
 * - Never implements FEA_CMD_SET_FLASHCHIPERASSE (0xAC) or bootloader entry (0x7F).
 * - Uses single-key writes for keymaps & Hall parameters, and read-modify-write for per-key RGB.
 */
export class RongyuanConfigTransport implements KeyboardTransport {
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
  private resolvedTravelMultiplier = 100;
  private fwVersionNum = 0;

  private static readonly ECHO_READ_CMDS = new Set([
    0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8f, 0x91, 0xa5, 0xe6,
  ]);

  private static isFlashCommitWrite(cmd: number, args: number[]): boolean {
    if (cmd === 0x65) return args[3] === 1;
    if (cmd === 0x0a) return args[4] === 1;
    if (cmd === 0x0b) return args[3] === 1;
    if (cmd === 0x0c) return args[4] === 1;
    if (cmd === 0x10) return args[2] !== 0xff || args[5] === 1;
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
        const travelUnits =
          this.resolvedTravelMultiplier === 10
            ? (bytes[1] ?? 0)
            : (bytes[1] ?? 0) | ((bytes[2] ?? 0) << 8);
        const keyIdx = bytes[3] ?? 0;
        this.telemetryCb({ keyIdx, travelUnits });
      }
      return;
    }

    const val = bytes[1] ?? 0;
    const sub = bytes[2] ?? 0;
    if (code === 0x01) {
      const maxProf = Math.max(1, Math.min(4, this.profile.layers || 4));
      const prof = Math.max(0, Math.min(maxProf - 1, val & 3));
      this.emitLog('IN', '0x01', bytes, `Hardware Profile -> P${prof + 1}`);
      this.emitHwEvent({ kind: 'profile', profile: prof });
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
    if (elapsed < 120) {
      await sleep(120 - elapsed);
    }
  }

  private async sendOnly(
    cmd: number,
    args: number[] = [],
    note?: string,
    dataOffset8: number[] = []
  ): Promise<void> {
    await this.sendBatch([{ cmd, args, note, dataOffset8 }]);
  }

  private async sendBatch(
    items: { cmd: number; args?: number[]; note?: string; dataOffset8?: number[] }[],
    opts?: { interDelayMs?: number; commitDelayMs?: number }
  ): Promise<void> {
    if (items.length === 0) return;
    return this.enqueue(async () => {
      if (!this.link.isOpen) throw new Error('Keyboard not connected');
      await this.waitForFlashCooldown();

      const interDelay = this.isSimulator ? 0 : (opts?.interDelayMs ?? 12);
      const commitDelay = this.isSimulator ? 0 : (opts?.commitDelayMs ?? 120);
      const nonCommitFinalDelay = this.isSimulator ? 0 : (opts?.commitDelayMs ?? 18);

      // Split into sub-batches ending at any flash-commit packet so every flash write gets its full settle delay
      let segStart = 0;
      while (segStart < items.length) {
        let segEnd = segStart;
        while (segEnd < items.length - 1) {
          const it = items[segEnd];
          if (RongyuanConfigTransport.isFlashCommitWrite(it.cmd, it.args ?? [])) break;
          segEnd++;
        }
        const segment = items.slice(segStart, segEnd + 1);
        const lastItem = segment[segment.length - 1];
        const lastIsCommit = RongyuanConfigTransport.isFlashCommitWrite(
          lastItem.cmd,
          lastItem.args ?? []
        );

        const packets = segment.map((it) =>
          buildRongyuanPacket(it.cmd, it.args ?? [], it.dataOffset8 ?? [])
        );
        if (this.logListeners.size > 0) {
          for (let i = 0; i < segment.length; i++) {
            const it = segment[i];
            this.emitLog(
              'TX',
              `0x${it.cmd.toString(16).toUpperCase().padStart(2, '0')}`,
              packets[i],
              it.note
            );
          }
        }

        const finalDelay = lastIsCommit ? commitDelay : nonCommitFinalDelay;

        if (this.link.sendFeatureBatch) {
          await this.link.sendFeatureBatch(0, packets, interDelay, finalDelay);
        } else {
          for (let i = 0; i < packets.length; i++) {
            await this.link.sendFeatureReport(0, packets[i]);
            const delay = i === packets.length - 1 ? finalDelay : interDelay;
            if (delay > 0) await sleep(delay);
          }
        }

        this.lastWriteAt = Date.now();
        if (lastIsCommit) {
          this.lastFlashCommitAt = this.lastWriteAt;
        }
        segStart = segEnd + 1;
      }
    });
  }

  private async transact(
    cmd: number,
    args: number[] = [],
    note?: string,
    waitMs = 18,
    silent = false,
    dataOffset8: number[] = []
  ): Promise<Uint8Array> {
    return this.enqueue(async () => {
      if (!this.link.isOpen) throw new Error('Keyboard not connected');
      const pkt = buildRongyuanPacket(cmd, args, dataOffset8);
      const expectEcho = RongyuanConfigTransport.ECHO_READ_CMDS.has(cmd);
      const effectiveWait = this.isSimulator ? 0 : waitMs;

      if (this.link.transactFeatureReport) {
        if (!silent) {
          this.emitLog('TX', `0x${cmd.toString(16).toUpperCase().padStart(2, '0')}`, pkt, note);
        }
        const out = await this.link.transactFeatureReport(
          0,
          pkt,
          effectiveWait,
          expectEcho ? cmd : null
        );
        if (!silent) {
          this.emitLog('RX', `0x${cmd.toString(16).toUpperCase().padStart(2, '0')}`, out, note);
        }
        return out;
      }

      const maxAttempts = expectEcho ? 4 : 1;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (!silent && attempt === 1) {
          this.emitLog('TX', `0x${cmd.toString(16).toUpperCase().padStart(2, '0')}`, pkt, note);
        }
        await this.link.sendFeatureReport(0, pkt);
        if (effectiveWait > 0) {
          await sleep(attempt === 1 ? effectiveWait : 35);
        }
        const out = await this.link.receiveFeatureReport(0);
        if (!expectEcho || out[0] === cmd) {
          if (!silent) {
            this.emitLog('RX', `0x${cmd.toString(16).toUpperCase().padStart(2, '0')}`, out, note);
          }
          return out;
        }
        if (!this.isSimulator) await sleep(40);
      }

      throw new Error(`Stale HID response for 0x${cmd.toString(16).toUpperCase()}`);
    });
  }

  private async transactBatch(
    items: { cmd: number; args?: number[]; note?: string; waitMs?: number }[],
    silent = false
  ): Promise<Uint8Array[]> {
    if (items.length === 0) return [];
    return this.enqueue(async () => {
      if (!this.link.isOpen) throw new Error('Keyboard not connected');

      if (this.link.transactFeatureBatch) {
        const packets = items.map((it) => buildRongyuanPacket(it.cmd, it.args ?? []));
        if (!silent && this.logListeners.size > 0) {
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            this.emitLog(
              'TX',
              `0x${it.cmd.toString(16).toUpperCase().padStart(2, '0')}`,
              packets[i],
              it.note
            );
          }
        }
        const requests: HidTransactRequest[] = items.map((it, i) => {
          const expectEcho = RongyuanConfigTransport.ECHO_READ_CMDS.has(it.cmd);
          const defaultWait = this.isSimulator ? 0 : expectEcho ? 4 : 7;
          const waitMs =
            it.waitMs !== undefined ? Math.min(it.waitMs, defaultWait) : defaultWait;
          return {
            data: packets[i],
            waitMs,
            expectEchoCmd: expectEcho ? it.cmd : null,
          };
        });
        const responses = await this.link.transactFeatureBatch(0, requests);
        if (!silent && this.logListeners.size > 0) {
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            this.emitLog(
              'RX',
              `0x${it.cmd.toString(16).toUpperCase().padStart(2, '0')}`,
              responses[i],
              it.note
            );
          }
        }
        return responses;
      }

      const results: Uint8Array[] = [];
      for (const it of items) {
        const pkt = buildRongyuanPacket(it.cmd, it.args ?? []);
        const expectEcho = RongyuanConfigTransport.ECHO_READ_CMDS.has(it.cmd);
        const maxAttempts = expectEcho ? 4 : 1;
        const waitMs = this.isSimulator ? 0 : (it.waitMs ?? 18);
        let received: Uint8Array | null = null;

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          if (!silent && attempt === 1) {
            this.emitLog(
              'TX',
              `0x${it.cmd.toString(16).toUpperCase().padStart(2, '0')}`,
              pkt,
              it.note
            );
          }
          await this.link.sendFeatureReport(0, pkt);
          if (waitMs > 0) await sleep(attempt === 1 ? waitMs : 35);
          const out = await this.link.receiveFeatureReport(0);
          if (!expectEcho || out[0] === it.cmd) {
            if (!silent) {
              this.emitLog(
                'RX',
                `0x${it.cmd.toString(16).toUpperCase().padStart(2, '0')}`,
                out,
                it.note
              );
            }
            received = out;
            break;
          }
          if (!this.isSimulator) await sleep(40);
        }
        if (!received) {
          throw new Error(`Stale HID response for 0x${it.cmd.toString(16).toUpperCase()}`);
        }
        results.push(received);
      }
      return results;
    });
  }

  async connect(): Promise<DeviceInfo> {
    if (!this.link.isOpen) {
      await this.link.open((bytes) => this.handleReport5(bytes));
    } else {
      this.link.setReportHandler?.((bytes) => this.handleReport5(bytes));
    }

    const rVer = await this.transact(0x8f, [], 'Get USB Version & Dev ID');
    const parsed = parseUsbVersionResponse(rVer);
    if (!parsed.valid || parsed.devId !== this.profile.id) {
      await this.link.close().catch(() => {});
      throw new Error(
        `Strict dev_id mismatch: expected ${this.profile.id} (${this.profile.displayName}), got ${parsed.devId}`
      );
    }
    this.fwVersionNum = parsed.fwVersionNum;

    // Resolve travel multiplier dynamically (never hardcode 1000!)
    if (this.profile.capabilities.classZ) {
      try {
        const rFeat = await this.transact(0xe6, [], 'Get Class Z Feature List (Precision)');
        const mult = parseClassZFeatureList(rFeat);
        if (mult !== null) {
          this.resolvedTravelMultiplier = mult;
        } else {
          this.resolvedTravelMultiplier = resolveFallbackTravelMultiplier(this.fwVersionNum, true);
          this.emitLog(
            'RX',
            '0xE6',
            rFeat,
            `Feature list precision unrecognized; falling back to ${this.resolvedTravelMultiplier} units/mm`
          );
        }
      } catch {
        this.resolvedTravelMultiplier = resolveFallbackTravelMultiplier(this.fwVersionNum, true);
      }
    } else {
      this.resolvedTravelMultiplier = resolveFallbackTravelMultiplier(this.fwVersionNum, false);
    }

    return this.buildDeviceInfo(parsed.fwVersionLabel);
  }

  private buildDeviceInfo(firmwareVersion: string): DeviceInfo {
    const brand =
      this.profile.company.charAt(0).toUpperCase() + this.profile.company.slice(1);
    const fullName = this.profile.displayName
      .toLowerCase()
      .startsWith(this.profile.company.toLowerCase())
      ? this.profile.displayName
      : `${brand} ${this.profile.displayName}`;

    return {
      deviceId: this.profile.id,
      firmwareVersion,
      protocolType: this.isSimulator ? 'simulator' : 'rongyuan-config',
      productName: fullName,
      travelMultiplier: this.resolvedTravelMultiplier,
      layoutMode: 'matrix-fallback',
      boardTier: this.profile.tier,
      company: this.profile.company,
      keyLayout: this.profile.keyLayout,
      vid: this.profile.vid,
      pid: this.profile.pid,
      connectionType: getLinkConnectionType(this.link),
      profileMaxTravelMm: this.profile.travelSetting.maxTravelMm,
      precisionStepMm: this.profile.travelSetting.precisionStepMm,
      capabilities: {
        allowBootloader: false,
        requiresCalibrationWarning: true,
        classZ: this.profile.capabilities.classZ,
        classO8: this.profile.capabilities.classO8,
        classH: this.profile.capabilities.classH,
        usbWiredOnly: !this.profile.capabilities.supportsWireless,
        supportsWireless: Boolean(this.profile.capabilities.supportsWireless),
        supportsMechanicalSwitch: this.profile.capabilities.supportsMechanicalSwitch,
        supportsSnapKey: true,
        supportsTopDeadzone:
          this.profile.capabilities.classZ || this.fwVersionNum >= 1024,
        supportsSwitchTypes: this.profile.capabilities.supportsSwitchTypes !== false,
        supportsRtStabilizer: true,
        supportsFalsetouchGuard: true,
        supportsPollingRate: true,
        maxProfiles: Math.max(1, Math.min(4, this.profile.layers || 4)),
        fnLayerCount: Math.max(1, Math.min(2, this.profile.fnSysLayers?.win ?? 2)),
        supportsSideLed: Boolean(this.profile.capabilities.supportsSideLed),
        supportsRawAdc: false,
        calibrationTopDwellMs: 2000,
        supportsPerKeyRgb: true,
        modTapTickMs: 10,
        ...(this.profile.rgbConstants.commonColor
          ? { rgbCommonColor: this.profile.rgbConstants.commonColor }
          : {}),
        ...(this.profile.capabilities.screen ? { screen: this.profile.capabilities.screen } : {}),
      },
    };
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

  async pollHardwareStateSilent(): Promise<HardwareStateDelta | null> {
    if (!this.link.isOpen) return null;
    if (!this.isSimulator && Date.now() - this.lastWriteAt < 1800) return null;
    try {
      const [rProf, rPwr, rSys, rRgb] = await this.transactBatch(
        [
          { cmd: 0x84, waitMs: 16 },
          { cmd: 0x85, waitMs: 16 },
          { cmd: 0x89, waitMs: 16 },
          { cmd: 0x87, waitMs: 16 },
        ],
        true
      );
      if (!this.isSimulator && Date.now() - this.lastWriteAt < 1800) return null;
      if (
        rProf[0] !== 0x84 ||
        rPwr[0] !== 0x85 ||
        rSys[0] !== 0x89 ||
        rRgb[0] !== 0x87 ||
        rProf[1] > 3 ||
        rSys[1] > 3 ||
        rSys[2] > 1 ||
        rRgb[1] > 25
      ) {
        return null;
      }

      const ledPowerOff = this.profile.capabilities.classO8
        ? (rPwr[3] ?? 0) === 1
        : (rPwr[1] ?? 0) !== 0;
      const powerSave = this.profile.capabilities.classO8
        ? (rPwr[3] ?? 0) === 1
        : (rPwr[1] ?? 0) === 1;
      const winLock = (rPwr[2] ?? 0) !== 0;
      this.link.batterySource?.setPowerSave?.(powerSave);

      return {
        profile: rProf[1] & 3,
        osMode: rSys[1] === 1 ? 'mac' : 'win',
        activeFnLayer: (rSys[2] & 1) as 0 | 1,
        antiJitter: (rSys[3] ?? 0) !== 0,
        stabilizerLevel: rSys[4] ?? 0,
        wasdArrowSwap: (rSys[5] ?? 0) !== 0,
        ledPowerOff,
        winLock,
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
      const reqs = Array.from({ length: 8 }, (_, chunk) => ({
        cmd: 0x8a,
        args: [profile & 3, 0xff, chunk, 0],
        note: `Get Base Keymap P${profile + 1} #${chunk}`,
      }));
      const chunks = await this.transactBatch(reqs);
      return this.decodeKeymapChunks(chunks, this.defaultBaseMap);
    }

    const osIdx = osMode === 'mac' ? 1 : 0;
    const fnLayerIdx = layer === 'fn2' ? 1 : 0;
    const reqs = Array.from({ length: 8 }, (_, chunk) => ({
      cmd: 0x90,
      args: [osIdx, fnLayerIdx, 0xff, chunk],
      note: `Get ${osMode.toUpperCase()} Fn${fnLayerIdx + 1} #${chunk}`,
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

  async readFullSnapshot(): Promise<KeyboardSnapshot> {
    // 1. Core metadata & settings
    const [rVer, rProf, rRate, rPwr, rSys, rRgb] = await this.transactBatch([
      { cmd: 0x8f, note: 'Get Device Info' },
      { cmd: 0x84, note: 'Get Profile' },
      { cmd: 0x83, note: 'Get Polling Rate' },
      { cmd: 0x85, note: 'Get Power / LED Flags' },
      { cmd: 0x89, note: 'Get System / Guard Settings' },
      { cmd: 0x87, note: 'Get RGB Settings' },
    ]);

    const parsedVer = parseUsbVersionResponse(rVer);
    if (parsedVer.valid && parsedVer.fwVersionNum > 0) {
      this.fwVersionNum = parsedVer.fwVersionNum;
    }
    const info = this.buildDeviceInfo(parsedVer.fwVersionLabel);

    const profile = (rProf[1] ?? 0) & 3;
    const osMode: 'win' | 'mac' = rSys[1] === 1 ? 'mac' : 'win';
    const ledPowerOff = this.profile.capabilities.classO8
      ? (rPwr[3] ?? 0) === 1
      : (rPwr[1] ?? 0) !== 0;

    const settings: DeviceSettings = {
      profile,
      pollingRateCode: rRate[2] ?? 0,
      osMode,
      activeFnLayer: ((rSys[2] ?? 0) & 1) as 0 | 1,
      antiJitter: (rSys[3] ?? 0) !== 0,
      stabilizerLevel: rSys[4] ?? 0,
      wasdArrowSwap: (rSys[5] ?? 0) !== 0,
      ledPowerOff,
      winLock: (rPwr[2] ?? 0) !== 0,
      debounceMisc: rSys[6] ?? 0,
    };

    const rgb = decodeRgbResponse(rRgb, this.profile.rgbConstants);

    // 2. Hall-effect tables (0xE5, verified from 8b4d8711.js enum et):
    // u16 LE (4 pages): 0x00 Actuation, 0x01 Release, 0x02 RT Press, 0x03 RT Release, 0x04 DKS Shallow, 0x06 Bottom DZ
    // u8 (2 pages): 0x05 MT Delay, 0x07 Mode+RT, 0x09 SOCD Partner, 0xFC Switch Type
    // 0xFB Top DZ: class Z = uint16 LE (4 pages, tolerating empty/failed pages 2..3), base t = uint8 (2 pages)
    const u16Subs = [0x00, 0x01, 0x02, 0x03, 0x04, 0x06];
    const u8Subs = [0x05, 0x07, 0x09, 0xfc];

    const hallReqs: { cmd: number; args: number[]; note: string }[] = [];
    for (const sub of u16Subs) {
      for (let p = 0; p < 4; p++) {
        hallReqs.push({ cmd: 0xe5, args: [sub, 1, p], note: `Hall 0x${sub.toString(16)} p${p}` });
      }
    }
    for (const sub of u8Subs) {
      for (let p = 0; p < 2; p++) {
        hallReqs.push({ cmd: 0xe5, args: [sub, 1, p], note: `Hall 0x${sub.toString(16)} p${p}` });
      }
    }

    const hallRes = await this.transactBatch(hallReqs);
    const u16Tables = new Map<number, Uint16Array>();
    let cursor = 0;
    for (const sub of u16Subs) {
      const arr = new Uint16Array(RONGYUAN_MATRIX_SLOTS);
      for (let p = 0; p < 4; p++) {
        const page = hallRes[cursor++];
        for (let i = 0; i < 32; i++) {
          const idx = p * 32 + i;
          arr[idx] = (page[i * 2] ?? 0) | ((page[i * 2 + 1] ?? 0) << 8);
        }
      }
      u16Tables.set(sub, arr);
    }

    const u8Tables = new Map<number, Uint8Array>();
    for (const sub of u8Subs) {
      const arr = new Uint8Array(RONGYUAN_MATRIX_SLOTS);
      for (let p = 0; p < 2; p++) {
        const page = hallRes[cursor++];
        for (let i = 0; i < 64; i++) {
          arr[p * 64 + i] = page[i] ?? 0;
        }
      }
      u8Tables.set(sub, arr);
    }

    // Read subOp = 0xFB (251) topDeadZoneTravel separately so 2-page vs 4-page firmware differences never abort snapshot
    const topDzArr = new Uint16Array(RONGYUAN_MATRIX_SLOTS);
    if (this.profile.capabilities.classZ) {
      // Verified from 4127feb6.js: class Z writes uint16 LE; read pages 0..3 safely
      for (let p = 0; p < 4; p++) {
        try {
          const page = await this.transact(0xe5, [0xfb, 1, p], `Hall TopDZ(Z) p${p}`);
          for (let i = 0; i < 32; i++) {
            topDzArr[p * 32 + i] = (page[i * 2] ?? 0) | ((page[i * 2 + 1] ?? 0) << 8);
          }
        } catch {
          // Older class Z firmware may stop after 2 pages; leave remaining slots at 0
          break;
        }
      }
    } else {
      // Base class t: uint8 across 2 pages
      for (let p = 0; p < 2; p++) {
        try {
          const page = await this.transact(0xe5, [0xfb, 1, p], `Hall TopDZ p${p}`);
          for (let i = 0; i < 64; i++) {
            topDzArr[p * 64 + i] = page[i] ?? 0;
          }
        } catch {
          break;
        }
      }
    }

    const actT = u16Tables.get(0x00)!;
    const relT = u16Tables.get(0x01)!;
    const rtPT = u16Tables.get(0x02)!;
    const rtRT = u16Tables.get(0x03)!;
    const dksT = u16Tables.get(0x04)!;
    const botT = u16Tables.get(0x06)!;
    const mtT = u8Tables.get(0x05)!;
    const modeT = u8Tables.get(0x07)!;
    const socdT = u8Tables.get(0x09)!;
    const swT = u8Tables.get(0xfc)!;

    // Bulk-read DKS trigger modes (subOp = 0x0A, 8 pages = 4 planes x 128 bytes) only if any key uses DKS mode
    let dksBulk: Uint8Array | null = null;
    if (this.activeKeyIndices.some((idx) => ((modeT[idx] ?? 0) & 0x07) === 2)) {
      try {
        const dksReqs = Array.from({ length: 8 }, (_, p) => ({
          cmd: 0xe5,
          args: [0x0a, 1, p],
          note: `Hall DKS Bulk p${p}`,
        }));
        const dksPages = await this.transactBatch(dksReqs);
        dksBulk = new Uint8Array(512);
        for (let p = 0; p < 8; p++) {
          dksBulk.set(dksPages[p].subarray(0, 64), p * 64);
        }
      } catch {
        dksBulk = null;
      }
    }

    const defaultActUnits = Math.round(
      this.profile.travelSetting.defaultActuationMm * this.resolvedTravelMultiplier
    );
    const defaultRtUnits = Math.round(
      this.profile.travelSetting.defaultRtMm * this.resolvedTravelMultiplier
    );
    const maxUnits = Math.round(
      (this.profile.travelSetting.maxTravelMm + 0.5) * this.resolvedTravelMultiplier
    );

    const keys: Record<number, KeyHallConfig> = {};
    for (const idx of this.activeKeyIndices) {
      const modeByte = modeT[idx] ?? 0;
      const rawMode = (modeByte & 0x07) as KeyActionMode;
      const validMode: KeyActionMode =
        rawMode === 2 || rawMode === 3 || rawMode === 4 || rawMode === 5 || rawMode === 7
          ? rawMode
          : 0;
      const rawAct = actT[idx];
      const rawRel = relT[idx];
      const rawRtP = rtPT[idx];
      const rawRtR = rtRT[idx];
      keys[idx] = {
        keyIdx: idx,
        actuationUnits: rawAct > 0 && rawAct <= maxUnits ? rawAct : defaultActUnits,
        releaseUnits: rawRel > 0 && rawRel <= maxUnits ? rawRel : defaultActUnits,
        rtPressUnits: rawRtP > 0 && rawRtP <= maxUnits ? rawRtP : defaultRtUnits,
        rtReleaseUnits: rawRtR > 0 && rawRtR <= maxUnits ? rawRtR : defaultRtUnits,
        rtEnabled: (modeByte & 0x80) !== 0,
        mode: validMode,
        topDeadzoneUnits: topDzArr[idx] <= maxUnits ? topDzArr[idx] : 0,
        bottomDeadzoneUnits: botT[idx] <= maxUnits ? botT[idx] : 0,
        socdPartnerIdx: socdT[idx] ?? 0xff,
        dksActuationUnits: dksT[idx] > 0 && dksT[idx] <= maxUnits ? dksT[idx] : defaultActUnits,
        dksActions: dksBulk
          ? [
              dksBulk[idx] ?? 0,
              dksBulk[128 + idx] ?? 0,
              dksBulk[256 + idx] ?? 0,
              dksBulk[384 + idx] ?? 0,
            ]
          : [0, 0, 0, 0],
        modTapDelay: mtT[idx] ?? 20,
        switchTypeId: swT[idx] || 0x18,
      };
    }

    // 3. Per-key custom RGB (GET_USERPIC = 0x8C, bulk flag 0xFF at args[1], 6 chunks = 384 bytes)
    const rgbPicReqs = Array.from({ length: 6 }, (_, c) => ({
      cmd: 0x8c,
      args: [0, 0xff, c],
      note: `Get Per-Key RGB #${c}`,
    }));
    const rgbPicChunks = await this.transactBatch(rgbPicReqs);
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
      this.readKeymapLayer(profile, osMode, 'base'),
      this.readKeymapLayer(profile, osMode, 'fn1'),
      fnLayerCount >= 2 ? this.readKeymapLayer(profile, osMode, 'fn2') : Promise.resolve({}),
    ]);

    // 4b. Conditionally read DKS / Mod-Tap action sub-layers 1..3 via 0x8A
    const hasDksOrMt = Object.values(keys).some((k) => k.mode === 2 || k.mode === 3);
    const hasDks = Object.values(keys).some((k) => k.mode === 2);
    const readActionSubLayer = async (subLayer: 1 | 2 | 3): Promise<Record<number, number>> => {
      const reqs = Array.from({ length: 8 }, (_, chunk) => ({
        cmd: 0x8a,
        args: [profile & 3, 0xff, chunk, subLayer],
        note: `Get Action Slot S${subLayer} P${profile + 1} #${chunk}`,
      }));
      const chunks = await this.transactBatch(reqs);
      return this.decodeKeymapChunks(chunks);
    };
    const [slot1Map, slot2Map, slot3Map] = await Promise.all([
      hasDksOrMt ? readActionSubLayer(1) : Promise.resolve<Record<number, number>>({}),
      hasDks ? readActionSubLayer(2) : Promise.resolve<Record<number, number>>({}),
      hasDks ? readActionSubLayer(3) : Promise.resolve<Record<number, number>>({}),
    ]);

    // Optional side LED strip settings (GET_SLEDPARAM = 0x88)
    let sideRgb: RgbSettings | undefined;
    if (this.profile.capabilities.supportsSideLed) {
      try {
        const rSide = await this.transact(0x88, [], 'Get Side LED Settings', 12);
        if (rSide[0] === 0x88) {
          sideRgb = decodeRgbResponse(rSide, this.profile.rgbConstants);
        }
      } catch {
        // ignore if unsupported
      }
    }

    return {
      info,
      settings,
      rgb,
      ...(sideRgb ? { sideRgb } : {}),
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
    await this.sendOnly(0x04, [p], `Set Profile ${p}`);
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

  async setPowerFlags(ledPowerOff: boolean, winLock: boolean): Promise<void> {
    const winLockByte = winLock ? 1 : 0;
    if (this.profile.capabilities.classO8) {
      // Verified from 4127feb6.js class o8: buf[2] = winLock, buf[3] = ledPowerOff
      await this.sendOnly(
        0x05,
        [0, winLockByte, ledPowerOff ? 1 : 0],
        `Set Power Flags (o8) (LED off=${ledPowerOff ? 'ON' : 'OFF'}, WinLock=${winLock ? 'ON' : 'OFF'})`
      );
      return;
    }
    await this.sendOnly(
      0x05,
      [ledPowerOff ? 1 : 0, winLockByte],
      `Set Power Flags (LED off=${ledPowerOff ? 'ON' : 'OFF'}, WinLock=${winLock ? 'ON' : 'OFF'})`
    );
  }

  async setRgb(rgb: RgbSettings): Promise<void> {
    const args = encodeRgbArgs(rgb, this.profile.rgbConstants);
    await this.sendOnly(
      0x07,
      args,
      `Set RGB mode=${rgb.mode} spd=${rgb.speed} br=${rgb.brightness} dir=${rgb.direction ?? 0}`
    );
  }

  async setSideRgb(rgb: RgbSettings): Promise<void> {
    if (!this.profile.capabilities.supportsSideLed) return;
    const args = encodeRgbArgs(rgb, this.profile.rgbConstants);
    await this.sendOnly(
      0x08,
      args,
      `Set Side LED mode=${rgb.mode} spd=${rgb.speed} br=${rgb.brightness} dir=${rgb.direction ?? 0}`
    );
  }

  async syncScreenClock(): Promise<void> {
    if (!this.profile.capabilities.screen) return;
    const now = new Date();
    const y = now.getFullYear();
    const data = [
      (y >> 8) & 0xff,
      y & 0xff,
      now.getMonth() + 1,
      now.getDate(),
      now.getHours(),
      now.getMinutes(),
      now.getSeconds(),
    ];
    await this.sendOnly(0x28, [], 'Sync Screen Clock (0x28)', data);
  }

  async setScreenLanguage(isChinese: boolean): Promise<void> {
    const screen = this.profile.capabilities.screen;
    if (!screen) return;
    if (screen.canMultiLanguageSwitch && !screen.canSwitchLanguage) {
      await this.setScreenLanguageIndex(isChinese ? 1 : 0);
      return;
    }
    if (!screen.canSwitchLanguage) return;
    await this.sendOnly(
      0x27,
      [isChinese ? 1 : 0],
      `Set Screen Language (${isChinese ? 'ZH' : 'EN'})`
    );
  }

  async setScreenLanguageIndex(langIndex: number): Promise<void> {
    const screen = this.profile.capabilities.screen;
    if (!screen?.canMultiLanguageSwitch) return;
    const idx = Math.max(0, Math.min(255, Math.trunc(langIndex)));
    await this.sendOnly(
      0x2f,
      [idx],
      `Set Screen Language Index (0x2F -> ${idx})`
    );
  }

  async uploadScreenRgb565(
    width: number,
    height: number,
    rgb565BeColMajor: Uint8Array,
    layerIndex = 0,
    onProgress?: (pct: number) => void
  ): Promise<void> {
    const spec = this.profile.capabilities.screen;
    if (!spec) throw new Error('This keyboard does not have a supported onboard screen.');
    if (spec.mode !== '16') {
      throw new Error(`Unsupported screen color mode '${spec.mode}' (only 16-bit RGB565 is supported).`);
    }
    if (layerIndex < 0 || layerIndex >= Math.max(1, spec.layers)) {
      throw new Error(`Invalid screen layer index ${layerIndex} (board supports ${spec.layers} layer(s)).`);
    }
    if (width !== spec.width || height !== spec.height) {
      throw new Error(`Expected ${spec.width}×${spec.height} image, got ${width}×${height}.`);
    }
    const expectedLen = width * height * 2;
    if (rgb565BeColMajor.length !== expectedLen) {
      throw new Error(`Invalid RGB565 payload length (${rgb565BeColMajor.length} vs ${expectedLen}).`);
    }

    // Pause live travel stream during TFT transfer so no input traffic competes
    const hadTelemetry = this.telemetryCb !== null;
    if (hadTelemetry) {
      await this.sendOnly(0x1b, [0], 'Pause travel stream for screen upload');
    }

    try {
      // 1. Handshake: GETTFTLCDDATA (0xA5 / 165) with bounding box + total length
      const len = rgb565BeColMajor.length;
      const args = [
        0, // currentFrame
        1, // frameNum (single still frame)
        0, // frameDelay
        len & 0xff,
        (len >> 8) & 0xff,
        0,
      ];
      const dataOffset8 = [
        0, // left lo
        0, // top lo
        width & 0xff, // right lo
        height & 0xff, // bottom lo
        0, // left hi
        0, // top hi
        (width >> 8) & 0xff, // right hi
        (height >> 8) & 0xff, // bottom hi
        (len >> 16) & 0xff,
        (len >> 24) & 0xff,
        layerIndex & 0xff,
      ];

      let ready = false;
      for (let attempt = 0; attempt < 10; attempt++) {
        const res = await this.transact(
          0xa5,
          args,
          `Screen Handshake 0xA5 (#${attempt + 1})`,
          this.isSimulator ? 0 : 80,
          false,
          dataOffset8
        );
        if (res[1] === 1) {
          ready = true;
          break;
        }
        if (!this.isSimulator) await sleep(100);
      }
      if (!ready) {
        throw new Error('Keyboard screen did not acknowledge 0xA5 handshake.');
      }

      // 2. Stream 56-byte chunks via SETTFTLCDDATA (0x25 / 37) in 32-packet batches
      const totalChunks = Math.ceil(len / 56);
      const BATCH_SIZE = 32;
      for (let startChunk = 0; startChunk < totalChunks; startChunk += BATCH_SIZE) {
        const endChunk = Math.min(totalChunks, startChunk + BATCH_SIZE);
        const batch: Array<{ cmd: number; args: number[]; dataOffset8: number[]; note?: string }> = [];
        for (let r = startChunk; r < endChunk; r++) {
          const offset = r * 56;
          const slice = rgb565BeColMajor.subarray(offset, Math.min(offset + 56, len));
          const payload = new Array<number>(56).fill(0);
          for (let j = 0; j < slice.length; j++) payload[j] = slice[j];
          batch.push({
            cmd: 0x25,
            args: [0, 1, 0, r & 0xff, (r >> 8) & 0xff, slice.length],
            dataOffset8: payload,
            note: r === 0 || r === totalChunks - 1 ? `Screen TFT Chunk ${r + 1}/${totalChunks}` : undefined,
          });
        }
        await this.sendBatch(batch, {
          interDelayMs: 2,
          commitDelayMs: endChunk === totalChunks ? 80 : 4,
        });
        onProgress?.(Math.min(100, Math.round((endChunk / totalChunks) * 100)));
      }
    } finally {
      if (hadTelemetry) {
        await this.sendOnly(0x1b, [1], 'Resume travel stream after screen upload').catch(() => {});
      }
    }
  }

  async writePerKeyRgb(colors: Record<number, RgbColor>, slot = 0): Promise<void> {
    // Read-modify-write on GET_USERPIC (0x8C, bulk flag 0xFF at args[1]) so unmapped LEDs are preserved
    const readReqs = Array.from({ length: 6 }, (_, c) => ({
      cmd: 0x8c,
      args: [slot & 3, 0xff, c],
      note: `RMW Read Per-Key RGB #${c}`,
    }));
    const existing = await this.transactBatch(readReqs);
    const raw = new Uint8Array(384);
    for (let c = 0; c < 6; c++) {
      raw.set(existing[c].subarray(0, 64), c * 64);
    }

    for (const [kStr, c] of Object.entries(colors)) {
      const idx = Number(kStr);
      if (!Number.isInteger(idx) || idx < 0 || idx >= 126 || !c) continue;
      const off = idx * 3;
      raw[off] = c.r & 0xff;
      raw[off + 1] = c.g & 0xff;
      raw[off + 2] = c.b & 0xff;
    }

    // Verified from _setLightPic in 8b4d8711.js: 7 chunks (0..5 = 56B, chunk 6 = 42B -> 378B = 126 * 3, commit=1)
    const items = Array.from({ length: 7 }, (_, chunk) => {
      const start = chunk * 56;
      const len = chunk === 6 ? 42 : 56;
      const commit = chunk === 6 ? 1 : 0;
      return {
        cmd: 0x0c,
        args: [slot & 3, 0xff, chunk, len, commit],
        note: `Write Per-Key RGB #${chunk}${commit ? ' (commit)' : ''}`,
        dataOffset8: Array.from(raw.slice(start, start + len)),
      };
    });
    await this.sendBatch(items);
  }

  async writeKeyHallConfig(
    keyIndices: number[],
    patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>,
    currentKeys: Record<number, KeyHallConfig>
  ): Promise<void> {
    if (keyIndices.length === 0) return;
    const entries: { keyIdx: number; base: KeyHallConfig; next: KeyHallConfig }[] = [];
    for (const keyIdx of keyIndices) {
      const base = currentKeys[keyIdx];
      if (!base) continue;
      entries.push({ keyIdx, base, next: { ...base, ...patch } });
    }
    await this.writeKeyHallBatch(entries);
  }

  private async writeAndVerifyHallOps(
    ops: {
      sub: number;
      keyIdx: number;
      bytes: number[];
      prevBytes: number[];
      kind: 'u16' | 'u8' | 'dks4';
      label: string;
    }[]
  ): Promise<void> {
    if (ops.length === 0) return;

    const MAX_ATTEMPTS = 3;
    const POLL_GAPS_MS = this.isSimulator ? [0] : [0, 80, 120, 160, 220, 300];
    let pending = ops;
    let prevAttemptSignature: Map<string, string> | null = null;

    // Build deduplicated 0xE5 readback requests covering every op in this batch
    const reqMap = new Map<string, { cmd: number; args: number[]; note: string }>();
    for (const op of ops) {
      if (op.kind === 'dks4') {
        const k = `dks:${op.keyIdx}`;
        if (!reqMap.has(k)) {
          reqMap.set(k, {
            cmd: 0xe5,
            args: [0x08, 0, op.keyIdx & 0xff],
            note: `Verify DKS k${op.keyIdx}`,
          });
        }
      } else {
        const perPage = op.kind === 'u16' ? 32 : 64;
        const page = Math.floor(op.keyIdx / perPage);
        const k = `${op.sub}:${page}`;
        if (!reqMap.has(k)) {
          reqMap.set(k, {
            cmd: 0xe5,
            args: [op.sub, 1, page],
            note: `Verify 0x${op.sub.toString(16)} p${page}`,
          });
        }
      }
    }
    const reqKeys = [...reqMap.keys()];
    const verifyReqs = [
      { cmd: 0x8f, note: 'Wait MCU ready' },
      ...reqKeys.map((k) => reqMap.get(k)!),
    ];

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const writeItems = pending.map((op, idx) => {
        const isLast = idx === pending.length - 1;
        return {
          cmd: 0x65,
          args: [op.sub, 0, op.keyIdx & 0xff, isLast ? 1 : 0],
          note: `${op.label}${isLast ? ' (commit)' : ''}`,
          dataOffset8: op.bytes,
        };
      });
      await this.sendBatch(writeItems, {
        interDelayMs: attempt === 1 ? 12 : 12 + (attempt - 1) * 6,
        commitDelayMs: attempt === 1 ? 120 : 150,
      });

      let lastResponses: Uint8Array[] = [];
      let lastMismatched: { op: (typeof ops)[number]; actual: number[] }[] = [];
      let lastSignature = new Map<string, string>();

      for (let poll = 0; poll < POLL_GAPS_MS.length; poll++) {
        if (POLL_GAPS_MS[poll] > 0) {
          await sleep(POLL_GAPS_MS[poll]);
        }

        const responses = await this.transactBatch(verifyReqs, true);
        lastResponses = responses;
        const r8f = responses[0];

        // Guard against a stale 0x8F response leaking into any 0xE5 chunk while flash is busy
        let staleChunk = false;
        const resByKey = new Map<string, Uint8Array>();
        for (let i = 0; i < reqKeys.length; i++) {
          const res = responses[i + 1];
          if (
            res &&
            r8f &&
            res.length >= 4 &&
            r8f.length >= 4 &&
            res[0] === 0x8f &&
            res[1] === r8f[1] &&
            res[2] === r8f[2]
          ) {
            staleChunk = true;
            break;
          }
          resByKey.set(reqKeys[i], res);
        }
        if (staleChunk) continue;

        const mismatched: { op: (typeof ops)[number]; actual: number[] }[] = [];
        const currentSignature = new Map<string, string>();
        let matchedCount = 0;

        for (const op of ops) {
          let actual: number[];
          if (op.kind === 'dks4') {
            const res = resByKey.get(`dks:${op.keyIdx}`);
            actual = res ? [res[0] ?? 0, res[1] ?? 0, res[2] ?? 0, res[3] ?? 0] : [];
          } else if (op.kind === 'u16') {
            const page = Math.floor(op.keyIdx / 32);
            const off = (op.keyIdx % 32) * 2;
            const res = resByKey.get(`${op.sub}:${page}`);
            actual = res ? [res[off] ?? 0, res[off + 1] ?? 0] : [];
          } else {
            const page = Math.floor(op.keyIdx / 64);
            const off = op.keyIdx % 64;
            const res = resByKey.get(`${op.sub}:${page}`);
            actual = res ? [res[off] ?? 0] : [];
          }

          const opId = `${op.sub}:${op.keyIdx}`;
          currentSignature.set(opId, actual.join(','));

          const matches =
            actual.length === op.bytes.length && actual.every((b, idx) => b === op.bytes[idx]);
          if (matches) {
            matchedCount += 1;
          } else {
            mismatched.push({ op, actual });
          }
        }

        lastMismatched = mismatched;
        lastSignature = currentSignature;

        if (mismatched.length === 0) return;
        if (matchedCount > 0 && poll >= 3) break;
      }

      // Accept stable firmware-clamped values across two write attempts instead of throwing false write errors
      const allStableClamped =
        attempt >= 2 &&
        prevAttemptSignature !== null &&
        lastMismatched.length > 0 &&
        lastMismatched.every(({ op, actual }) => {
          const opId = `${op.sub}:${op.keyIdx}`;
          const sameAsLastAttempt = prevAttemptSignature!.get(opId) === actual.join(',');
          const isOldValue =
            actual.length === op.prevBytes.length &&
            actual.every((b, idx) => b === op.prevBytes[idx]);
          return sameAsLastAttempt && !isOldValue;
        });

      if (allStableClamped) {
        this.emitLog(
          'RX',
          '0xE5',
          lastResponses[1] ?? new Uint8Array(0),
          `Hardware clamped ${lastMismatched.length} Hall field(s)`
        );
        return;
      }

      prevAttemptSignature = lastSignature;

      if (attempt < MAX_ATTEMPTS) {
        pending = lastMismatched.length > 0 ? lastMismatched.map((m) => m.op) : ops;
        if (!this.isSimulator) await sleep(60 * attempt);
      } else {
        throw new Error(
          `Keyboard did not confirm ${lastMismatched.length} Hall setting(s) after ${MAX_ATTEMPTS} attempts (${lastMismatched
            .slice(0, 3)
            .map((m) => m.op.label)
            .join(', ')})`
        );
      }
    }
  }

  async writeKeyHallBatch(
    entries: { keyIdx: number; base: KeyHallConfig; next: KeyHallConfig }[]
  ): Promise<void> {
    if (entries.length === 0) return;

    type HallOp = {
      sub: number;
      keyIdx: number;
      bytes: number[];
      prevBytes: number[];
      kind: 'u16' | 'u8' | 'dks4';
      label: string;
    };
    const hallOps: HallOp[] = [];
    const switchOps: HallOp[] = [];
    const supportsTopDeadzone = this.profile.capabilities.classZ || this.fwVersionNum >= 1024;
    const supportsSwitchTypes = this.profile.capabilities.supportsSwitchTypes !== false;

    for (const { keyIdx, base, next } of entries) {
      if (next.actuationUnits !== base.actuationUnits) {
        hallOps.push({
          sub: 0x00,
          keyIdx,
          bytes: [next.actuationUnits & 0xff, (next.actuationUnits >> 8) & 0xff],
          prevBytes: [base.actuationUnits & 0xff, (base.actuationUnits >> 8) & 0xff],
          kind: 'u16',
          label: `Actuation k${keyIdx}`,
        });
      }
      if (next.releaseUnits !== base.releaseUnits) {
        hallOps.push({
          sub: 0x01,
          keyIdx,
          bytes: [next.releaseUnits & 0xff, (next.releaseUnits >> 8) & 0xff],
          prevBytes: [base.releaseUnits & 0xff, (base.releaseUnits >> 8) & 0xff],
          kind: 'u16',
          label: `Release k${keyIdx}`,
        });
      }
      if (next.rtPressUnits !== base.rtPressUnits) {
        hallOps.push({
          sub: 0x02,
          keyIdx,
          bytes: [next.rtPressUnits & 0xff, (next.rtPressUnits >> 8) & 0xff],
          prevBytes: [base.rtPressUnits & 0xff, (base.rtPressUnits >> 8) & 0xff],
          kind: 'u16',
          label: `RT Press k${keyIdx}`,
        });
      }
      if (next.rtReleaseUnits !== base.rtReleaseUnits) {
        hallOps.push({
          sub: 0x03,
          keyIdx,
          bytes: [next.rtReleaseUnits & 0xff, (next.rtReleaseUnits >> 8) & 0xff],
          prevBytes: [base.rtReleaseUnits & 0xff, (base.rtReleaseUnits >> 8) & 0xff],
          kind: 'u16',
          label: `RT Release k${keyIdx}`,
        });
      }
      if (next.dksActuationUnits !== base.dksActuationUnits) {
        hallOps.push({
          sub: 0x04,
          keyIdx,
          bytes: [next.dksActuationUnits & 0xff, (next.dksActuationUnits >> 8) & 0xff],
          prevBytes: [base.dksActuationUnits & 0xff, (base.dksActuationUnits >> 8) & 0xff],
          kind: 'u16',
          label: `DKS Shallow k${keyIdx}`,
        });
      }
      if (next.modTapDelay !== base.modTapDelay) {
        hallOps.push({
          sub: 0x05,
          keyIdx,
          bytes: [next.modTapDelay & 0xff],
          prevBytes: [base.modTapDelay & 0xff],
          kind: 'u8',
          label: `MT Delay k${keyIdx}`,
        });
      }
      if (next.rtEnabled !== base.rtEnabled || next.mode !== base.mode) {
        const modeByte = (next.rtEnabled ? 0x80 : 0) | (next.mode & 0x07);
        const prevModeByte = (base.rtEnabled ? 0x80 : 0) | (base.mode & 0x07);
        hallOps.push({
          sub: 0x07,
          keyIdx,
          bytes: [modeByte],
          prevBytes: [prevModeByte],
          kind: 'u8',
          label: `Mode/RT k${keyIdx}`,
        });
      }
      if (next.socdPartnerIdx !== base.socdPartnerIdx) {
        hallOps.push({
          sub: 0x09,
          keyIdx,
          bytes: [next.socdPartnerIdx & 0xff],
          prevBytes: [base.socdPartnerIdx & 0xff],
          kind: 'u8',
          label: `SOCD Partner k${keyIdx}`,
        });
      }
      if (
        next.dksActions[0] !== base.dksActions[0] ||
        next.dksActions[1] !== base.dksActions[1] ||
        next.dksActions[2] !== base.dksActions[2] ||
        next.dksActions[3] !== base.dksActions[3]
      ) {
        hallOps.push({
          sub: 0x08,
          keyIdx,
          bytes: next.dksActions.map((b) => b & 0xff),
          prevBytes: base.dksActions.map((b) => b & 0xff),
          kind: 'dks4',
          label: `DKS Actions k${keyIdx}`,
        });
      }
      if (supportsTopDeadzone && next.topDeadzoneUnits !== base.topDeadzoneUnits) {
        if (this.profile.capabilities.classZ) {
          hallOps.push({
            sub: 0xfb,
            keyIdx,
            bytes: [next.topDeadzoneUnits & 0xff, (next.topDeadzoneUnits >> 8) & 0xff],
            prevBytes: [base.topDeadzoneUnits & 0xff, (base.topDeadzoneUnits >> 8) & 0xff],
            kind: 'u16',
            label: `Top DZ(Z) k${keyIdx}`,
          });
        } else {
          hallOps.push({
            sub: 0xfb,
            keyIdx,
            bytes: [next.topDeadzoneUnits & 0xff],
            prevBytes: [base.topDeadzoneUnits & 0xff],
            kind: 'u8',
            label: `Top DZ k${keyIdx}`,
          });
        }
      }
      if (next.bottomDeadzoneUnits !== base.bottomDeadzoneUnits) {
        hallOps.push({
          sub: 0x06,
          keyIdx,
          bytes: [next.bottomDeadzoneUnits & 0xff, (next.bottomDeadzoneUnits >> 8) & 0xff],
          prevBytes: [base.bottomDeadzoneUnits & 0xff, (base.bottomDeadzoneUnits >> 8) & 0xff],
          kind: 'u16',
          label: `Bottom DZ k${keyIdx}`,
        });
      }
      if (supportsSwitchTypes && next.switchTypeId !== base.switchTypeId) {
        switchOps.push({
          sub: 0xfc,
          keyIdx,
          bytes: [next.switchTypeId & 0xff],
          prevBytes: [base.switchTypeId & 0xff],
          kind: 'u8',
          label: `Switch Type k${keyIdx}`,
        });
      }
    }

    if (hallOps.length > 0) await this.writeAndVerifyHallOps(hallOps);
    if (switchOps.length > 0) await this.writeAndVerifyHallOps(switchOps);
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
      akkoCodeToTuple(code)
    );
  }

  async readDksKeyConfig(
    profile: number,
    keyIdx: number
  ): Promise<{
    dksActions: [number, number, number, number];
    slots: Record<1 | 2 | 3, number>;
  }> {
    const [rDks, rS1, rS2, rS3] = await this.transactBatch([
      { cmd: 0xe5, args: [0x08, 0, keyIdx & 0xff], note: `Read DKS Actions k${keyIdx}` },
      { cmd: 0x8a, args: [profile & 3, keyIdx & 0xff, 0, 1], note: `Read Action Slot S1 k${keyIdx}` },
      { cmd: 0x8a, args: [profile & 3, keyIdx & 0xff, 0, 2], note: `Read Action Slot S2 k${keyIdx}` },
      { cmd: 0x8a, args: [profile & 3, keyIdx & 0xff, 0, 3], note: `Read Action Slot S3 k${keyIdx}` },
    ]);
    const decodeSingle = (res: Uint8Array) =>
      tupleToAkkoCode(res[8] ?? 0, res[9] ?? 0, res[10] ?? 0, res[11] ?? 0);
    return {
      dksActions: [rDks[0] ?? 0, rDks[1] ?? 0, rDks[2] ?? 0, rDks[3] ?? 0],
      slots: {
        1: decodeSingle(rS1),
        2: decodeSingle(rS2),
        3: decodeSingle(rS3),
      },
    };
  }

  async writeKeymapEntry(
    profile: number,
    osMode: 'win' | 'mac',
    layer: KeymapLayerId,
    keyIdx: number,
    code: number,
    _currentLayerMap: Record<number, number>
  ): Promise<void> {
    if (layer === 'base') {
      // Single-key write (setKeyConfigSimple)
      await this.sendOnly(
        0x0a,
        [profile & 3, keyIdx & 0xff, 0, 4, 1, 0],
        `Remap Base k${keyIdx} -> 0x${(code >>> 0).toString(16)}`,
        akkoCodeToTuple(code)
      );
      return;
    }

    // Verified single-key Fn write (setFnKeyConfigSimple in 8b4d8711.js)
    const fnLayerCount = Math.max(1, Math.min(2, this.profile.fnSysLayers?.win ?? 2));
    if (layer === 'fn2' && fnLayerCount < 2) return;
    const osIdx = osMode === 'mac' ? 1 : 0;
    const fnLayerIdx = layer === 'fn2' ? 1 : 0;
    await this.sendOnly(
      0x10,
      [osIdx, fnLayerIdx, keyIdx & 0xff],
      `Remap ${osMode.toUpperCase()} Fn${fnLayerIdx + 1} k${keyIdx} -> 0x${(code >>> 0).toString(16)}`,
      akkoCodeToTuple(code)
    );
  }

  async readMacroSlot(slot: number): Promise<MacroSlot> {
    const reqs = Array.from({ length: 4 }, (_, p) => ({
      cmd: 0x8b,
      args: [slot & 0x0f, p],
      note: `Get Macro #${slot} p${p}`,
    }));
    const pages = await this.transactBatch(reqs);
    const raw = new Uint8Array(256);
    for (let p = 0; p < 4; p++) {
      raw.set(pages[p].subarray(0, 64), p * 64);
    }
    return decodeMacroSlot(slot, raw);
  }

  async writeMacroSlot(slot: number, repeatCount: number, events: MacroEvent[]): Promise<void> {
    const raw = encodeMacroSlot(repeatCount, events);
    const items = Array.from({ length: 5 }, (_, chunk) => {
      const start = chunk * 56;
      const len = chunk === 4 ? 32 : 56;
      const commit = chunk === 4 ? 1 : 0;
      return {
        cmd: 0x0b,
        args: [slot & 0x0f, chunk, len, commit],
        note: `Write Macro #${slot} #${chunk}${commit ? ' (commit)' : ''}`,
        dataOffset8: Array.from(raw.slice(start, start + len)),
      };
    });
    await this.sendBatch(items);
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
    if (enabled && !this.link.hasTelemetry) {
      await this.link.ensureTelemetry((bytes) => this.handleReport5(bytes));
    }
    await this.sendOnly(0x1b, [enabled ? 1 : 0], `Live Travel Stream ${enabled ? 'ON' : 'OFF'}`);
  }

  async readLiveAdcSnapshot(): Promise<Record<number, number>> {
    const reqs = Array.from({ length: 4 }, (_, p) => ({
      cmd: 0xe5,
      args: [0xfe, 1, p],
      note: `Read Calibration Travel p${p}`,
    }));
    const pages = await this.transactBatch(reqs, true);
    const out: Record<number, number> = {};
    for (let p = 0; p < 4; p++) {
      const page = pages[p];
      for (let i = 0; i < 32; i++) {
        const idx = p * 32 + i;
        out[idx] = (page[i * 2] ?? 0) | ((page[i * 2 + 1] ?? 0) << 8);
      }
    }
    return out;
  }

  async readLiveTravelSnapshot(): Promise<Record<number, number>> {
    // subOp = 254 (0xFE) returns 4 pages of uint16 LE calibration/live travel values
    return this.readLiveAdcSnapshot();
  }

  async setTopCalibration(active: boolean): Promise<void> {
    await this.sendOnly(
      0x1c,
      [active ? 1 : 0],
      `Top Calibration (28) ${active ? 'START' : 'FINISH'}`
    );
  }

  async setBottomCalibration(active: boolean): Promise<void> {
    await this.sendOnly(
      0x1e,
      [active ? 1 : 0],
      `Max Travel Calibration (30) ${active ? 'START' : 'FINISH'}`
    );
  }

  async factoryReset(): Promise<void> {
    await this.sendOnly(0x01, [], 'Factory Reset');
  }

  async rebootToBootloader(): Promise<void> {
    // HARD SAFETY INVARIANT: Never send bootloader (0x7F) or chip-erase (0xAC) on Rongyuan config transport
    throw new Error(
      'Bootloader entry and firmware flashing are disabled on config-only Rongyuan profiles.'
    );
  }
}
