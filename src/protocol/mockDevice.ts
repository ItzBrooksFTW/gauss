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

interface MockProfileBank {
  keys: Record<number, KeyHallConfig>;
  rgb: RgbSettings;
  perKeyRgb: Record<number, RgbColor>;
  baseMap: Record<number, number>;
  actionSlots: Record<0 | 1 | 2 | 3, Record<number, number>>;
}

export class MockAkkoTransport implements KeyboardTransport {
  private connected = false;
  private logListeners = new Set<(e: PacketLogEntry) => void>();
  private seq = 1;
  private streamTimer: number | null = null;
  private rampTimer: number | null = null;
  private streamCallback: ((ev: TelemetryEvent) => void) | null = null;
  private streamActive = false;
  private demoInteractive = false;
  private interactivePressed = new Set<number>();
  private autoPrevIdx = -1;
  private liveTravel: Record<number, number> = {};
  private liveAdc: Record<number, number> = {};
  private macroFlash: Record<number, Uint8Array> = {};
  private profileBanks: MockProfileBank[] = [];
  private fnByOs: Record<'win' | 'mac', { fn1: Record<number, number>; fn2: Record<number, number> }> = {
    win: { fn1: {}, fn2: {} },
    mac: { fn1: {}, fn2: {} },
  };
  private state!: KeyboardSnapshot;

  readonly isSimulator = true;

  constructor() {
    this.initFactoryState();
  }

  private buildProfileBank(profileIndex: number): MockProfileBank {
    const keys: Record<number, KeyHallConfig> = {};
    const perKeyRgb: Record<number, RgbColor> = {};
    const baseMap: Record<number, number> = {};

    for (const k of UK_ISO_KEYS) {
      const isWasd = WASD_INDICES.includes(k.keyIdx);
      const isA = k.keyIdx === 9;
      const isD = k.keyIdx === 21;
      const useGamingPreset = profileIndex === 0;
      perKeyRgb[k.keyIdx] = isWasd
        ? { r: 245, g: 158, b: 11 }
        : k.category === 'nav'
          ? { r: 56, g: 189, b: 248 }
          : { r: 24, g: 28, b: 38 };
      keys[k.keyIdx] = {
        keyIdx: k.keyIdx,
        actuationUnits: useGamingPreset && isWasd ? 60 : 320,
        releaseUnits: useGamingPreset && isWasd ? 60 : 320,
        rtPressUnits: useGamingPreset && isWasd ? 30 : 60,
        rtReleaseUnits: useGamingPreset && isWasd ? 30 : 60,
        rtEnabled: useGamingPreset && isWasd,
        mode: useGamingPreset && (isA || isD) ? 7 : 0,
        topDeadzoneUnits: 0,
        bottomDeadzoneUnits: 20,
        socdPartnerIdx: useGamingPreset ? (isA ? 21 : isD ? 9 : 0xff) : 0xff,
        dksActuationUnits: 200,
        dksActions: [0, 0, 0, 0],
        modTapDelay: 40,
        switchTypeId: 0x18,
      };
      baseMap[k.keyIdx] = k.defaultCode;
      this.liveTravel[k.keyIdx] = 0;
      this.liveAdc[k.keyIdx] = 2680 + ((k.keyIdx * 37) % 240);
    }
    for (const knob of KNOB_ACTIONS) {
      baseMap[knob.keyIdx] = knob.defaultCode;
    }

    return {
      keys,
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
      baseMap,
      actionSlots: { 0: { ...baseMap }, 1: {}, 2: {}, 3: {} },
    };
  }

  private buildDefaultFnLayer(osMode: 'win' | 'mac'): Record<number, number> {
    const defaults = osMode === 'mac' ? DEFAULT_MAC_FN_LAYER : DEFAULT_WIN_FN_LAYER;
    const map: Record<number, number> = {};
    for (const k of UK_ISO_KEYS) map[k.keyIdx] = defaults[k.keyIdx] ?? 0;
    for (const knob of KNOB_ACTIONS) map[knob.keyIdx] = 0;
    return map;
  }

  private syncActiveBankToState() {
    const prof = this.state.settings.profile & 3;
    const bank = this.profileBanks[prof];
    const osFn = this.fnByOs[this.state.settings.osMode];
    this.state.keys = bank.keys;
    this.state.rgb = bank.rgb;
    this.state.perKeyRgb = bank.perKeyRgb;
    this.state.keymaps = {
      base: bank.baseMap,
      fn1: osFn.fn1,
      fn2: osFn.fn2,
    };
    this.state.actionSlots = bank.actionSlots;
  }

