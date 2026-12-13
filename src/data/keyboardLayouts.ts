import type { RongyuanMatrixSlot } from '../protocol/rongyuan/types';
import {
  AKKO_CODE_TO_DOM,
  buildBoardLayoutDef,
  formatAkkoKeycode,
  type BoardLayoutDef,
  type KnobActionDef,
  type KnobDef,
  type PhysicalKeyDef,
  type PhysicalLayout,
  type ScreenDef,
} from './ukIsoLayout';

interface TemplateKey {
  /** Primary Akko 32-bit LE code to match in RongyuanMatrixSlot (e.g. 0x001a0000 for W) */
  matchCode: number;
  /** Optional alternate codes if a regional/model variant uses a different key in the same physical spot */
  altCodes?: number[];
  domCode?: string;
  label: string;
  subLabel?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  isIsoEnter?: boolean;
  angle?: number;
  category: PhysicalKeyDef['category'];
}

interface PhysicalTemplate {
  id: string;
  physicalLayout: PhysicalLayout;
  keys: TemplateKey[];
  knob?: { x: number; y: number };
  /** Optional key to bind at the knob position when a board sharing a knob template has no encoder slots */
  knobFallbackKey?: TemplateKey;
  screen?: ScreenDef;
}

const k = (
  matchCode: number,
  domCode: string | undefined,
  label: string,
  x: number,
  y: number,
  w: number,
  h: number,
  category: PhysicalKeyDef['category'],
  extra?: Partial<TemplateKey>
): TemplateKey => ({
  matchCode,
  domCode,
  label,
  x,
  y,
  w,
  h,
  category,
  ...extra,
});

// ---------------------------------------------------------------------------
// Shared Row Builders (eliminates duplication across 60/65/75/TKL/98/100%)
// ---------------------------------------------------------------------------

function buildFRow(y: number, mode: 'compact75' | 'spaced'): TemplateKey[] {
  const f1x = mode === 'spaced' ? 2.0 : 1.25;
  const g1 = mode === 'spaced' ? 0.5 : 0.25;
  const f5x = f1x + 4 + g1;
  const f9x = f5x + 4 + g1;
  return [
    k(0x00290000, 'Escape', 'Esc', 0, y, 1, 1, 'fn'),
    k(0x003a0000, 'F1', 'F1', f1x, y, 1, 1, 'fn'),
    k(0x003b0000, 'F2', 'F2', f1x + 1, y, 1, 1, 'fn'),
    k(0x003c0000, 'F3', 'F3', f1x + 2, y, 1, 1, 'fn'),
    k(0x003d0000, 'F4', 'F4', f1x + 3, y, 1, 1, 'fn'),
    k(0x003e0000, 'F5', 'F5', f5x, y, 1, 1, 'fn'),
    k(0x003f0000, 'F6', 'F6', f5x + 1, y, 1, 1, 'fn'),
    k(0x00400000, 'F7', 'F7', f5x + 2, y, 1, 1, 'fn'),
    k(0x00410000, 'F8', 'F8', f5x + 3, y, 1, 1, 'fn'),
    k(0x00420000, 'F9', 'F9', f9x, y, 1, 1, 'fn'),
    k(0x00430000, 'F10', 'F10', f9x + 1, y, 1, 1, 'fn'),
    k(0x00440000, 'F11', 'F11', f9x + 2, y, 1, 1, 'fn'),
    k(0x00450000, 'F12', 'F12', f9x + 3, y, 1, 1, 'fn'),
  ];
}

function buildNumberRow(y: number, firstKeyEsc = false): TemplateKey[] {
  return [
    firstKeyEsc
      ? k(0x00290000, 'Escape', 'Esc', 0, y, 1, 1, 'fn')
      : k(0x00350000, 'Backquote', '`', 0, y, 1, 1, 'punct', { subLabel: '~' }),
    k(0x001e0000, 'Digit1', '1', 1, y, 1, 1, 'number', { subLabel: '!' }),
    k(0x001f0000, 'Digit2', '2', 2, y, 1, 1, 'number', { subLabel: '@' }),
    k(0x00200000, 'Digit3', '3', 3, y, 1, 1, 'number', { subLabel: '#' }),
    k(0x00210000, 'Digit4', '4', 4, y, 1, 1, 'number', { subLabel: '$' }),
    k(0x00220000, 'Digit5', '5', 5, y, 1, 1, 'number', { subLabel: '%' }),
    k(0x00230000, 'Digit6', '6', 6, y, 1, 1, 'number', { subLabel: '^' }),
    k(0x00240000, 'Digit7', '7', 7, y, 1, 1, 'number', { subLabel: '&' }),
    k(0x00250000, 'Digit8', '8', 8, y, 1, 1, 'number', { subLabel: '*' }),
    k(0x00260000, 'Digit9', '9', 9, y, 1, 1, 'number', { subLabel: '(' }),
    k(0x00270000, 'Digit0', '0', 10, y, 1, 1, 'number', { subLabel: ')' }),
    k(0x002d0000, 'Minus', '-', 11, y, 1, 1, 'punct', { subLabel: '_' }),
    k(0x002e0000, 'Equal', '=', 12, y, 1, 1, 'punct', { subLabel: '+' }),
    k(0x002a0000, 'Backspace', 'Bksp', 13, y, 2, 1, 'mod'),
  ];
}

function buildNumberRowJis(y: number, firstKeyEsc = false): TemplateKey[] {
  return [
    firstKeyEsc
      ? k(0x00290000, 'Escape', 'Esc', 0, y, 1, 1, 'fn')
      : k(0x00350000, 'Backquote', '半/全', 0, y, 1, 1, 'punct'),
    k(0x001e0000, 'Digit1', '1', 1, y, 1, 1, 'number', { subLabel: '!' }),
    k(0x001f0000, 'Digit2', '2', 2, y, 1, 1, 'number', { subLabel: '"' }),
    k(0x00200000, 'Digit3', '3', 3, y, 1, 1, 'number', { subLabel: '#' }),
    k(0x00210000, 'Digit4', '4', 4, y, 1, 1, 'number', { subLabel: '$' }),
    k(0x00220000, 'Digit5', '5', 5, y, 1, 1, 'number', { subLabel: '%' }),
    k(0x00230000, 'Digit6', '6', 6, y, 1, 1, 'number', { subLabel: '&' }),
    k(0x00240000, 'Digit7', '7', 7, y, 1, 1, 'number', { subLabel: '\'' }),
    k(0x00250000, 'Digit8', '8', 8, y, 1, 1, 'number', { subLabel: '(' }),
    k(0x00260000, 'Digit9', '9', 9, y, 1, 1, 'number', { subLabel: ')' }),
    k(0x00270000, 'Digit0', '0', 10, y, 1, 1, 'number'),
    k(0x002d0000, 'Minus', '-', 11, y, 1, 1, 'punct', { subLabel: '=' }),
    k(0x002e0000, 'Equal', '^', 12, y, 1, 1, 'punct', { subLabel: '~' }),
    k(0x00890000, 'IntlYen', '¥', 13, y, 1, 1, 'punct', { subLabel: '|' }),
    k(0x002a0000, 'Backspace', 'Bksp', 14, y, 1, 1, 'mod'),
  ];
}

