import type { RgbSettings } from '../types';
import type { RongyuanRgbConstants } from './types';

/**
 * Build a 64-byte Rongyuan HID Feature Report packet (no Report ID prefix).
 * Checksum rules (verified from Akko webapp 8b4d8711.js):
 * - CMD 0x07 (SET_LEDPARAM) & 0x08 (SET_SLEDPARAM): Bit8 checksum at buf[8] = 0xFF - (sum(buf[0..7]) & 0xFF)
 * - CMD 0x0D & 0x0E: None (no checksum byte)
 * - All other commands: Bit7 checksum at buf[7] = 0xFF - (sum(buf[0..6]) & 0xFF)
 *
 * SAFETY INVARIANT: Explicitly refuses FEA_CMD_SET_FLASHCHIPERASSE (0xAC / 172)
 * and bootloader entry (0x7F).
 */
export function buildRongyuanPacket(
  cmd: number,
  args: number[] = [],
  dataOffset8: number[] = []
): Uint8Array<ArrayBuffer> {
  const op = cmd & 0xff;
  if (op === 0xac || op === 0x7f) {
    throw new Error(`Blocked forbidden firmware/bootloader command 0x${op.toString(16).toUpperCase()}`);
  }

  const buf = new Uint8Array(new ArrayBuffer(64));
  buf[0] = op;
  for (let i = 0; i < args.length && i < 7; i++) {
    buf[1 + i] = args[i] & 0xff;
  }
  for (let i = 0; i < dataOffset8.length && 8 + i < 64; i++) {
    buf[8 + i] = dataOffset8[i] & 0xff;
  }

  if (op === 0x07 || op === 0x08) {
    let s = 0;
    for (let i = 0; i < 8; i++) s += buf[i];
    buf[8] = (0xff - (s & 0xff)) & 0xff;
  } else if (op !== 0x0d && op !== 0x0e) {
    let s = 0;
    for (let i = 0; i < 7; i++) s += buf[i];
    buf[7] = (0xff - (s & 0xff)) & 0xff;
  }
  return buf;
}

export interface ParsedUsbVersion {
  valid: boolean;
  devId: number;
  fwVersionNum: number;
  fwVersionLabel: string;
  classHResetFlag: number;
}

/**
 * Parse GET_USB_VERSION (0x8F / 143) response:
 * - dev_id: res[1..4] uint32 LE
 * - fwVersion: res[7..8] uint16 LE (formatted as V<HEX> or V<DEC> consistently with V509)
 * - class H extra flag: res[10]
 */
export function parseUsbVersionResponse(res: Uint8Array): ParsedUsbVersion {
  const valid = res.length >= 9 && res[0] === 0x8f;
  const devId =
    ((res[1] ?? 0) |
      ((res[2] ?? 0) << 8) |
      ((res[3] ?? 0) << 16) |
      ((res[4] ?? 0) << 24)) >>>
    0;
  const fwVersionNum = ((res[7] ?? 0) | ((res[8] ?? 0) << 8)) >>> 0;
  const fwVersionLabel =
    valid && fwVersionNum > 0
      ? `V${fwVersionNum.toString(16).toUpperCase()}`
      : 'V0';
  return {
    valid,
    devId,
    fwVersionNum,
    fwVersionLabel,
    classHResetFlag: res[10] ?? 0,
  };
}

/**
 * Parse class Z GET_FEATURE_LIST (0xE6 / 230) response:
 * - Validates res[1] === 0xAA (170)
 * - res[2]: 0 -> 100 (0.01mm), 1 -> 200 (0.005mm), 2 -> 1000 (0.001mm)
 * Returns null if response is invalid or unsupported.
 */
export function parseClassZFeatureList(res: Uint8Array): number | null {
  if (res.length < 3 || res[1] !== 0xaa) return null;
  const precisionCode = res[2];
  if (precisionCode === 0) return 100;
  if (precisionCode === 1) return 200;
  if (precisionCode === 2) return 1000;
  return null;
}

/**
 * Fallback travel multiplier when GET_FEATURE_LIST (0xE6) is unavailable or not class Z.
 * Verified from Akko webapp 8b4d8711.js (base class t) & 4127feb6.js (class Z default "0.01mm").
 */
