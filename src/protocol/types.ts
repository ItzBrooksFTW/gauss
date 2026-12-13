import type { RongyuanMatrixSlot, RongyuanScreenSpec } from './rongyuan/types';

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

export type ConnectionType = 'usb' | '24g' | 'bt';

export interface BatteryStatus {
  /** Battery percentage 0..100, or null when unavailable / not yet read */
  level: number | null;
  /** False when the wireless keyboard is asleep or out of range */
  online: boolean;
  /** Onboard power-saving / eco mode active on keyboard */
  powerSave?: boolean;
  /** Active wireless connection type */
  connectionType: '24g' | 'bt';
  /** Timestamp (ms) of last successful reading */
  updatedAt: number;
}

export interface DeviceCapabilities {
  /** Whether bootloader entry (0x7F) is allowed (always false for config-only Rongyuan profiles) */
  allowBootloader: boolean;
  /** Whether Hall calibration (28/30) requires an explicit warning confirmation checkbox */
  requiresCalibrationWarning: boolean;
  /** Rongyuan class Z (0xE6 precision multiplier + uint16 LE subOp=251) */
  classZ?: boolean;
  /** Rongyuan class o8 (0x05/0x85 byte offset 3) */
  classO8?: boolean;
  /** Rongyuan class H (0x8F res[10] diagnostic metadata) */
  classH?: boolean;
  /** Restricted to USB wired transport */
  usbWiredOnly?: boolean;
  /** Hybrid magnetic + mechanical switch socket support (switchTypeId 0x07) */
  supportsMechanicalSwitch?: boolean;
  /** Legacy yc3121 CommonKbYc500 protocol family (1-byte x10 Hall travel, no top deadzone / switch LUT / stabilizer) */
  yc500?: boolean;
  /** Legacy yc3121 CommonKbYc500 subclass `l` (supports 0x04/0x84 polling rate) */
  yc500ClassL?: boolean;
  /** Snap Key / SOCD (mode=7, subOp=9) support; gated to FW >= 0x300 on legacy yc3121 */
  supportsSnapKey?: boolean;
  /** Top deadzone (subOp=251) support */
  supportsTopDeadzone?: boolean;
  /** Per-key switch profile / axis LUT (subOp=252) support */
  supportsSwitchTypes?: boolean;
  /** RT Stabilizer Filter (0x09/0x89 byte 4) support */
  supportsRtStabilizer?: boolean;
  /** Falsetouch Guard / Anti-Jitter (0x09/0x89 byte 3) support */
  supportsFalsetouchGuard?: boolean;
  /** Configurable USB polling rate (0x03/0x83 or yc3121 class l 0x04/0x84) support */
  supportsPollingRate?: boolean;
  /** Maximum onboard hardware profiles (1..4) */
  maxProfiles?: number;
  /** Number of onboard Fn layers (1 or 2) */
  fnLayerCount?: number;
  /** Dedicated side LED strip (0x08 / 0x88) support */
  supportsSideLed?: boolean;
  /** Tri-mode / wireless hardware (2.4 GHz dongle or Bluetooth battery reporting) */
  supportsWireless?: boolean;
  /** Whether readLiveAdcSnapshot() returns raw Hall sensor ADC counts (true on V509 & YC3121; false on RY5088 which only exposes calibrated travel) */
  supportsRawAdc?: boolean;
  /** Raw Hall ADC delta count threshold for bottom-out confirmation (e.g. 500 on V509, 260 on YC3121) */
  calibrationAdcThreshold?: number;
  /** Step-1 resting top calibration dwell duration in milliseconds (e.g. 300 ms on V509, 2000 ms on Rongyuan/YC3121) */
  calibrationTopDwellMs?: number;
  /** Whether per-key custom RGB (CMD 0x0C/0x8C) is supported */
  supportsPerKeyRgb?: boolean;
  /** Mod-Tap hold delay tick duration in milliseconds (5 ms on V509 TMR4; 10 ms on ry5088 & yc3121) */
  modTapTickMs?: 5 | 10;
  /** Board-specific RGB preset color palette (forwarded from profile.rgbConstants.commonColor) */
  rgbCommonColor?: Record<number, number>;
  /** Optional explicit allowed polling rate codes */
  supportedPollingRates?: number[];
  /** Onboard TFT/OLED screen spec when present */
  screen?: RongyuanScreenSpec;
}

