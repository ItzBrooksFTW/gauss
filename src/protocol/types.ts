export type KeyActionMode = 0 | 2 | 3 | 4 | 5 | 7;
// 0 = Normal, 2 = DKS, 3 = Mod-Tap, 4 = Toggle, 5 = Toggle Alt, 7 = SOCD (Snap Key)

export type KeymapLayerId = 'base' | 'fn1' | 'fn2';

export interface KeyHallConfig {
  keyIdx: number;
  /** Actuation point in internal units (20..660 -> 0.100..3.300 mm, step 0.005 mm) */
  actuationUnits: number;
  /** Release point in internal units (20..660 -> 0.100..3.300 mm, step 0.005 mm) */
  releaseUnits: number;
  /** Rapid Trigger press sensitivity in units (1..500 -> 0.005..2.500 mm, step 0.005 mm) */
  rtPressUnits: number;
  /** Rapid Trigger release sensitivity in units (1..500 -> 0.005..2.500 mm, step 0.005 mm) */
  rtReleaseUnits: number;
  /** Rapid Trigger enabled (bit 7 of mode byte) */
  rtEnabled: boolean;
  /** Action mode (bits 2:0 of mode byte) */
  mode: KeyActionMode;
  /** Top deadzone in units (0..200 -> 0.00..1.00 mm) */
  topDeadzoneUnits: number;
  /** Bottom deadzone in units (0..200 -> 0.00..1.00 mm) */
  bottomDeadzoneUnits: number;
  /** SOCD paired partner keyIdx (0..89, or 0xFF when unpaired) */
  socdPartnerIdx: number;
  /** DKS shallow actuation point — Stage 1 ↓ / Stage 4 ↑↑ (CMD 0x65 sub 0x04, units; Stage 2 is hardware bottom-out) */
  dksActuationUnits: number;
  /** DKS 4-stage action bitmasks per slot 0..3 (CMD 0x65 sub 0x08; 2 bits/stage: 0=Off/Rel, 1=Tap, 2=Single-Hold, 3=Continuous Hold Span) */
  dksActions: [number, number, number, number];
  /** Mod-Tap hold delay (in 5ms TMR4 ticks) */
  modTapDelay: number;
  /** Switch type ID (0x3F = Starry default) */
  switchTypeId: number;
}

export interface DeviceInfo {
  deviceId: number; // 2704 (0x0A90)
  firmwareVersion: string; // e.g. "V509"
  protocolType: 'akko-v509' | 'custom-v1' | 'simulator';
  productName: string;
}

export interface DeviceSettings {
  profile: number; // 0..3
  pollingRateCode: number; // 0=8K, 1=4K, 2=2K, 3=1K, 4=500, 6=125
  osMode: 'win' | 'mac';
  /** Firmware byte +0x05 bit 0 (CMD 0x09/0x89 byte 2): Active Fn Layer (0 = Fn 1, 1 = Fn 2) */
  activeFnLayer: 0 | 1;
  /** Firmware byte +0xE3: Anti-Jitter / Stabilizer clamp toggle */
  antiJitter: boolean;
  /** Firmware byte +0xE5: Quantization level (effective floor = 0.10 + 0.05 * level mm) */
  stabilizerLevel: number;
  wasdArrowSwap: boolean;
  /** CMD 0x05 / 0x85: bit 4 (LED sleep/off) & bit 5 */
  ledPowerOff: boolean;
  winLock: boolean;
  debounceMisc: number;
}

export interface RgbSettings {
  mode: number; // 0=Off, 1..12, 14..19, 23..24=Onboard FX, 13=Per-Key Custom
  brightness: number; // 0..4
  speed: number; // 0..4
  colorPreset: number; // 0..6 preset, 7=Rainbow, 8=Custom (low nibble of r[4])
  direction: number; // high nibble of r[4]: 0..3 (mode 4), 0..1 (modes 7,11,12,15,24), 0..4 slot (mode 13)
  r: number;
  g: number;
  b: number;
}