function buildQwertyRow(y: number, std: 'ansi' | 'iso' | 'jis'): TemplateKey[] {
  const keys: TemplateKey[] = [
    k(0x002b0000, 'Tab', 'Tab', 0, y, 1.5, 1, 'mod'),
    k(0x00140000, 'KeyQ', 'Q', 1.5, y, 1, 1, 'alpha'),
    k(0x001a0000, 'KeyW', 'W', 2.5, y, 1, 1, 'alpha'),
    k(0x00080000, 'KeyE', 'E', 3.5, y, 1, 1, 'alpha'),
    k(0x00150000, 'KeyR', 'R', 4.5, y, 1, 1, 'alpha'),
    k(0x00170000, 'KeyT', 'T', 5.5, y, 1, 1, 'alpha'),
    k(0x001c0000, 'KeyY', 'Y', 6.5, y, 1, 1, 'alpha'),
    k(0x00180000, 'KeyU', 'U', 7.5, y, 1, 1, 'alpha'),
    k(0x000c0000, 'KeyI', 'I', 8.5, y, 1, 1, 'alpha'),
    k(0x00120000, 'KeyO', 'O', 9.5, y, 1, 1, 'alpha'),
    k(0x00130000, 'KeyP', 'P', 10.5, y, 1, 1, 'alpha'),
    k(0x002f0000, 'BracketLeft', '[', 11.5, y, 1, 1, 'punct', { subLabel: '{' }),
    k(0x00300000, 'BracketRight', ']', 12.5, y, 1, 1, 'punct', { subLabel: '}' }),
  ];
  if (std === 'ansi') {
    keys.push(k(0x00310000, 'Backslash', '\\', 13.5, y, 1.5, 1, 'punct', { subLabel: '|' }));
  } else {
    keys.push(k(0x00280000, 'Enter', 'Enter', 13.5, y, 1.5, 2, 'mod', { isIsoEnter: true }));
  }
  return keys;
}

function buildHomeRow(y: number, std: 'ansi' | 'iso' | 'jis'): TemplateKey[] {
  const keys: TemplateKey[] = [
    k(0x00390000, 'CapsLock', 'Caps', 0, y, 1.75, 1, 'mod'),
    k(0x00040000, 'KeyA', 'A', 1.75, y, 1, 1, 'alpha'),
    k(0x00160000, 'KeyS', 'S', 2.75, y, 1, 1, 'alpha'),
    k(0x00070000, 'KeyD', 'D', 3.75, y, 1, 1, 'alpha'),
    k(0x00090000, 'KeyF', 'F', 4.75, y, 1, 1, 'alpha'),
    k(0x000a0000, 'KeyG', 'G', 5.75, y, 1, 1, 'alpha'),
    k(0x000b0000, 'KeyH', 'H', 6.75, y, 1, 1, 'alpha'),
    k(0x000d0000, 'KeyJ', 'J', 7.75, y, 1, 1, 'alpha'),
    k(0x000e0000, 'KeyK', 'K', 8.75, y, 1, 1, 'alpha'),
    k(0x000f0000, 'KeyL', 'L', 9.75, y, 1, 1, 'alpha'),
    k(0x00330000, 'Semicolon', ';', 10.75, y, 1, 1, 'punct', { subLabel: ':' }),
    k(0x00340000, 'Quote', "'", 11.75, y, 1, 1, 'punct', { subLabel: '"' }),
  ];
  if (std === 'ansi') {
    keys.push(k(0x00280000, 'Enter', 'Enter', 12.75, y, 2.25, 1, 'mod'));
  } else {
    keys.push(k(0x00320000, 'Backslash', '#', 12.75, y, 1, 1, 'punct', { subLabel: '~' }));
  }
  return keys;
}

function buildShiftRow(
  y: number,
  std: 'ansi' | 'iso' | 'jis',
  compactRightShift: boolean
): TemplateKey[] {
  const keys: TemplateKey[] = [];
  if (std === 'iso') {
    keys.push(k(0x00e10000, 'ShiftLeft', 'LShift', 0, y, 1.25, 1, 'mod'));
    keys.push(k(0x00640000, 'IntlBackslash', '\\', 1.25, y, 1, 1, 'punct', { subLabel: '|' }));
  } else {
    keys.push(k(0x00e10000, 'ShiftLeft', 'LShift', 0, y, 2.25, 1, 'mod'));
  }
  const zx = 2.25;
  keys.push(
    k(0x001d0000, 'KeyZ', 'Z', zx, y, 1, 1, 'alpha'),
    k(0x001b0000, 'KeyX', 'X', zx + 1, y, 1, 1, 'alpha'),
    k(0x00060000, 'KeyC', 'C', zx + 2, y, 1, 1, 'alpha'),
    k(0x00190000, 'KeyV', 'V', zx + 3, y, 1, 1, 'alpha'),
    k(0x00050000, 'KeyB', 'B', zx + 4, y, 1, 1, 'alpha'),
    k(0x00110000, 'KeyN', 'N', zx + 5, y, 1, 1, 'alpha'),
    k(0x00100000, 'KeyM', 'M', zx + 6, y, 1, 1, 'alpha'),
    k(0x00360000, 'Comma', ',', zx + 7, y, 1, 1, 'punct', { subLabel: '<' }),
    k(0x00370000, 'Period', '.', zx + 8, y, 1, 1, 'punct', { subLabel: '>' }),
    k(0x00380000, 'Slash', '/', zx + 9, y, 1, 1, 'punct', { subLabel: '?' })
  );
  if (std === 'jis') {
    keys.push(k(0x00870000, 'IntlRo', '_', 12.25, y, 1, 1, 'punct'));
    keys.push(k(0x00e50000, 'ShiftRight', 'RShift', 13.25, y, 1.75, 1, 'mod'));
  } else if (compactRightShift) {
    keys.push(k(0x00e50000, 'ShiftRight', 'RShift', 12.25, y, 1.75, 1, 'mod'));
  } else {
    keys.push(k(0x00e50000, 'ShiftRight', 'RShift', 12.25, y, 2.75, 1, 'mod'));
  }
  return keys;
}

const FN_CODE = 0x0000010a;

function buildBottomRowCompact(y: number, hasRightCtrl: boolean): TemplateKey[] {
  const keys: TemplateKey[] = [
    k(0x00e00000, 'ControlLeft', 'LCtrl', 0, y, 1.25, 1, 'mod'),
    k(0x00e30000, 'MetaLeft', 'Win', 1.25, y, 1.25, 1, 'mod'),
    k(0x00e20000, 'AltLeft', 'LAlt', 2.5, y, 1.25, 1, 'mod'),
    k(0x002c0000, 'Space', 'Space', 3.75, y, 6.25, 1, 'mod'),
  ];
  if (hasRightCtrl) {
    keys.push(
      k(0x00e60000, 'AltRight', 'RAlt', 10.0, y, 1, 1, 'mod'),
      k(FN_CODE, undefined, 'Fn', 11.0, y, 1, 1, 'mod'),
      k(0x00e40000, 'ControlRight', 'RCtrl', 12.0, y, 1, 1, 'mod', { altCodes: [0x00650000] })
    );
  } else {
    keys.push(
      k(0x00e60000, 'AltRight', 'RAlt', 10.0, y, 1.5, 1, 'mod'),
      k(FN_CODE, undefined, 'Fn', 11.5, y, 1.5, 1, 'mod')
    );
  }
  return keys;
}

function buildBottomRowCompact4(y: number): TemplateKey[] {
  return [
    k(0x00e00000, 'ControlLeft', 'LCtrl', 0, y, 1.25, 1, 'mod'),
    k(0x00e30000, 'MetaLeft', 'Win', 1.25, y, 1.25, 1, 'mod'),
    k(0x00e20000, 'AltLeft', 'LAlt', 2.5, y, 1.25, 1, 'mod'),
    k(0x002c0000, 'Space', 'Space', 3.75, y, 6.25, 1, 'mod'),
    k(0x00e60000, 'AltRight', 'RAlt', 10.0, y, 0.75, 1, 'mod'),
    k(FN_CODE, undefined, 'Fn', 10.75, y, 0.75, 1, 'mod'),
    k(0x00650000, 'ContextMenu', 'Menu', 11.5, y, 0.75, 1, 'mod'),
    k(0x00e40000, 'ControlRight', 'RCtrl', 12.25, y, 0.75, 1, 'mod'),
  ];
}

