import { formatAkkoKeycode } from '../../data/ukIsoLayout';
import type { RongyuanMatrixSlot } from './types';

export const RONGYUAN_MATRIX_SLOTS = 128;
export const RONGYUAN_MATRIX_BYTES = 512;

/** Convert a 4-byte Rongyuan matrix tuple [b0, b1, b2, b3] into Gauss's 32-bit LE Akko keycode */
export function tupleToAkkoCode(b0: number, b1: number, b2: number, b3: number): number {
  const code = ((b0 & 0xff) | ((b1 & 0xff) << 8) | ((b2 & 0xff) << 16) | ((b3 & 0xff) << 24)) >>> 0;
  return code === 0xffffffff ? 0 : code;
}

/** Split Gauss's 32-bit LE Akko keycode into a 4-byte Rongyuan matrix tuple */
export function akkoCodeToTuple(code: number): [number, number, number, number] {
  const u = code >>> 0;
  return [u & 0xff, (u >>> 8) & 0xff, (u >>> 16) & 0xff, (u >>> 24) & 0xff];
}

/** Decode a 512-byte defaultMatrix array into keyIdx -> 32-bit LE Akko keycode map */
export function decodeMatrixToKeymap(matrixBytes: readonly number[]): Record<number, number> {
  const map: Record<number, number> = {};
  const count = Math.min(RONGYUAN_MATRIX_SLOTS, Math.floor(matrixBytes.length / 4));
  for (let idx = 0; idx < count; idx++) {
    const off = idx * 4;
    const code = tupleToAkkoCode(
      matrixBytes[off] ?? 0,
      matrixBytes[off + 1] ?? 0,
      matrixBytes[off + 2] ?? 0,
      matrixBytes[off + 3] ?? 0
    );
    if (code !== 0) {
      map[idx] = code;
    }
  }
  return map;
}

/** Extract standard USB HID usage ID (0x04..0xE7) if this 32-bit Akko code is a plain keyboard key */
export function extractStandardHidUsage(code: number): number {
  const u = code >>> 0;
  const b0 = u & 0xff;
  const b1 = (u >>> 8) & 0xff;
  const b2 = (u >>> 16) & 0xff;
  const b3 = (u >>> 24) & 0xff;
  if (b0 === 0 && b1 === 0 && b3 === 0 && b2 > 0) return b2;
  return 0;
}

/** Build the ordered list of populated matrix slots (0..127) from a profile's defaultMatrix */
export function buildSlotsFromDefaultMatrix(matrixBytes: readonly number[]): RongyuanMatrixSlot[] {
  const slots: RongyuanMatrixSlot[] = [];
  const count = Math.min(RONGYUAN_MATRIX_SLOTS, Math.floor(matrixBytes.length / 4));
  for (let idx = 0; idx < count; idx++) {
    const off = idx * 4;
    const defaultCode = tupleToAkkoCode(
      matrixBytes[off] ?? 0,
      matrixBytes[off + 1] ?? 0,
      matrixBytes[off + 2] ?? 0,
      matrixBytes[off + 3] ?? 0
    );
    if (defaultCode === 0) continue;
    const hidUsage = extractStandardHidUsage(defaultCode);
    const label = formatAkkoKeycode(defaultCode);
    slots.push({
      keyIdx: idx,
      col: Math.floor(idx / 6),
      row: idx % 6,
      defaultCode,
      hidUsage,
      label,
    });
  }
  return slots;
}

/** Find WASD slot indices dynamically from a board's matrix slots using standard HID usages (W=0x1A, A=0x04, S=0x16, D=0x07) */
export function findWasdSlotIndices(slots: readonly RongyuanMatrixSlot[]): number[] {
  const wasdUsages = new Set([0x1a, 0x04, 0x16, 0x07]);
  return slots.filter((s) => wasdUsages.has(s.hidUsage)).map((s) => s.keyIdx);
}

/** Find Alpha (A..Z, HID 0x04..0x1D) slot indices dynamically */
export function findAlphaSlotIndices(slots: readonly RongyuanMatrixSlot[]): number[] {
  return slots
    .filter((s) => s.hidUsage >= 0x04 && s.hidUsage <= 0x1d)
    .map((s) => s.keyIdx);
}

/** Find Modifier (LCtrl..RGui, HID 0xE0..0xE7) slot indices dynamically */
export function findModifierSlotIndices(slots: readonly RongyuanMatrixSlot[]): number[] {
  return slots
    .filter((s) => s.hidUsage >= 0xe0 && s.hidUsage <= 0xe7)
    .map((s) => s.keyIdx);
}