export interface PacketLogEntry {
  id: number;
  ts: number;
  dir: 'TX' | 'RX' | 'IN';
  cmd: string;
  hex: string;
  note?: string;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface KeyboardSnapshot {
  info: DeviceInfo;
  settings: DeviceSettings;
  rgb: RgbSettings;
  /** Per-key custom RGB colors (keyIdx -> {r,g,b}), stored in flash @ 0x0802F800 (CMD 0x0C/0x8C) */
  perKeyRgb: Record<number, RgbColor>;
  keys: Record<number, KeyHallConfig>;
  /** Keymap per layer: Base (CMD 0x8A/0x0A @ 0x08028800) + Fn Layer 1 & Fn Layer 2 (CMD 0x90/0x10 @ 0x0802A800) */
  keymaps: Record<KeymapLayerId, Record<number, number>>;
  /** Advanced keycode slots 0..3 (CMD 0x8A/0x0A sub-layers 0..3 @ 0x08028800):
   *  Slot 0 = Base / Toggle / Mod-Tap Hold / DKS 1
   *  Slot 1 = Mod-Tap Tap / DKS 2
   *  Slot 2 = DKS 3
   *  Slot 3 = DKS 4 */
  actionSlots: Record<0 | 1 | 2 | 3, Record<number, number>>;
}

export interface TelemetryEvent {
  keyIdx: number;
  travelUnits: number; // 0..720 (200 = 1.00 mm)
}

export type MacroRepeatMode = 0 | 1 | 2;

export interface MacroEvent {
  id: string;
  kind: 'key' | 'mouse';
  usage: number;
  isDown: boolean;
  delayMs: number;
}

export interface MacroSlot {
  slot: number;
  name: string;
  repeatCount: number;
  events: MacroEvent[];
}

export type DeviceHardwareEvent =
  | { kind: 'fnLayer'; activeFnLayer: 0 | 1 }
  | { kind: 'profile'; profile: number }
  | { kind: 'winLock'; winLock: boolean }
  | { kind: 'osMode'; osMode: 'win' | 'mac' }
  | { kind: 'sysSync' }
  | { kind: 'rgbMode'; mode: number }
  | { kind: 'rgbSpeed'; speed: number }
  | { kind: 'rgbBrightness'; brightness: number }
  | { kind: 'rgbColorPreset'; colorPreset: number; direction: number };

export interface HardwareStateDelta {
  profile: number;
  osMode: 'win' | 'mac';
  activeFnLayer: 0 | 1;
  antiJitter: boolean;
  stabilizerLevel: number;
  wasdArrowSwap: boolean;
  ledPowerOff: boolean;
  rgb: RgbSettings;
}

export interface KeyboardTransport {
  readonly isConnected: boolean;
  readonly isSimulator: boolean;
  connect(): Promise<DeviceInfo>;
  disconnect(): Promise<void>;
  readFullSnapshot(): Promise<KeyboardSnapshot>;
  /** Lightweight silent poll over config interface (0x84/0x85/0x89/0x87) to detect onboard Fn/hotkey changes */
  pollHardwareStateSilent(): Promise<HardwareStateDelta | null>;

  // Settings
  setProfile(profile: number): Promise<void>;
  setPollingRate(code: number): Promise<void>;
  setKeyboardSettings(settings: DeviceSettings): Promise<void>;
  setPowerFlags(ledPowerOff: boolean, winLock: boolean): Promise<void>;
  setRgb(rgb: RgbSettings): Promise<void>;
  writePerKeyRgb(colors: Record<number, RgbColor>, slot?: number): Promise<void>;

  // Per-key Hall config
  writeKeyHallConfig(
    keyIndices: number[],
    patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>,
    currentKeys: Record<number, KeyHallConfig>
  ): Promise<void>;
  writeKeyHallBatch(
    entries: { keyIdx: number; base: KeyHallConfig; next: KeyHallConfig }[]
  ): Promise<void>;

  // Multi-layer keymap (Base via CMD 0x8A/0x0A; Fn Layer 1 & Fn Layer 2 via CMD 0x90/0x10)
  readKeymapLayer(
    profile: number,
    osMode: 'win' | 'mac',
    layer: KeymapLayerId
  ): Promise<Record<number, number>>;
  writeKeymapEntry(
    profile: number,
    osMode: 'win' | 'mac',
    layer: KeymapLayerId,
    keyIdx: number,
    code: number,
    currentLayerMap: Record<number, number>
  ): Promise<void>;
  /** Write keycode to DKS/Mod-Tap/Toggle sub-layer slot 0..3 (CMD 0x0A) */
  writeActionSlotKey(
    profile: number,
    slot: 0 | 1 | 2 | 3,
    keyIdx: number,
    code: number
  ): Promise<void>;
  /** Read a single key's stored DKS action bytes (CMD 0xE5 sub 0x08) and slots 1..3 (CMD 0x8A) on demand */
  readDksKeyConfig(
    profile: number,
    keyIdx: number
  ): Promise<{
    dksActions: [number, number, number, number];
    slots: Record<1 | 2 | 3, number>;
  }>;

  // Onboard hardware macros (16 slots in flash @ 0x0802B800 via CMD 0x8B / 0x0B)
  readMacroSlot(slot: number): Promise<MacroSlot>;
  writeMacroSlot(slot: number, repeatCount: number, events: MacroEvent[]): Promise<void>;

  // Live telemetry & diagnostics
  setLiveTravelStream(enabled: boolean, onEvent?: (ev: TelemetryEvent) => void): Promise<void>;
  readLiveAdcSnapshot(): Promise<Record<number, number>>;
  readLiveTravelSnapshot(): Promise<Record<number, number>>;

  // Calibration & recovery
  setTopCalibration(active: boolean): Promise<void>;
  setBottomCalibration(active: boolean): Promise<void>;
  factoryReset(): Promise<void>;
  rebootToBootloader(): Promise<void>;

  // Protocol inspector & live hardware event subscriptions
  onPacketLog(cb: (entry: PacketLogEntry) => void): () => void;
  onHardwareEvent(cb: (ev: DeviceHardwareEvent) => void): () => void;
}
