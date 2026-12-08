export interface RongyuanRgbConstants {
  dazzle: number;
  normal: number;
  commonColor?: Record<number, number>;
}

export interface RongyuanTravelSetting {
  maxTravelMm: number;
  minTravelMm: number;
  defaultActuationMm: number;
  defaultRtMm: number;
  precisionStepMm?: number;
}

export interface RongyuanScreenSpec {
  width: number;
  height: number;
  mode: '16' | '24';
  layers: number;
  canSwitchLanguage?: boolean;
  canMultiLanguageSwitch?: boolean;
  canSyncSystemInfo?: boolean;
  hasDate?: boolean;
  memorySizeMb?: number;
}

export interface RongyuanCapabilities {
  /** Uses class Z GET_FEATURE_LIST (0xE6) for dynamic travel multiplier + uint16 LE subOp=251 */
  classZ: boolean;
  /** Uses class o8 LED on/off at byte offset 3 (0x05 / 0x85) */
  classO8: boolean;
  /** Uses class H extra status byte res[10] on GET_USB_VERSION */
  classH: boolean;
  /** Always false for RongyuanConfigTransport (config-only invariant) */
  allowBootloader: false;
  /** Always true for RongyuanConfigTransport (explicit calibration gate) */
  requiresCalibrationWarning: true;
  /** USB wired only (false on tri-mode / wireless-capable boards) */
  usbWiredOnly: boolean;
  /** Hybrid magnetic + mechanical switch socket support (switchTypeId 0x07 / "机械轴") */
  supportsMechanicalSwitch: boolean;
  /** Whether per-key switch profile / axis LUT (subOp 252) is supported (other.isSwitchReplaceable) */
  supportsSwitchTypes?: boolean;
  /** Legacy yc3121 CommonKbYc500 protocol family (1-byte x10 Hall travel, profile*4, different opcodes) */
  yc500?: boolean;
  /** Legacy yc3121 CommonKbYc500 subclass `l` (0xF0 FW rev + 0x04/0x84 polling rate) */
  yc500ClassL?: boolean;
  /** Dedicated side LED strip (SET_SLEDPARAM 0x08 / GET_SLEDPARAM 0x88) */
  supportsSideLed?: boolean;
  /** Tri-mode wireless hardware (2.4 GHz dongle / Bluetooth battery reporting) */
  supportsWireless?: boolean;
  /** Onboard TFT/OLED screen geometry & capabilities (0xA5/0x25 RGB565, 0x28 clock, 0x27/0x2F language) */
  screen?: RongyuanScreenSpec;
}

export interface RongyuanBoardProfile {
  /** Firmware dev_id returned by GET_USB_VERSION (0x8F) res[1..4] uint32 LE */
  id: number;
  vid: number;
  pid: number;
  company: string;
  displayName: string;
  internalName: string;
  protocolFamily: string;
  keyLayout: string;
  classChain: string[];
  tier: 'staged' | 'experimental';
  layers: number;
  fnSysLayers: { win: number; mac: number };
  capabilities: RongyuanCapabilities;
  travelSetting: RongyuanTravelSetting;
  rgbConstants: RongyuanRgbConstants;
  matrixId: string;
  fnMatrixId?: string;
  fnMacMatrixId?: string;
  /** 512-byte (128 x 4-byte) default base keymap matrix */
  defaultMatrix: readonly number[];
  /** Optional 512-byte default Win Fn layer matrix */
  defaultFnMatrix?: readonly number[];
  /** Optional 512-byte default Mac Fn layer matrix */
  defaultFnMacMatrix?: readonly number[];
}

export interface RongyuanMatrixSlot {
  /** Matrix slot index 0..127 */
  keyIdx: number;
  /** Column index floor(keyIdx / 6) */
  col: number;
  /** Row index keyIdx % 6 */
  row: number;
  /** Default 32-bit LE Akko keycode: (b0 | b1<<8 | b2<<16 | b3<<24) >>> 0 */
  defaultCode: number;
  /** Standard HID usage ID if standard keyboard key (b0===0 && b1===0 && b2>0 && b3===0), else 0 */
  hidUsage: number;
  /** Short display label (e.g. "ESC", "W", "FN", "VOL+") */
  label: string;
}

export type BoardPhysicalStandard = 'iso' | 'ansi' | 'jis';
export type BoardFormFactor = '60%' | '65%' | '75%' | 'TKL' | '98%' | '100%' | 'Alice';

export interface RongyuanCatalogSummary {
  id: number;
  vid: number;
  pid: number;
  company: string;
  displayName: string;
  tier: 'staged' | 'experimental';
  physicalLayout: BoardPhysicalStandard;
  formFactor: BoardFormFactor;
  variantTag?: string;
  supportsMechanicalSwitch?: boolean;
  supportsWireless?: boolean;
  hasKnob?: boolean;
  hasScreen?: boolean;
}
