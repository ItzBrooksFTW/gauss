import type { HidLink, HidTransactRequest } from '../desktopHid';
import type { BatteryStatus, ConnectionType } from '../types';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface DongleF7Status {
  isCanRead: boolean;
  keyboardBattery: number;
  mouseBattery: number;
  keyboardOnline: boolean;
  mouseOnline: boolean;
  isCanSend: boolean;
  deviceMask: number;
  isRfBoot: boolean;
}

export interface LegacyDongleFbStatus {
  isCanRead: boolean;
  battery: number;
  online: boolean;
  isCanWrite: boolean;
}

export interface WirelessBatterySource {
  readonly connectionType: '24g' | 'bt';
  getLatestBattery(): BatteryStatus | null;
  refreshBattery(): Promise<BatteryStatus | null>;
  onBatteryChange(cb: (status: BatteryStatus) => void): () => void;
  setPowerSave?(powerSave: boolean): void;
  startPolling(): void;
  stopPolling(): void;
}

/**
 * Parse 2.4 GHz dongle status response to CMD 0xF7 (247).
 * Verified from Akko Cloud Driver web.akkogear.com/js/db09bebc.js (`___dongleCheck24GStatusByF7`):
 * - res[0] === 1: response buffer ready to read (`isCanRead`)
 * - res[1]: keyboard battery level (0..100)
 * - res[2]: mouse battery level (0..100)
 * - res[3] === 0: keyboard online (1 = asleep/offline)
 * - res[4] === 0: mouse online
 * - res[5] === 1: dongle ready to accept send (`isCanSend`)
 * - res[6]: paired device mask (1 = keyboard, 2 = mouse, 3 = both)
 * - res[8] === 1: RF bootloader mode
 */
export function parseDongleF7Response(res: Uint8Array): DongleF7Status | null {
  if (res.length < 9) return null;
  const mask = res[6] ?? 0;
  if (mask !== 1 && mask !== 2 && mask !== 3) return null;
  const hasKb = mask === 1 || mask === 3;
  const hasMouse = mask === 2 || mask === 3;
  return {
    isCanRead: res[0] === 1,
    keyboardBattery: Math.max(0, Math.min(100, res[1] ?? 0)),
    mouseBattery: Math.max(0, Math.min(100, res[2] ?? 0)),
    keyboardOnline: hasKb && res[3] === 0,
    mouseOnline: hasMouse && res[4] === 0,
    isCanSend: res[5] === 1,
    deviceMask: mask,
    isRfBoot: res[8] === 1,
  };
}

/**
 * Check if a 0xFD (253) probe indicates a legacy yc3121 2.4 GHz dongle (`res[0]=0xAA, res[1]=0x55`).
 */
export function isLegacyDongleFdMatch(res: Uint8Array): boolean {
  return res.length >= 2 && res[0] === 0xaa && res[1] === 0x55;
}

/**
 * Parse legacy 2.4 GHz dongle status response to CMD 0xFB (251).
 * Verified from Akko Cloud Driver (`___check24GStatusByFB`):
 * - res[0] === 1: isCanRead
 * - res[1]: battery (0..100)
 * - res[2] === 0: online
 * - res[3] === 1: isCanWrite
 */
export function parseLegacyDongleFbResponse(res: Uint8Array): LegacyDongleFbStatus | null {
  if (res.length < 4) return null;
  return {
    isCanRead: res[0] === 1,
    battery: Math.max(0, Math.min(100, res[1] ?? 0)),
    online: res[2] === 0,
    isCanWrite: res[3] === 1,
  };
}

function makeRawPacket(bytes: number[]): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(new ArrayBuffer(64));
  for (let i = 0; i < bytes.length && i < 64; i++) {
    buf[i] = bytes[i] & 0xff;
  }
  return buf;
}