  private initFactoryState() {
    this.profileBanks = [0, 1, 2, 3].map((p) => this.buildProfileBank(p));
    this.fnByOs = {
      win: {
        fn1: this.buildDefaultFnLayer('win'),
        fn2: this.buildDefaultFnLayer('win'),
      },
      mac: {
        fn1: this.buildDefaultFnLayer('mac'),
        fn2: this.buildDefaultFnLayer('mac'),
      },
    };
    this.macroFlash = {
      0: encodeMacroSlot(1, textToMacroEvents('gg', 18)),
    };

    const bank0 = this.profileBanks[0];
    this.state = {
      info: {
        deviceId: 2704,
        firmwareVersion: 'V509 (Simulator)',
        protocolType: 'simulator',
        productName: 'Akko MOD007S V3 HE UK',
        travelMultiplier: 200,
        layoutMode: 'mod007-iso',
        boardTier: 'proven',
        company: 'akko',
        vid: 0x3151,
        pid: 0x5029,
        connectionType: 'usb',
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
      rgb: bank0.rgb,
      perKeyRgb: bank0.perKeyRgb,
      keys: bank0.keys,
      keymaps: {
        base: bank0.baseMap,
        fn1: this.fnByOs.win.fn1,
        fn2: this.fnByOs.win.fn2,
      },
      actionSlots: bank0.actionSlots,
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
    this.stopAutoStream();
    this.stopRampTimer();
    this.streamActive = false;
    this.streamCallback = null;
    this.interactivePressed.clear();
    this.demoInteractive = false;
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
    this.syncActiveBankToState();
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
      // Preserve custom Fn/knob edits per OS instead of overwriting with defaults
      this.syncActiveBankToState();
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

  async setPowerFlags(ledPowerOff: boolean, winLock: boolean): Promise<void> {
    this.state.settings.ledPowerOff = ledPowerOff;
    this.state.settings.winLock = winLock;
    this.log('TX', 0x05, [ledPowerOff ? 1 : 0, winLock ? 1 : 0], 'Set Power / WinLock Flags');
  }

  async setRgb(rgb: RgbSettings): Promise<void> {
    const next = { ...rgb, direction: rgb.direction ?? 0 };
    this.profileBanks[this.state.settings.profile & 3].rgb = next;
    this.state.rgb = next;
    const optionByte = (((rgb.direction ?? 0) & 0x0f) << 4) | (rgb.colorPreset & 0x0f);
    this.log(
      'TX',
      0x07,
      [rgb.mode, rgb.speed, rgb.brightness, optionByte, rgb.r, rgb.g, rgb.b],
      `Set RGB mode=${rgb.mode} spd=${rgb.speed} br=${rgb.brightness} dir=${rgb.direction ?? 0}`
    );
  }

  async writePerKeyRgb(colors: Record<number, RgbColor>, slot = 0): Promise<void> {
    const cloned = structuredClone(colors);
    this.profileBanks[this.state.settings.profile & 3].perKeyRgb = cloned;
    this.state.perKeyRgb = cloned;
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
    profile: number,
    osMode: 'win' | 'mac',
    layer: KeymapLayerId
  ): Promise<Record<number, number>> {
    if (layer === 'base') {
      const bank = this.profileBanks[profile & 3];
      this.log('RX', 0x8a, [profile & 3, 0xff, 0, 0], 'Read Base Keymap');
      return structuredClone(bank.baseMap);
    }
    const fnIdx = layer === 'fn2' ? 1 : 0;
    this.log('RX', 0x90, [osMode === 'mac' ? 1 : 0, fnIdx, 0xff, 0], `Read ${osMode.toUpperCase()} Fn${fnIdx + 1}`);
    return structuredClone(this.fnByOs[osMode][layer]);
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
      const bank = this.profileBanks[profile & 3];
      bank.baseMap[keyIdx] = code;
      bank.actionSlots[0][keyIdx] = code;
      this.log('TX', 0x0a, [profile, keyIdx, 0, 4, 1, 0], `Remap Base k${keyIdx}`);
    } else {
      this.fnByOs[osMode][layer][keyIdx] = code;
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
    const bank = this.profileBanks[profile & 3];
    bank.actionSlots[slot][keyIdx] = code;
    if (slot === 0) bank.baseMap[keyIdx] = code;
    this.log('TX', 0x0a, [profile, keyIdx, 0, 4, 1, slot], `Action Slot S${slot} k${keyIdx}`);
  }

  async readDksKeyConfig(
    profile: number,
    keyIdx: number
  ): Promise<{
    dksActions: [number, number, number, number];
    slots: Record<1 | 2 | 3, number>;
  }> {
    const bank = this.profileBanks[profile & 3];
    const cfg = bank.keys[keyIdx];
    const actions: [number, number, number, number] = cfg
      ? [...cfg.dksActions]
      : [0, 0, 0, 0];
    this.log('RX', 0xe5, [0x08, 0, keyIdx], `Read DKS Actions k${keyIdx}`);
    return {
      dksActions: actions,
      slots: {
        1: bank.actionSlots[1][keyIdx] ?? 0,
        2: bank.actionSlots[2][keyIdx] ?? 0,
        3: bank.actionSlots[3][keyIdx] ?? 0,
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

  private stopAutoStream() {
    if (this.streamTimer !== null) {
      window.clearInterval(this.streamTimer);
      this.streamTimer = null;
    }
    if (this.autoPrevIdx !== -1) {
      const idx = this.autoPrevIdx;
      this.autoPrevIdx = -1;
      if ((this.liveTravel[idx] ?? 0) !== 0) {
        this.liveTravel[idx] = 0;
        this.streamCallback?.({ keyIdx: idx, travelUnits: 0 });
      }
    }
  }

  private stopRampTimer() {
    if (this.rampTimer !== null) {
      window.clearInterval(this.rampTimer);
      this.rampTimer = null;
    }
  }

  private startAutoStream() {
    this.stopAutoStream();
    if (!this.streamActive || !this.streamCallback || this.demoInteractive) return;
    const demoKeys = [14, 9, 15, 21];
    const startMs = performance.now();
    this.autoPrevIdx = -1;
    this.streamTimer = window.setInterval(() => {
      if (document.hidden || !this.streamCallback) return;
      const phase = ((performance.now() - startMs) / 1000) * 4.2;
      const activeIdx = demoKeys[Math.floor(phase / (Math.PI * 2)) % demoKeys.length];
      if (this.autoPrevIdx !== -1 && this.autoPrevIdx !== activeIdx) {
        this.liveTravel[this.autoPrevIdx] = 0;
        this.streamCallback({ keyIdx: this.autoPrevIdx, travelUnits: 0 });
      }
      this.autoPrevIdx = activeIdx;
      const wave = Math.max(0, Math.sin(phase));
      const units = Math.round(wave * 680);
      this.liveTravel[activeIdx] = units;
      this.streamCallback({ keyIdx: activeIdx, travelUnits: units });
    }, 16);
  }

  private ensureRampLoop() {
    if (this.rampTimer !== null) return;
    const maxUnits = Math.round((this.state.info.profileMaxTravelMm ?? 3.55) * (this.state.info.travelMultiplier ?? 200));
    const step = Math.max(40, Math.round(maxUnits / 3)); // ~48ms smooth press/release ramp
    this.rampTimer = window.setInterval(() => {
      if (document.hidden) return;
      let anyMoving = false;
      const keysToCheck = new Set<number>(this.interactivePressed);
      for (const [k, v] of Object.entries(this.liveTravel)) {
        if (v > 0) keysToCheck.add(Number(k));
      }
      for (const keyIdx of keysToCheck) {
        const cur = this.liveTravel[keyIdx] ?? 0;
        const target = this.interactivePressed.has(keyIdx) ? maxUnits : 0;
        if (cur === target) continue;
        const next = cur < target ? Math.min(target, cur + step) : Math.max(target, cur - step);
        this.liveTravel[keyIdx] = next;
        if (this.streamActive && this.streamCallback) {
          this.streamCallback({ keyIdx, travelUnits: next });
        }
        if (next !== target) anyMoving = true;
      }
      if (!anyMoving && this.interactivePressed.size === 0) {
        this.stopRampTimer();
      }
    }, 16);
  }

  setDemoInteractiveMode(interactive: boolean): void {
    if (this.demoInteractive === interactive) return;
    this.demoInteractive = interactive;
    this.interactivePressed.clear();
    if (interactive) {
      this.stopAutoStream();
    } else {
      this.stopRampTimer();
      for (const [k, v] of Object.entries(this.liveTravel)) {
        if (v > 0) {
          const idx = Number(k);
          this.liveTravel[idx] = 0;
          if (this.streamActive && this.streamCallback) {
            this.streamCallback({ keyIdx: idx, travelUnits: 0 });
          }
        }
      }
      if (this.streamActive && this.streamCallback) {
        this.startAutoStream();
      }
    }
  }

  setDemoKeyPressed(keyIdx: number, pressed: boolean): void {
    if (!this.demoInteractive || !this.connected) return;
    if (pressed) {
      if (this.interactivePressed.has(keyIdx)) return;
      this.interactivePressed.add(keyIdx);
    } else {
      this.interactivePressed.delete(keyIdx);
    }
    this.ensureRampLoop();
  }

  async setLiveTravelStream(enabled: boolean, onEvent?: (ev: TelemetryEvent) => void): Promise<void> {
    this.stopAutoStream();
    this.streamActive = enabled;
    this.streamCallback = enabled && onEvent ? onEvent : null;
    this.log('TX', 0x1b, [enabled ? 1 : 0], enabled ? 'Start Travel Stream' : 'Stop Travel Stream');
    if (enabled && onEvent && !this.demoInteractive) {
      this.startAutoStream();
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
    this.initFactoryState();
    this.log('TX', 0x01, [], 'Factory Reset (Simulated)');
  }

  async rebootToBootloader(): Promise<void> {
    this.log('TX', 0x7f, [0x55, 0xaa, 0x55, 0xaa], 'Reboot to Bootloader (Simulated)');
  }
}
