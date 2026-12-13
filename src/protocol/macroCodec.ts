import type { MacroEvent, MacroRepeatMode, MacroSlot } from './types';
import { REMAP_KEYCODES } from '../data/ukIsoLayout';

/** Maximum payload bytes per 256-byte V509 macro slot (2B repeat header + up to 252B events + 2B [0,0] terminator) */
export const MACRO_SLOT_SIZE = 256;
export const MACRO_MAX_PAYLOAD_BYTES = 252;
export const MACRO_SLOT_COUNT = 16;

let macroEventSeq = 1;
export function nextMacroEventId(): string {
  return `me-${Date.now()}-${macroEventSeq++}`;
}

/** Build 32-bit V509 keymap macro keycode (FUN_08011ea8 case 9) */
export function makeMacroKeycode(slot: number, repeatMode: MacroRepeatMode): number {
  return (((slot & 0x3f) << 16) | ((repeatMode & 0x03) << 8) | 0x09) >>> 0;
}

/** Parse a 32-bit V509 macro keycode; returns null if not a macro keycode */
export function parseMacroKeycode(
  code: number
): { slot: number; repeatMode: MacroRepeatMode } | null {
  const u = code >>> 0;
  if ((u & 0xff) !== 0x09) return null;
  const repeatRaw = (u >>> 8) & 0xff;
  const repeatMode: MacroRepeatMode = repeatRaw === 1 ? 1 : repeatRaw === 2 ? 2 : 0;
  const slot = (u >>> 16) & 0xff;
  return { slot, repeatMode };
}

export const MACRO_REPEAT_LABELS: Record<MacroRepeatMode, string> = {
  0: 'Play N×',
  1: 'Toggle Loop',
  2: 'Hold to Loop',
};

export const MOUSE_MACRO_USAGES: { usage: number; label: string }[] = [
  { usage: 0xf0, label: 'Mouse Left' },
  { usage: 0xf1, label: 'Mouse Right' },
  { usage: 0xf2, label: 'Mouse Middle' },
  { usage: 0xf3, label: 'Mouse Back' },
  { usage: 0xf4, label: 'Mouse Forward' },
];

/** Map W3C KeyboardEvent.code -> USB HID Keyboard Usage ID (Page 0x07, 0x04..0xE7) */
export const DOM_CODE_TO_HID_USAGE: Record<string, number> = {
  KeyA: 0x04, KeyB: 0x05, KeyC: 0x06, KeyD: 0x07, KeyE: 0x08, KeyF: 0x09, KeyG: 0x0a,
  KeyH: 0x0b, KeyI: 0x0c, KeyJ: 0x0d, KeyK: 0x0e, KeyL: 0x0f, KeyM: 0x10, KeyN: 0x11,
  KeyO: 0x12, KeyP: 0x13, KeyQ: 0x14, KeyR: 0x15, KeyS: 0x16, KeyT: 0x17, KeyU: 0x18,
  KeyV: 0x19, KeyW: 0x1a, KeyX: 0x1b, KeyY: 0x1c, KeyZ: 0x1d,
  Digit1: 0x1e, Digit2: 0x1f, Digit3: 0x20, Digit4: 0x21, Digit5: 0x22,
  Digit6: 0x23, Digit7: 0x24, Digit8: 0x25, Digit9: 0x26, Digit0: 0x27,
  Enter: 0x28, Escape: 0x29, Backspace: 0x2a, Tab: 0x2b, Space: 0x2c,
  Minus: 0x2d, Equal: 0x2e, BracketLeft: 0x2f, BracketRight: 0x30,
  Backslash: 0x31, IntlHash: 0x32, Semicolon: 0x33, Quote: 0x34, Backquote: 0x35,
  Comma: 0x36, Period: 0x37, Slash: 0x38, CapsLock: 0x39,
  F1: 0x3a, F2: 0x3b, F3: 0x3c, F4: 0x3d, F5: 0x3e, F6: 0x3f,
  F7: 0x40, F8: 0x41, F9: 0x42, F10: 0x43, F11: 0x44, F12: 0x45,
  PrintScreen: 0x46, ScrollLock: 0x47, Pause: 0x48, Insert: 0x49, Home: 0x4a,
  PageUp: 0x4b, Delete: 0x4c, End: 0x4d, PageDown: 0x4e,
  ArrowRight: 0x4f, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52,
  NumLock: 0x53, NumpadDivide: 0x54, NumpadMultiply: 0x55, NumpadSubtract: 0x56,
  NumpadAdd: 0x57, NumpadEnter: 0x58,
  Numpad1: 0x59, Numpad2: 0x5a, Numpad3: 0x5b, Numpad4: 0x5c, Numpad5: 0x5d,
  Numpad6: 0x5e, Numpad7: 0x5f, Numpad8: 0x60, Numpad9: 0x61, Numpad0: 0x62,
  NumpadDecimal: 0x63, IntlBackslash: 0x64, ContextMenu: 0x65, NumpadEqual: 0x67,
  F13: 0x68, F14: 0x69, F15: 0x6a, F16: 0x6b, F17: 0x6c, F18: 0x6d,
  F19: 0x6e, F20: 0x6f, F21: 0x70, F22: 0x71, F23: 0x72, F24: 0x73,
  ControlLeft: 0xe0, ShiftLeft: 0xe1, AltLeft: 0xe2, MetaLeft: 0xe3,
  ControlRight: 0xe4, ShiftRight: 0xe5, AltRight: 0xe6, MetaRight: 0xe7,
};