const PKT_F6_KEYBOARD = makeRawPacket([0xf6, 0x0a]);
const PKT_F7_STATUS = makeRawPacket([0xf7]);
const PKT_FC_NOTICE_READ = makeRawPacket([0xfc]);
const PKT_FB_LEGACY_STATUS = makeRawPacket([0xfb]);
const PKT_FD_LEGACY_CHECK = makeRawPacket([0xfd]);

/**
 * Wraps an open 0xFFFF:0x02 Feature Report HidLink for an Akko/Rongyuan 2.4 GHz wireless dongle.
 * Handles 0xF7/0xF6/0xFC (ry5088) and 0xFD/0xFB (legacy yc3121) framing transparently while
 * tracking live keyboard battery % and online/sleep state with zero idle CPU when hidden.
 */
export class DongleHidLink implements HidLink, WirelessBatterySource {
  readonly connectionType: '24g' = '24g';
  private readonly inner: HidLink;
  private readonly legacyFbMode: boolean;
  private keyboardSelected = false;
  private inFlightOps = 0;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private visibilityBound = false;
  private latestBattery: BatteryStatus | null = null;
  private powerSaveFlag = false;
  private batteryListeners = new Set<(status: BatteryStatus) => void>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(inner: HidLink, opts?: { legacyFbMode?: boolean; initialBattery?: BatteryStatus | null }) {
    this.inner = inner;
    this.legacyFbMode = Boolean(opts?.legacyFbMode);
    if (opts?.initialBattery) {
      this.latestBattery = { ...opts.initialBattery };
    }
  }