function buildBottomRowFull(y: number, twoKeyRight = false): TemplateKey[] {
  const base: TemplateKey[] = [
    k(0x00e00000, 'ControlLeft', 'LCtrl', 0, y, 1.25, 1, 'mod'),
    k(0x00e30000, 'MetaLeft', 'Win', 1.25, y, 1.25, 1, 'mod'),
    k(0x00e20000, 'AltLeft', 'LAlt', 2.5, y, 1.25, 1, 'mod'),
    k(0x002c0000, 'Space', 'Space', 3.75, y, 6.25, 1, 'mod'),
  ];
  if (twoKeyRight) {
    base.push(
      k(0x00e60000, 'AltRight', 'RAlt', 10.0, y, 2.5, 1, 'mod'),
      k(FN_CODE, undefined, 'Fn', 12.5, y, 2.5, 1, 'mod')
    );
    return base;
  }
  base.push(
    k(0x00e60000, 'AltRight', 'RAlt', 10.0, y, 1.25, 1, 'mod'),
    k(FN_CODE, undefined, 'Fn', 11.25, y, 1.25, 1, 'mod'),
    k(0x00650000, 'ContextMenu', 'Menu', 12.5, y, 1.25, 1, 'mod', { altCodes: [0x00e70000] }),
    k(0x00e40000, 'ControlRight', 'RCtrl', 13.75, y, 1.25, 1, 'mod')
  );
  return base;
}

function buildBottomRowJis(y: number, fullWidth: boolean): TemplateKey[] {
  const keys: TemplateKey[] = [
    k(0x00e00000, 'ControlLeft', 'LCtrl', 0, y, 1.25, 1, 'mod'),
    k(0x00e30000, 'MetaLeft', 'Win', 1.25, y, 1.25, 1, 'mod'),
    k(0x00e20000, 'AltLeft', 'LAlt', 2.5, y, 1.25, 1, 'mod'),
    k(0x008b0000, 'NonConvert', '無変換', 3.75, y, 1, 1, 'mod'),
    k(0x002c0000, 'Space', 'Space', 4.75, y, 3.25, 1, 'mod'),
    k(0x008a0000, 'Convert', '変換', 8.0, y, 1, 1, 'mod'),
    k(0x00880000, 'KanaMode', 'かな', 9.0, y, 1, 1, 'mod'),
    k(0x00e60000, 'AltRight', 'RAlt', 10.0, y, 1.25, 1, 'mod'),
    k(FN_CODE, undefined, 'Fn', 11.25, y, 1.25, 1, 'mod'),
  ];
  if (fullWidth) {
    keys.push(k(0x00e40000, 'ControlRight', 'RCtrl', 12.5, y, 2.5, 1, 'mod'));
  } else {
    keys.push(k(0x00e40000, 'ControlRight', 'RCtrl', 12.5, y, 1.25, 1, 'mod'));
    keys.push(k(0x00650000, 'ContextMenu', 'Menu', 13.75, y, 1.25, 1, 'mod'));
  }
  return keys;
}

// ---------------------------------------------------------------------------
// 12 Physical Templates
// ---------------------------------------------------------------------------

function make60(std: 'ansi' | 'iso'): PhysicalTemplate {
  return {
    id: `60-${std}`,
    physicalLayout: std,
    keys: [
      ...buildNumberRow(0, true),
      ...buildQwertyRow(1, std),
      ...buildHomeRow(2, std),
      ...buildShiftRow(3, std, false),
      ...buildBottomRowFull(4),
    ],
  };
}

function make60Jis(): PhysicalTemplate {
  return {
    id: '60-jis',
    physicalLayout: 'jis',
    keys: [
      ...buildNumberRowJis(0, true),
      ...buildQwertyRow(1, 'jis'),
      ...buildHomeRow(2, 'jis'),
      ...buildShiftRow(3, 'jis', true),
      ...buildBottomRowJis(4, true),
    ],
  };
}

function make65(std: 'ansi' | 'iso', doubleNav = false): PhysicalTemplate {
  const keys: TemplateKey[] = [
    ...buildNumberRow(0, true),
    ...buildQwertyRow(1, std),
    ...buildHomeRow(2, std),
    ...buildShiftRow(3, std, true),
    ...(doubleNav ? buildBottomRowCompact4(4) : buildBottomRowCompact(4, true)),
    // Arrow cluster
    k(0x00520000, 'ArrowUp', '↑', 14.05, 3, 1, 1, 'nav'),
    k(0x00500000, 'ArrowLeft', '←', 13.05, 4, 1, 1, 'nav'),
    k(0x00510000, 'ArrowDown', '↓', 14.05, 4, 1, 1, 'nav'),
    k(0x004f0000, 'ArrowRight', '→', 15.1, 4, 1, 1, 'nav'),
    // Right nav column 1 (x = 15.1)
    k(0x004a0000, 'Home', 'Home', 15.1, 0, 1, 1, 'nav', { altCodes: [0x004c0000] }),
    k(0x004c0000, 'Delete', 'Del', 15.1, 1, 1, 1, 'nav', { altCodes: [0x004b0000] }),
    k(0x004b0000, 'PageUp', 'PgUp', 15.1, 2, 1, 1, 'nav', { altCodes: [0x004e0000] }),
    k(0x004e0000, 'PageDown', 'PgDn', 15.1, 3, 1, 1, 'nav', { altCodes: [0x004d0000] }),
  ];
  if (doubleNav) {
    keys.push(
      k(0x00490000, 'Insert', 'Ins', 16.15, 0, 1, 1, 'nav'),
      k(0x004d0000, 'End', 'End', 16.15, 1, 1, 1, 'nav')
    );
    return {
      id: '65-double-nav',
      physicalLayout: std,
      keys,
      screen: { x: 16.15, y: 2, w: 1, h: 1, label: 'TFT 240×240' },
      knob: { x: 16.15, y: 3 },
    };
  }
  return { id: `65-${std}`, physicalLayout: std, keys };
}