export function resolveFallbackTravelMultiplier(fwVersionNum: number, classZ: boolean): number {
  if (classZ) return 100;
  if (fwVersionNum >= 1280) return 200;
  if (fwVersionNum >= 768) return 100;
  return 10;
}

/** Clamp pure white 0xFFFFFF -> 0xFAFAF2 (250, 250, 242) to protect LEDs per Rongyuan spec */
export function clampWhiteToWire(r: number, g: number, b: number): [number, number, number] {
  const rr = r & 0xff;
  const gg = g & 0xff;
  const bb = b & 0xff;
  if (rr === 0xff && gg === 0xff && bb === 0xff) {
    return [0xfa, 0xfa, 0xf2];
  }
  return [rr, gg, bb];
}

/** Map clamped white 0xFAFAF2 back to 0xFFFFFF for clean UI display */
export function unclampWhiteFromWire(r: number, g: number, b: number): [number, number, number] {
  const rr = r & 0xff;
  const gg = g & 0xff;
  const bb = b & 0xff;
  if (rr === 0xfa && gg === 0xfa && bb === 0xf2) {
    return [0xff, 0xff, 0xff];
  }
  return [rr, gg, bb];
}

/**
 * Translate canonical Gauss UI colorPreset (0..6 preset, 7 = Rainbow/Dazzle, 8 = Custom/Normal)
 * to model-specific wire value using profile.rgbConstants.
 */
export function translateColorPresetToWire(
  uiPreset: number,
  rgbConstants: RongyuanRgbConstants
): number {
  const p = uiPreset & 0x0f;
  if (p === 7) return rgbConstants.dazzle & 0x0f;
  if (p === 8) return rgbConstants.normal & 0x0f;
  return p;
}

/** Translate model-specific wire colorPreset back to Gauss UI canonical (7 = Rainbow, 8 = Custom) */
export function translateColorPresetFromWire(
  wirePreset: number,
  rgbConstants: RongyuanRgbConstants
): number {
  const p = wirePreset & 0x0f;
  if (p === (rgbConstants.dazzle & 0x0f)) return 7;
  if (p === (rgbConstants.normal & 0x0f)) return 8;
  return p;
}

/** Encode RgbSettings into SET_LEDPARAM (0x07) 7-byte args [mode, speed, brightness, option, r, g, b] */
export function encodeRgbArgs(rgb: RgbSettings, rgbConstants: RongyuanRgbConstants): number[] {
  const mode = rgb.mode & 0xff;
  const speed = Math.max(0, Math.min(4, rgb.speed & 0xff));
  const brightness = Math.max(0, Math.min(4, rgb.brightness & 0xff));
  if (mode === 13) {
    // LightUserPicture: option = slot << 4, RGB fixed to [0, 200, 200] per Akko 8b4d8711.js
    const optionByte = ((rgb.direction ?? 0) & 0x0f) << 4;
    return [mode, speed, brightness, optionByte, 0, 200, 200];
  }
  const wirePreset = translateColorPresetToWire(rgb.colorPreset, rgbConstants);
  const optionByte = (((rgb.direction ?? 0) & 0x0f) << 4) | (wirePreset & 0x0f);
  const [r, g, b] = clampWhiteToWire(rgb.r, rgb.g, rgb.b);
  return [mode, speed, brightness, optionByte, r, g, b];
}

/** Decode GET_LEDPARAM (0x87) response into canonical Gauss RgbSettings */
export function decodeRgbResponse(
  res: Uint8Array,
  rgbConstants: RongyuanRgbConstants
): RgbSettings {
  const mode = res[1] ?? 0;
  const speed = Math.min(4, res[2] ?? 2);
  const brightness = Math.min(4, res[3] ?? 3);
  const optionByte = res[4] ?? 0;
  const direction = (optionByte >> 4) & 0x0f;
  const colorPreset =
    mode === 13
      ? 8
      : translateColorPresetFromWire(optionByte & 0x0f, rgbConstants);
  const [r, g, b] = unclampWhiteFromWire(res[5] ?? 255, res[6] ?? 255, res[7] ?? 255);
  return { mode, speed, brightness, colorPreset, direction, r, g, b };
}
