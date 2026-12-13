import { KNOB_ACTIONS, UK_ISO_KEYS } from '../data/ukIsoLayout';
import {
  createHelperHidLink,
  createTauriHidLink,
  isHelperConnected,
  isTauriDesktop,
  probeHelper,
  type HidLink,
  type HidTransactRequest,
} from './desktopHid';
import { decodeMacroSlot, encodeMacroSlot } from './macroCodec';
import { getLinkConnectionType } from './rongyuan/wirelessLink';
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

function createWebHidLink(): HidLink {
  let configDev: HIDDevice | null = null;
  let telemetryDev: HIDDevice | null = null;
  let boundInputHandler: ((ev: HIDInputReportEvent) => void) | null = null;

  const attachTelemetry = async (
    tel: HIDDevice,
    onReport5: (bytes: Uint8Array) => void
  ): Promise<boolean> => {
    try {
      if (!tel.opened) await tel.open();
      if (telemetryDev && boundInputHandler) {
        telemetryDev.removeEventListener('inputreport', boundInputHandler);
      }
      telemetryDev = tel;
      boundInputHandler = (ev: HIDInputReportEvent) => {
        if (ev.reportId !== TELEMETRY_REPORT_ID) return;
        const bytes = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
        onReport5(bytes);
      };
      tel.addEventListener('inputreport', boundInputHandler);
      return true;
    } catch {
      telemetryDev = null;
      return false;
    }
  };

  return {
    get isOpen() {
      return configDev !== null && configDev.opened;
    },
    get productName() {
      return configDev?.productName ?? '';
    },
    get hasTelemetry() {
      return telemetryDev !== null && telemetryDev.opened;
    },

    async open(onReport5) {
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
      configDev = cfg;

      if (tel) {
        await attachTelemetry(tel, onReport5);
      }
    },

    async ensureTelemetry(onReport5) {
      if (telemetryDev?.opened || !('hid' in navigator)) return;
      try {
        const granted = await navigator.hid.requestDevice({
          filters: [
            { vendorId: AKKO_VID, productId: AKKO_PID, usagePage: CONFIG_USAGE_PAGE, usage: TELEMETRY_USAGE },
          ],
        });
        const tel = granted.find((d) =>
          d.collections.some((c) => c.usagePage === CONFIG_USAGE_PAGE && c.usage === TELEMETRY_USAGE)
        );
        if (tel) await attachTelemetry(tel, onReport5);
      } catch {
        // user dismissed picker
      }
    },

    async sendFeatureReport(reportId, data) {
      if (!configDev?.opened) throw new Error('Keyboard not connected');
      await configDev.sendFeatureReport(reportId, data);
    },

    async receiveFeatureReport(reportId) {
      if (!configDev?.opened) throw new Error('Keyboard not connected');
      const dv = await configDev.receiveFeatureReport(reportId);
      return new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    },

    async close() {
      if (telemetryDev && boundInputHandler) {
        telemetryDev.removeEventListener('inputreport', boundInputHandler);
        boundInputHandler = null;
      }
      try {
        if (configDev?.opened) await configDev.close();
      } catch {
        // ignore
      }
      try {
        if (telemetryDev?.opened) await telemetryDev.close();
      } catch {
        // ignore
      }
      configDev = null;
      telemetryDev = null;
    },
  };
}

export class AkkoV509Transport implements KeyboardTransport {
  private link: HidLink;
  private preopened: boolean;

  constructor(preopenedLink?: HidLink) {
    this.preopened = Boolean(preopenedLink);
    this.link =
      preopenedLink ??
      (isTauriDesktop() ? createTauriHidLink(TELEMETRY_REPORT_ID) : createWebHidLink());
  }
  private queue: Promise<unknown> = Promise.resolve();
  private logListeners = new Set<(entry: PacketLogEntry) => void>();
  private hwEventListeners = new Set<(ev: DeviceHardwareEvent) => void>();
  private logSeq = 1;
  private telemetryCb: ((ev: TelemetryEvent) => void) | null = null;
  private lastWriteAt = 0;
  private lastFlashCommitAt = 0;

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
      const colorPreset = val & 0x0f;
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