  get isOpen(): boolean {
    return this.inner.isOpen;
  }
  get productName(): string {
    return this.inner.productName;
  }
  get hasTelemetry(): boolean {
    return this.inner.hasTelemetry;
  }
  get vid(): number | undefined {
    return this.inner.vid;
  }
  get pid(): number | undefined {
    return this.inner.pid;
  }
  get devId(): number | undefined {
    return this.inner.devId;
  }
  get batterySource(): WirelessBatterySource {
    return this;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  private emitBattery(level: number | null, online: boolean): BatteryStatus {
    const next: BatteryStatus = {
      level: level !== null ? Math.max(0, Math.min(100, Math.round(level))) : this.latestBattery?.level ?? null,
      online,
      powerSave: this.powerSaveFlag,
      connectionType: '24g',
      updatedAt: Date.now(),
    };
    const changed =
      !this.latestBattery ||
      this.latestBattery.level !== next.level ||
      this.latestBattery.online !== next.online ||
      this.latestBattery.powerSave !== next.powerSave;
    this.latestBattery = next;
    if (changed) {
      for (const cb of this.batteryListeners) {
        try {
          cb(next);
        } catch {
          // ignore listener errors
        }
      }
    }
    return next;
  }

  setPowerSave(powerSave: boolean): void {
    if (this.powerSaveFlag === powerSave) return;
    this.powerSaveFlag = powerSave;
    if (this.latestBattery) {
      this.emitBattery(this.latestBattery.level, this.latestBattery.online);
    }
  }

  getLatestBattery(): BatteryStatus | null {
    return this.latestBattery;
  }

  onBatteryChange(cb: (status: BatteryStatus) => void): () => void {
    this.batteryListeners.add(cb);
    if (this.latestBattery) {
      try {
        cb(this.latestBattery);
      } catch {
        // ignore
      }
    }
    return () => this.batteryListeners.delete(cb);
  }

  private async rawCommonFeature(pkt: Uint8Array<ArrayBuffer>, waitMs = 10): Promise<Uint8Array> {
    if (this.inner.transactFeatureReport) {
      return this.inner.transactFeatureReport(0, pkt, waitMs, null);
    }
    await this.inner.sendFeatureReport(0, pkt);
    if (waitMs > 0) await sleep(waitMs);
    return this.inner.receiveFeatureReport(0);
  }

  private async queryStatusRaw(): Promise<{
    isCanSend: boolean;
    isCanRead: boolean;
    online: boolean;
    battery: number | null;
  }> {
    if (this.legacyFbMode) {
      const res = await this.rawCommonFeature(PKT_FB_LEGACY_STATUS, 10);
      const parsed = parseLegacyDongleFbResponse(res);
      if (!parsed) {
        this.keyboardSelected = false;
        return { isCanSend: false, isCanRead: false, online: false, battery: null };
      }
      if (!parsed.online) {
        this.keyboardSelected = false;
      }
      this.emitBattery(parsed.battery, parsed.online);
      return {
        isCanSend: parsed.isCanWrite,
        isCanRead: parsed.isCanRead,
        online: parsed.online,
        battery: parsed.battery,
      };
    }

    const res = await this.rawCommonFeature(PKT_F7_STATUS, 10);
    const parsed = parseDongleF7Response(res);
    if (!parsed) {
      this.keyboardSelected = false;
      return { isCanSend: false, isCanRead: false, online: false, battery: null };
    }
    if (!parsed.keyboardOnline) {
      this.keyboardSelected = false;
    }
    this.emitBattery(parsed.keyboardBattery, parsed.keyboardOnline);
    return {
      isCanSend: parsed.isCanSend,
      isCanRead: parsed.isCanRead,
      online: parsed.keyboardOnline,
      battery: parsed.keyboardBattery,
    };
  }

  async refreshBattery(): Promise<BatteryStatus | null> {
    if (!this.inner.isOpen) return this.latestBattery;
    return this.enqueue(async () => {
      if (!this.inner.isOpen) return this.latestBattery;
      try {
        await this.queryStatusRaw();
      } catch {
        // transient HID error while waking/sleeping
      }
      return this.latestBattery;
    });
  }

  private handleVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
    } else if (this.inner.isOpen) {
      void this.refreshBattery();
      this.ensureInterval();
    }
  };

  private ensureInterval(): void {
    if (this.pollTimer || !this.inner.isOpen) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    this.pollTimer = setInterval(() => {
      if (this.inFlightOps > 0 || !this.inner.isOpen) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      void this.refreshBattery();
    }, 10_000);
  }

  startPolling(): void {
    if (!this.visibilityBound && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityBound = true;
    }
    this.ensureInterval();
  }

  stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.visibilityBound && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityBound = false;
    }
  }

  private async waitCanSend(): Promise<boolean> {
    for (let i = 0; i < 6; i++) {
      const st = await this.queryStatusRaw();
      if (st.isCanSend) {
        if (!this.legacyFbMode && !this.keyboardSelected) {
          await sleep(10);
          await this.inner.sendFeatureReport(0, PKT_F6_KEYBOARD);
          this.keyboardSelected = true;
        }
        return true;
      }
      await sleep(80);
    }
    this.keyboardSelected = false;
    return false;
  }

  private async waitCanRead(): Promise<boolean> {
    for (let i = 0; i < 6; i++) {
      const st = await this.queryStatusRaw();
      if (st.isCanRead) {
        if (!this.legacyFbMode) {
          await sleep(10);
          await this.inner.sendFeatureReport(0, PKT_FC_NOTICE_READ);
        }
        return true;
      }
      await sleep(80);
    }
    this.keyboardSelected = false;
    return false;
  }

  async open(onReport5: (bytes: Uint8Array) => void, opts?: Parameters<HidLink['open']>[1]): Promise<void> {
    await this.inner.open(onReport5, opts);
    this.keyboardSelected = false;
    await this.refreshBattery();
    this.startPolling();
  }

  setReportHandler(onReport5: (bytes: Uint8Array) => void): void {
    this.inner.setReportHandler?.(onReport5);
  }

  async ensureTelemetry(onReport5: (bytes: Uint8Array) => void): Promise<void> {
    await this.inner.ensureTelemetry(onReport5);
  }

  async sendFeatureReport(reportId: number, data: Uint8Array<ArrayBuffer>): Promise<void> {
    return this.enqueue(async () => {
      this.inFlightOps++;
      try {
        const ok = await this.waitCanSend();
        if (!ok) {
          throw new Error('2.4 GHz keyboard is asleep or busy — press any key to wake it.');
        }
        await sleep(10);
        await this.inner.sendFeatureReport(reportId, data);
      } finally {
        this.inFlightOps--;
      }
    });
  }

  async receiveFeatureReport(reportId: number): Promise<Uint8Array> {
    return this.enqueue(async () => {
      this.inFlightOps++;
      try {
        const ok = await this.waitCanRead();
        if (!ok) {
          throw new Error('2.4 GHz keyboard did not respond — it may have entered sleep mode.');
        }
        await sleep(10);
        return await this.inner.receiveFeatureReport(reportId);
      } finally {
        this.inFlightOps--;
      }
    });
  }

  async transactFeatureReport(
    reportId: number,
    data: Uint8Array<ArrayBuffer>,
    waitMs: number,
    expectEchoCmd?: number | null
  ): Promise<Uint8Array> {
    return this.enqueue(async () => {
      this.inFlightOps++;
      try {
        const maxAttempts = expectEchoCmd != null ? 3 : 1;
        let lastRes: Uint8Array = new Uint8Array(64);
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          const canSend = await this.waitCanSend();
          if (!canSend) {
            throw new Error('2.4 GHz keyboard is asleep or busy — press any key to wake it.');
          }
          await sleep(10);
          await this.inner.sendFeatureReport(reportId, data);
          if (waitMs > 0) await sleep(Math.max(15, waitMs));
          const canRead = await this.waitCanRead();
          if (!canRead) {
            if (attempt < maxAttempts) {
              await sleep(60);
              continue;
            }
            throw new Error('2.4 GHz keyboard did not respond — press any key to wake it.');
          }
          await sleep(10);
          lastRes = await this.inner.receiveFeatureReport(reportId);
          if (expectEchoCmd == null || lastRes[0] === expectEchoCmd) {
            return lastRes;
          }
          await sleep(40);
        }
        if (expectEchoCmd != null && lastRes[0] !== expectEchoCmd) {
          throw new Error(
            `Stale HID response for 0x${expectEchoCmd.toString(16).toUpperCase().padStart(2, '0')} (got 0x${(lastRes[0] ?? 0).toString(16).toUpperCase().padStart(2, '0')})`
          );
        }
        return lastRes;
      } finally {
        this.inFlightOps--;
      }
    });
  }

  async transactFeatureBatch(
    reportId: number,
    requests: HidTransactRequest[]
  ): Promise<Uint8Array[]> {
    const out: Uint8Array[] = [];
    for (const req of requests) {
      out.push(
        await this.transactFeatureReport(reportId, req.data, req.waitMs, req.expectEchoCmd)
      );
    }
    return out;
  }

  async sendFeatureBatch(
    reportId: number,
    packets: Uint8Array<ArrayBuffer>[],
    interDelayMs: number,
    finalDelayMs: number
  ): Promise<void> {
    for (let i = 0; i < packets.length; i++) {
      await this.sendFeatureReport(reportId, packets[i]);
      if (i + 1 < packets.length && interDelayMs > 0) {
        await sleep(interDelayMs);
      }
    }
    if (finalDelayMs > 0) await sleep(finalDelayMs);
  }

  async close(): Promise<void> {
    this.stopPolling();
    this.keyboardSelected = false;
    await this.inner.close();
  }
}