function make65Alice(): PhysicalTemplate {
  const L = -7;
  const R = 7;
  const keys: TemplateKey[] = [
    // Left-side nav column (x = 0)
    k(0x004c0000, 'Delete', 'Del', 0, 0, 1, 1, 'nav'),
    k(0x004b0000, 'PageUp', 'PgUp', 0, 1, 1, 1, 'nav'),
    k(0x004e0000, 'PageDown', 'PgDn', 0, 2, 1, 1, 'nav'),
    k(FN_CODE, undefined, 'Fn', 0, 3, 1, 1, 'mod'),

    // Row 0 (Numbers) - Left half (tilted -7 deg)
    k(0x00290000, 'Escape', 'Esc', 1.25, 0, 1, 1, 'fn', { angle: L }),
    k(0x001e0000, 'Digit1', '1', 2.25, 0.05, 1, 1, 'number', { angle: L }),
    k(0x001f0000, 'Digit2', '2', 3.25, 0.1, 1, 1, 'number', { angle: L }),
    k(0x00200000, 'Digit3', '3', 4.25, 0.15, 1, 1, 'number', { angle: L }),
    k(0x00210000, 'Digit4', '4', 5.25, 0.2, 1, 1, 'number', { angle: L }),
    k(0x00220000, 'Digit5', '5', 6.25, 0.25, 1, 1, 'number', { angle: L }),
    k(0x00230000, 'Digit6', '6', 7.25, 0.3, 1, 1, 'number', { angle: L }),
    // Row 0 - Right half (tilted +7 deg)
    k(0x00240000, 'Digit7', '7', 8.75, 0.3, 1, 1, 'number', { angle: R }),
    k(0x00250000, 'Digit8', '8', 9.75, 0.25, 1, 1, 'number', { angle: R }),
    k(0x00260000, 'Digit9', '9', 10.75, 0.2, 1, 1, 'number', { angle: R }),
    k(0x00270000, 'Digit0', '0', 11.75, 0.15, 1, 1, 'number', { angle: R }),
    k(0x002d0000, 'Minus', '-', 12.75, 0.1, 1, 1, 'punct', { angle: R }),
    k(0x002e0000, 'Equal', '=', 13.75, 0.05, 1, 1, 'punct', { angle: R }),
    k(0x002a0000, 'Backspace', 'Bksp', 14.75, 0, 2, 1, 'mod', { angle: R }),

    // Row 1 (QWERTY)
    k(0x002b0000, 'Tab', 'Tab', 1.25, 1.0, 1.5, 1, 'mod', { angle: L }),
    k(0x00140000, 'KeyQ', 'Q', 2.75, 1.05, 1, 1, 'alpha', { angle: L }),
    k(0x001a0000, 'KeyW', 'W', 3.75, 1.1, 1, 1, 'alpha', { angle: L }),
    k(0x00080000, 'KeyE', 'E', 4.75, 1.15, 1, 1, 'alpha', { angle: L }),
    k(0x00150000, 'KeyR', 'R', 5.75, 1.2, 1, 1, 'alpha', { angle: L }),
    k(0x00170000, 'KeyT', 'T', 6.75, 1.25, 1, 1, 'alpha', { angle: L }),
    k(0x001c0000, 'KeyY', 'Y', 8.25, 1.25, 1, 1, 'alpha', { angle: R }),
    k(0x00180000, 'KeyU', 'U', 9.25, 1.2, 1, 1, 'alpha', { angle: R }),
    k(0x000c0000, 'KeyI', 'I', 10.25, 1.15, 1, 1, 'alpha', { angle: R }),
    k(0x00120000, 'KeyO', 'O', 11.25, 1.1, 1, 1, 'alpha', { angle: R }),
    k(0x00130000, 'KeyP', 'P', 12.25, 1.05, 1, 1, 'alpha', { angle: R }),
    k(0x002f0000, 'BracketLeft', '[', 13.25, 1.0, 1, 1, 'punct', { angle: R }),
    k(0x00300000, 'BracketRight', ']', 14.25, 0.95, 1, 1, 'punct', { angle: R }),
    k(0x00310000, 'Backslash', '\\', 15.25, 0.9, 1.5, 1, 'punct', { angle: R }),

    // Row 2 (Home)
    k(0x00390000, 'CapsLock', 'Caps', 1.25, 2.0, 1.75, 1, 'mod', { angle: L }),
    k(0x00040000, 'KeyA', 'A', 3.0, 2.05, 1, 1, 'alpha', { angle: L }),
    k(0x00160000, 'KeyS', 'S', 4.0, 2.1, 1, 1, 'alpha', { angle: L }),
    k(0x00070000, 'KeyD', 'D', 5.0, 2.15, 1, 1, 'alpha', { angle: L }),
    k(0x00090000, 'KeyF', 'F', 6.0, 2.2, 1, 1, 'alpha', { angle: L }),
    k(0x000a0000, 'KeyG', 'G', 7.0, 2.25, 1, 1, 'alpha', { angle: L }),
    k(0x000b0000, 'KeyH', 'H', 8.5, 2.25, 1, 1, 'alpha', { angle: R }),
    k(0x000d0000, 'KeyJ', 'J', 9.5, 2.2, 1, 1, 'alpha', { angle: R }),
    k(0x000e0000, 'KeyK', 'K', 10.5, 2.15, 1, 1, 'alpha', { angle: R }),
    k(0x000f0000, 'KeyL', 'L', 11.5, 2.1, 1, 1, 'alpha', { angle: R }),
    k(0x00330000, 'Semicolon', ';', 12.5, 2.05, 1, 1, 'punct', { angle: R }),
    k(0x00340000, 'Quote', "'", 13.5, 2.0, 1, 1, 'punct', { angle: R }),
    k(0x00280000, 'Enter', 'Enter', 14.5, 1.95, 2.25, 1, 'mod', { angle: R }),

    // Row 3 (Shift + extra B)
    k(0x00e10000, 'ShiftLeft', 'LShift', 1.25, 3.0, 2.25, 1, 'mod', { angle: L }),
    k(0x001d0000, 'KeyZ', 'Z', 3.5, 3.05, 1, 1, 'alpha', { angle: L }),
    k(0x001b0000, 'KeyX', 'X', 4.5, 3.1, 1, 1, 'alpha', { angle: L }),
    k(0x00060000, 'KeyC', 'C', 5.5, 3.15, 1, 1, 'alpha', { angle: L }),
    k(0x00190000, 'KeyV', 'V', 6.5, 3.2, 1, 1, 'alpha', { angle: L }),
    k(0x00050000, 'KeyB', 'B', 7.5, 3.25, 1, 1, 'alpha', { angle: L }),
    k(0x00050000, 'KeyB', 'B', 8.75, 3.25, 1, 1, 'alpha', { angle: R }),
    k(0x00110000, 'KeyN', 'N', 9.75, 3.2, 1, 1, 'alpha', { angle: R }),
    k(0x00100000, 'KeyM', 'M', 10.75, 3.15, 1, 1, 'alpha', { angle: R }),
    k(0x00360000, 'Comma', ',', 11.75, 3.1, 1, 1, 'punct', { angle: R }),
    k(0x00370000, 'Period', '.', 12.75, 3.05, 1, 1, 'punct', { angle: R }),
    k(0x00380000, 'Slash', '/', 13.75, 3.0, 1, 1, 'punct', { angle: R }),
    k(0x00e50000, 'ShiftRight', 'RShift', 14.75, 2.95, 1.25, 1, 'mod', { angle: R }),
    k(0x00520000, 'ArrowUp', '↑', 16.1, 3.0, 1, 1, 'nav'),

    // Row 4 (Dual Space + Arrows)
    k(0x00e00000, 'ControlLeft', 'LCtrl', 1.25, 4.05, 1.5, 1, 'mod', { angle: L }),
    k(0x00e30000, 'MetaLeft', 'Win', 2.75, 4.1, 1.25, 1, 'mod', { angle: L }),
    k(0x00e20000, 'AltLeft', 'LAlt', 4.0, 4.15, 1.25, 1, 'mod', { angle: L }),
    k(0x002c0000, 'Space', 'Space', 5.25, 4.25, 2.25, 1, 'mod', { angle: L }),
    k(0x002c0000, 'Space', 'Space', 8.75, 4.25, 2.75, 1, 'mod', { angle: R }),
    k(0x00e60000, 'AltRight', 'RAlt', 11.5, 4.15, 1.25, 1, 'mod', { angle: R }),
    k(0x00500000, 'ArrowLeft', '←', 15.1, 4.0, 1, 1, 'nav'),
    k(0x00510000, 'ArrowDown', '↓', 16.1, 4.0, 1, 1, 'nav'),
    k(0x004f0000, 'ArrowRight', '→', 17.1, 4.0, 1, 1, 'nav'),
  ];
  return { id: '65-alice', physicalLayout: 'ansi', keys };
}

