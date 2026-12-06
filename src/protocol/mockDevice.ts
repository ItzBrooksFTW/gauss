import {
  DEFAULT_MAC_FN_LAYER,
  DEFAULT_WIN_FN_LAYER,
  KNOB_ACTIONS,
  UK_ISO_KEYS,
  WASD_INDICES,
} from '../data/ukIsoLayout';
import { buildAkkoPacket } from './akkoV509';
import { decodeMacroSlot, encodeMacroSlot, textToMacroEvents } from './macroCodec';
import type {
  DeviceHardwareEvent,
  DeviceInfo,
  DeviceSettings,
  HardwareStateDelta,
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

function toHex(bytes: Uint8Array, limit = 18): string {
  const s = Array.from(bytes.slice(0, limit), (b) => b.toString(16).padStart(2, '0')).join(' ');
  return bytes.length > limit ? `${s} …` : s;
}

export class MockAkkoTransport implements KeyboardTransport {
  private connected = false;
  private logListeners = new Set<(e: PacketLogEntry) => void>();
  private seq = 1;
  private streamTimer: number | null = null;
  private liveTravel: Record<number, number> = {};
  private liveAdc: Record<number, number> = {};
  private macroFlash: Record<number, Uint8Array> = {};
  private state: KeyboardSnapshot;

  readonly isSimulator = true;

  constructor() {
    const keys: Record<number, KeyHallConfig> = {};
    const perKeyRgb: Record<number, RgbColor> = {};
    const baseMap: Record<number, number> = {};
    const fn1Map: Record<number, number> = {};
    const fn2Map: Record<number, number> = {};

    for (const k of UK_ISO_KEYS) {
      const isWasd = WASD_INDICES.includes(k.keyIdx);
      const isA = k.keyIdx === 9;
      const isD = k.keyIdx === 21;
      perKeyRgb[k.keyIdx] = isWasd
        ? { r: 245, g: 158, b: 11 }
        : k.category === 'nav'
          ? { r: 56, g: 189, b: 248 }
          : { r: 24, g: 28, b: 38 };
      keys[k.keyIdx] = {
        keyIdx: k.keyIdx,
        actuationUnits: isWasd ? 60 : 320,
        releaseUnits: isWasd ? 60 : 320,
        rtPressUnits: isWasd ? 30 : 60,
        rtReleaseUnits: isWasd ? 30 : 60,
        rtEnabled: isWasd,
        mode: isA || isD ? 7 : 0,
        topDeadzoneUnits: 0,
        bottomDeadzoneUnits: 20,
        socdPartnerIdx: isA ? 21 : isD ? 9 : 0xff,
        dksActuationUnits: 200,
        dksActions: [0, 0, 0, 0],
        modTapDelay: 40,
        switchTypeId: 0x18,
      };
      baseMap[k.keyIdx] = k.defaultCode;
      fn1Map[k.keyIdx] = DEFAULT_WIN_FN_LAYER[k.keyIdx] ?? 0;
      fn2Map[k.keyIdx] = DEFAULT_WIN_FN_LAYER[k.keyIdx] ?? 0;
      this.liveTravel[k.keyIdx] = 0;
      this.liveAdc[k.keyIdx] = 2680 + ((k.keyIdx * 37) % 240);
    }
    for (const knob of KNOB_ACTIONS) {
      baseMap[knob.keyIdx] = knob.defaultCode;
      fn1Map[knob.keyIdx] = 0;
      fn2Map[knob.keyIdx] = 0;
    }

    this.macroFlash[0] = encodeMacroSlot(1, textToMacroEvents('gg', 18));

    this.state = {
      info: {
        deviceId: 2704,
        firmwareVersion: 'V509 (Simulator)',
        protocolType: 'simulator',
        productName: 'Akko MOD007S V3 HE UK',
      },
      settings: {
        profile: 0,
        pollingRateCode: 0,
        osMode: 'win',
        activeFnLayer: 0,
        antiJitter: false,
        stabilizerLevel: 0,
        wasdArrowSwap: false,
        ledPowerOff: false,
        winLock: false,
        debounceMisc: 0,
      },
      rgb: {
        mode: 13,
        brightness: 3,
        speed: 2,
        colorPreset: 8,
        direction: 0,
        r: 245,
        g: 158,
        b: 11,
      },
      perKeyRgb,
      keys,
      keymaps: { base: baseMap, fn1: fn1Map, fn2: fn2Map },
      actionSlots: { 0: { ...baseMap }, 1: {}, 2: {}, 3: {} },
    };
  }

  get isConnected(): boolean {
    return this.connected;
  }

  onPacketLog(cb: (entry: PacketLogEntry) => void): () => void {
    this.logListeners.add(cb);
    return () => this.logListeners.delete(cb);
  }

  onHardwareEvent(_cb: (ev: DeviceHardwareEvent) => void): () => void {
    return () => undefined;
  }

  private log(dir: 'TX' | 'RX' | 'IN', cmd: number, args: number[], note: string, data8: number[] = []) {
    if (this.logListeners.size === 0) return;
    const pkt = buildAkkoPacket(cmd, args, data8);
    const entry: PacketLogEntry = {
      id: this.seq++,
      ts: Date.now(),
      dir,
      cmd: `0x${cmd.toString(16).toUpperCase().padStart(2, '0')}`,
      hex: toHex(pkt),
      note: `[SIM] ${note}`,
    };
    for (const cb of this.logListeners) cb(entry);
  }

  async connect(): Promise<DeviceInfo> {
    this.connected = true;
    this.log('TX', 0x8f, [], 'Get Device Info');
    return structuredClone(this.state.info);
  }

  async disconnect(): Promise<void> {
    if (this.streamTimer !== null) {
      window.clearInterval(this.streamTimer);
      this.streamTimer = null;
    }
    this.connected = false;
  }

  async readFullSnapshot(): Promise<KeyboardSnapshot> {
    this.log('RX', 0xe5, [0, 1, 0], 'Loaded 83-key V509 snapshot');
    return structuredClone(this.state);
  }

  async pollHardwareStateSilent(): Promise<HardwareStateDelta | null> {
    return null;
  }

  async setProfile(profile: number): Promise<void> {
    this.state.settings.profile = profile & 3;
    this.log('TX', 0x04, [profile & 3], `Set Profile ${profile}`);
  }

  async setPollingRate(code: number): Promise<void> {
    this.state.settings.pollingRateCode = code;
    this.log('TX', 0x03, [0, code], `Set Polling Rate code=${code}`);
  }

  async setKeyboardSettings(settings: DeviceSettings): Promise<void> {
    const osChanged = settings.osMode !== this.state.settings.osMode;
    this.state.settings = { ...settings };
    if (osChanged) {
      const defaults = settings.osMode === 'mac' ? DEFAULT_MAC_FN_LAYER : DEFAULT_WIN_FN_LAYER;
      const nextFn: Record<number, number> = {};
      for (const k of UK_ISO_KEYS) nextFn[k.keyIdx] = defaults[k.keyIdx] ?? 0;
      this.state.keymaps.fn1 = { ...nextFn };
      this.state.keymaps.fn2 = { ...nextFn };
    }
    this.log(
      'TX',
      0x09,
      [
        settings.osMode === 'mac' ? 1 : 0,
        settings.activeFnLayer & 1,
        settings.antiJitter ? 1 : 0,
        settings.stabilizerLevel,
        settings.wasdArrowSwap ? 1 : 0,
      ],
      'Set System / Fn Layer / RT Guard Settings'
    );
  }

  async setPowerFlags(ledPowerOff: boolean, _winLock: boolean): Promise<void> {
    this.state.settings.ledPowerOff = ledPowerOff;
    this.log('TX', 0x05, [ledPowerOff ? 1 : 0, 0], 'Set LED Power Cut');
  }

  async setRgb(rgb: RgbSettings): Promise<void> {
    this.state.rgb = { ...rgb, direction: rgb.direction ?? 0 };
    const optionByte = (((rgb.direction ?? 0) & 0x0f) << 4) | (rgb.colorPreset & 0x0f);
    this.log(
      'TX',
      0x07,
      [rgb.mode, rgb.speed, rgb.brightness, optionByte, rgb.r, rgb.g, rgb.b],
      `Set RGB mode=${rgb.mode} spd=${rgb.speed} br=${rgb.brightness} dir=${rgb.direction ?? 0}`
    );
  }

  async writePerKeyRgb(colors: Record<number, RgbColor>, slot = 0): Promise<void> {
    this.state.perKeyRgb = structuredClone(colors);
    this.log('TX', 0x0c, [slot, 0xff, 6, 48, 1], 'Write Per-Key RGB (384B commit)');
  }

  async writeKeyHallConfig(
    keyIndices: number[],
    patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>,
    currentKeys: Record<number, KeyHallConfig>
  ): Promise<void> {
    const entries: { keyIdx: number; base: KeyHallConfig; next: KeyHallConfig }[] = [];
    for (const keyIdx of keyIndices) {
      const base = currentKeys[keyIdx] ?? this.state.keys[keyIdx];
      if (!base) continue;
      entries.push({ keyIdx, base, next: { ...base, ...patch } });
    }
    await this.writeKeyHallBatch(entries);
  }

  async writeKeyHallBatch(
    entries: { keyIdx: number; base: KeyHallConfig; next: KeyHallConfig }[]
  ): Promise<void> {
    if (entries.length === 0) return;
    for (const { keyIdx, next } of entries) {
      if (this.state.keys[keyIdx]) {
        this.state.keys[keyIdx] = { ...next };
      }
    }
    this.log('TX', 0x65, [0, 0, entries[0]?.keyIdx ?? 0, 1], `Updated ${entries.length} key(s)`);
  }

  async readKeymapLayer(
    _profile: number,
    osMode: 'win' | 'mac',
    layer: KeymapLayerId
  ): Promise<Record<number, number>> {
    if (layer === 'base') {
      this.log('RX', 0x8a, [0, 0xff, 0, 0], 'Read Base Keymap');
    } else {
      const fnIdx = layer === 'fn2' ? 1 : 0;
      this.log('RX', 0x90, [osMode === 'mac' ? 1 : 0, fnIdx, 0xff, 0], `Read ${osMode.toUpperCase()} Fn${fnIdx + 1}`);
    }
    return structuredClone(this.state.keymaps[layer]);
  }

  async writeKeymapEntry(
    profile: number,
    osMode: 'win' | 'mac',
    layer: KeymapLayerId,
    keyIdx: number,
    code: number,
    _currentLayerMap: Record<number, number>
  ): Promise<void> {
    this.state.keymaps[layer][keyIdx] = code;
    if (layer === 'base') {
      this.state.actionSlots[0][keyIdx] = code;
      this.log('TX', 0x0a, [profile, keyIdx, 0, 4, 1, 0], `Remap Base k${keyIdx}`);
    } else {
      const fnIdx = layer === 'fn2' ? 1 : 0;
      this.log('TX', 0x10, [osMode === 'mac' ? 1 : 0, fnIdx, 0xff, 9, 8, 1], `Write ${osMode.toUpperCase()} Fn${fnIdx + 1} k${keyIdx}`);
    }
  }

  async writeActionSlotKey(
    profile: number,
    slot: 0 | 1 | 2 | 3,
    keyIdx: number,
    code: number
  ): Promise<void> {
    this.state.actionSlots[slot][keyIdx] = code;
    if (slot === 0) this.state.keymaps.base[keyIdx] = code;
    this.log('TX', 0x0a, [profile, keyIdx, 0, 4, 1, slot], `Action Slot S${slot} k${keyIdx}`);
  }

  async readDksKeyConfig(
    _profile: number,
    keyIdx: number
  ): Promise<{
    dksActions: [number, number, number, number];
    slots: Record<1 | 2 | 3, number>;
  }> {
    const cfg = this.state.keys[keyIdx];
    const actions: [number, number, number, number] = cfg
      ? [...cfg.dksActions]
      : [0, 0, 0, 0];
    this.log('RX', 0xe5, [0x08, 0, keyIdx], `Read DKS Actions k${keyIdx}`);
    return {
      dksActions: actions,
      slots: {
        1: this.state.actionSlots[1][keyIdx] ?? 0,
        2: this.state.actionSlots[2][keyIdx] ?? 0,
        3: this.state.actionSlots[3][keyIdx] ?? 0,
      },
    };
  }

  async readMacroSlot(slot: number): Promise<MacroSlot> {
    const raw = this.macroFlash[slot] ?? new Uint8Array(256);
    this.log('RX', 0x8b, [slot >> 1, (slot & 1) * 4], `Read Macro M${slot + 1}`);
    return decodeMacroSlot(slot, raw);
  }

  async writeMacroSlot(slot: number, repeatCount: number, events: MacroEvent[]): Promise<void> {
    this.macroFlash[slot] = encodeMacroSlot(repeatCount, events);
    this.log('TX', 0x0b, [slot, 4, 32, 1], `Write Macro M${slot + 1} (${events.length} events)`);
  }

  async setLiveTravelStream(enabled: boolean, onEvent?: (ev: TelemetryEvent) => void): Promise<void> {
    if (this.streamTimer !== null) {
      window.clearInterval(this.streamTimer);
      this.streamTimer = null;
    }
    this.log('TX', 0x1b, [enabled ? 1 : 0], enabled ? 'Start Travel Stream' : 'Stop Travel Stream');
    if (enabled && onEvent) {
      const demoKeys = [14, 9, 15, 21];
      const startMs = performance.now();
      let prevIdx = -1;
      this.streamTimer = window.setInterval(() => {
        if (document.hidden) return;
        const phase = ((performance.now() - startMs) / 1000) * 4.2;
        const activeIdx = demoKeys[Math.floor(phase / (Math.PI * 2)) % demoKeys.length];
        if (prevIdx !== -1 && prevIdx !== activeIdx) {
          this.liveTravel[prevIdx] = 0;
          onEvent({ keyIdx: prevIdx, travelUnits: 0 });
        }
        prevIdx = activeIdx;
        const wave = Math.max(0, Math.sin(phase));
        const units = Math.round(wave * 680);
        this.liveTravel[activeIdx] = units;
        onEvent({ keyIdx: activeIdx, travelUnits: units });
      }, 16);
    }
  }

  async readLiveAdcSnapshot(): Promise<Record<number, number>> {
    const out: Record<number, number> = {};
    for (const k of UK_ISO_KEYS) {
      const base = this.liveAdc[k.keyIdx] ?? 2700;
      const travelDrop = Math.round(((this.liveTravel[k.keyIdx] ?? 0) / 700) * 650);
      const noise = Math.round((Math.random() - 0.5) * 6);
      out[k.keyIdx] = Math.max(1200, base - travelDrop + noise);
    }
    return out;
  }

  async readLiveTravelSnapshot(): Promise<Record<number, number>> {
    return { ...this.liveTravel };
  }

  async setTopCalibration(active: boolean): Promise<void> {
    this.log('TX', 0x1c, [active ? 1 : 0], active ? 'Start Top Calibration' : 'Commit Top Calibration');
  }

  async setBottomCalibration(active: boolean): Promise<void> {
    this.log('TX', 0x1e, [active ? 1 : 0], active ? 'Start Bottom Calibration' : 'Commit Bottom Calibration');
  }

  async factoryReset(): Promise<void> {
    this.log('TX', 0x01, [], 'Factory Reset (Simulated)');
  }

  async rebootToBootloader(): Promise<void> {
    this.log('TX', 0x7f, [0x55, 0xaa, 0x55, 0xaa], 'Reboot to Bootloader (Simulated)');
  }
}