  async connect(): Promise<DeviceInfo> {
    if (this.preopened && this.link.isOpen) {
      this.link.setReportHandler?.((bytes) => this.handleReport5(bytes));
      return this.readDeviceInfo();
    }
    if (!this.preopened && !isTauriDesktop()) {
      const useHelper = isHelperConnected() || (await probeHelper(250));
      this.link = useHelper
        ? createHelperHidLink(TELEMETRY_REPORT_ID)
        : createWebHidLink();
    }
    await this.link.open((bytes) => this.handleReport5(bytes));
    const info = await this.readDeviceInfo();
    if (info.deviceId !== 2704) {
      await this.link.close().catch(() => {});
      throw new Error(
        `Device ID mismatch for AkkoV509Transport: expected 2704 (MOD007S V3 HE / YOTD V2), got ${info.deviceId}.`
      );
    }
    return info;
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
    const interDelay = opts?.interDelayMs ?? 6;
    const commitDelay = opts?.commitDelayMs ?? 90;
    const webInterDelay = Math.max(12, interDelay);
    const webCommitDelay = Math.max(100, commitDelay + 20);
    return this.enqueue(async () => {
      if (!this.link.isOpen) throw new Error('Keyboard not connected');

      // Split into sub-batches ending at any flash-commit packet so every flash write gets its full settle delay
      let segStart = 0;
      while (segStart < items.length) {
        let segEnd = segStart;
        while (segEnd < items.length - 1) {
          const it = items[segEnd];
          if (AkkoV509Transport.isFlashCommitWrite(it.cmd, it.args ?? [])) break;
          segEnd++;
        }
        const segment = items.slice(segStart, segEnd + 1);
        const lastItem = segment[segment.length - 1];
        const lastIsCommit = AkkoV509Transport.isFlashCommitWrite(
          lastItem.cmd,
          lastItem.args ?? []
        );

        const packets = segment.map((it) =>
          buildAkkoPacket(it.cmd, it.args ?? [], it.dataOffset8 ?? [])
        );

        this.lastWriteAt = Date.now();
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

        if (this.link.sendFeatureBatch) {
          await this.link.sendFeatureBatch(
            0,
            packets,
            interDelay,
            lastIsCommit ? commitDelay : interDelay
          );
        } else {
          // WebHID fallback
          for (let i = 0; i < packets.length; i++) {
            await this.link.sendFeatureReport(0, packets[i]);
            const isCommit = i === packets.length - 1 && lastIsCommit;
            await sleep(isCommit ? webCommitDelay : webInterDelay);
          }
        }
        const now = Date.now();
        this.lastWriteAt = now;
        if (lastIsCommit) {
          this.lastFlashCommitAt = now;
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
    silent = false
  ): Promise<Uint8Array> {
    return this.enqueue(async () => {
      if (!this.link.isOpen) throw new Error('Keyboard not connected');
      const pkt = buildAkkoPacket(cmd, args);
      const expectEcho = AkkoV509Transport.ECHO_READ_CMDS.has(cmd);

      if (this.link.transactFeatureReport) {
        if (!silent) {
          this.emitLog('TX', `0x${cmd.toString(16).toUpperCase().padStart(2, '0')}`, pkt, note);
        }
        const desktopWait = Math.min(waitMs, expectEcho ? 4 : 5);
        const out = await this.link.transactFeatureReport(
          0,
          pkt,
          desktopWait,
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
        await sleep(attempt === 1 ? waitMs : 35);
        const out = await this.link.receiveFeatureReport(0);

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

  private async transactBatch(
    items: { cmd: number; args?: number[]; note?: string; waitMs?: number }[],
    silent = false
  ): Promise<Uint8Array[]> {
    if (items.length === 0) return [];
    return this.enqueue(async () => {
      if (!this.link.isOpen) throw new Error('Keyboard not connected');

      if (this.link.transactFeatureBatch) {
        const packets = items.map((it) => buildAkkoPacket(it.cmd, it.args ?? []));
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
          const expectEcho = AkkoV509Transport.ECHO_READ_CMDS.has(it.cmd);
          const defaultWait = expectEcho ? 4 : 7;
          const desktopWait = it.waitMs !== undefined ? Math.min(it.waitMs, defaultWait) : defaultWait;
          return {
            data: packets[i],
            waitMs: desktopWait,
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

      // WebHID fallback: execute sequentially with proven safe delays and echo retry
      const results: Uint8Array[] = [];
      for (const it of items) {
        const pkt = buildAkkoPacket(it.cmd, it.args ?? []);
        const expectEcho = AkkoV509Transport.ECHO_READ_CMDS.has(it.cmd);
        const maxAttempts = expectEcho ? 4 : 1;
        const waitMs = it.waitMs ?? 18;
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
          await sleep(attempt === 1 ? waitMs : 35);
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
          await sleep(40);
        }
        if (!received) {
          throw new Error(`Stale HID response for 0x${it.cmd.toString(16).toUpperCase()}`);
        }
        results.push(received);
      }
      return results;
    });
  }

  async pollHardwareStateSilent(): Promise<HardwareStateDelta | null> {
    if (!this.link.isOpen) return null;
    // Skip background polling right after writes so flash erase/commit cycles never race with polls
    if (Date.now() - this.lastWriteAt < 1800) return null;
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
      if (Date.now() - this.lastWriteAt < 1800) return null;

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
        rRgb[1] > 24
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
          direction: (rRgb[4] >> 4) & 0x0f,
          r: rRgb[5],
          g: rRgb[6],
          b: rRgb[7],
        },
      };
    } catch {
      return null;
    }
  }

  private parseDeviceInfo(r: Uint8Array): DeviceInfo {
    const deviceId =
      ((r[1] ?? 0) | ((r[2] ?? 0) << 8) | ((r[3] ?? 0) << 16) | ((r[4] ?? 0) << 24)) >>> 0;
    const resolvedId = deviceId || 2704;
    const fwVerNum = r[7] | (r[8] << 8);
    const validVer = r[0] === 0x8f && fwVerNum >= 0x100 && fwVerNum <= 0x9999;

    // Akko USB HID descriptors generically report "Akko Keyboard"; resolve exact model via CMD 0x8F deviceId
    const KNOWN_MODELS: Record<number, string> = {
      2704: 'Akko MOD007S V3 HE / YOTD V2',
    };
    const usbName = this.link.productName.trim();
    const isGenericUsbName = !usbName || /^akko(\s+keyboard)?$/i.test(usbName);
    const productName =
      KNOWN_MODELS[resolvedId] ?? (!isGenericUsbName ? usbName : `Akko HE Keyboard (ID ${resolvedId})`);

    return {
      deviceId: resolvedId,
      firmwareVersion: validVer ? `V${fwVerNum.toString(16).toUpperCase()}` : 'V509',
      protocolType: 'akko-v509',
      productName,
      travelMultiplier: 200,
      layoutMode: 'mod007-iso',
      boardTier: 'proven',
      company: 'akko',
      vid: this.link.vid ?? AKKO_VID,
      pid: this.link.pid ?? AKKO_PID,
      connectionType: getLinkConnectionType(this.link),
      profileMaxTravelMm: 3.55,
      precisionStepMm: 0.005,
      capabilities: {
        allowBootloader: true,
        requiresCalibrationWarning: false,
        usbWiredOnly: true,
        supportsSnapKey: true,
        supportsTopDeadzone: true,
        supportsSwitchTypes: true,
        supportsRtStabilizer: true,
        supportsFalsetouchGuard: true,
        supportsPollingRate: true,
        maxProfiles: 4,
        fnLayerCount: 2,
        supportsSideLed: false,
        supportsWireless: false,
        supportsRawAdc: true,
        calibrationAdcThreshold: 500,
        calibrationTopDwellMs: 300,
        supportsPerKeyRgb: true,
        modTapTickMs: 5,
      },
    };
  }

  private async readDeviceInfo(): Promise<DeviceInfo> {
    const r = await this.transact(0x8f, [], 'Get Device Info');
    return this.parseDeviceInfo(r);
  }

  private static decodeKeymapChunks(
    chunks: Uint8Array[],
    seedBaseDefaults: boolean,
    includeKnobDefaults = seedBaseDefaults
  ): Record<number, number> {
    const map: Record<number, number> = {};
    for (const k of UK_ISO_KEYS) map[k.keyIdx] = seedBaseDefaults ? k.defaultCode : 0;
    if (includeKnobDefaults) {
      for (const knob of KNOB_ACTIONS) map[knob.keyIdx] = seedBaseDefaults ? knob.defaultCode : 0;
    }
    for (let chunk = 0; chunk < chunks.length; chunk++) {
      const res = chunks[chunk];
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

  private async readProfileSubLayer(profile: number, subLayer: 0 | 1 | 2 | 3): Promise<Record<number, number>> {
    const reqs = Array.from({ length: 6 }, (_, chunk) => ({
      cmd: 0x8a,
      args: [profile & 3, 0xff, chunk, subLayer & 3],
      note: `Read Keymap P${profile + 1} S${subLayer} #${chunk}`,
    }));
    const chunks = await this.transactBatch(reqs);
    return AkkoV509Transport.decodeKeymapChunks(chunks, subLayer === 0, subLayer === 0);
  }

  async readKeymapLayer(
    profile: number,
    osMode: 'win' | 'mac',
    layer: KeymapLayerId
  ): Promise<Record<number, number>> {
    if (layer === 'base') {
      return this.readProfileSubLayer(profile, 0);
    }

    // Fn Layer 1 (fnLayer=0) & Fn Layer 2 (fnLayer=1): CMD 0x90 -> 0x0802A800 + osIdx*0x400 + fnLayer*0x200
    const osIdx = osMode === 'mac' ? 1 : 0;
    const fnLayerIdx = layer === 'fn2' ? 1 : 0;
    const reqs = Array.from({ length: 6 }, (_, chunk) => ({
      cmd: 0x90,
      args: [osIdx, fnLayerIdx, 0xff, chunk],
      note: `Read ${osMode.toUpperCase()} Fn${fnLayerIdx + 1} #${chunk}`,
    }));
    const chunks = await this.transactBatch(reqs);
    return AkkoV509Transport.decodeKeymapChunks(chunks, false, true);
  }

  async readFullSnapshot(): Promise<KeyboardSnapshot> {
    // Brief safety margin if a non-verified flash commit just completed; verified Hall writes
    // already probe MCU readiness (0x8F) and readback-confirm via 0xE5.
    if (this.lastFlashCommitAt > 0) {
      const elapsed = Date.now() - this.lastFlashCommitAt;
      if (elapsed < 150) {
        await sleep(150 - elapsed);
      }
    }

    // Batch 1: Device info + all core settings + main RGB (7 packets in 1 IPC call on Desktop)
    const [rInfo, rProf, rPoll, rPwr, rSys, rMisc, rRgb] = await this.transactBatch([
      { cmd: 0x8f, note: 'Get Device Info' },
      { cmd: 0x84, note: 'Get Profile' },
      { cmd: 0x83, note: 'Get Polling Rate' },
      { cmd: 0x85, note: 'Get Power/Lock Flags' },
      { cmd: 0x89, note: 'Get System/RT Settings' },
      { cmd: 0x82, note: 'Get Misc Settings' },
      { cmd: 0x87, note: 'Get Main RGB' },
    ]);

    const info = this.parseDeviceInfo(rInfo);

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
    // r[1]=mode, r[2]=speed (+0x22), r[3]=brightness (+0x42), r[4]=(direction<<4)|colorPreset (+0x62), r[5..7]=R,G,B
    const rgb: RgbSettings = {
      mode: rRgb[1],
      speed: Math.min(4, rRgb[2]),
      brightness: Math.min(4, rRgb[3]),
      colorPreset: rRgb[4] & 0x0f,
      direction: (rRgb[4] >> 4) & 0x0f,
      r: rRgb[5],
      g: rRgb[6],
      b: rRgb[7],
    };

    // Batch 2: All 28 Hall config chunks (6x u16 arrays + 5x u8 arrays) in 1 IPC call on Desktop
    const hallReqs: { cmd: number; args: number[]; note: string }[] = [];
    const u16Specs: [number, string][] = [
      [0x00, 'Actuation'],
      [0x01, 'Release'],
      [0x02, 'RT Press'],
      [0x03, 'RT Release'],
      [0x04, 'DKS Shallow'],
      [0x06, 'Bottom DZ'],
    ];
    const u8Specs: [number, string][] = [
      [0x05, 'MT Delay'],
      [0x07, 'Key Modes'],
      [0x09, 'SOCD Partner'],
      [0xfb, 'Top DZ'],
      [0xfc, 'Switch Types'],
    ];
    for (const [sub, label] of u16Specs) {
      for (let chunk = 0; chunk < 3; chunk++) {
        hallReqs.push({ cmd: 0xe5, args: [sub & 0xff, 1, chunk], note: `Read ${label} #${chunk}` });
      }
    }
    for (const [sub, label] of u8Specs) {
      for (let chunk = 0; chunk < 2; chunk++) {
        hallReqs.push({ cmd: 0xe5, args: [sub & 0xff, 1, chunk], note: `Read ${label} #${chunk}` });
      }
    }

    const decodeHall = (raw: Uint8Array[]) => {
      let cursor = 0;
      const decodeU16 = (): number[] => {
        const vals = new Array<number>(96).fill(0);
        for (let chunk = 0; chunk < 3; chunk++) {
          const res = raw[cursor++];
          for (let i = 0; i < 32; i++) {
            vals[chunk * 32 + i] = res[i * 2] | (res[i * 2 + 1] << 8);
          }
        }
        return vals;
      };
      const decodeU8 = (): number[] => {
        const vals = new Array<number>(128).fill(0);
        for (let chunk = 0; chunk < 2; chunk++) {
          const res = raw[cursor++];
          for (let i = 0; i < 64; i++) {
            vals[chunk * 64 + i] = res[i];
          }
        }
        return vals;
      };
      return {
        actuation: decodeU16(),
        release: decodeU16(),
        rtPress: decodeU16(),
        rtRelease: decodeU16(),
        dks2: decodeU16(),
        bottomDz: decodeU16(),
        mtDelay: decodeU8(),
        modes: decodeU8(),
        socdPartner: decodeU8(),
        topDz: decodeU8(),
        switchTypes: decodeU8(),
      };
    };

    const isHallValid = (raw: Uint8Array[], parsed: ReturnType<typeof decodeHall>): boolean => {
      // Catch a stale 0x87 RGB response leaking into Actuation #0
      const first = raw[0];
      if (
        first &&
        first.length >= 8 &&
        rRgb.length >= 8 &&
        first[0] === 0x87 &&
        first[1] === rRgb[1] &&
        first[2] === rRgb[2] &&
        first[3] === rRgb[3]
      ) {
        return false;
      }
      for (const k of UK_ISO_KEYS) {
        const idx = k.keyIdx;
        if (
          parsed.actuation[idx] > 800 ||
          parsed.release[idx] > 800 ||
          parsed.rtPress[idx] > 800 ||
          parsed.rtRelease[idx] > 800 ||
          parsed.dks2[idx] > 800 ||
          parsed.bottomDz[idx] > 800 ||
          (parsed.modes[idx] & 0x78) !== 0
        ) {
          return false;
        }
      }
      return true;
    };

    const recentCommit =
      this.lastFlashCommitAt > 0 && Date.now() - this.lastFlashCommitAt < 3500;
    const verifyReqs = hallReqs.slice(0, 6); // Actuation #0..2 + Release #0..2

    let hallRes: Uint8Array[] = [];
    let parsedHall!: ReturnType<typeof decodeHall>;
    for (let attempt = 1; attempt <= 3; attempt++) {
      hallRes = await this.transactBatch(hallReqs);
      parsedHall = decodeHall(hallRes);
      let ok = isHallValid(hallRes, parsedHall);
      if (ok && recentCommit) {
        // Confirm Actuation & Release chunks are stable and not mid-commit / shifted
        const verifyRes = await this.transactBatch(verifyReqs, true);
        for (let c = 0; c < 6 && ok; c++) {
          const a = hallRes[c];
          const b = verifyRes[c];
          if (!a || !b || a.length !== b.length) {
            ok = false;
            break;
          }
          for (let j = 0; j < a.length; j++) {
            if (a[j] !== b[j]) {
              ok = false;
              break;
            }
          }
        }
      }
      if (ok || attempt === 3) break;
      await sleep(350);
    }

    const {
      actuation,
      release,
      rtPress,
      rtRelease,
      dks2,
      bottomDz,
      mtDelay,
      modes,
      socdPartner,
      topDz,
      switchTypes,
    } = parsedHall;

    const keys: Record<number, KeyHallConfig> = {};
    const dksKeyIndices: number[] = [];
    let hasModTap = false;

    for (const k of UK_ISO_KEYS) {
      const idx = k.keyIdx;
      const modeByte = modes[idx] ?? 0;
      const mode = ((modeByte & 0x07) as KeyActionMode) || 0;
      keys[idx] = {
        keyIdx: idx,
        actuationUnits: Math.max(20, actuation[idx] || 400),
        releaseUnits: Math.max(20, release[idx] || 400),
        rtPressUnits: Math.max(1, rtPress[idx] || 40),
        rtReleaseUnits: Math.max(1, rtRelease[idx] || 40),
        rtEnabled: (modeByte & 0x80) !== 0,
        mode,
        topDeadzoneUnits: topDz[idx] ?? 0,
        bottomDeadzoneUnits: bottomDz[idx] ?? 0,
        socdPartnerIdx: socdPartner[idx] ?? 0xff,
        dksActuationUnits: dks2[idx] || 200,
        dksActions: [0, 0, 0, 0],
        modTapDelay: mtDelay[idx] || 40,
        switchTypeId: switchTypes[idx] ?? 0x18,
      };
      if (mode === 2) dksKeyIndices.push(idx);
      else if (mode === 3) hasModTap = true;
    }

    // Batch 3: Keymap layers + conditional DKS/MT action slots + per-key RGB in 1 IPC call on Desktop
    // Skip unused DKS/MT action sub-layers (saves 12–18 HID transactions when no key uses DKS/MT)
    const needSlot1 = dksKeyIndices.length > 0 || hasModTap;
    const needSlots23 = dksKeyIndices.length > 0;
    const osIdx = settings.osMode === 'mac' ? 1 : 0;
    const tailReqs: { cmd: number; args: number[]; note: string }[] = [];

    for (const idx of dksKeyIndices) {
      tailReqs.push({ cmd: 0xe5, args: [0x08, 0, idx], note: `Read DKS Actions k${idx}` });
    }
    for (let chunk = 0; chunk < 6; chunk++) {
      tailReqs.push({
        cmd: 0x8a,
        args: [settings.profile & 3, 0xff, chunk, 0],
        note: `Read Keymap P${settings.profile + 1} S0 #${chunk}`,
      });
    }
    if (needSlot1) {
      for (let chunk = 0; chunk < 6; chunk++) {
        tailReqs.push({
          cmd: 0x8a,
          args: [settings.profile & 3, 0xff, chunk, 1],
          note: `Read Keymap P${settings.profile + 1} S1 #${chunk}`,
        });
      }
    }
    if (needSlots23) {
      for (const sub of [2, 3]) {
        for (let chunk = 0; chunk < 6; chunk++) {
          tailReqs.push({
            cmd: 0x8a,
            args: [settings.profile & 3, 0xff, chunk, sub],
            note: `Read Keymap P${settings.profile + 1} S${sub} #${chunk}`,
          });
        }
      }
    }
    for (let chunk = 0; chunk < 6; chunk++) {
      tailReqs.push({
        cmd: 0x90,
        args: [osIdx, 0, 0xff, chunk],
        note: `Read ${settings.osMode.toUpperCase()} Fn1 #${chunk}`,
      });
    }
    for (let chunk = 0; chunk < 6; chunk++) {
      tailReqs.push({
        cmd: 0x90,
        args: [osIdx, 1, 0xff, chunk],
        note: `Read ${settings.osMode.toUpperCase()} Fn2 #${chunk}`,
      });
    }
    for (let chunk = 0; chunk < 6; chunk++) {
      tailReqs.push({
        cmd: 0x8c,
        args: [0, 0xff, chunk],
        note: `Read Per-Key RGB #${chunk}`,
      });
    }

    const tailRes = await this.transactBatch(tailReqs);
    let tCur = 0;
    for (const idx of dksKeyIndices) {
      const dksRes = tailRes[tCur++];
      keys[idx].dksActions = [dksRes[0] ?? 0, dksRes[1] ?? 0, dksRes[2] ?? 0, dksRes[3] ?? 0];
    }

    const baseMap = AkkoV509Transport.decodeKeymapChunks(tailRes.slice(tCur, tCur + 6), true, true);
    tCur += 6;
    const slot1Map = needSlot1
      ? AkkoV509Transport.decodeKeymapChunks(tailRes.slice(tCur, tCur + 6), false, false)
      : {};
    if (needSlot1) tCur += 6;
    const slot2Map = needSlots23
      ? AkkoV509Transport.decodeKeymapChunks(tailRes.slice(tCur, tCur + 6), false, false)
      : {};
    if (needSlots23) tCur += 6;
    const slot3Map = needSlots23
      ? AkkoV509Transport.decodeKeymapChunks(tailRes.slice(tCur, tCur + 6), false, false)
      : {};
    if (needSlots23) tCur += 6;

    const fn1Map = AkkoV509Transport.decodeKeymapChunks(tailRes.slice(tCur, tCur + 6), false, true);
    tCur += 6;
    const fn2Map = AkkoV509Transport.decodeKeymapChunks(tailRes.slice(tCur, tCur + 6), false, true);
    tCur += 6;

    const perKeyBuf = new Uint8Array(384);
    for (let chunk = 0; chunk < 6; chunk++) {
      perKeyBuf.set(tailRes[tCur++].slice(0, 64), chunk * 64);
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
    // CMD 0x07 (FUN_08012ee4 case 7): [mode, speed (+0x22), brightness (+0x42), (direction<<4)|colorPreset (+0x62), r, g, b]
    const optionByte = (((rgb.direction ?? 0) & 0x0f) << 4) | (rgb.colorPreset & 0x0f);
    await this.sendOnly(
      0x07,
      [
        rgb.mode & 0xff,
        rgb.speed & 0xff,
        rgb.brightness & 0xff,
        optionByte,
        rgb.r & 0xff,
        rgb.g & 0xff,
        rgb.b & 0xff,
      ],
      `Set RGB mode=${rgb.mode} spd=${rgb.speed} br=${rgb.brightness} dir=${rgb.direction ?? 0}`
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
    const items = Array.from({ length: 7 }, (_, chunk) => {
      const start = chunk * 56;
      const len = chunk === 6 ? 48 : 56;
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

    const MAX_WRITE_ATTEMPTS = 3;
    // Extra poll delays (without resending 0x65!) so deferred flash commits aren't reset by premature retries
    const POLL_GAPS_MS = [0, 80, 120, 160, 220, 300];
    let pendingOps = ops;
    let prevAttemptSignature: Map<string, string> | null = null;

    // Build deduplicated 0xE5 readback requests covering every op in this batch
    const chunkKeyToReq = new Map<string, { cmd: number; args: number[]; note: string }>();
    for (const op of ops) {
      if (op.kind === 'u16') {
        const chunk = op.keyIdx >> 5;
        const k = `u16:${op.sub}:${chunk}`;
        if (!chunkKeyToReq.has(k)) {
          chunkKeyToReq.set(k, {
            cmd: 0xe5,
            args: [op.sub & 0xff, 1, chunk],
            note: `Verify 0x${op.sub.toString(16).toUpperCase().padStart(2, '0')} #${chunk}`,
          });
        }
      } else if (op.kind === 'u8') {
        const chunk = op.keyIdx >> 6;
        const k = `u8:${op.sub}:${chunk}`;
        if (!chunkKeyToReq.has(k)) {
          chunkKeyToReq.set(k, {
            cmd: 0xe5,
            args: [op.sub & 0xff, 1, chunk],
            note: `Verify 0x${op.sub.toString(16).toUpperCase().padStart(2, '0')} #${chunk}`,
          });
        }
      } else {
        const k = `dks4:${op.keyIdx}`;
        if (!chunkKeyToReq.has(k)) {
          chunkKeyToReq.set(k, {
            cmd: 0xe5,
            args: [0x08, 0, op.keyIdx],
            note: `Verify DKS k${op.keyIdx}`,
          });
        }
      }
    }
    const chunkKeys = Array.from(chunkKeyToReq.keys());
    const verifyReqs = [
      { cmd: 0x8f, note: 'Wait MCU ready' },
      ...chunkKeys.map((k) => chunkKeyToReq.get(k)!),
    ];

    const startedAt = Date.now();
    for (let attempt = 1; attempt <= MAX_WRITE_ATTEMPTS; attempt++) {
      const interDelayMs = attempt === 1 ? 6 : 6 + (attempt - 1) * 6;
      const commitDelayMs = attempt === 1 ? 75 : 110;

      await this.sendBatch(
        pendingOps.map((op, i) => ({
          cmd: 0x65,
          args: [op.sub, 0, op.keyIdx, i === pendingOps.length - 1 ? 1 : 0],
          note: attempt === 1 ? op.label : `${op.label} (retry #${attempt - 1})`,
          dataOffset8: op.bytes,
        })),
        { interDelayMs, commitDelayMs }
      );

      let lastResponses: Uint8Array[] = [];
      let lastMismatched: { op: (typeof ops)[number]; actual: number[] }[] = [];
      let lastSignature = new Map<string, string>();

      for (let poll = 0; poll < POLL_GAPS_MS.length; poll++) {
        if (POLL_GAPS_MS[poll] > 0) {
          await sleep(POLL_GAPS_MS[poll]);
        }

        // Probe MCU readiness via echo-checked 0x8F, then read back only the affected 0xE5 chunks
        const responses = await this.transactBatch(verifyReqs, true);
        lastResponses = responses;
        const r8f = responses[0];

        // Guard against a stale 0x8F response leaking into any 0xE5 chunk while flash is busy
        let staleChunk = false;
        const chunkMap = new Map<string, Uint8Array>();
        for (let i = 0; i < chunkKeys.length; i++) {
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
          chunkMap.set(chunkKeys[i], res);
        }
        if (staleChunk) {
          this.emitLog(
            'RX',
            '0xE5',
            responses[1] ?? new Uint8Array(0),
            `Poll #${poll + 1} got stale 0x8F echo; waiting for flash`
          );
          continue;
        }

        const mismatched: { op: (typeof ops)[number]; actual: number[] }[] = [];
        const currentSignature = new Map<string, string>();
        let matchedCount = 0;

        for (const op of ops) {
          let actual: number[];
          if (op.kind === 'u16') {
            const res = chunkMap.get(`u16:${op.sub}:${op.keyIdx >> 5}`);
            const off = (op.keyIdx & 31) * 2;
            actual = res ? [res[off] ?? 0, res[off + 1] ?? 0] : [];
          } else if (op.kind === 'u8') {
            const res = chunkMap.get(`u8:${op.sub}:${op.keyIdx >> 6}`);
            const off = op.keyIdx & 63;
            actual = res ? [res[off] ?? 0] : [];
          } else {
            const res = chunkMap.get(`dks4:${op.keyIdx}`);
            actual = res ? [res[0] ?? 0, res[1] ?? 0, res[2] ?? 0, res[3] ?? 0] : [];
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

        if (mismatched.length === 0) {
          const elapsed = Date.now() - startedAt;
          this.emitLog(
            'RX',
            '0xE5',
            responses[1] ?? new Uint8Array(0),
            attempt === 1
              ? `Verified ${ops.length} Hall field(s) in ${elapsed}ms (poll #${poll + 1})`
              : `Verified ${ops.length} Hall field(s) in ${elapsed}ms (retry #${attempt - 1}, poll #${poll + 1})`
          );
          return;
        }

        // If some fields in the same batch already updated while others didn't, stop waiting
        // after poll #4 (~480ms) and resend the dropped field(s) sooner
        if (matchedCount > 0 && poll >= 3) {
          break;
        }
      }

      // If hardware consistently returns the same non-stale clamped value across two write attempts,
      // accept the firmware-clamped value instead of treating it as a dropped packet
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

      const sample = lastMismatched
        .slice(0, 3)
        .map(({ op, actual }) => {
          const fmt = (bs: number[]) =>
            bs.length === 2 ? String(bs[0] | (bs[1] << 8)) : bs.join(',');
          return `${op.label} hw=${fmt(actual)} want=${fmt(op.bytes)}`;
        })
        .join(', ');

      if (attempt < MAX_WRITE_ATTEMPTS) {
        this.emitLog(
          'RX',
          '0xE5',
          lastResponses[1] ?? new Uint8Array(0),
          `Retry #${attempt}: ${lastMismatched.length} mismatched (${sample})`
        );
        pendingOps = lastMismatched.length > 0 ? lastMismatched.map((m) => m.op) : ops;
        await sleep(50 * attempt);
      } else {
        throw new Error(
          `Keyboard did not confirm ${lastMismatched.length} Hall setting(s) after ${MAX_WRITE_ATTEMPTS} attempts (${sample})`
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

    for (const { keyIdx, base, next: merged } of entries) {
      if (merged.actuationUnits !== base.actuationUnits) {
        hallOps.push({
          sub: 0x00,
          keyIdx,
          bytes: [merged.actuationUnits & 0xff, (merged.actuationUnits >> 8) & 0xff],
          prevBytes: [base.actuationUnits & 0xff, (base.actuationUnits >> 8) & 0xff],
          kind: 'u16',
          label: `Actuation k${keyIdx}`,
        });
      }
      if (merged.releaseUnits !== base.releaseUnits) {
        hallOps.push({
          sub: 0x01,
          keyIdx,
          bytes: [merged.releaseUnits & 0xff, (merged.releaseUnits >> 8) & 0xff],
          prevBytes: [base.releaseUnits & 0xff, (base.releaseUnits >> 8) & 0xff],
          kind: 'u16',
          label: `Release k${keyIdx}`,
        });
      }
      if (merged.rtPressUnits !== base.rtPressUnits) {
        hallOps.push({
          sub: 0x02,
          keyIdx,
          bytes: [merged.rtPressUnits & 0xff, (merged.rtPressUnits >> 8) & 0xff],
          prevBytes: [base.rtPressUnits & 0xff, (base.rtPressUnits >> 8) & 0xff],
          kind: 'u16',
          label: `RT Press k${keyIdx}`,
        });
      }
      if (merged.rtReleaseUnits !== base.rtReleaseUnits) {
        hallOps.push({
          sub: 0x03,
          keyIdx,
          bytes: [merged.rtReleaseUnits & 0xff, (merged.rtReleaseUnits >> 8) & 0xff],
          prevBytes: [base.rtReleaseUnits & 0xff, (base.rtReleaseUnits >> 8) & 0xff],
          kind: 'u16',
          label: `RT Release k${keyIdx}`,
        });
      }
      if (merged.dksActuationUnits !== base.dksActuationUnits) {
        hallOps.push({
          sub: 0x04,
          keyIdx,
          bytes: [merged.dksActuationUnits & 0xff, (merged.dksActuationUnits >> 8) & 0xff],
          prevBytes: [base.dksActuationUnits & 0xff, (base.dksActuationUnits >> 8) & 0xff],
          kind: 'u16',
          label: `DKS Shallow k${keyIdx}`,
        });
      }
      if (merged.modTapDelay !== base.modTapDelay) {
        hallOps.push({
          sub: 0x05,
          keyIdx,
          bytes: [merged.modTapDelay & 0xff],
          prevBytes: [base.modTapDelay & 0xff],
          kind: 'u8',
          label: `MT Delay k${keyIdx}`,
        });
      }
      if (merged.bottomDeadzoneUnits !== base.bottomDeadzoneUnits) {
        hallOps.push({
          sub: 0x06,
          keyIdx,
          bytes: [merged.bottomDeadzoneUnits & 0xff, (merged.bottomDeadzoneUnits >> 8) & 0xff],
          prevBytes: [base.bottomDeadzoneUnits & 0xff, (base.bottomDeadzoneUnits >> 8) & 0xff],
          kind: 'u16',
          label: `Bottom DZ k${keyIdx}`,
        });
      }
      const oldModeByte = (base.mode & 0x07) | (base.rtEnabled ? 0x80 : 0);
      const modeByte = (merged.mode & 0x07) | (merged.rtEnabled ? 0x80 : 0);
      if (modeByte !== oldModeByte) {
        hallOps.push({
          sub: 0x07,
          keyIdx,
          bytes: [modeByte],
          prevBytes: [oldModeByte],
          kind: 'u8',
          label: `Mode k${keyIdx} = 0x${modeByte.toString(16)}`,
        });
      }
      if (merged.dksActions.some((v, idx) => v !== (base.dksActions[idx] ?? 0))) {
        hallOps.push({
          sub: 0x08,
          keyIdx,
          bytes: [...merged.dksActions],
          prevBytes: [
            base.dksActions[0] ?? 0,
            base.dksActions[1] ?? 0,
            base.dksActions[2] ?? 0,
            base.dksActions[3] ?? 0,
          ],
          kind: 'dks4',
          label: `DKS Actions k${keyIdx}`,
        });
      }
      if (merged.socdPartnerIdx !== base.socdPartnerIdx) {
        hallOps.push({
          sub: 0x09,
          keyIdx,
          bytes: [merged.socdPartnerIdx & 0xff],
          prevBytes: [base.socdPartnerIdx & 0xff],
          kind: 'u8',
          label: `SOCD Partner k${keyIdx} -> k${merged.socdPartnerIdx}`,
        });
      }
      if (merged.topDeadzoneUnits !== base.topDeadzoneUnits) {
        hallOps.push({
          sub: 0xfb,
          keyIdx,
          bytes: [merged.topDeadzoneUnits & 0xff],
          prevBytes: [base.topDeadzoneUnits & 0xff],
          kind: 'u8',
          label: `Top DZ k${keyIdx}`,
        });
      }
      if (merged.switchTypeId !== base.switchTypeId) {
        switchOps.push({
          sub: 0xfc,
          keyIdx,
          bytes: [merged.switchTypeId & 0xff],
          prevBytes: [base.switchTypeId & 0xff],
          kind: 'u8',
          label: `Switch Type k${keyIdx}`,
        });
      }
    }

    if (hallOps.length > 0) {
      await this.writeAndVerifyHallOps(hallOps);
    }
    if (switchOps.length > 0) {
      await this.writeAndVerifyHallOps(switchOps);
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

  async readDksKeyConfig(
    profile: number,
    keyIdx: number
  ): Promise<{
    dksActions: [number, number, number, number];
    slots: Record<1 | 2 | 3, number>;
  }> {
    // CMD 0xE5 sub 0x08 returns 4 bytes at res[0..3]; single-key CMD 0x8A writes 4 bytes at res[8..11] (FUN_08012ee4 L12365)
    const [rDks, rS1, rS2, rS3] = await this.transactBatch([
      { cmd: 0xe5, args: [0x08, 0, keyIdx & 0xff], note: `Read DKS Actions k${keyIdx}` },
      { cmd: 0x8a, args: [profile & 3, keyIdx & 0xff, 0, 1], note: `Read Action Slot S1 k${keyIdx}` },
      { cmd: 0x8a, args: [profile & 3, keyIdx & 0xff, 0, 2], note: `Read Action Slot S2 k${keyIdx}` },
      { cmd: 0x8a, args: [profile & 3, keyIdx & 0xff, 0, 3], note: `Read Action Slot S3 k${keyIdx}` },
    ]);
    const decodeSingleCode = (res: Uint8Array): number => {
      const code =
        ((res[8] ?? 0) |
          ((res[9] ?? 0) << 8) |
          ((res[10] ?? 0) << 16) |
          ((res[11] ?? 0) << 24)) >>>
        0;
      return code === 0xffffffff ? 0 : code;
    };
    return {
      dksActions: [rDks[0] ?? 0, rDks[1] ?? 0, rDks[2] ?? 0, rDks[3] ?? 0],
      slots: {
        1: decodeSingleCode(rS1),
        2: decodeSingleCode(rS2),
        3: decodeSingleCode(rS3),
      },
    };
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
    const items = Array.from({ length: 10 }, (_, chunk) => {
      const start = chunk * 56;
      const len = chunk === 9 ? 8 : 56;
      const commit = chunk === 9 ? 1 : 0;
      return {
        cmd: 0x10,
        args: [osIdx, fnLayerIdx, 0xff, chunk, len, commit],
        note: `Write ${osMode.toUpperCase()} Fn${fnLayerIdx + 1} #${chunk}${commit ? ' (commit)' : ''}`,
        dataOffset8: Array.from(raw.slice(start, start + len)),
      };
    });
    await this.sendBatch(items);
  }

  async readMacroSlot(slot: number): Promise<MacroSlot> {
    // CMD 0x8B (FUN_08012ee4 line 12386): flash addr = arg0 * 0x200 + arg1 * 0x40 + 0x0802B800
    // Each macro slot is 256B (0x100) => pair = slot >> 1, chunkBase = (slot & 1) * 4, 4 chunks x 64B
    const raw = new Uint8Array(256);
    const pair = (slot >> 1) & 0x1f;
    const chunkBase = (slot & 1) * 4;
    const chunks = await this.transactBatch(
      Array.from({ length: 4 }, (_, c) => ({
        cmd: 0x8b,
        args: [pair, chunkBase + c],
        note: `Read Macro M${slot + 1} #${c}`,
      }))
    );
    for (let c = 0; c < 4; c++) {
      raw.set(chunks[c].slice(0, 64), c * 64);
    }
    return decodeMacroSlot(slot, raw);
  }

  async writeMacroSlot(slot: number, repeatCount: number, events: MacroEvent[]): Promise<void> {
    // CMD 0x0B (FUN_08006ec4 + FUN_0800d1f4): slot is in 256B units!
    // Upload 256 bytes in 5 chunks: chunks 0..3 = 56B (0x38), chunk 4 = 32B (commit=1)
    const raw = encodeMacroSlot(repeatCount, events);
    const items = Array.from({ length: 5 }, (_, chunk) => {
      const start = chunk * 56;
      const len = chunk === 4 ? 32 : 56;
      const commit = chunk === 4 ? 1 : 0;
      return {
        cmd: 0x0b,
        args: [slot & 0x3f, chunk, len, commit],
        note: `Write Macro M${slot + 1} #${chunk}${commit ? ' (commit)' : ''}`,
        dataOffset8: Array.from(raw.slice(start, start + len)),
      };
    });
    await this.sendBatch(items);
  }

  async setLiveTravelStream(enabled: boolean, onEvent?: (ev: TelemetryEvent) => void): Promise<void> {
    this.telemetryCb = enabled ? onEvent ?? null : null;
    if (enabled && !this.link.hasTelemetry) {
      await this.link.ensureTelemetry((bytes) => this.handleReport5(bytes));
    }
    await this.sendOnly(0x1b, [enabled ? 1 : 0], enabled ? 'Enable Travel Stream' : 'Disable Travel Stream');
  }

  async readLiveAdcSnapshot(): Promise<Record<number, number>> {
    const out: Record<number, number> = {};
    const chunks = await this.transactBatch(
      Array.from({ length: 3 }, (_, chunk) => ({
        cmd: 0xe5,
        args: [0xff, 1, chunk],
        waitMs: 3,
      })),
      true
    );
    for (let chunk = 0; chunk < 3; chunk++) {
      const res = chunks[chunk];
      for (let i = 0; i < 32; i++) {
        const idx = chunk * 32 + i;
        if (idx < 90) out[idx] = res[i * 2] | (res[i * 2 + 1] << 8);
      }
    }
    return out;
  }

  async readLiveTravelSnapshot(): Promise<Record<number, number>> {
    const out: Record<number, number> = {};
    const chunks = await this.transactBatch(
      Array.from({ length: 3 }, (_, chunk) => ({
        cmd: 0xe5,
        args: [0xfe, 1, chunk],
        waitMs: 3,
      })),
      true
    );
    for (let chunk = 0; chunk < 3; chunk++) {
      const res = chunks[chunk];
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