function make75(std: 'ansi' | 'iso', hasKnob: boolean, doubleNav = false): PhysicalTemplate {
  const keys: TemplateKey[] = [
    ...buildFRow(0, 'compact75'),
    ...buildNumberRow(1.2),
    ...buildQwertyRow(2.2, std),
    ...buildHomeRow(3.2, std),
    ...buildShiftRow(4.2, std, true),
    ...(doubleNav ? buildBottomRowCompact4(5.2) : buildBottomRowCompact(5.2, true)),
    // Arrow cluster
    k(0x00520000, 'ArrowUp', '↑', 14.05, 4.2, 1, 1, 'nav'),
    k(0x00500000, 'ArrowLeft', '←', 13.05, 5.2, 1, 1, 'nav'),
    k(0x00510000, 'ArrowDown', '↓', 14.05, 5.2, 1, 1, 'nav'),
    k(0x004f0000, 'ArrowRight', '→', 15.1, 5.2, 1, 1, 'nav'),
    // Nav column (matches MOD007S V3 HE: Home, PgUp, PgDn, End)
    k(0x004a0000, 'Home', 'Home', 15.1, 1.2, 1, 1, 'nav', { altCodes: [0x004c0000, 0x00490000] }),
    k(0x004b0000, 'PageUp', 'PgUp', 15.1, 2.2, 1, 1, 'nav', { altCodes: [0x004d0000] }),
    k(0x004e0000, 'PageDown', 'PgDn', 15.1, 3.2, 1, 1, 'nav', { altCodes: [0x004b0000] }),
    k(0x004d0000, 'End', 'End', 15.1, 4.2, 1, 1, 'nav', { altCodes: [0x004e0000] }),
  ];

  if (!hasKnob) {
    keys.push(k(0x004c0000, 'Delete', 'Del', 13.85, 0, 1, 1, 'nav', { altCodes: [0x00490000, 0x00460000] }));
    keys.push(k(0x00490000, 'Insert', 'Ins', 15.1, 0, 1, 1, 'nav', { altCodes: [0x00460000, 0x004c0000] }));
  } else if (doubleNav) {
    keys.push(
      k(0x00460000, 'PrintScreen', 'PrtSc', 13.85, 0, 1, 1, 'nav'),
      k(0x00470000, 'ScrollLock', 'ScrLk', 15.1, 0, 1, 1, 'nav'),
      k(0x00480000, 'Pause', 'Pause', 16.15, 0, 1, 1, 'nav'),
      k(0x004c0000, 'Delete', 'Del', 16.15, 1.2, 1, 1, 'nav'),
      k(0x00490000, 'Insert', 'Ins', 16.15, 2.2, 1, 1, 'nav')
    );
    return {
      id: `75-${std}-knob-2nav`,
      physicalLayout: std,
      keys,
      screen: { x: 16.15, y: 3.2, w: 1, h: 1, label: 'TFT 240×240' },
      knob: { x: 16.15, y: 4.2 },
    };
  } else {
    // Standard 75% with knob: Del at top-right next to F12
    keys.push(k(0x004c0000, 'Delete', 'Del', 13.85, 0, 1, 1, 'nav', { altCodes: [0x00490000, 0x00460000] }));
  }

  return {
    id: `75-${std}${hasKnob ? '-knob' : ''}`,
    physicalLayout: std,
    keys,
    knob: hasKnob ? { x: 15.1, y: 0 } : undefined,
    knobFallbackKey: hasKnob ? k(0x00490000, 'Insert', 'Ins', 15.1, 0, 1, 1, 'nav') : undefined,
  };
}

function make75ScreenKnob(
  std: 'ansi' | 'iso',
  navVariant: 'del-pgup-pgdn-end' | 'del-home-pgup-pgdn'
): PhysicalTemplate {
  const navKeys: TemplateKey[] =
    navVariant === 'del-pgup-pgdn-end'
      ? [
          k(0x004c0000, 'Delete', 'Del', 15.1, 1.2, 1, 1, 'nav'),
          k(0x004b0000, 'PageUp', 'PgUp', 15.1, 2.2, 1, 1, 'nav'),
          k(0x004e0000, 'PageDown', 'PgDn', 15.1, 3.2, 1, 1, 'nav'),
          k(0x004d0000, 'End', 'End', 15.1, 4.2, 1, 1, 'nav'),
        ]
      : [
          k(0x004c0000, 'Delete', 'Del', 15.1, 1.2, 1, 1, 'nav'),
          k(0x004a0000, 'Home', 'Home', 15.1, 2.2, 1, 1, 'nav'),
          k(0x004b0000, 'PageUp', 'PgUp', 15.1, 3.2, 1, 1, 'nav'),
          k(0x004e0000, 'PageDown', 'PgDn', 15.1, 4.2, 1, 1, 'nav'),
        ];

  return {
    id: `75-${std}-screen-knob`,
    physicalLayout: std,
    keys: [
      ...buildFRow(0, 'compact75'),
      ...buildNumberRow(1.2),
      ...buildQwertyRow(2.2, std),
      ...buildHomeRow(3.2, std),
      ...buildShiftRow(4.2, std, true),
      ...buildBottomRowCompact(5.2, false),
      k(0x00520000, 'ArrowUp', '↑', 14.05, 4.2, 1, 1, 'nav'),
      k(0x00500000, 'ArrowLeft', '←', 13.05, 5.2, 1, 1, 'nav'),
      k(0x00510000, 'ArrowDown', '↓', 14.05, 5.2, 1, 1, 'nav'),
      k(0x004f0000, 'ArrowRight', '→', 15.1, 5.2, 1, 1, 'nav'),
      ...navKeys,
    ],
    screen: { x: 13.85, y: 0, w: 1.15, h: 1, label: 'TFT 128×128' },
    knob: { x: 15.1, y: 0 },
  };
}

function make75Lux(std: 'ansi' | 'iso'): PhysicalTemplate {
  return {
    id: `75-${std}-screen`,
    physicalLayout: std,
    keys: [
      ...buildFRow(0, 'compact75'),
      k(0x004c0000, 'Delete', 'Del', 13.85, 0, 1, 1, 'nav'),
      k(0x00490000, 'Insert', 'Ins', 15.1, 0, 1, 1, 'nav'),
      ...buildNumberRow(1.2),
      ...buildQwertyRow(2.2, std),
      ...buildHomeRow(3.2, std),
      ...buildShiftRow(4.2, std, true),
      ...buildBottomRowCompact(5.2, false),
      k(0x00520000, 'ArrowUp', '↑', 14.05, 4.2, 1, 1, 'nav'),
      k(0x00500000, 'ArrowLeft', '←', 13.05, 5.2, 1, 1, 'nav'),
      k(0x00510000, 'ArrowDown', '↓', 14.05, 5.2, 1, 1, 'nav'),
      k(0x004f0000, 'ArrowRight', '→', 15.1, 5.2, 1, 1, 'nav'),
      k(0x004a0000, 'Home', 'Home', 15.1, 1.2, 1, 1, 'nav'),
      k(0x004b0000, 'PageUp', 'PgUp', 15.1, 2.2, 1, 1, 'nav'),
      k(0x004e0000, 'PageDown', 'PgDn', 15.1, 3.2, 1, 1, 'nav'),
    ],
    screen: { x: 15.1, y: 4.2, w: 1, h: 1, label: 'TFT 128×128' },
  };
}

function make75Mineral(std: 'ansi' | 'iso'): PhysicalTemplate {
  return {
    id: `75-${std}-mineral`,
    physicalLayout: std,
    keys: [
      ...buildFRow(0, 'compact75'),
      k(0x004c0000, 'Delete', 'Del', 13.85, 0, 1, 1, 'nav'),
      ...buildNumberRow(1.2),
      ...buildQwertyRow(2.2, std),
      ...buildHomeRow(3.2, std),
      ...buildShiftRow(4.2, std, true),
      ...buildBottomRowCompact(5.2, false),
      k(0x00520000, 'ArrowUp', '↑', 14.05, 4.2, 1, 1, 'nav'),
      k(0x00500000, 'ArrowLeft', '←', 13.05, 5.2, 1, 1, 'nav'),
      k(0x00510000, 'ArrowDown', '↓', 14.05, 5.2, 1, 1, 'nav'),
      k(0x004f0000, 'ArrowRight', '→', 15.1, 5.2, 1, 1, 'nav'),
      k(0x004a0000, 'Home', 'Home', 15.1, 1.2, 1, 1, 'nav'),
      k(0x004b0000, 'PageUp', 'PgUp', 15.1, 2.2, 1, 1, 'nav'),
      k(0x004e0000, 'PageDown', 'PgDn', 15.1, 3.2, 1, 1, 'nav'),
      k(0x004d0000, 'End', 'End', 15.1, 4.2, 1, 1, 'nav'),
    ],
  };
}