export interface DeviceInfo {
  deviceId: number; // e.g. 2704 (0x0A90) for MOD007S V3 HE, 3900 for Akko 5087V5 HE
  firmwareVersion: string; // e.g. "V509"
  protocolType: 'akko-v509' | 'rongyuan-config' | 'custom-v1' | 'simulator';
  productName: string;
  /** Internal travel units per 1.00 mm (default 200 = 0.005mm; class Z can resolve 100, 200, or 1000) */
  travelMultiplier?: number;
  /** Visual keyboard layout mode ('mod007-iso' for proven MOD007 physical layout, 'matrix-fallback' for generic matrix slots) */
  layoutMode?: 'mod007-iso' | 'matrix-fallback';
  /** Verification tier badge */
  boardTier?: 'proven' | 'staged' | 'experimental';
  company?: string;
  keyLayout?: string;
  vid?: number;
  pid?: number;
  /** Active transport link type ('usb' wired, '24g' wireless dongle, or 'bt' Bluetooth) */
  connectionType?: ConnectionType;
  /** Max switch travel in mm from board profile (fallback when switch type is generic) */
  profileMaxTravelMm?: number;
  /** Travel precision step in mm from board profile (e.g. 0.005, 0.01, 0.1) */
  precisionStepMm?: number;
  capabilities?: DeviceCapabilities;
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
  /** Optional dedicated side LED strip settings (CMD 0x08/0x88) */
  sideRgb?: RgbSettings;
  keys: Record<number, KeyHallConfig>;
  /** Keymap per layer: Base (CMD 0x8A/0x0A @ 0x08028800) + Fn Layer 1 & Fn Layer 2 (CMD 0x90/0x10 @ 0x0802A800) */
  keymaps: Record<KeymapLayerId, Record<number, number>>;
  /** Advanced keycode slots 0..3 (CMD 0x8A/0x0A sub-layers 0..3 @ 0x08028800):
   *  Slot 0 = Base / Toggle / Mod-Tap Hold / DKS 1
   *  Slot 1 = Mod-Tap Tap / DKS 2
   *  Slot 2 = DKS 3
   *  Slot 3 = DKS 4 */
  actionSlots: Record<0 | 1 | 2 | 3, Record<number, number>>;
  /** Active matrix slot definitions for boards rendered with MatrixGridFallback */
  slots?: RongyuanMatrixSlot[];
  /** Optional default Win/Mac Fn layer keymaps from board profile (for accurate per-key Reset Key) */
  defaultFnKeymaps?: { win: Record<number, number>; mac: Record<number, number> };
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
  | { kind: 'rgbColorPreset'; colorPreset: number; direction: number }
  | { kind: 'powerSave'; powerSave: boolean };

export interface HardwareStateDelta {
  profile: number;
  osMode: 'win' | 'mac';
  activeFnLayer: 0 | 1;
  antiJitter: boolean;
  stabilizerLevel: number;
  wasdArrowSwap: boolean;
  ledPowerOff: boolean;
  winLock?: boolean;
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
  setSideRgb?(rgb: RgbSettings): Promise<void>;
  writePerKeyRgb(colors: Record<number, RgbColor>, slot?: number): Promise<void>;

  // Onboard TFT/OLED screen controls (optional, only on boards with capabilities.screen)
  syncScreenClock?(): Promise<void>;
  setScreenLanguage?(isChinese: boolean): Promise<void>;
  setScreenLanguageIndex?(langIndex: number): Promise<void>;
  uploadScreenRgb565?(
    width: number,
    height: number,
    rgb565BeColMajor: Uint8Array,
    layerIndex?: number,
    onProgress?: (pct: number) => void
  ): Promise<void>;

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

  // Optional Demo Mode telemetry controls (present only on simulator transports)
  setDemoInteractiveMode?(interactive: boolean): void;
  setDemoKeyPressed?(keyIdx: number, pressed: boolean): void;

  // Calibration & recovery
  setTopCalibration(active: boolean): Promise<void>;
  setBottomCalibration(active: boolean): Promise<void>;
  factoryReset(): Promise<void>;
  rebootToBootloader(): Promise<void>;

  // Wireless battery & power status (present on 2.4 GHz dongle & Bluetooth links; null on USB wired)
  getBatteryStatus?(): Promise<BatteryStatus | null>;
  onBatteryChange?(cb: (status: BatteryStatus) => void): () => void;

  // Protocol inspector & live hardware event subscriptions
  onPacketLog(cb: (entry: PacketLogEntry) => void): () => void;
  onHardwareEvent(cb: (ev: DeviceHardwareEvent) => void): () => void;
}