/** Format a macro event usage byte into a readable label */
export function formatMacroUsage(kind: 'key' | 'mouse', usage: number): string {
  if (kind === 'mouse' || (usage >= 0xf0 && usage <= 0xf8)) {
    const m = MOUSE_MACRO_USAGES.find((x) => x.usage === usage);
    return m ? m.label : `Mouse 0x${usage.toString(16).toUpperCase()}`;
  }
  const akkoCode = ((usage & 0xff) << 16) >>> 0;
  const match = REMAP_KEYCODES.find((k) => k.code === akkoCode);
  if (match) return match.label;
  return `Key 0x${usage.toString(16).toUpperCase().padStart(2, '0')}`;
}

/** Calculate encoded byte size of macro events (excluding 2B header and 2B terminator) */
export function measureMacroBytes(events: MacroEvent[]): number {
  let bytes = 0;
  for (const ev of events) {
    const delay = Math.max(1, Math.min(65535, Math.round(ev.delayMs || 1)));
    bytes += delay <= 127 ? 2 : 4;
  }
  return bytes;
}

/**
 * Encode a MacroSlot into the exact 256-byte V509 flash format (FUN_0800ce1c):
 * - bytes [0..1]: uint16 LE repeatCount (>= 1)
 * - bytes [2..]:  2-byte entries [usage, (isDown ? 0x80 : 0) | shortDelay]
 *                 If delay > 127ms, shortDelay=0 and next 2 bytes are uint16 LE delayMs
 * - terminator:   [0x00, 0x00]
 */
export function encodeMacroSlot(repeatCount: number, events: MacroEvent[]): Uint8Array {
  const buf = new Uint8Array(MACRO_SLOT_SIZE);
  const rc = Math.max(1, Math.min(65535, Math.round(repeatCount || 1)));
  buf[0] = rc & 0xff;
  buf[1] = (rc >> 8) & 0xff;

  let off = 2;
  for (const ev of events) {
    const delay = Math.max(1, Math.min(65535, Math.round(ev.delayMs || 1)));
    const needed = delay <= 127 ? 2 : 4;
    // Leave at least 2 bytes at end for [0x00, 0x00] terminator
    if (off + needed > MACRO_SLOT_SIZE - 2) break;

    const downBit = ev.isDown ? 0x80 : 0x00;
    if (delay <= 127) {
      buf[off] = ev.usage & 0xff;
      buf[off + 1] = downBit | (delay & 0x7f);
      off += 2;
    } else {
      buf[off] = ev.usage & 0xff;
      buf[off + 1] = downBit; // low 7 bits == 0 signals 16-bit extended delay in next 2 bytes
      buf[off + 2] = delay & 0xff;
      buf[off + 3] = (delay >> 8) & 0xff;
      off += 4;
    }
  }
  // Ensure [0x00, 0x00] terminator
  buf[off] = 0;
  buf[off + 1] = 0;
  return buf;
}