function makeTkl(std: 'ansi' | 'iso' | 'jis'): PhysicalTemplate {
  const keys: TemplateKey[] = [
    ...buildFRow(0, 'spaced'),
    // Optional 88th Calc key (0x01920003) on Akko 5087 / FUN87 boards — sits cleanly in the 1u gap between Esc and F1; skipped on 87-key TKLs
    k(0x01920003, undefined, 'Calc', 1.0, 0, 1, 1, 'fn'),
    ...(std === 'jis' ? buildNumberRowJis(1.2) : buildNumberRow(1.2)),
    ...buildQwertyRow(2.2, std),
    ...buildHomeRow(3.2, std),
    ...buildShiftRow(4.2, std, false),
    ...(std === 'jis' ? buildBottomRowJis(5.2, true) : buildBottomRowFull(5.2)),
    // Top-right 3 keys (x = 15.35)
    k(0x00460000, 'PrintScreen', 'PrtSc', 15.35, 0, 1, 1, 'nav'),
    k(0x00470000, 'ScrollLock', 'ScrLk', 16.35, 0, 1, 1, 'nav'),
    k(0x00480000, 'Pause', 'Pause', 17.35, 0, 1, 1, 'nav'),
    // 3x2 Nav cluster
    k(0x00490000, 'Insert', 'Ins', 15.35, 1.2, 1, 1, 'nav'),
    k(0x004a0000, 'Home', 'Home', 16.35, 1.2, 1, 1, 'nav'),
    k(0x004b0000, 'PageUp', 'PgUp', 17.35, 1.2, 1, 1, 'nav'),
    k(0x004c0000, 'Delete', 'Del', 15.35, 2.2, 1, 1, 'nav'),
    k(0x004d0000, 'End', 'End', 16.35, 2.2, 1, 1, 'nav'),
    k(0x004e0000, 'PageDown', 'PgDn', 17.35, 2.2, 1, 1, 'nav'),
    // Arrow cluster
    k(0x00520000, 'ArrowUp', '↑', 16.35, 4.2, 1, 1, 'nav'),
    k(0x00500000, 'ArrowLeft', '←', 15.35, 5.2, 1, 1, 'nav'),
    k(0x00510000, 'ArrowDown', '↓', 16.35, 5.2, 1, 1, 'nav'),
    k(0x004f0000, 'ArrowRight', '→', 17.35, 5.2, 1, 1, 'nav'),
  ];
  return { id: `tkl-${std}`, physicalLayout: std, keys };
}

function make98(std: 'ansi' | 'iso', withScreenAndKnob: boolean): PhysicalTemplate {
  const numX = 16.25;
  const keys: TemplateKey[] = [
    ...buildFRow(0, 'compact75'),
    ...buildNumberRow(1.2),
    ...buildQwertyRow(2.2, std),
    ...buildHomeRow(3.2, std),
    ...buildShiftRow(4.2, std, true),
    ...buildBottomRowCompact(5.2, false),
    // Arrows cleanly tucked after RShift (ends 14.0) and Fn (ends 13.0) with zero overlap
    k(0x00520000, 'ArrowUp', '↑', 14.05, 4.2, 1, 1, 'nav'),
    k(0x00500000, 'ArrowLeft', '←', 13.05, 5.2, 1, 1, 'nav'),
    k(0x00510000, 'ArrowDown', '↓', 14.05, 5.2, 1, 1, 'nav'),
    k(0x004f0000, 'ArrowRight', '→', 15.05, 5.2, 1, 1, 'nav'),
    // Top-right nav key next to F12
    k(0x004c0000, 'Delete', 'Del', 14.0, 0, 1, 1, 'nav'),
    // Numpad
    k(0x00530000, 'NumLock', 'Num', numX, 1.2, 1, 1, 'nav'),
    k(0x00540000, 'NumpadDivide', '/', numX + 1, 1.2, 1, 1, 'punct'),
    k(0x00550000, 'NumpadMultiply', '*', numX + 2, 1.2, 1, 1, 'punct'),
    k(0x00560000, 'NumpadSubtract', '-', numX + 3, 1.2, 1, 1, 'punct'),
    k(0x005f0000, 'Numpad7', '7', numX, 2.2, 1, 1, 'number'),
    k(0x00600000, 'Numpad8', '8', numX + 1, 2.2, 1, 1, 'number'),
    k(0x00610000, 'Numpad9', '9', numX + 2, 2.2, 1, 1, 'number'),
    k(0x00570000, 'NumpadAdd', '+', numX + 3, 2.2, 1, 2, 'punct'),
    k(0x005c0000, 'Numpad4', '4', numX, 3.2, 1, 1, 'number'),
    k(0x005d0000, 'Numpad5', '5', numX + 1, 3.2, 1, 1, 'number'),
    k(0x005e0000, 'Numpad6', '6', numX + 2, 3.2, 1, 1, 'number'),
    k(0x00590000, 'Numpad1', '1', numX, 4.2, 1, 1, 'number'),
    k(0x005a0000, 'Numpad2', '2', numX + 1, 4.2, 1, 1, 'number'),
    k(0x005b0000, 'Numpad3', '3', numX + 2, 4.2, 1, 1, 'number'),
    k(0x00580000, 'NumpadEnter', 'Enter', numX + 3, 4.2, 1, 2, 'mod'),
    k(0x00620000, 'Numpad0', '0', numX, 5.2, 2, 1, 'number'),
    k(0x00630000, 'NumpadDecimal', '.', numX + 2, 5.2, 1, 1, 'punct'),
  ];

  if (withScreenAndKnob) {
    keys.push(
      k(0x00490000, 'Insert', 'Ins', 15.05, 0, 1, 1, 'nav'),
      k(0x004b0000, 'PageUp', 'PgUp', numX, 0, 1, 1, 'nav'),
      k(0x004e0000, 'PageDown', 'PgDn', numX + 1, 0, 1, 1, 'nav')
    );
    return {
      id: '98-5098',
      physicalLayout: std,
      keys,
      screen: { x: numX + 2, y: 0, w: 1, h: 1, label: 'TFT 420×116' },
      knob: { x: numX + 3, y: 0 },
    };
  }

  // M2 V5 style: 4 nav keys above numpad (Home, End, PgUp, PgDn)
  keys.push(
    k(0x004a0000, 'Home', 'Home', numX, 0, 1, 1, 'nav'),
    k(0x004d0000, 'End', 'End', numX + 1, 0, 1, 1, 'nav'),
    k(0x004b0000, 'PageUp', 'PgUp', numX + 2, 0, 1, 1, 'nav'),
    k(0x004e0000, 'PageDown', 'PgDn', numX + 3, 0, 1, 1, 'nav')
  );
  return { id: `98-${std}`, physicalLayout: std, keys };
}