/**
 * Probe an already-open HID link to determine whether it is a 2.4 GHz dongle (`0xF7` or legacy `0xFD`/`0xFB`),
 * returning the initial battery status and dongle mode without mutating the keyboard.
 */
export async function probeDongleLink(
  link: HidLink
): Promise<{ isDongle: boolean; legacyFbMode: boolean; status: BatteryStatus | null }> {
  const sendAndRead = async (pkt: Uint8Array<ArrayBuffer>): Promise<Uint8Array> => {
    if (link.transactFeatureReport) {
      return link.transactFeatureReport(0, pkt, 12, null);
    }
    await link.sendFeatureReport(0, pkt);
    await sleep(12);
    return link.receiveFeatureReport(0);
  };

  try {
    const resF7 = await sendAndRead(PKT_F7_STATUS);
    const f7 = parseDongleF7Response(resF7);
    if (f7) {
      return {
        isDongle: true,
        legacyFbMode: false,
        status: {
          level: f7.keyboardBattery,
          online: f7.keyboardOnline,
          connectionType: '24g',
          updatedAt: Date.now(),
        },
      };
    }
  } catch {
    // try legacy probe
  }

  try {
    const resFd = await sendAndRead(PKT_FD_LEGACY_CHECK);
    if (isLegacyDongleFdMatch(resFd)) {
      const resFb = await sendAndRead(PKT_FB_LEGACY_STATUS);
      const fb = parseLegacyDongleFbResponse(resFb);
      return {
        isDongle: true,
        legacyFbMode: true,
        status: fb
          ? {
              level: fb.battery,
              online: fb.online,
              connectionType: '24g',
              updatedAt: Date.now(),
            }
          : null,
      };
    }
  } catch {
    // not a legacy dongle
  }

  return { isDongle: false, legacyFbMode: false, status: null };
}