/** Decode a 256-byte V509 flash macro slot back into MacroSlot */
export function decodeMacroSlot(slot: number, raw: Uint8Array, name?: string): MacroSlot {
  const defaultName = name || `Macro ${slot + 1}`;
  if (raw.length < 4) {
    return { slot, name: defaultName, repeatCount: 1, events: [] };
  }
  const rc = raw[0] | (raw[1] << 8);
  // Erased flash is 0xFFFF or empty 0x0000
  if (rc === 0xffff || (raw[2] === 0xff && raw[3] === 0xff) || (raw[2] === 0 && raw[3] === 0)) {
    return { slot, name: defaultName, repeatCount: Math.max(1, rc === 0xffff ? 1 : rc || 1), events: [] };
  }

  const events: MacroEvent[] = [];
  let off = 2;
  while (off + 1 < MACRO_SLOT_SIZE) {
    const code = raw[off];
    const flags = raw[off + 1];
    if ((code === 0 && flags === 0) || (code === 0xff && flags === 0xff)) break;

    if (code === 0xf9) {
      // Akko Cloud Driver 4-byte mouse_move record: [0xF9, flags, dx, dy], plus 2-byte extended delay if (flags & 0x7f) === 0
      off += 4;
      if ((flags & 0x7f) === 0) {
        if (off + 1 >= MACRO_SLOT_SIZE) break;
        off += 2;
      }
      continue;
    }

    const isDown = (flags & 0x80) !== 0;
    let delayMs = flags & 0x7f;
    off += 2;
    if (delayMs === 0) {
      if (off + 1 >= MACRO_SLOT_SIZE) break;
      delayMs = raw[off] | (raw[off + 1] << 8);
      if (delayMs === 0) delayMs = 1;
      off += 2;
    }

    if (code >= 0x04 && code <= 0xef) {
      events.push({ id: nextMacroEventId(), kind: 'key', usage: code, isDown, delayMs });
    } else if (code >= 0xf0 && code <= 0xf8) {
      events.push({ id: nextMacroEventId(), kind: 'mouse', usage: code, isDown, delayMs });
    }
  }

  return {
    slot,
    name: defaultName,
    repeatCount: Math.max(1, rc || 1),
    events,
  };
}

/** Convert a short ASCII string into key press/release macro events (US QWERTY mapping) */
const CHAR_TO_HID: Record<string, { usage: number; shift?: boolean }> = {
  ' ': { usage: 0x2c },
  '\n': { usage: 0x28 },
  '\t': { usage: 0x2b },
  '-': { usage: 0x2d }, '_': { usage: 0x2d, shift: true },
  '=': { usage: 0x2e }, '+': { usage: 0x2e, shift: true },
  '[': { usage: 0x2f }, '{': { usage: 0x2f, shift: true },
  ']': { usage: 0x30 }, '}': { usage: 0x30, shift: true },
  '\\': { usage: 0x31 }, '|': { usage: 0x31, shift: true },
  ';': { usage: 0x33 }, ':': { usage: 0x33, shift: true },
  "'": { usage: 0x34 }, '"': { usage: 0x34, shift: true },
  '`': { usage: 0x35 }, '~': { usage: 0x35, shift: true },
  ',': { usage: 0x36 }, '<': { usage: 0x36, shift: true },
  '.': { usage: 0x37 }, '>': { usage: 0x37, shift: true },
  '/': { usage: 0x38 }, '?': { usage: 0x38, shift: true },
  '!': { usage: 0x1e, shift: true }, '@': { usage: 0x1f, shift: true },
  '#': { usage: 0x20, shift: true }, '$': { usage: 0x21, shift: true },
  '%': { usage: 0x22, shift: true }, '^': { usage: 0x23, shift: true },
  '&': { usage: 0x24, shift: true }, '*': { usage: 0x25, shift: true },
  '(': { usage: 0x26, shift: true }, ')': { usage: 0x27, shift: true },
};

export function textToMacroEvents(text: string, delayMs = 15): MacroEvent[] {
  const out: MacroEvent[] = [];
  const d = Math.max(1, Math.min(1000, Math.round(delayMs)));
  for (const ch of text) {
    let usage: number | null = null;
    let shift = false;
    if (ch >= 'a' && ch <= 'z') {
      usage = 0x04 + (ch.charCodeAt(0) - 97);
    } else if (ch >= 'A' && ch <= 'Z') {
      usage = 0x04 + (ch.charCodeAt(0) - 65);
      shift = true;
    } else if (ch >= '1' && ch <= '9') {
      usage = 0x1e + (ch.charCodeAt(0) - 49);
    } else if (ch === '0') {
      usage = 0x27;
    } else if (CHAR_TO_HID[ch]) {
      usage = CHAR_TO_HID[ch].usage;
      shift = !!CHAR_TO_HID[ch].shift;
    }
    if (usage === null) continue;
    if (shift) out.push({ id: nextMacroEventId(), kind: 'key', usage: 0xe1, isDown: true, delayMs: 8 });
    out.push({ id: nextMacroEventId(), kind: 'key', usage, isDown: true, delayMs: d });
    out.push({ id: nextMacroEventId(), kind: 'key', usage, isDown: false, delayMs: d });
    if (shift) out.push({ id: nextMacroEventId(), kind: 'key', usage: 0xe1, isDown: false, delayMs: 8 });
  }
  return out;
}