function make100FullSize(
  std: 'ansi' | 'iso',
  hasMediaRow: boolean,
  twoKeyBottomRight = false
): PhysicalTemplate {
  const navX = 15.35;
  const numX = 18.7;
  const keys: TemplateKey[] = [
    ...buildFRow(0, 'spaced'),
    ...buildNumberRow(1.2),
    ...buildQwertyRow(2.2, std),
    ...buildHomeRow(3.2, std),
    ...buildShiftRow(4.2, std, false),
    ...buildBottomRowFull(5.2, twoKeyBottomRight),
    // Nav block
    k(0x00460000, 'PrintScreen', 'PrtSc', navX, 0, 1, 1, 'nav'),
    k(0x00470000, 'ScrollLock', 'ScrLk', navX + 1, 0, 1, 1, 'nav'),
    k(0x00480000, 'Pause', 'Pause', navX + 2, 0, 1, 1, 'nav'),
    k(0x00490000, 'Insert', 'Ins', navX, 1.2, 1, 1, 'nav'),
    k(0x004a0000, 'Home', 'Home', navX + 1, 1.2, 1, 1, 'nav'),
    k(0x004b0000, 'PageUp', 'PgUp', navX + 2, 1.2, 1, 1, 'nav'),
    k(0x004c0000, 'Delete', 'Del', navX, 2.2, 1, 1, 'nav'),
    k(0x004d0000, 'End', 'End', navX + 1, 2.2, 1, 1, 'nav'),
    k(0x004e0000, 'PageDown', 'PgDn', navX + 2, 2.2, 1, 1, 'nav'),
    k(0x00520000, 'ArrowUp', '↑', navX + 1, 4.2, 1, 1, 'nav'),
    k(0x00500000, 'ArrowLeft', '←', navX, 5.2, 1, 1, 'nav'),
    k(0x00510000, 'ArrowDown', '↓', navX + 1, 5.2, 1, 1, 'nav'),
    k(0x004f0000, 'ArrowRight', '→', navX + 2, 5.2, 1, 1, 'nav'),
    // Numpad
    k(0x00530000, 'NumLock', 'Num', numX, 1.2, 1, 1, 'nav'),
    k(0x00540000, 'NumpadDivide', '/', numX + 1, 1.2, 1, 1, 'punct'),
    k(0x00550000, 'NumpadMultiply', '*', numX + 2, 1.2, 1, 1, 'punct'),
    k(0x00560000, 'NumpadSubtract', '-', numX + 3, 1.2, 1, 1, 'punct'),
    k(0x005f0000, 'Numpad7', '7', numX, 2.2, 1, 1, 'number'),
    k(0x00600000, 'Numpad8', '8', numX + 1, 2.2, 1, 1, 'number'),
    k(0x00610000, 'Numpad9', '9', numX + 2, 2.2, 1, 1, 'number'),
    k(0x00570000, 'NumpadAdd', '+', numX + 3, 2.2, 1, 2, 'punct'),
    k(0x005c0000, 'Numpad4', '4', numX, 3.2, 1, 1, 'number'),
    k(0x005d0000, 'Numpad5', '5', numX + 1, 3.2, 1, 1, 'number'),
    k(0x005e0000, 'Numpad6', '6', numX + 2, 3.2, 1, 1, 'number'),
    k(0x00590000, 'Numpad1', '1', numX, 4.2, 1, 1, 'number'),
    k(0x005a0000, 'Numpad2', '2', numX + 1, 4.2, 1, 1, 'number'),
    k(0x005b0000, 'Numpad3', '3', numX + 2, 4.2, 1, 1, 'number'),
    k(0x00580000, 'NumpadEnter', 'Enter', numX + 3, 4.2, 1, 2, 'mod'),
    k(0x00620000, 'Numpad0', '0', numX, 5.2, 2, 1, 'number'),
    k(0x00630000, 'NumpadDecimal', '.', numX + 2, 5.2, 1, 1, 'punct'),
  ];

  if (hasMediaRow) {
    keys.push(
      k(0x01920003, undefined, 'Calc', numX, 0, 1, 1, 'fn'),
      k(0x00e20003, undefined, 'Mute', numX + 1, 0, 1, 1, 'fn'),
      k(0x00ea0003, undefined, 'Vol-', numX + 2, 0, 1, 1, 'fn'),
      k(0x00e90003, undefined, 'Vol+', numX + 3, 0, 1, 1, 'fn')
    );
  }

  return { id: hasMediaRow ? '100-108' : '100-102', physicalLayout: std, keys };
}

// ---------------------------------------------------------------------------
// Template Selection & Matrix Binding
// ---------------------------------------------------------------------------

function selectTemplate(keyLayout: string, slots: readonly RongyuanMatrixSlot[]): PhysicalTemplate | null {
  const hasIsoKey = slots.some((s) => s.hidUsage === 0x64);
  const hasAnsiBs = slots.some((s) => s.hidUsage === 0x31);
  // Universal PCBs include both 0x64 and 0x31; treat as ISO only if 0x31 is absent OR keyLayout explicitly indicates ISO/UK
  const isExplicitIso = /uk|iso/i.test(keyLayout);
  const std: 'ansi' | 'iso' = isExplicitIso || (hasIsoKey && !hasAnsiBs) ? 'iso' : 'ansi';

  switch (keyLayout) {
    case 'Common61_gk06':
    case 'Common61_fun60maxc':
      return make60(std);
    case 'Common61_gk06uk':
      return make60('iso');
    case 'Common61_FUN60B':
      return make60Jis();
    case 'Common68_K80X68':
    case 'Common68_ROYALAXE_K80X68':
      return make65(std);
    case 'Common68_fun68_uk':
    case 'Common69_MOD68UK':
      return make65('iso');
    case 'Common67_KF105_tmr':
      return make65(std, true);
    case 'Common68_AliceH':
      return make65Alice();
    case 'Common82_MOD007BHE':
    case 'Common83_mod007sv3he_uk':
    case 'Common82_SG9000':
    case 'Common82_SG9000_v2':
    case 'Common82_5075_v5':
    case 'Common82_PC75S':
    case 'Common82_M1_V5_TMR':
    case 'Common82_M1_V5_UK':
    case 'Common82_M1_V5_ISO':
      return make75(std, true, false);
    case 'Common82_MOD007V5HE':
      return make75ScreenKnob(std, 'del-pgup-pgdn-end');
    case 'Common81_beat75':
    case 'Common83_MOD007V5HE_TMR':
      return make75ScreenKnob(std, 'del-home-pgup-pgdn');
    case 'Common67_KF106_tmr':
      return make75(std, true, true);
    case 'Common82_lux75':
      return make75Lux(std);
    case 'Common83_mineral01':
      return make75Mineral(std);
    case 'Common83_SG9015':
    case 'Common83_MG75S':
      return make75(std, false, false);
    case 'Common87_5087SV3':
    case 'Common88_5087V5':
    case 'Common88_5087V5HE':
    case 'Common88_5087V5HETMR':
    case 'Common88_5087V5HEUK':
    case 'Common87_MonsGeek_M3V5':
    case 'Common88_akko_fun87_he':
      return makeTkl(std);
    case 'Common92_5087HEJP':
      return makeTkl('jis');
    case 'Common98_5098':
      return make98(std, true);
    case 'Common98_MonsGeek_M2V5':
      return make98(std, false);
    case 'Common102':
      return make100FullSize(std, false, true);
    case 'Common108_5108V5':
    case 'Common108_5108V5HE':
      return make100FullSize(std, true, false);
    default:
      return null;
  }
}

function bindKnobActions(slots: readonly RongyuanMatrixSlot[]): KnobActionDef[] {
  const ccw = slots.find((s) => s.defaultCode === 0x00ea0003);
  const cw = slots.find((s) => s.defaultCode === 0x00e90003);
  // Most Akko boards bind Mute (0x00e20003); MonsGeek M1 V5 binds VolumeBrightnessToggle3 (0x00000e0a);
  // Beat75 & KF105/106 TMR bind Play/Pause (0x00cd0003); MOD007 V5 HE/TMR binds Screen Press (0x00040313).
  const press = slots.find(
    (s) =>
      s.defaultCode === 0x00e20003 ||
      s.defaultCode === 0x00000e0a ||
      s.defaultCode === 0x00cd0003 ||
      s.defaultCode === 0x00040313
  );
  const actions: KnobActionDef[] = [];
  if (ccw) actions.push({ keyIdx: ccw.keyIdx, id: 'ccw', label: 'Knob Turn Left (CCW)', shortLabel: '↺ Left', defaultCode: ccw.defaultCode });
  if (press) actions.push({ keyIdx: press.keyIdx, id: 'press', label: 'Knob Press (Click)', shortLabel: '⏺ Press', defaultCode: press.defaultCode });
  if (cw) actions.push({ keyIdx: cw.keyIdx, id: 'cw', label: 'Knob Turn Right (CW)', shortLabel: '↻ Right', defaultCode: cw.defaultCode });
  return actions;
}