/**
 * Wraps an open Bluetooth vendor HID link (UsagePage 0xFF55/0xFF66, Usage 0x0202)
 * using Akko/Rongyuan's Output/Input Report protocol (`0x55` command framing, `0x77` battery poll,
 * `0x88` sleep notice, `0x66` hardware notifications).
 */
export class BluetoothHidLink implements HidLink, WirelessBatterySource {
  readonly connectionType: 'bt' = 'bt';
  private readonly inner: HidLink;
  private readonly outputReportId: number;
  private report5Handler: (bytes: Uint8Array) => void = () => {};
  private pendingReads: Uint8Array[] = [];
  private readResolvers: Array<(bytes: Uint8Array) => void> = [];
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private visibilityBound = false;
  private inFlightOps = 0;
  private latestBattery: BatteryStatus | null = null;
  private powerSaveFlag = false;
  private batteryListeners = new Set<(status: BatteryStatus) => void>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    inner: HidLink,
    opts?: { outputReportId?: number; initialBattery?: BatteryStatus | null }
  ) {
    this.inner = inner;
    this.outputReportId = opts?.outputReportId ?? 0;
    if (opts?.initialBattery) {
      this.latestBattery = { ...opts.initialBattery };
    }
    this.attachInputDecoder();
  }

  get isOpen(): boolean {
    return this.inner.isOpen;
  }
  get productName(): string {
    return this.inner.productName;
  }
  get hasTelemetry(): boolean {
    return false;
  }
  get vid(): number | undefined {
    return this.inner.vid;
  }
  get pid(): number | undefined {
    return this.inner.pid;
  }
  get devId(): number | undefined {
    return this.inner.devId;
  }
  get batterySource(): WirelessBatterySource {
    return this;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  private emitBattery(level: number | null, online: boolean): BatteryStatus {
    const next: BatteryStatus = {
      level: level !== null ? Math.max(0, Math.min(100, Math.round(level))) : this.latestBattery?.level ?? null,
      online,
      powerSave: this.powerSaveFlag,
      connectionType: 'bt',
      updatedAt: Date.now(),
    };
    const changed =
      !this.latestBattery ||
      this.latestBattery.level !== next.level ||
      this.latestBattery.online !== next.online ||
      this.latestBattery.powerSave !== next.powerSave;
    this.latestBattery = next;
    if (changed) {
      for (const cb of this.batteryListeners) {
        try {
          cb(next);
        } catch {
          // ignore
        }
      }
    }
    return next;
  }

  private attachInputDecoder(): void {
    this.inner.setRawInputHandler?.((_reportId: number, payload: Uint8Array) => {
      if (payload.length === 0) return;
      const tag = payload[0];
      if (tag === 0x55) {
        const rawBody = payload.slice(1);
        let body: Uint8Array;
        if (rawBody.length >= 64) {
          body = rawBody;
        } else {
          // Some BLE GATT input reports are 64 bytes total (1B 0x55 tag + 63B body);
          // zero-pad to 64 bytes so chunk decoders never drop the final slot.
          body = new Uint8Array(64);
          body.set(rawBody, 0);
        }
        const resolver = this.readResolvers.shift();
        if (resolver) {
          resolver(body);
        } else {
          this.pendingReads.push(body);
          if (this.pendingReads.length > 8) this.pendingReads.shift();
        }
      } else if (tag === 0x77) {
        const bat = payload[1] ?? 0;
        this.emitBattery(bat, true);
      } else if (tag === 0x88) {
        this.emitBattery(this.latestBattery?.level ?? null, false);
      } else if (tag === 0x66) {
        this.report5Handler(payload.slice(1));
      }
    });
  }

  setPowerSave(powerSave: boolean): void {
    if (this.powerSaveFlag === powerSave) return;
    this.powerSaveFlag = powerSave;
    if (this.latestBattery) {
      this.emitBattery(this.latestBattery.level, this.latestBattery.online);
    }
  }

  getLatestBattery(): BatteryStatus | null {
    return this.latestBattery;
  }

  onBatteryChange(cb: (status: BatteryStatus) => void): () => void {
    this.batteryListeners.add(cb);
    if (this.latestBattery) {
      try {
        cb(this.latestBattery);
      } catch {
        // ignore
      }
    }
    return () => this.batteryListeners.delete(cb);
  }

  private async sendBtOutput(bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    if (!this.inner.sendOutputReport) {
      throw new Error('Bluetooth output reports are not supported by this HID link.');
    }
    await this.inner.sendOutputReport(this.outputReportId, bytes);
  }

  async refreshBattery(): Promise<BatteryStatus | null> {
    if (!this.inner.isOpen) return this.latestBattery;
    return this.enqueue(async () => {
      if (!this.inner.isOpen) return this.latestBattery;
      try {
        const pollPkt = makeRawPacket([0x77]);
        await this.sendBtOutput(pollPkt);
        await sleep(160);
      } catch {
        // transient BT write error
      }
      return this.latestBattery;
    });
  }

  private handleVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
    } else if (this.inner.isOpen) {
      void this.refreshBattery();
      this.ensureInterval();
    }
  };

  private ensureInterval(): void {
    if (this.pollTimer || !this.inner.isOpen) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    this.pollTimer = setInterval(() => {
      if (this.inFlightOps > 0 || !this.inner.isOpen) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      void this.refreshBattery();
    }, 15_000);
  }

  startPolling(): void {
    if (!this.visibilityBound && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityBound = true;
    }
    this.ensureInterval();
  }

  stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.visibilityBound && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityBound = false;
    }
  }

  async open(onReport5: (bytes: Uint8Array) => void, opts?: Parameters<HidLink['open']>[1]): Promise<void> {
    this.report5Handler = onReport5;
    await this.inner.open(onReport5, opts);
    this.attachInputDecoder();
    await this.refreshBattery();
    this.startPolling();
  }

  setReportHandler(onReport5: (bytes: Uint8Array) => void): void {
    this.report5Handler = onReport5;
  }

  async ensureTelemetry(onReport5: (bytes: Uint8Array) => void): Promise<void> {
    this.report5Handler = onReport5;
  }

  private frameBtCommand(data: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
    // Verified from db09bebc.js: BLE framing is [0x55, ...cmd64] (65 bytes);
    // hidTransport / native hid.rs pads or trims to the HID output report's exact byte length.
    const framed = new Uint8Array(new ArrayBuffer(65));
    framed[0] = 0x55;
    const copyLen = Math.min(data.length, 64);
    framed.set(data.subarray(0, copyLen), 1);
    return framed;
  }

  private waitForNextBtRead(timeoutMs = 1500): Promise<Uint8Array> {
    const buffered = this.pendingReads.shift();
    if (buffered) return Promise.resolve(buffered);
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        const idx = this.readResolvers.indexOf(onData);
        if (idx >= 0) this.readResolvers.splice(idx, 1);
        reject(new Error('Bluetooth keyboard did not respond in time — make sure it is awake and connected.'));
      }, timeoutMs);
      const onData = (bytes: Uint8Array) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(bytes);
      };
      this.readResolvers.push(onData);
    });
  }

  async sendFeatureReport(_reportId: number, data: Uint8Array<ArrayBuffer>): Promise<void> {
    return this.enqueue(async () => {
      this.inFlightOps++;
      try {
        this.pendingReads = [];
        await this.sendBtOutput(this.frameBtCommand(data));
        await sleep(90);
      } finally {
        this.inFlightOps--;
      }
    });
  }

  async receiveFeatureReport(_reportId: number): Promise<Uint8Array> {
    return this.enqueue(async () => {
      this.inFlightOps++;
      try {
        return await this.waitForNextBtRead(1500);
      } finally {
        this.inFlightOps--;
      }
    });
  }

  async transactFeatureReport(
    _reportId: number,
    data: Uint8Array<ArrayBuffer>,
    waitMs: number,
    expectEchoCmd?: number | null
  ): Promise<Uint8Array> {
    return this.enqueue(async () => {
      this.inFlightOps++;
      try {
        const maxAttempts = expectEchoCmd != null ? 3 : 1;
        let lastRes: Uint8Array = new Uint8Array(64);
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          this.pendingReads = [];
          await this.sendBtOutput(this.frameBtCommand(data));
          if (waitMs > 0) await sleep(Math.min(120, Math.max(40, waitMs)));
          try {
            lastRes = await this.waitForNextBtRead(1500);
            if (expectEchoCmd == null || lastRes[0] === expectEchoCmd) {
              return lastRes;
            }
          } catch (err) {
            if (attempt >= maxAttempts) throw err;
          }
          await sleep(100);
        }
        if (expectEchoCmd != null && lastRes[0] !== expectEchoCmd) {
          throw new Error(
            `Stale HID response for 0x${expectEchoCmd.toString(16).toUpperCase().padStart(2, '0')} (got 0x${(lastRes[0] ?? 0).toString(16).toUpperCase().padStart(2, '0')})`
          );
        }
        return lastRes;
      } finally {
        this.inFlightOps--;
      }
    });
  }

  async transactFeatureBatch(
    reportId: number,
    requests: HidTransactRequest[]
  ): Promise<Uint8Array[]> {
    const out: Uint8Array[] = [];
    for (const req of requests) {
      out.push(
        await this.transactFeatureReport(reportId, req.data, req.waitMs, req.expectEchoCmd)
      );
    }
    return out;
  }

  async sendFeatureBatch(
    reportId: number,
    packets: Uint8Array<ArrayBuffer>[],
    interDelayMs: number,
    finalDelayMs: number
  ): Promise<void> {
    for (let i = 0; i < packets.length; i++) {
      await this.sendFeatureReport(reportId, packets[i]);
      if (i + 1 < packets.length && interDelayMs > 0) {
        await sleep(Math.max(40, interDelayMs));
      }
    }
    if (finalDelayMs > 0) await sleep(finalDelayMs);
  }

  async close(): Promise<void> {
    this.stopPolling();
    this.pendingReads = [];
    this.readResolvers = [];
    await this.inner.close();
  }
}

export function getLinkConnectionType(link: HidLink): ConnectionType {
  return link.connectionType ?? 'usb';
}