export function resolveRongyuanBoardLayout(
  keyLayout: string | undefined,
  slots: readonly RongyuanMatrixSlot[] | undefined
): BoardLayoutDef | null {
  if (!keyLayout || !slots || slots.length === 0) return null;
  const tpl = selectTemplate(keyLayout, slots);
  if (!tpl) return null;

  const usedIdx = new Set<number>();
  const takeByCode = (code: number): RongyuanMatrixSlot | undefined => {
    for (const s of slots) {
      if (!usedIdx.has(s.keyIdx) && s.defaultCode === code) {
        usedIdx.add(s.keyIdx);
        return s;
      }
    }
    return undefined;
  };

  // Reserve media knob slots first if this template has a rotary knob
  let knobDef: KnobDef | undefined;
  const templateKeys: TemplateKey[] = [...tpl.keys];
  if (tpl.knob) {
    const knobActions = bindKnobActions(slots);
    if (knobActions.length > 0) {
      for (const a of knobActions) usedIdx.add(a.keyIdx);
      knobDef = { x: tpl.knob.x, y: tpl.knob.y, actions: knobActions };
    } else if (tpl.knobFallbackKey) {
      // Board uses a knob-family keyLayout without encoder slots (e.g. MOD007S V3-HE US/UK Insert key)
      templateKeys.push(tpl.knobFallbackKey);
    }
  }

  const boundKeys: PhysicalKeyDef[] = [];
  let ledCounter = 0;

  for (const tk of templateKeys) {
    let slot = takeByCode(tk.matchCode);
    if (!slot && tk.altCodes) {
      for (const alt of tk.altCodes) {
        slot = takeByCode(alt);
        if (slot) break;
      }
    }
    if (!slot) continue;
    const isAltMatched = slot.defaultCode !== tk.matchCode;
    boundKeys.push({
      keyIdx: slot.keyIdx,
      col: slot.col,
      row: slot.row,
      ledIdx: ledCounter++,
      defaultCode: slot.defaultCode,
      domCode: isAltMatched ? AKKO_CODE_TO_DOM.get(slot.defaultCode) : tk.domCode,
      label: isAltMatched ? formatAkkoKeycode(slot.defaultCode) : tk.label,
      subLabel: isAltMatched ? undefined : tk.subLabel,
      x: tk.x,
      y: tk.y,
      w: tk.w,
      h: tk.h,
      isIsoEnter: tk.isIsoEnter,
      angle: tk.angle,
      category: tk.category,
    });
  }

  if (boundKeys.length === 0) return null;
  return buildBoardLayoutDef(tpl.id, boundKeys, tpl.physicalLayout, knobDef, tpl.screen);
}

// ---------------------------------------------------------------------------
// Canonical Layout Metadata & Preview Geometry (used by Per-Key Lighting Gallery)
// ---------------------------------------------------------------------------

export type LightingFormFactor = '60%' | '65%' | '75%' | 'TKL' | '98%' | '100%' | 'Alice';

export interface CanonicalLayoutInfo {
  layoutId: string;
  layoutLabel: string;
  formFactor: LightingFormFactor;
  physicalLayout: PhysicalLayout;
}

export interface PreviewLayoutGeometry {
  layoutId: string;
  physicalLayout: PhysicalLayout;
  keys: PhysicalKeyDef[];
  knob?: { x: number; y: number };
  screen?: ScreenDef;
}

/**
 * Normalizes board-specific layout IDs (like `mod007-v509-iso`) into the shared
 * canonical template ID so lighting layouts transfer seamlessly across all boards
 * sharing the same physical layout.
 */
export function normalizeCanonicalLayoutId(rawId: string | undefined): string {
  const id = (rawId ?? '').trim().toLowerCase();
  if (!id || id === 'mod007-v509-iso') return '75-iso-knob';
  return id;
}

const EXPLICIT_ANSI_LAYOUT_IDS = new Set([
  '98-5098',
  '100-102',
  '100-108',
  '65-double-nav',
  '65-alice',
]);

export function describeBoardLayout(
  rawId: string | undefined,
  fallbackPhysical: PhysicalLayout = 'iso'
): CanonicalLayoutInfo {
  const layoutId = normalizeCanonicalLayoutId(rawId);
  const physicalLayout: PhysicalLayout = layoutId.includes('-jis')
    ? 'jis'
    : layoutId.includes('-iso')
      ? 'iso'
      : layoutId.includes('-ansi') || EXPLICIT_ANSI_LAYOUT_IDS.has(layoutId)
        ? 'ansi'
        : fallbackPhysical;

  let formFactor: LightingFormFactor = '75%';
  if (layoutId.includes('alice')) formFactor = 'Alice';
  else if (layoutId.startsWith('60-')) formFactor = '60%';
  else if (layoutId.startsWith('65-')) formFactor = '65%';
  else if (layoutId.startsWith('75-')) formFactor = '75%';
  else if (layoutId.startsWith('tkl-')) formFactor = 'TKL';
  else if (layoutId.startsWith('98-')) formFactor = '98%';
  else if (layoutId.startsWith('100-')) formFactor = '100%';

  const stdLabel = physicalLayout.toUpperCase();
  const layoutLabel = formFactor === 'Alice' ? '65% Alice' : `${formFactor} ${stdLabel}`;
  return { layoutId, layoutLabel, formFactor, physicalLayout };
}

const previewGeometryCache = new Map<string, PreviewLayoutGeometry>();

function templateByCanonicalId(layoutId: string): PhysicalTemplate | null {
  switch (layoutId) {
    case '60-ansi':
      return make60('ansi');
    case '60-iso':
      return make60('iso');
    case '60-jis':
      return make60Jis();
    case '65-ansi':
      return make65('ansi', false);
    case '65-iso':
      return make65('iso', false);
    case '65-double-nav':
      return make65('ansi', true);
    case '65-alice':
      return make65Alice();
    case '75-ansi':
      return make75('ansi', false, false);
    case '75-iso':
      return make75('iso', false, false);
    case '75-ansi-knob':
      return make75('ansi', true, false);
    case '75-iso-knob':
      return make75('iso', true, false);
    case '75-ansi-knob-2nav':
      return make75('ansi', true, true);
    case '75-iso-knob-2nav':
      return make75('iso', true, true);
    case '75-ansi-screen-knob':
      return make75ScreenKnob('ansi', 'del-pgup-pgdn-end');
    case '75-iso-screen-knob':
      return make75ScreenKnob('iso', 'del-pgup-pgdn-end');
    case '75-ansi-screen':
      return make75Lux('ansi');
    case '75-iso-screen':
      return make75Lux('iso');
    case '75-ansi-mineral':
      return make75Mineral('ansi');
    case '75-iso-mineral':
      return make75Mineral('iso');
    case 'tkl-ansi':
      return makeTkl('ansi');
    case 'tkl-iso':
      return makeTkl('iso');
    case 'tkl-jis':
      return makeTkl('jis');
    case '98-ansi':
      return make98('ansi', false);
    case '98-iso':
      return make98('iso', false);
    case '98-5098':
      return make98('ansi', true);
    case '100-102':
      return make100FullSize('ansi', false, true);
    case '100-108':
      return make100FullSize('ansi', true, false);
    default:
      return null;
  }
}

/**
 * Returns synthetic template key geometry for any canonical `layoutId` so gallery
 * thumbnails can accurately render layouts saved for other keyboards.
 */
export function getPreviewLayoutGeometry(rawId: string | undefined): PreviewLayoutGeometry | null {
  const layoutId = normalizeCanonicalLayoutId(rawId);
  const cached = previewGeometryCache.get(layoutId);
  if (cached) return cached;
  const tpl = templateByCanonicalId(layoutId);
  if (!tpl) return null;
  const keys: PhysicalKeyDef[] = tpl.keys.map((tk, i) => ({
    keyIdx: i,
    col: i,
    row: 0,
    ledIdx: i,
    defaultCode: tk.matchCode,
    domCode: tk.domCode,
    label: tk.label,
    subLabel: tk.subLabel,
    x: tk.x,
    y: tk.y,
    w: tk.w,
    h: tk.h,
    isIsoEnter: tk.isIsoEnter,
    angle: tk.angle,
    category: tk.category,
  }));
  const geom: PreviewLayoutGeometry = {
    layoutId: tpl.id,
    physicalLayout: tpl.physicalLayout,
    keys,
    knob: tpl.knob,
    screen: tpl.screen,
  };
  previewGeometryCache.set(layoutId, geom);
  return geom;
}
