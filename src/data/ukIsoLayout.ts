export interface PhysicalKeyDef {
  /** Linear firmware Hall/config index: col * 6 + row (0..89) */
  keyIdx: number;
  col: number;
  row: number;
  ledIdx: number;
  /** Default 32-bit Akko keycode from flash 0x0801E100 */
  defaultCode: number;
  /** W3C DOM KeyboardEvent.code for live OS keyboard layout lookup */
  domCode?: string;
  label: string;
  subLabel?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  isIsoEnter?: boolean;
  /** Optional physical rotation in degrees (used for Alice split layouts) */
  angle?: number;
  /** One of the 5 hardcoded stabilizer-lockout keys in V509 (20ms reversal cap) */
  isV509Stabilizer?: boolean;
  category: 'alpha' | 'number' | 'fn' | 'mod' | 'nav' | 'punct';
}

export const UK_ISO_KEYS: PhysicalKeyDef[] = [
  // Row 0 (y = 0)
  { keyIdx: 0,  col: 0,  row: 0, ledIdx: 0,  defaultCode: 0x00290000, domCode: 'Escape', label: 'Esc', x: 0, y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 6,  col: 1,  row: 0, ledIdx: 1,  defaultCode: 0x003a0000, domCode: 'F1',  label: 'F1',  x: 1.25,  y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 12, col: 2,  row: 0, ledIdx: 2,  defaultCode: 0x003b0000, domCode: 'F2',  label: 'F2',  x: 2.25,  y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 18, col: 3,  row: 0, ledIdx: 3,  defaultCode: 0x003c0000, domCode: 'F3',  label: 'F3',  x: 3.25,  y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 24, col: 4,  row: 0, ledIdx: 4,  defaultCode: 0x003d0000, domCode: 'F4',  label: 'F4',  x: 4.25,  y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 30, col: 5,  row: 0, ledIdx: 5,  defaultCode: 0x003e0000, domCode: 'F5',  label: 'F5',  x: 5.5,   y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 36, col: 6,  row: 0, ledIdx: 6,  defaultCode: 0x003f0000, domCode: 'F6',  label: 'F6',  x: 6.5,   y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 42, col: 7,  row: 0, ledIdx: 7,  defaultCode: 0x00400000, domCode: 'F7',  label: 'F7',  x: 7.5,   y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 48, col: 8,  row: 0, ledIdx: 8,  defaultCode: 0x00410000, domCode: 'F8',  label: 'F8',  x: 8.5,   y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 54, col: 9,  row: 0, ledIdx: 9,  defaultCode: 0x00420000, domCode: 'F9',  label: 'F9',  x: 9.75,  y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 60, col: 10, row: 0, ledIdx: 10, defaultCode: 0x00430000, domCode: 'F10', label: 'F10', x: 10.75, y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 66, col: 11, row: 0, ledIdx: 11, defaultCode: 0x00440000, domCode: 'F11', label: 'F11', x: 11.75, y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 72, col: 12, row: 0, ledIdx: 12, defaultCode: 0x00450000, domCode: 'F12', label: 'F12', x: 12.75, y: 0, w: 1, h: 1, category: 'fn' },
  { keyIdx: 78, col: 13, row: 0, ledIdx: 13, defaultCode: 0x004c0000, domCode: 'Delete', label: 'Del', x: 13.85, y: 0, w: 1, h: 1, category: 'nav' },

  // Row 1 (y = 1.2)
  { keyIdx: 1,  col: 0,  row: 1, ledIdx: 28, defaultCode: 0x00350000, domCode: 'Backquote', label: '`', subLabel: '¬', x: 0,  y: 1.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 7,  col: 1,  row: 1, ledIdx: 27, defaultCode: 0x001e0000, domCode: 'Digit1',    label: '1', subLabel: '!', x: 1,  y: 1.2, w: 1, h: 1, category: 'number' },
  { keyIdx: 13, col: 2,  row: 1, ledIdx: 26, defaultCode: 0x001f0000, domCode: 'Digit2',    label: '2', subLabel: '"', x: 2,  y: 1.2, w: 1, h: 1, category: 'number' },
  { keyIdx: 19, col: 3,  row: 1, ledIdx: 25, defaultCode: 0x00200000, domCode: 'Digit3',    label: '3', subLabel: '£', x: 3,  y: 1.2, w: 1, h: 1, category: 'number' },
  { keyIdx: 25, col: 4,  row: 1, ledIdx: 24, defaultCode: 0x00210000, domCode: 'Digit4',    label: '4', subLabel: '$', x: 4,  y: 1.2, w: 1, h: 1, category: 'number' },
  { keyIdx: 31, col: 5,  row: 1, ledIdx: 23, defaultCode: 0x00220000, domCode: 'Digit5',    label: '5', subLabel: '%', x: 5,  y: 1.2, w: 1, h: 1, category: 'number' },
  { keyIdx: 37, col: 6,  row: 1, ledIdx: 22, defaultCode: 0x00230000, domCode: 'Digit6',    label: '6', subLabel: '^', x: 6,  y: 1.2, w: 1, h: 1, category: 'number' },
  { keyIdx: 43, col: 7,  row: 1, ledIdx: 21, defaultCode: 0x00240000, domCode: 'Digit7',    label: '7', subLabel: '&', x: 7,  y: 1.2, w: 1, h: 1, category: 'number' },
  { keyIdx: 49, col: 8,  row: 1, ledIdx: 20, defaultCode: 0x00250000, domCode: 'Digit8',    label: '8', subLabel: '*', x: 8,  y: 1.2, w: 1, h: 1, category: 'number' },
  { keyIdx: 55, col: 9,  row: 1, ledIdx: 19, defaultCode: 0x00260000, domCode: 'Digit9',    label: '9', subLabel: '(', x: 9,  y: 1.2, w: 1, h: 1, category: 'number' },
  { keyIdx: 61, col: 10, row: 1, ledIdx: 18, defaultCode: 0x00270000, domCode: 'Digit0',    label: '0', subLabel: ')', x: 10, y: 1.2, w: 1, h: 1, category: 'number' },
  { keyIdx: 67, col: 11, row: 1, ledIdx: 17, defaultCode: 0x002d0000, domCode: 'Minus',     label: '-', subLabel: '_', x: 11, y: 1.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 73, col: 12, row: 1, ledIdx: 16, defaultCode: 0x002e0000, domCode: 'Equal',     label: '=', subLabel: '+', x: 12, y: 1.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 79, col: 13, row: 1, ledIdx: 15, defaultCode: 0x002a0000, domCode: 'Backspace', label: 'Bksp', x: 13, y: 1.2, w: 2, h: 1, isV509Stabilizer: true, category: 'mod' },
  { keyIdx: 85, col: 14, row: 1, ledIdx: 14, defaultCode: 0x004a0000, domCode: 'Home',      label: 'Home', x: 15.1, y: 1.2, w: 1, h: 1, category: 'nav' },

  // Row 2 (y = 2.2)
  { keyIdx: 2,  col: 0,  row: 2, ledIdx: 29, defaultCode: 0x002b0000, domCode: 'Tab',  label: 'Tab', x: 0,    y: 2.2, w: 1.5, h: 1, category: 'mod' },
  { keyIdx: 8,  col: 1,  row: 2, ledIdx: 30, defaultCode: 0x00140000, domCode: 'KeyQ', label: 'Q',   x: 1.5,  y: 2.2, w: 1,   h: 1, category: 'alpha' },
  { keyIdx: 14, col: 2,  row: 2, ledIdx: 31, defaultCode: 0x001a0000, domCode: 'KeyW', label: 'W',   x: 2.5,  y: 2.2, w: 1,   h: 1, category: 'alpha' },
  { keyIdx: 20, col: 3,  row: 2, ledIdx: 32, defaultCode: 0x00080000, domCode: 'KeyE', label: 'E',   x: 3.5,  y: 2.2, w: 1,   h: 1, category: 'alpha' },
  { keyIdx: 26, col: 4,  row: 2, ledIdx: 33, defaultCode: 0x00150000, domCode: 'KeyR', label: 'R',   x: 4.5,  y: 2.2, w: 1,   h: 1, category: 'alpha' },
  { keyIdx: 32, col: 5,  row: 2, ledIdx: 34, defaultCode: 0x00170000, domCode: 'KeyT', label: 'T',   x: 5.5,  y: 2.2, w: 1,   h: 1, category: 'alpha' },
  { keyIdx: 38, col: 6,  row: 2, ledIdx: 35, defaultCode: 0x001c0000, domCode: 'KeyY', label: 'Y',   x: 6.5,  y: 2.2, w: 1,   h: 1, category: 'alpha' },
  { keyIdx: 44, col: 7,  row: 2, ledIdx: 36, defaultCode: 0x00180000, domCode: 'KeyU', label: 'U',   x: 7.5,  y: 2.2, w: 1,   h: 1, category: 'alpha' },
  { keyIdx: 50, col: 8,  row: 2, ledIdx: 37, defaultCode: 0x000c0000, domCode: 'KeyI', label: 'I',   x: 8.5,  y: 2.2, w: 1,   h: 1, category: 'alpha' },
  { keyIdx: 56, col: 9,  row: 2, ledIdx: 38, defaultCode: 0x00120000, domCode: 'KeyO', label: 'O',   x: 9.5,  y: 2.2, w: 1,   h: 1, category: 'alpha' },
  { keyIdx: 62, col: 10, row: 2, ledIdx: 39, defaultCode: 0x00130000, domCode: 'KeyP', label: 'P',   x: 10.5, y: 2.2, w: 1,   h: 1, category: 'alpha' },
  { keyIdx: 68, col: 11, row: 2, ledIdx: 40, defaultCode: 0x002f0000, domCode: 'BracketLeft',  label: '[', subLabel: '{', x: 11.5, y: 2.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 74, col: 12, row: 2, ledIdx: 41, defaultCode: 0x00300000, domCode: 'BracketRight', label: ']', subLabel: '}', x: 12.5, y: 2.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 86, col: 14, row: 2, ledIdx: 42, defaultCode: 0x004b0000, domCode: 'PageUp', label: 'PgUp', x: 15.1, y: 2.2, w: 1, h: 1, category: 'nav' },

  // Row 3 (y = 3.2)
  { keyIdx: 3,  col: 0,  row: 3, ledIdx: 57, defaultCode: 0x00390000, domCode: 'CapsLock', label: 'Caps', x: 0,    y: 3.2, w: 1.75, h: 1, category: 'mod' },
  { keyIdx: 9,  col: 1,  row: 3, ledIdx: 56, defaultCode: 0x00040000, domCode: 'KeyA',     label: 'A',    x: 1.75, y: 3.2, w: 1,    h: 1, category: 'alpha' },
  { keyIdx: 15, col: 2,  row: 3, ledIdx: 55, defaultCode: 0x00160000, domCode: 'KeyS',     label: 'S',    x: 2.75, y: 3.2, w: 1,    h: 1, category: 'alpha' },
  { keyIdx: 21, col: 3,  row: 3, ledIdx: 54, defaultCode: 0x00070000, domCode: 'KeyD',     label: 'D',    x: 3.75, y: 3.2, w: 1,    h: 1, category: 'alpha' },
  { keyIdx: 27, col: 4,  row: 3, ledIdx: 53, defaultCode: 0x00090000, domCode: 'KeyF',     label: 'F',    x: 4.75, y: 3.2, w: 1,    h: 1, category: 'alpha' },
  { keyIdx: 33, col: 5,  row: 3, ledIdx: 52, defaultCode: 0x000a0000, domCode: 'KeyG',     label: 'G',    x: 5.75, y: 3.2, w: 1,    h: 1, category: 'alpha' },
  { keyIdx: 39, col: 6,  row: 3, ledIdx: 51, defaultCode: 0x000b0000, domCode: 'KeyH',     label: 'H',    x: 6.75, y: 3.2, w: 1,    h: 1, category: 'alpha' },
  { keyIdx: 45, col: 7,  row: 3, ledIdx: 50, defaultCode: 0x000d0000, domCode: 'KeyJ',     label: 'J',    x: 7.75, y: 3.2, w: 1,    h: 1, category: 'alpha' },
  { keyIdx: 51, col: 8,  row: 3, ledIdx: 49, defaultCode: 0x000e0000, domCode: 'KeyK',     label: 'K',    x: 8.75, y: 3.2, w: 1,    h: 1, category: 'alpha' },
  { keyIdx: 57, col: 9,  row: 3, ledIdx: 48, defaultCode: 0x000f0000, domCode: 'KeyL',     label: 'L',    x: 9.75, y: 3.2, w: 1,    h: 1, category: 'alpha' },
  { keyIdx: 63, col: 10, row: 3, ledIdx: 47, defaultCode: 0x00330000, domCode: 'Semicolon', label: ';', subLabel: ':', x: 10.75, y: 3.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 69, col: 11, row: 3, ledIdx: 46, defaultCode: 0x00340000, domCode: 'Quote',     label: "'", subLabel: '@', x: 11.75, y: 3.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 75, col: 12, row: 3, ledIdx: 45, defaultCode: 0x00320000, domCode: 'Backslash', label: '#', subLabel: '~', x: 12.75, y: 3.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 81, col: 13, row: 3, ledIdx: 44, defaultCode: 0x00280000, domCode: 'Enter',     label: 'Enter', x: 13.5, y: 2.2, w: 1.5, h: 2, isIsoEnter: true, isV509Stabilizer: true, category: 'mod' },
  { keyIdx: 87, col: 14, row: 3, ledIdx: 43, defaultCode: 0x004e0000, domCode: 'PageDown',  label: 'PgDn', x: 15.1, y: 3.2, w: 1, h: 1, category: 'nav' },

  // Row 4 (y = 4.2)
  { keyIdx: 4,  col: 0,  row: 4, ledIdx: 58, defaultCode: 0x00e10000, domCode: 'ShiftLeft',     label: 'LShift', x: 0,    y: 4.2, w: 1.25, h: 1, isV509Stabilizer: true, category: 'mod' },
  { keyIdx: 10, col: 1,  row: 4, ledIdx: 59, defaultCode: 0x00640000, domCode: 'IntlBackslash', label: '\\', subLabel: '|', x: 1.25, y: 4.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 16, col: 2,  row: 4, ledIdx: 60, defaultCode: 0x001d0000, domCode: 'KeyZ', label: 'Z', x: 2.25,  y: 4.2, w: 1, h: 1, category: 'alpha' },
  { keyIdx: 22, col: 3,  row: 4, ledIdx: 61, defaultCode: 0x001b0000, domCode: 'KeyX', label: 'X', x: 3.25,  y: 4.2, w: 1, h: 1, category: 'alpha' },
  { keyIdx: 28, col: 4,  row: 4, ledIdx: 62, defaultCode: 0x00060000, domCode: 'KeyC', label: 'C', x: 4.25,  y: 4.2, w: 1, h: 1, category: 'alpha' },
  { keyIdx: 34, col: 5,  row: 4, ledIdx: 63, defaultCode: 0x00190000, domCode: 'KeyV', label: 'V', x: 5.25,  y: 4.2, w: 1, h: 1, category: 'alpha' },
  { keyIdx: 40, col: 6,  row: 4, ledIdx: 64, defaultCode: 0x00050000, domCode: 'KeyB', label: 'B', x: 6.25,  y: 4.2, w: 1, h: 1, category: 'alpha' },
  { keyIdx: 46, col: 7,  row: 4, ledIdx: 65, defaultCode: 0x00110000, domCode: 'KeyN', label: 'N', x: 7.25,  y: 4.2, w: 1, h: 1, category: 'alpha' },
  { keyIdx: 52, col: 8,  row: 4, ledIdx: 66, defaultCode: 0x00100000, domCode: 'KeyM', label: 'M', x: 8.25,  y: 4.2, w: 1, h: 1, category: 'alpha' },
  { keyIdx: 58, col: 9,  row: 4, ledIdx: 67, defaultCode: 0x00360000, domCode: 'Comma',  label: ',', subLabel: '<', x: 9.25,  y: 4.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 64, col: 10, row: 4, ledIdx: 68, defaultCode: 0x00370000, domCode: 'Period', label: '.', subLabel: '>', x: 10.25, y: 4.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 70, col: 11, row: 4, ledIdx: 69, defaultCode: 0x00380000, domCode: 'Slash',  label: '/', subLabel: '?', x: 11.25, y: 4.2, w: 1, h: 1, category: 'punct' },
  { keyIdx: 76, col: 12, row: 4, ledIdx: 70, defaultCode: 0x00e50000, domCode: 'ShiftRight', label: 'RShift', x: 12.25, y: 4.2, w: 1.75, h: 1, isV509Stabilizer: true, category: 'mod' },
  { keyIdx: 82, col: 13, row: 4, ledIdx: 71, defaultCode: 0x00520000, domCode: 'ArrowUp',    label: '↑', x: 14.05, y: 4.2, w: 1, h: 1, category: 'nav' },
  { keyIdx: 88, col: 14, row: 4, ledIdx: 72, defaultCode: 0x004d0000, domCode: 'End',        label: 'End', x: 15.1, y: 4.2, w: 1, h: 1, category: 'nav' },

  // Row 5 (y = 5.2)
  { keyIdx: 5,  col: 0,  row: 5, ledIdx: 82, defaultCode: 0x00e00000, domCode: 'ControlLeft',  label: 'LCtrl', x: 0,     y: 5.2, w: 1.25, h: 1, category: 'mod' },
  { keyIdx: 17, col: 2,  row: 5, ledIdx: 81, defaultCode: 0x00e30000, domCode: 'MetaLeft',     label: 'Win',   x: 1.25,  y: 5.2, w: 1.25, h: 1, category: 'mod' },
  { keyIdx: 23, col: 3,  row: 5, ledIdx: 80, defaultCode: 0x00e20000, domCode: 'AltLeft',      label: 'LAlt',  x: 2.5,   y: 5.2, w: 1.25, h: 1, category: 'mod' },
  { keyIdx: 41, col: 6,  row: 5, ledIdx: 79, defaultCode: 0x002c0000, domCode: 'Space',        label: 'Space', x: 3.75,  y: 5.2, w: 6.25, h: 1, isV509Stabilizer: true, category: 'mod' },
  { keyIdx: 59, col: 9,  row: 5, ledIdx: 78, defaultCode: 0x00e60000, domCode: 'AltRight',     label: 'AltGr', x: 10.0,  y: 5.2, w: 1,    h: 1, category: 'mod' },
  { keyIdx: 65, col: 10, row: 5, ledIdx: 77, defaultCode: 0x0000010a,                          label: 'Fn',    x: 11.0,  y: 5.2, w: 1,    h: 1, category: 'mod' },
  { keyIdx: 71, col: 11, row: 5, ledIdx: 76, defaultCode: 0x00e40000, domCode: 'ControlRight', label: 'RCtrl', x: 12.0,  y: 5.2, w: 1,    h: 1, category: 'mod' },
  { keyIdx: 77, col: 12, row: 5, ledIdx: 75, defaultCode: 0x00500000, domCode: 'ArrowLeft',    label: '←',     x: 13.05, y: 5.2, w: 1,    h: 1, category: 'nav' },
  { keyIdx: 83, col: 13, row: 5, ledIdx: 74, defaultCode: 0x00510000, domCode: 'ArrowDown',    label: '↓',     x: 14.05, y: 5.2, w: 1,    h: 1, category: 'nav' },
  { keyIdx: 89, col: 14, row: 5, ledIdx: 73, defaultCode: 0x004f0000, domCode: 'ArrowRight',   label: '→',     x: 15.1,  y: 5.2, w: 1,    h: 1, category: 'nav' },
];

export type PhysicalLayout = 'iso' | 'ansi' | 'jis';

export const KEY_BY_IDX = new Map<number, PhysicalKeyDef>(
  UK_ISO_KEYS.map((k) => [k.keyIdx, k])
);

export interface KnobActionDef {
  keyIdx: number;
  id: 'ccw' | 'cw' | 'press';
  label: string;
  shortLabel: string;
  defaultCode: number;
}

export interface KnobDef {
  x: number;
  y: number;
  actions: KnobActionDef[];
}

export interface ScreenDef {
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}

export interface BoardLayoutDef {
  id: string;
  physicalLayout: PhysicalLayout;
  keys: PhysicalKeyDef[];
  knob?: KnobDef;
  screen?: ScreenDef;
  keyByIdx: Map<number, PhysicalKeyDef>;
  wasdIndices: number[];
  fpsIndices: number[];
  alphaIndices: number[];
  modifierIndices: number[];
}

const WASD_USAGES = new Set([0x1a, 0x04, 0x16, 0x07]); // W, A, S, D
const FPS_USAGES = new Set([
  0x1a, 0x04, 0x16, 0x07, // W, A, S, D
  0x14, 0x08, 0x15, 0x09, // Q, E, R, F
  0xe1, 0x2c, 0xe0,       // LShift, Space, LCtrl
  0x06, 0x19,             // C, V
]);

export function buildBoardLayoutDef(
  id: string,
  keys: PhysicalKeyDef[],
  physicalLayout: PhysicalLayout = 'iso',
  knob?: KnobDef,
  screen?: ScreenDef
): BoardLayoutDef {
  const keyByIdx = new Map<number, PhysicalKeyDef>(keys.map((k) => [k.keyIdx, k]));
  const wasdIndices: number[] = [];
  const fpsIndices: number[] = [];
  const alphaIndices: number[] = [];
  const modifierIndices: number[] = [];
  for (const k of keys) {
    const usage = (k.defaultCode >>> 16) & 0xff;
    const isPlainHid = (k.defaultCode & 0xff00ffff) === 0;
    if (isPlainHid && WASD_USAGES.has(usage)) wasdIndices.push(k.keyIdx);
    if (isPlainHid && FPS_USAGES.has(usage)) fpsIndices.push(k.keyIdx);
    if (k.category === 'alpha') alphaIndices.push(k.keyIdx);
    if (k.category === 'mod') modifierIndices.push(k.keyIdx);
  }
  return {
    id,
    physicalLayout,
    keys,
    knob,
    screen,
    keyByIdx,
    wasdIndices,
    fpsIndices,
    alphaIndices,
    modifierIndices,
  };
}

/** Stock V509 Rotary Encoder keymap indices from flash @ 0x0801E100 (col 15, rows 0..2) */
export const KNOB_ACTIONS: KnobActionDef[] = [
  { keyIdx: 90, id: 'ccw',   label: 'Knob Turn Left (CCW)',  shortLabel: '↺ Left',  defaultCode: 0x00ea0003 },
  { keyIdx: 92, id: 'press', label: 'Knob Press (Click)',    shortLabel: '⏺ Press', defaultCode: 0x00e20003 },
  { keyIdx: 91, id: 'cw',    label: 'Knob Turn Right (CW)',  shortLabel: '↻ Right', defaultCode: 0x00e90003 },
];

export const KNOB_BY_IDX = new Map<number, KnobActionDef>(
  KNOB_ACTIONS.map((k) => [k.keyIdx, k])
);

const MOD007_V509_ISO_LAYOUT: BoardLayoutDef = buildBoardLayoutDef(
  'mod007-v509-iso',
  UK_ISO_KEYS,
  'iso',
  { x: 15.1, y: 0, actions: KNOB_ACTIONS }
);

export function getMod007V509Layout(): BoardLayoutDef {
  return MOD007_V509_ISO_LAYOUT;
}

export const WASD_INDICES = [14, 9, 15, 21];
export const FPS_CLUSTER_INDICES = [14, 9, 15, 21, 8, 20, 26, 27, 4, 41, 5, 28, 34];
export const ALPHA_INDICES = UK_ISO_KEYS.filter((k) => k.category === 'alpha').map((k) => k.keyIdx);
export const MODIFIER_INDICES = UK_ISO_KEYS.filter((k) => k.category === 'mod').map((k) => k.keyIdx);

const EXTRA_AKKO_CODE_TO_DOM: [number, string][] = [
  [0x00310000, 'Backslash'],
  [0x00460000, 'PrintScreen'],
  [0x00470000, 'ScrollLock'],
  [0x00480000, 'Pause'],
  [0x00490000, 'Insert'],
  [0x00530000, 'NumLock'],
  [0x00540000, 'NumpadDivide'],
  [0x00550000, 'NumpadMultiply'],
  [0x00560000, 'NumpadSubtract'],
  [0x00570000, 'NumpadAdd'],
  [0x00580000, 'NumpadEnter'],
  [0x00590000, 'Numpad1'],
  [0x005a0000, 'Numpad2'],
  [0x005b0000, 'Numpad3'],
  [0x005c0000, 'Numpad4'],
  [0x005d0000, 'Numpad5'],
  [0x005e0000, 'Numpad6'],
  [0x005f0000, 'Numpad7'],
  [0x00600000, 'Numpad8'],
  [0x00610000, 'Numpad9'],
  [0x00620000, 'Numpad0'],
  [0x00630000, 'NumpadDecimal'],
  [0x00650000, 'ContextMenu'],
  [0x00670000, 'NumpadEqual'],
  [0x00680000, 'F13'],
  [0x00690000, 'F14'],
  [0x006a0000, 'F15'],
  [0x006b0000, 'F16'],
  [0x006c0000, 'F17'],
  [0x006d0000, 'F18'],
  [0x006e0000, 'F19'],
  [0x006f0000, 'F20'],
  [0x00700000, 'F21'],
  [0x00710000, 'F22'],
  [0x00720000, 'F23'],
  [0x00730000, 'F24'],
  [0x00850000, 'NumpadComma'],
  [0x00870000, 'IntlRo'],
  [0x00880000, 'KanaMode'],
  [0x00890000, 'IntlYen'],
  [0x008a0000, 'Convert'],
  [0x008b0000, 'NonConvert'],
  [0x00e70000, 'MetaRight'],
];

/** Map 32-bit Akko keycode -> W3C DOM KeyboardEvent.code for OS layout display & live HID tracking */
export const AKKO_CODE_TO_DOM = new Map<number, string>([
  ...UK_ISO_KEYS.filter((k) => k.domCode).map((k): [number, string] => [k.defaultCode, k.domCode!]),
  ...EXTRA_AKKO_CODE_TO_DOM,
]);

const WASD_ARROW_SWAP_PARTNER: Record<number, number> = {
  14: 82, // W <-> Up
  82: 14,
  9: 77,  // A <-> Left
  77: 9,
  15: 83, // S <-> Down
  83: 15,
  21: 89, // D <-> Right
  89: 21,
};

const MAC_ALT_WIN_SWAP_PARTNER: Record<number, number> = {
  17: 23, // LWin <-> LAlt
  23: 17,
};

const layoutSwapCache = new WeakMap<
  BoardLayoutDef,
  { wasd: Map<number, number>; mac: Map<number, number> }
>();

function getDynamicSwapPartners(boardLayout: BoardLayoutDef) {
  const cached = layoutSwapCache.get(boardLayout);
  if (cached) return cached;

  const byCode = new Map<number, number>();
  for (const k of boardLayout.keys) {
    if (!byCode.has(k.defaultCode)) byCode.set(k.defaultCode, k.keyIdx);
  }
  const wasd = new Map<number, number>();
  const pairs: readonly [number, number][] = [
    [0x001a0000, 0x00520000], // W <-> Up
    [0x00040000, 0x00500000], // A <-> Left
    [0x00160000, 0x00510000], // S <-> Down
    [0x00070000, 0x004f0000], // D <-> Right
  ];
  for (const [c1, c2] of pairs) {
    const i1 = byCode.get(c1);
    const i2 = byCode.get(c2);
    if (i1 !== undefined && i2 !== undefined) {
      wasd.set(i1, i2);
      wasd.set(i2, i1);
    }
  }
  const mac = new Map<number, number>();
  const winIdx = byCode.get(0x00e30000);
  const altIdx = byCode.get(0x00e20000);
  if (winIdx !== undefined && altIdx !== undefined) {
    mac.set(winIdx, altIdx);
    mac.set(altIdx, winIdx);
  }
  const entry = { wasd, mac };
  layoutSwapCache.set(boardLayout, entry);
  return entry;
}

/**
 * Resolve the W3C KeyboardEvent.code value(s) a physical key emits over USB HID,
 * accounting for base keymap remaps, Mod-Tap/DKS sub-slots, WASD<->Arrow swap, and macOS swap.
 * Returns an empty array for non-OS keys (Fn, macros, media, mouse, disabled).
 */
export function resolveKeyDomCodes(
  keyIdx: number,
  baseKeymap?: Record<number, number>,
  settings?: { wasdArrowSwap?: boolean; osMode?: 'win' | 'mac' },
  mode?: number,
  actionSlots?: Record<0 | 1 | 2 | 3, Record<number, number>>,
  boardLayout?: BoardLayoutDef
): string[] {
  let effectiveIdx = keyIdx;
  if (boardLayout) {
    const swaps = getDynamicSwapPartners(boardLayout);
    if (settings?.wasdArrowSwap) {
      const partner = swaps.wasd.get(effectiveIdx);
      if (partner !== undefined) effectiveIdx = partner;
    }
    if (settings?.osMode === 'mac') {
      const partner = swaps.mac.get(effectiveIdx);
      if (partner !== undefined) effectiveIdx = partner;
    }
  } else {
    if (settings?.wasdArrowSwap && WASD_ARROW_SWAP_PARTNER[effectiveIdx] !== undefined) {
      effectiveIdx = WASD_ARROW_SWAP_PARTNER[effectiveIdx];
    }
    if (settings?.osMode === 'mac' && MAC_ALT_WIN_SWAP_PARTNER[effectiveIdx] !== undefined) {
      effectiveIdx = MAC_ALT_WIN_SWAP_PARTNER[effectiveIdx];
    }
  }

  const defaultKeyCode =
    boardLayout?.keyByIdx.get(effectiveIdx)?.defaultCode ??
    KEY_BY_IDX.get(effectiveIdx)?.defaultCode ??
    0;

  const rawCodes: number[] = [];
  if (mode === 3 && actionSlots) {
    // Mod-Tap: Hold (slot 0) + Tap (slot 1)
    rawCodes.push(
      actionSlots[0]?.[effectiveIdx] ?? baseKeymap?.[effectiveIdx] ?? defaultKeyCode,
      actionSlots[1]?.[effectiveIdx] ?? 0
    );
  } else if (mode === 2 && actionSlots) {
    // DKS: up to 4 action slots
    rawCodes.push(
      actionSlots[0]?.[effectiveIdx] ?? 0,
      actionSlots[1]?.[effectiveIdx] ?? 0,
      actionSlots[2]?.[effectiveIdx] ?? 0,
      actionSlots[3]?.[effectiveIdx] ?? 0
    );
  } else {
    rawCodes.push(baseKeymap?.[effectiveIdx] ?? defaultKeyCode);
  }

  const out: string[] = [];
  for (const code of rawCodes) {
    const dom = AKKO_CODE_TO_DOM.get(code);
    if (dom && !out.includes(dom)) {
      out.push(dom);
    }
  }
  return out;
}

export interface SwitchTypeDef {
  id: number;
  lutIndex: number;
  name: string;
  maxTravelMm: number;
  /** True for non-magnetic MX mechanical switch mode (ID 0x07 / "机械轴" on hybrid TMR boards) */
  isMechanical?: boolean;
}

/** Official Rongyuan/Akko switch ID for mechanical MX switches on hybrid magnetic/TMR boards */
export const MECHANICAL_SWITCH_ID = 0x07;

export const MECHANICAL_SWITCH_TYPE: SwitchTypeDef = {
  id: MECHANICAL_SWITCH_ID,
  lutIndex: -1,
  name: 'Mechanical Switch',
  maxTravelMm: 0,
  isMechanical: true,
};

export const SWITCH_TYPES: SwitchTypeDef[] = [
  { id: 0x3f, lutIndex: 0, name: 'Akko AstroAim', maxTravelMm: 3.50 },
  { id: 0x18, lutIndex: 3, name: 'Akko Astrolink (Default)', maxTravelMm: 3.40 },
  { id: 0x01, lutIndex: 1, name: 'Gateron Magnetic Jade', maxTravelMm: 3.50 },
  { id: 0x02, lutIndex: 1, name: 'Gateron Jade Pro', maxTravelMm: 3.50 },
  { id: 0x03, lutIndex: 1, name: 'Gateron Jade Gaming', maxTravelMm: 3.50 },
  { id: 0x04, lutIndex: 2, name: 'TTC Uranus', maxTravelMm: 3.50 },
  { id: 0x05, lutIndex: 1, name: 'TTC King', maxTravelMm: 3.40 },
];

export function isMechanicalSwitch(switchTypeId?: number): boolean {
  return switchTypeId === MECHANICAL_SWITCH_ID;
}

/** Return switch profiles selectable in the UI for the connected board */
export function getSelectableSwitchTypes(
  supportsMechanicalSwitch: boolean,
  currentSwitchTypeId?: number
): SwitchTypeDef[] {
  if (supportsMechanicalSwitch || currentSwitchTypeId === MECHANICAL_SWITCH_ID) {
    return [...SWITCH_TYPES, MECHANICAL_SWITCH_TYPE];
  }
  return SWITCH_TYPES;
}

/** Map any alias switch ID written by stock software to its matching entry in SWITCH_TYPES (preserving Mechanical 0x07) */
export function normalizeSwitchTypeId(id: number): number {
  if (id === MECHANICAL_SWITCH_ID) return MECHANICAL_SWITCH_ID;
  if (id === 0x00) return 0x18;
  if (SWITCH_TYPES.some((sw) => sw.id === id)) return id;
  if (id === 0x06) return 0x18;
  if (id === 0x09 || id === 0x0a) return 0x01;
  return 0x18;
}

export function getSwitchMaxTravelMm(switchTypeId?: number): number {
  const normalized = normalizeSwitchTypeId(switchTypeId ?? 0x18);
  if (normalized === MECHANICAL_SWITCH_ID) return 3.4;
  return SWITCH_TYPES.find((sw) => sw.id === normalized)?.maxTravelMm ?? 3.4;
}

const SWITCH_SHORT_LABELS: Record<number, string> = {
  0x3f: 'AstroAim',
  0x18: 'Astrolink',
  0x01: 'Jade',
  0x02: 'Jade Pro',
  0x03: 'Jade Gm',
  0x04: 'Uranus',
  0x05: 'King',
  [MECHANICAL_SWITCH_ID]: 'MECH',
};

export function getSwitchShortLabel(switchTypeId?: number): string {
  const normalized = normalizeSwitchTypeId(switchTypeId ?? 0x18);
  return SWITCH_SHORT_LABELS[normalized] ?? 'Astrolink';
}

export const POLLING_RATES = [
  { code: 0, hz: 8000, short: '8K', label: '8000 Hz', ms: '0.125 ms' },
  { code: 1, hz: 4000, short: '4K', label: '4000 Hz', ms: '0.25 ms' },
  { code: 2, hz: 2000, short: '2K', label: '2000 Hz', ms: '0.5 ms' },
  { code: 3, hz: 1000, short: '1K', label: '1000 Hz', ms: '1.0 ms' },
  { code: 4, hz: 500,  short: '500', label: '500 Hz', ms: '2.0 ms' },
  { code: 6, hz: 125,  short: '125', label: '125 Hz', ms: '8.0 ms' },
] as const;

export interface RgbDirectionOption {
  value: number;
  label: string;
}

export interface RgbEffectDef {
  id: number;
  name: string;
  tag?: string;
  directions?: readonly RgbDirectionOption[];
}

export const RGB_EFFECTS: readonly RgbEffectDef[] = [
  { id: 0,  name: 'Off' },
  { id: 13, name: 'Per-Key Custom' },
  { id: 1,  name: 'Static Color' },
  { id: 2,  name: 'Breathing' },
  { id: 3,  name: 'Color Cycle' },
  {
    id: 4,
    name: 'Rainbow Wave',
    directions: [
      { value: 0, label: '→ Right' },
      { value: 1, label: '← Left' },
      { value: 2, label: '↓ Down' },
      { value: 3, label: '↑ Up' },
    ],
  },
  { id: 5,  name: 'Reactive Ripple' },
  { id: 6,  name: 'Starlight' },
  {
    id: 7,
    name: 'Snake',
    directions: [
      { value: 0, label: 'Loop' },
      { value: 1, label: 'Bounce' },
    ],
  },
  { id: 8,  name: 'Reactive Fade' },
  { id: 9,  name: 'Converge' },
  { id: 10, name: 'Sine Wave' },
  {
    id: 11,
    name: 'Radiant Wave',
    directions: [
      { value: 0, label: 'Outward' },
      { value: 1, label: 'Inward' },
    ],
  },
  {
    id: 12,
    name: 'Alternating Wave',
    directions: [
      { value: 0, label: '→ Right' },
      { value: 1, label: '← Left' },
    ],
  },
  { id: 14, name: 'Reactive Laser' },
  {
    id: 15,
    name: 'Split Wave',
    directions: [
      { value: 0, label: 'Outward' },
      { value: 1, label: 'Inward' },
    ],
  },
  { id: 16, name: 'Sparkle' },
  { id: 17, name: 'Matrix Rain' },
  { id: 18, name: 'Meteor' },
  { id: 19, name: 'Reactive Reverse' },
  { id: 23, name: 'Interleaved Sweep' },
  {
    id: 24,
    name: 'Auto Ripple',
    directions: [
      { value: 0, label: 'Bottom-Left' },
      { value: 1, label: 'Top-Right' },
    ],
  },
];

export const RGB_COLOR_PRESETS = [
  { id: 0, name: 'Red',     hex: '#ef4444' },
  { id: 1, name: 'Green',   hex: '#22c55e' },
  { id: 2, name: 'Blue',    hex: '#3b82f6' },
  { id: 3, name: 'Yellow',  hex: '#eab308' },
  { id: 4, name: 'Purple',  hex: '#a855f7' },
  { id: 5, name: 'Cyan',    hex: '#06b6d4' },
  { id: 6, name: 'White',   hex: '#f4f4f5' },
  { id: 7, name: 'Rainbow', hex: 'rainbow' },
  { id: 8, name: 'Custom',  hex: 'custom' },
] as const;

export type RemapGroup =
  | 'Alphas'
  | 'Numbers & Punct'
  | 'F1–F24'
  | 'Numpad'
  | 'Modifiers'
  | 'Nav & System'
  | 'Media'
  | 'Mouse'
  | 'Keyboard & Profiles';

export interface RemapKeycodeDef {
  code: number;
  label: string;
  domCode?: string;
  keywords?: string;
  group: RemapGroup;
}

export const REMAP_KEYCODES: RemapKeycodeDef[] = [
  // 1. Alphas (A–Z in alphabetical order)
  { code: 0x00040000, label: 'A', domCode: 'KeyA', group: 'Alphas' },
  { code: 0x00050000, label: 'B', domCode: 'KeyB', group: 'Alphas' },
  { code: 0x00060000, label: 'C', domCode: 'KeyC', group: 'Alphas' },
  { code: 0x00070000, label: 'D', domCode: 'KeyD', group: 'Alphas' },
  { code: 0x00080000, label: 'E', domCode: 'KeyE', group: 'Alphas' },
  { code: 0x00090000, label: 'F', domCode: 'KeyF', group: 'Alphas' },
  { code: 0x000a0000, label: 'G', domCode: 'KeyG', group: 'Alphas' },
  { code: 0x000b0000, label: 'H', domCode: 'KeyH', group: 'Alphas' },
  { code: 0x000c0000, label: 'I', domCode: 'KeyI', group: 'Alphas' },
  { code: 0x000d0000, label: 'J', domCode: 'KeyJ', group: 'Alphas' },
  { code: 0x000e0000, label: 'K', domCode: 'KeyK', group: 'Alphas' },
  { code: 0x000f0000, label: 'L', domCode: 'KeyL', group: 'Alphas' },
  { code: 0x00100000, label: 'M', domCode: 'KeyM', group: 'Alphas' },
  { code: 0x00110000, label: 'N', domCode: 'KeyN', group: 'Alphas' },
  { code: 0x00120000, label: 'O', domCode: 'KeyO', group: 'Alphas' },
  { code: 0x00130000, label: 'P', domCode: 'KeyP', group: 'Alphas' },
  { code: 0x00140000, label: 'Q', domCode: 'KeyQ', group: 'Alphas' },
  { code: 0x00150000, label: 'R', domCode: 'KeyR', group: 'Alphas' },
  { code: 0x00160000, label: 'S', domCode: 'KeyS', group: 'Alphas' },
  { code: 0x00170000, label: 'T', domCode: 'KeyT', group: 'Alphas' },
  { code: 0x00180000, label: 'U', domCode: 'KeyU', group: 'Alphas' },
  { code: 0x00190000, label: 'V', domCode: 'KeyV', group: 'Alphas' },
  { code: 0x001a0000, label: 'W', domCode: 'KeyW', group: 'Alphas' },
  { code: 0x001b0000, label: 'X', domCode: 'KeyX', group: 'Alphas' },
  { code: 0x001c0000, label: 'Y', domCode: 'KeyY', group: 'Alphas' },
  { code: 0x001d0000, label: 'Z', domCode: 'KeyZ', group: 'Alphas' },

  // 2. Numbers & Punctuation (1–0, then symbols & international keys)
  { code: 0x001e0000, label: '1', domCode: 'Digit1', group: 'Numbers & Punct' },
  { code: 0x001f0000, label: '2', domCode: 'Digit2', group: 'Numbers & Punct' },
  { code: 0x00200000, label: '3', domCode: 'Digit3', group: 'Numbers & Punct' },
  { code: 0x00210000, label: '4', domCode: 'Digit4', group: 'Numbers & Punct' },
  { code: 0x00220000, label: '5', domCode: 'Digit5', group: 'Numbers & Punct' },
  { code: 0x00230000, label: '6', domCode: 'Digit6', group: 'Numbers & Punct' },
  { code: 0x00240000, label: '7', domCode: 'Digit7', group: 'Numbers & Punct' },
  { code: 0x00250000, label: '8', domCode: 'Digit8', group: 'Numbers & Punct' },
  { code: 0x00260000, label: '9', domCode: 'Digit9', group: 'Numbers & Punct' },
  { code: 0x00270000, label: '0', domCode: 'Digit0', group: 'Numbers & Punct' },
  { code: 0x00350000, label: '`', domCode: 'Backquote', keywords: 'tilde grave', group: 'Numbers & Punct' },
  { code: 0x002d0000, label: '-', domCode: 'Minus', keywords: 'hyphen dash underscore', group: 'Numbers & Punct' },
  { code: 0x002e0000, label: '=', domCode: 'Equal', keywords: 'plus equals', group: 'Numbers & Punct' },
  { code: 0x002f0000, label: '[', domCode: 'BracketLeft', keywords: 'left bracket brace', group: 'Numbers & Punct' },
  { code: 0x00300000, label: ']', domCode: 'BracketRight', keywords: 'right bracket brace', group: 'Numbers & Punct' },
  { code: 0x00330000, label: ';', domCode: 'Semicolon', keywords: 'colon', group: 'Numbers & Punct' },
  { code: 0x00340000, label: "'", domCode: 'Quote', keywords: 'apostrophe', group: 'Numbers & Punct' },
  { code: 0x00320000, label: '#', domCode: 'Backslash', keywords: 'hash iso pound', group: 'Numbers & Punct' },
  { code: 0x00640000, label: '\\', domCode: 'IntlBackslash', keywords: 'backslash pipe iso', group: 'Numbers & Punct' },
  { code: 0x00360000, label: ',', domCode: 'Comma', keywords: 'less than', group: 'Numbers & Punct' },
  { code: 0x00370000, label: '.', domCode: 'Period', keywords: 'dot greater than', group: 'Numbers & Punct' },
  { code: 0x00380000, label: '/', domCode: 'Slash', keywords: 'question mark', group: 'Numbers & Punct' },
  { code: 0x00310000, label: 'ANSI \\', keywords: 'backslash pipe us', group: 'Numbers & Punct' },
  { code: 0x00870000, label: 'Intl1', keywords: 'ro jp backslash', group: 'Numbers & Punct' },
  { code: 0x00880000, label: 'Intl2', keywords: 'katakana hiragana', group: 'Numbers & Punct' },
  { code: 0x00890000, label: 'Intl3', keywords: 'yen', group: 'Numbers & Punct' },
  { code: 0x008a0000, label: 'Intl4', keywords: 'henkan', group: 'Numbers & Punct' },
  { code: 0x008b0000, label: 'Intl5', keywords: 'muhenkan', group: 'Numbers & Punct' },
  { code: 0x00900000, label: 'Lang1', keywords: 'hangul kana', group: 'Numbers & Punct' },
  { code: 0x00910000, label: 'Lang2', keywords: 'hanja eisu', group: 'Numbers & Punct' },

  // 3. Function Keys (F1–F24 in exact numeric order)
  { code: 0x003a0000, label: 'F1',  domCode: 'F1',  keywords: 'function', group: 'F1–F24' },
  { code: 0x003b0000, label: 'F2',  domCode: 'F2',  keywords: 'function', group: 'F1–F24' },
  { code: 0x003c0000, label: 'F3',  domCode: 'F3',  keywords: 'function', group: 'F1–F24' },
  { code: 0x003d0000, label: 'F4',  domCode: 'F4',  keywords: 'function', group: 'F1–F24' },
  { code: 0x003e0000, label: 'F5',  domCode: 'F5',  keywords: 'function', group: 'F1–F24' },
  { code: 0x003f0000, label: 'F6',  domCode: 'F6',  keywords: 'function', group: 'F1–F24' },
  { code: 0x00400000, label: 'F7',  domCode: 'F7',  keywords: 'function', group: 'F1–F24' },
  { code: 0x00410000, label: 'F8',  domCode: 'F8',  keywords: 'function', group: 'F1–F24' },
  { code: 0x00420000, label: 'F9',  domCode: 'F9',  keywords: 'function', group: 'F1–F24' },
  { code: 0x00430000, label: 'F10', domCode: 'F10', keywords: 'function', group: 'F1–F24' },
  { code: 0x00440000, label: 'F11', domCode: 'F11', keywords: 'function', group: 'F1–F24' },
  { code: 0x00450000, label: 'F12', domCode: 'F12', keywords: 'function', group: 'F1–F24' },
  { code: 0x00680000, label: 'F13', keywords: 'function extra', group: 'F1–F24' },
  { code: 0x00690000, label: 'F14', keywords: 'function extra', group: 'F1–F24' },
  { code: 0x006a0000, label: 'F15', keywords: 'function extra', group: 'F1–F24' },
  { code: 0x006b0000, label: 'F16', keywords: 'function extra', group: 'F1–F24' },
  { code: 0x006c0000, label: 'F17', keywords: 'function extra', group: 'F1–F24' },
  { code: 0x006d0000, label: 'F18', keywords: 'function extra', group: 'F1–F24' },
  { code: 0x006e0000, label: 'F19', keywords: 'function extra', group: 'F1–F24' },
  { code: 0x006f0000, label: 'F20', keywords: 'function extra', group: 'F1–F24' },
  { code: 0x00700000, label: 'F21', keywords: 'function extra', group: 'F1–F24' },
  { code: 0x00710000, label: 'F22', keywords: 'function extra', group: 'F1–F24' },
  { code: 0x00720000, label: 'F23', keywords: 'function extra', group: 'F1–F24' },
  { code: 0x00730000, label: 'F24', keywords: 'function extra', group: 'F1–F24' },

  // 4. Modifiers & Core Editing Keys
  { code: 0x00e00000, label: 'LCtrl',  domCode: 'ControlLeft',  keywords: 'left control', group: 'Modifiers' },
  { code: 0x00e10000, label: 'LShift', domCode: 'ShiftLeft',    keywords: 'left shift', group: 'Modifiers' },
  { code: 0x00e20000, label: 'LAlt',   domCode: 'AltLeft',      keywords: 'left alt option', group: 'Modifiers' },
  { code: 0x00e30000, label: 'Win',    domCode: 'MetaLeft',     keywords: 'left gui super command meta', group: 'Modifiers' },
  { code: 0x00e40000, label: 'RCtrl',  domCode: 'ControlRight', keywords: 'right control', group: 'Modifiers' },
  { code: 0x00e50000, label: 'RShift', domCode: 'ShiftRight',   keywords: 'right shift', group: 'Modifiers' },
  { code: 0x00e60000, label: 'AltGr',  domCode: 'AltRight',     keywords: 'right alt option', group: 'Modifiers' },
  { code: 0x00e70000, label: 'RWin',   keywords: 'right gui super command meta', group: 'Modifiers' },
  { code: 0x0000010a, label: 'Fn',     keywords: 'function layer', group: 'Modifiers' },
  { code: 0x002b0000, label: 'Tab',    domCode: 'Tab',          keywords: 'indent', group: 'Modifiers' },
  { code: 0x00390000, label: 'Caps',   domCode: 'CapsLock',     keywords: 'capslock', group: 'Modifiers' },
  { code: 0x00280000, label: 'Enter',  domCode: 'Enter',        keywords: 'return', group: 'Modifiers' },
  { code: 0x002a0000, label: 'Bksp',   domCode: 'Backspace',    keywords: 'backspace', group: 'Modifiers' },
  { code: 0x002c0000, label: 'Space',  domCode: 'Space',        keywords: 'spacebar', group: 'Modifiers' },
  { code: 0x00650000, label: 'Menu',   keywords: 'application context right click', group: 'Modifiers' },

  // 5. Navigation & System Keys
  { code: 0x00290000, label: 'Esc',    domCode: 'Escape',     keywords: 'escape', group: 'Nav & System' },
  { code: 0x00520000, label: '↑',      domCode: 'ArrowUp',    keywords: 'up arrow', group: 'Nav & System' },
  { code: 0x00510000, label: '↓',      domCode: 'ArrowDown',  keywords: 'down arrow', group: 'Nav & System' },
  { code: 0x00500000, label: '←',      domCode: 'ArrowLeft',  keywords: 'left arrow', group: 'Nav & System' },
  { code: 0x004f0000, label: '→',      domCode: 'ArrowRight', keywords: 'right arrow', group: 'Nav & System' },
  { code: 0x004a0000, label: 'Home',   domCode: 'Home',       keywords: 'nav', group: 'Nav & System' },
  { code: 0x004d0000, label: 'End',    domCode: 'End',        keywords: 'nav', group: 'Nav & System' },
  { code: 0x004b0000, label: 'PgUp',   domCode: 'PageUp',     keywords: 'page up', group: 'Nav & System' },
  { code: 0x004e0000, label: 'PgDn',   domCode: 'PageDown',   keywords: 'page down', group: 'Nav & System' },
  { code: 0x00490000, label: 'Insert', keywords: 'ins', group: 'Nav & System' },
  { code: 0x004c0000, label: 'Del',    domCode: 'Delete',     keywords: 'delete forward', group: 'Nav & System' },
  { code: 0x00460000, label: 'PrtSc',  keywords: 'print screen screenshot', group: 'Nav & System' },
  { code: 0x00470000, label: 'ScrLk',  keywords: 'scroll lock', group: 'Nav & System' },
  { code: 0x00480000, label: 'Pause',  keywords: 'break', group: 'Nav & System' },
  { code: 0x007a0000, label: 'Undo',   keywords: 'hid edit', group: 'Nav & System' },
  { code: 0x007b0000, label: 'Cut',    keywords: 'hid edit', group: 'Nav & System' },
  { code: 0x007c0000, label: 'Copy',   keywords: 'hid edit', group: 'Nav & System' },
  { code: 0x007d0000, label: 'Paste',  keywords: 'hid edit', group: 'Nav & System' },
  { code: 0x007e0000, label: 'Find',   keywords: 'hid search', group: 'Nav & System' },
  { code: 0x00750000, label: 'Help',   keywords: 'hid', group: 'Nav & System' },
  { code: 0x52e00000, label: 'Mission',   keywords: 'mac mission control ctrl up', group: 'Nav & System' },
  { code: 0x2ce30012, label: 'Spotlight', keywords: 'mac cmd space search', group: 'Nav & System' },
  { code: 0x00000102, label: 'Sys Pwr',   keywords: 'system power shutdown', group: 'Nav & System' },
  { code: 0x00000202, label: 'Sys Sleep', keywords: 'system sleep suspend', group: 'Nav & System' },
  { code: 0x00000402, label: 'Sys Wake',  keywords: 'system wake', group: 'Nav & System' },

  // 6. Numpad (NumLk, digits 0–9, operators, Enter)
  { code: 0x00530000, label: 'NumLk',   keywords: 'numpad numlock kp', group: 'Numpad' },
  { code: 0x00620000, label: 'Num 0',   keywords: 'numpad 0 kp', group: 'Numpad' },
  { code: 0x00590000, label: 'Num 1',   keywords: 'numpad 1 kp', group: 'Numpad' },
  { code: 0x005a0000, label: 'Num 2',   keywords: 'numpad 2 kp', group: 'Numpad' },
  { code: 0x005b0000, label: 'Num 3',   keywords: 'numpad 3 kp', group: 'Numpad' },
  { code: 0x005c0000, label: 'Num 4',   keywords: 'numpad 4 kp', group: 'Numpad' },
  { code: 0x005d0000, label: 'Num 5',   keywords: 'numpad 5 kp', group: 'Numpad' },
  { code: 0x005e0000, label: 'Num 6',   keywords: 'numpad 6 kp', group: 'Numpad' },
  { code: 0x005f0000, label: 'Num 7',   keywords: 'numpad 7 kp', group: 'Numpad' },
  { code: 0x00600000, label: 'Num 8',   keywords: 'numpad 8 kp', group: 'Numpad' },
  { code: 0x00610000, label: 'Num 9',   keywords: 'numpad 9 kp', group: 'Numpad' },
  { code: 0x00630000, label: 'Num .',   keywords: 'numpad dot decimal kp', group: 'Numpad' },
  { code: 0x00850000, label: 'Num ,',   keywords: 'numpad comma kp', group: 'Numpad' },
  { code: 0x00540000, label: 'Num /',   keywords: 'numpad divide slash kp', group: 'Numpad' },
  { code: 0x00550000, label: 'Num *',   keywords: 'numpad multiply asterisk kp', group: 'Numpad' },
  { code: 0x00560000, label: 'Num -',   keywords: 'numpad subtract minus kp', group: 'Numpad' },
  { code: 0x00570000, label: 'Num +',   keywords: 'numpad add plus kp', group: 'Numpad' },
  { code: 0x00670000, label: 'Num =',   keywords: 'numpad equal kp', group: 'Numpad' },
  { code: 0x00580000, label: 'Num Ent', keywords: 'numpad enter return kp', group: 'Numpad' },

  // 7. Media & Consumer Controls
  { code: 0x00cd0003, label: 'Play/Pause', keywords: 'media music', group: 'Media' },
  { code: 0x00b60003, label: 'Prev Trk',   keywords: 'previous back track media', group: 'Media' },
  { code: 0x00b50003, label: 'Next Trk',   keywords: 'skip forward track media', group: 'Media' },
  { code: 0x00b70003, label: 'Stop',       keywords: 'media stop', group: 'Media' },
  { code: 0x00e90003, label: 'Vol +',      keywords: 'volume up audio', group: 'Media' },
  { code: 0x00ea0003, label: 'Vol -',      keywords: 'volume down audio', group: 'Media' },
  { code: 0x00e20003, label: 'Mute',       keywords: 'audio silence', group: 'Media' },
  { code: 0x006f0003, label: 'Bright +',   keywords: 'screen display brightness up', group: 'Media' },
  { code: 0x00700003, label: 'Bright -',   keywords: 'screen display brightness down', group: 'Media' },
  { code: 0x01830003, label: 'Media App',  keywords: 'player music', group: 'Media' },
  { code: 0x01920003, label: 'Calc',       keywords: 'calculator', group: 'Media' },
  { code: 0x018a0003, label: 'Mail',       keywords: 'email', group: 'Media' },
  { code: 0x01940003, label: 'Files',      keywords: 'explorer my computer', group: 'Media' },
  { code: 0x02210003, label: 'Search',     keywords: 'browser find', group: 'Media' },
  { code: 0x02230003, label: 'Web Home',   keywords: 'browser home', group: 'Media' },
  { code: 0x02240003, label: 'Web Back',   keywords: 'browser back', group: 'Media' },
  { code: 0x02250003, label: 'Web Fwd',    keywords: 'browser forward', group: 'Media' },
  { code: 0x02270003, label: 'Refresh',    keywords: 'browser reload', group: 'Media' },

  // 8. Mouse Buttons & Scroll
  { code: 0x00f00001, label: 'Mouse L',    keywords: 'left click button 1', group: 'Mouse' },
  { code: 0x00f10001, label: 'Mouse R',    keywords: 'right click button 2', group: 'Mouse' },
  { code: 0x00f20001, label: 'Mouse M',    keywords: 'middle click button 3', group: 'Mouse' },
  { code: 0x00f30001, label: 'Mouse Back', keywords: 'mouse 4 side button', group: 'Mouse' },
  { code: 0x00f40001, label: 'Mouse Fwd',  keywords: 'mouse 5 side button', group: 'Mouse' },
  { code: 0x01f50001, label: 'Wheel Up',   keywords: 'scroll up', group: 'Mouse' },
  { code: 0xfff50001, label: 'Wheel Dn',   keywords: 'scroll down', group: 'Mouse' },
  { code: 0xfff80001, label: 'Tilt L',     keywords: 'horizontal scroll left', group: 'Mouse' },
  { code: 0x01f80001, label: 'Tilt R',     keywords: 'horizontal scroll right', group: 'Mouse' },

  // 9. Keyboard, Profiles & RGB Controls
  { code: 0x00040008, label: 'Profile 1',  keywords: 'slot p1', group: 'Keyboard & Profiles' },
  { code: 0x01040008, label: 'Profile 2',  keywords: 'slot p2', group: 'Keyboard & Profiles' },
  { code: 0x02040008, label: 'Profile 3',  keywords: 'slot p3', group: 'Keyboard & Profiles' },
  { code: 0x03040008, label: 'Profile 4',  keywords: 'slot p4', group: 'Keyboard & Profiles' },
  { code: 0x00030008, label: 'Next Prof',  keywords: 'cycle profile', group: 'Keyboard & Profiles' },
  { code: 0x00000b0a, label: 'Fn1/Fn2',    keywords: 'switch fn layer toggle', group: 'Keyboard & Profiles' },
  { code: 0x0000030a, label: 'Win Lock',   keywords: 'game mode lock windows', group: 'Keyboard & Profiles' },
  { code: 0x00000a0a, label: 'WASD↔Arr',   keywords: 'swap wasd arrows', group: 'Keyboard & Profiles' },
  { code: 0x0003050a, label: 'OS Switch',  keywords: 'win mac hold', group: 'Keyboard & Profiles' },
  { code: 0x00000c0a, label: 'LED Power',  keywords: 'rgb toggle led on off', group: 'Keyboard & Profiles' },
  { code: 0x0001020d, label: 'RGB Br+',    keywords: 'led brightness up', group: 'Keyboard & Profiles' },
  { code: 0x0002020d, label: 'RGB Br-',    keywords: 'led brightness down', group: 'Keyboard & Profiles' },
  { code: 0x0002030d, label: 'RGB Spd+',   keywords: 'led speed up', group: 'Keyboard & Profiles' },
  { code: 0x0001030d, label: 'RGB Spd-',   keywords: 'led speed down', group: 'Keyboard & Profiles' },
  { code: 0x0001050d, label: 'RGB Color',  keywords: 'led color cycle', group: 'Keyboard & Profiles' },
  { code: 0x0200050d, label: 'RGB Dir ←',  keywords: 'led direction left', group: 'Keyboard & Profiles' },
  { code: 0x0100050d, label: 'RGB Dir →',  keywords: 'led direction right', group: 'Keyboard & Profiles' },
  { code: 0x0004010d, label: 'RGB FX 1',   keywords: 'led mode effect 1', group: 'Keyboard & Profiles' },
  { code: 0x0005010d, label: 'RGB FX 2',   keywords: 'led mode effect 2', group: 'Keyboard & Profiles' },
  { code: 0x0006010d, label: 'RGB FX 3',   keywords: 'led mode effect 3', group: 'Keyboard & Profiles' },
  { code: 0x0007010d, label: 'RGB FX 4',   keywords: 'led mode effect 4', group: 'Keyboard & Profiles' },
  { code: 0x0000170a, label: 'Fn App',     keywords: 'fn rctrl menu', group: 'Keyboard & Profiles' },
  { code: 0x0000020a, label: 'Reset Hold', keywords: 'factory reset', group: 'Keyboard & Profiles' },
  // Board-specific hardware functions (shown only when present in the connected board's default base/Fn matrices)
  { code: 0x00000e0a, label: 'Knob V/Br',  keywords: 'toggle knob volume brightness mode', group: 'Keyboard & Profiles' },
  { code: 0x0000000e, label: 'BT 1',       keywords: 'bluetooth wireless channel 1', group: 'Keyboard & Profiles' },
  { code: 0x0001000e, label: 'BT 2',       keywords: 'bluetooth wireless channel 2', group: 'Keyboard & Profiles' },
  { code: 0x0002000e, label: 'BT 3',       keywords: 'bluetooth wireless channel 3', group: 'Keyboard & Profiles' },
  { code: 0x0005000e, label: '2.4G Mode',  keywords: 'wireless dongle rf', group: 'Keyboard & Profiles' },
  { code: 0x0006000e, label: 'USB Mode',   keywords: 'wired usb cable mode', group: 'Keyboard & Profiles' },
  { code: 0x0000080a, label: 'Battery',    keywords: 'check battery level wireless', group: 'Keyboard & Profiles' },
  { code: 0x0000090a, label: 'OS Toggle',  keywords: 'switch os mode win mac', group: 'Keyboard & Profiles' },
  { code: 0x0000050a, label: 'Win/Mac',    keywords: 'switch win mac os mode', group: 'Keyboard & Profiles' },
  { code: 0x0000010d, label: 'RGB FX+',    keywords: 'cycle rgb effect mode next', group: 'Keyboard & Profiles' },
  { code: 0x0000050d, label: 'RGB Col+',   keywords: 'cycle rgb color', group: 'Keyboard & Profiles' },
  { code: 0x0008010d, label: 'RGB FX 5',   keywords: 'led mode effect 5', group: 'Keyboard & Profiles' },
  { code: 0x0009010d, label: 'RGB FX 6',   keywords: 'led mode effect 6', group: 'Keyboard & Profiles' },
  { code: 0x0000080d, label: 'Side FX',    keywords: 'cycle side led effect', group: 'Keyboard & Profiles' },
  { code: 0x0003080d, label: 'Side Col',   keywords: 'cycle side led color', group: 'Keyboard & Profiles' },
  { code: 0x0001080d, label: 'Side Br+',   keywords: 'side led brightness up', group: 'Keyboard & Profiles' },
  { code: 0x0002080d, label: 'Side Br-',   keywords: 'side led brightness down', group: 'Keyboard & Profiles' },
  { code: 0x0005080d, label: 'Side Spd+',  keywords: 'side led speed up', group: 'Keyboard & Profiles' },
  { code: 0x0006080d, label: 'Side Spd-',  keywords: 'side led speed down', group: 'Keyboard & Profiles' },
  { code: 0x0000190a, label: 'Act -',      keywords: 'actuation mode preset down', group: 'Keyboard & Profiles' },
  { code: 0x00001a0a, label: 'Act +',      keywords: 'actuation mode preset up', group: 'Keyboard & Profiles' },
  { code: 0x00001b0a, label: 'Toggle RT',  keywords: 'rapid trigger toggle', group: 'Keyboard & Profiles' },
  { code: 0x0000160a, label: 'Sw Prof',    keywords: 'cycle switch actuation profile', group: 'Keyboard & Profiles' },
  { code: 0x00001c0a, label: 'KB Mode',    keywords: 'cycle keyboard mode', group: 'Keyboard & Profiles' },
  { code: 0x00010313, label: 'Scr Left',   keywords: 'screen knob turn left ccw', group: 'Keyboard & Profiles' },
  { code: 0x00020313, label: 'Scr Right',  keywords: 'screen knob turn right cw', group: 'Keyboard & Profiles' },
  { code: 0x00030313, label: 'Scr Mode',   keywords: 'screen knob mode toggle', group: 'Keyboard & Profiles' },
  { code: 0x00040313, label: 'Scr Press',  keywords: 'screen knob press confirm', group: 'Keyboard & Profiles' },
  { code: 0x0000180a, label: 'Timer',      keywords: 'countdown timer', group: 'Keyboard & Profiles' },
  { code: 0x0001180a, label: 'AI 1',       keywords: 'ai shortcut 1', group: 'Keyboard & Profiles' },
  { code: 0x0002180a, label: 'AI 2',       keywords: 'ai shortcut 2', group: 'Keyboard & Profiles' },
  { code: 0x0003180a, label: 'DeepSeek',   keywords: 'deepseek ai assistant', group: 'Keyboard & Profiles' },
  { code: 0x02a00003, label: 'Siri',       keywords: 'macos dictation siri', group: 'Media' },
  { code: 0x029f0003, label: 'Quick Act',  keywords: 'macos quick action', group: 'Media' },
];

/** Hardware-specific remap codes shown only when present in the connected board's factory default base/Fn matrices. */
export const BOARD_DEFAULT_GATED_REMAP_CODES = new Set<number>([
  0x00000e0a,
  0x0000000e, 0x0001000e, 0x0002000e, 0x0005000e, 0x0006000e, 0x0000080a,
  0x0000090a, 0x0000050a,
  0x0000010d, 0x0000050d, 0x0008010d, 0x0009010d,
  0x0000080d, 0x0003080d, 0x0001080d, 0x0002080d, 0x0005080d, 0x0006080d,
  0x0000190a, 0x00001a0a, 0x00001b0a, 0x0000160a, 0x00001c0a,
  0x00010313, 0x00020313, 0x00030313, 0x00040313,
  0x0000180a, 0x0001180a, 0x0002180a, 0x0003180a,
  0x02a00003, 0x029f0003,
]);

/** Factory default Windows Fn Layer 1 & Fn Layer 2 bindings from stock V509 flash @ 0x0801E300 */
export const DEFAULT_WIN_FN_LAYER: Record<number, number> = {
  1: 0x0000020a,  // ` -> Reset Hold
  6: 0x01940003,  // F1 -> Files
  12: 0x018a0003, // F2 -> Mail
  14: 0x00000a0a, // W -> WASD↔Arr
  17: 0x0000030a, // Win -> Win Lock
  18: 0x02210003, // F3 -> Search
  24: 0x02230003, // F4 -> Web Home
  28: 0x01920003, // C -> Calc
  30: 0x01830003, // F5 -> Media App
  36: 0x00cd0003, // F6 -> Play/Pause
  42: 0x00b60003, // F7 -> Prev Trk
  48: 0x00b50003, // F8 -> Next Trk
  50: 0x00490000, // I -> Insert
  52: 0x00e20003, // M -> Mute
  54: 0x00040008, // F9 -> Profile 1
  56: 0x0003050a, // O -> OS Switch
  57: 0x00000c0a, // L -> LED Power
  58: 0x00ea0003, // , -> Vol -
  59: 0x00000b0a, // AltGr -> Fn1/Fn2
  60: 0x01040008, // F10 -> Profile 2
  62: 0x00460000, // P -> PrtSc
  64: 0x00e90003, // . -> Vol +
  66: 0x02040008, // F11 -> Profile 3
  67: 0x0001030d, // - -> RGB Spd-
  71: 0x0000170a, // RCtrl -> Fn App
  72: 0x03040008, // F12 -> Profile 4
  73: 0x0002030d, // = -> RGB Spd+
  75: 0x0001050d, // # -> RGB Color
  77: 0x0200050d, // ← -> RGB Dir ←
  82: 0x0001020d, // ↑ -> RGB Br+
  83: 0x0002020d, // ↓ -> RGB Br-
  85: 0x0004010d, // Home -> RGB FX 1
  86: 0x0005010d, // PgUp -> RGB FX 2
  87: 0x0006010d, // PgDn -> RGB FX 3
  88: 0x0007010d, // End -> RGB FX 4
  89: 0x0100050d, // → -> RGB Dir →
};

/** Factory default macOS Fn Layer 1 & Fn Layer 2 bindings from stock V509 flash @ 0x0801E700 */
export const DEFAULT_MAC_FN_LAYER: Record<number, number> = {
  1: 0x0000020a,
  6: 0x00700003,  // F1 -> Bright -
  12: 0x006f0003, // F2 -> Bright +
  14: 0x00000a0a,
  18: 0x52e00000, // F3 -> Mission Control
  24: 0x2ce30012, // F4 -> Spotlight
  28: 0x01920003,
  42: 0x00b60003,
  48: 0x00cd0003,
  50: 0x00490000,
  52: 0x00e20003,
  54: 0x00b50003,
  56: 0x0003050a,
  57: 0x00000c0a,
  58: 0x00ea0003,
  59: 0x00000b0a,
  60: 0x00e20003,
  62: 0x00460000,
  64: 0x00e90003,
  66: 0x00ea0003,
  67: 0x0001030d,
  71: 0x0000170a,
  72: 0x00e90003,
  73: 0x0002030d,
  75: 0x0001050d,
  77: 0x0200050d,
  82: 0x0001020d,
  83: 0x0002020d,
  85: 0x0004010d,
  86: 0x0005010d,
  87: 0x0006010d,
  88: 0x0007010d,
  89: 0x0100050d,
};

const MOD_USAGE_LABELS: Record<number, string> = {
  0xe0: 'Ctrl',
  0xe1: 'Shift',
  0xe2: 'Alt',
  0xe3: 'Win',
  0xe4: 'RCtrl',
  0xe5: 'RShift',
  0xe6: 'RAlt',
  0xe7: 'RWin',
};

const REMAP_GROUP_ORDER: Record<RemapGroup, number> = {
  Alphas: 0,
  'Numbers & Punct': 1,
  'F1–F24': 2,
  Numpad: 3,
  Modifiers: 4,
  'Nav & System': 5,
  Media: 6,
  Mouse: 7,
  'Keyboard & Profiles': 8,
};

export function getRemapKeyGroup(
  def: RemapKeycodeDef,
  osLayoutMap?: Map<string, string>,
): RemapGroup {
  if (
    osLayoutMap &&
    def.domCode &&
    (def.group === 'Alphas' || def.group === 'Numbers & Punct')
  ) {
    const mapped = osLayoutMap.get(def.domCode)?.trim();
    if (mapped && mapped.length > 0) {
      return /^\p{L}\p{M}*$/u.test(mapped) ? 'Alphas' : 'Numbers & Punct';
    }
  }
  return def.group;
}

export function getFilteredRemapKeycodes(
  group: 'All' | RemapGroup,
  search: string,
  osLayoutMap?: Map<string, string>,
): RemapKeycodeDef[] {
  const q = search.trim().toLowerCase();
  return REMAP_KEYCODES
    .filter((k) => {
      if (group !== 'All' && getRemapKeyGroup(k, osLayoutMap) !== group) return false;
      if (!q) return true;
      const disp = formatAkkoKeycode(k.code, osLayoutMap).toLowerCase();
      return (
        disp.includes(q) ||
        k.label.toLowerCase().includes(q) ||
        (k.keywords?.toLowerCase().includes(q) ?? false)
      );
    })
    .sort((a, b) => {
      const ga = REMAP_GROUP_ORDER[getRemapKeyGroup(a, osLayoutMap)];
      const gb = REMAP_GROUP_ORDER[getRemapKeyGroup(b, osLayoutMap)];
      return ga - gb;
    });
}

export function formatAkkoKeycode(code: number, osLayoutMap?: Map<string, string>): string {
  if (code === 0) return '—';
  if (code === 0x0000010a) return 'Fn';
  if ((code & 0xff) === 0x09) {
    const slot = (code >>> 16) & 0xff;
    return `M${slot + 1}`;
  }
  const domCode = AKKO_CODE_TO_DOM.get(code);
  if (domCode && osLayoutMap) {
    const mapped = osLayoutMap.get(domCode);
    if (mapped && mapped.trim().length > 0) {
      return mapped.length === 1 ? mapped.toUpperCase() : mapped;
    }
  }
  const match = REMAP_KEYCODES.find((k) => k.code === code);
  if (match) return match.label;

  // Format multi-key chord (type 0 with bytes 1/2/3 populated, e.g., Ctrl+C)
  if ((code & 0xff) === 0) {
    const u1 = (code >>> 8) & 0xff;
    const u2 = (code >>> 16) & 0xff;
    const u3 = (code >>> 24) & 0xff;
    const rawUsages = [u1, u2, u3].filter((u) => u !== 0);
    if (rawUsages.length >= 2) {
      const formatSingleUsage = (u: number): string => {
        if (MOD_USAGE_LABELS[u]) return MOD_USAGE_LABELS[u];
        const singleCode = u << 16;
        const singleDom = AKKO_CODE_TO_DOM.get(singleCode);
        if (singleDom && osLayoutMap) {
          const mapped = osLayoutMap.get(singleDom);
          if (mapped && mapped.trim().length > 0) {
            return mapped.length === 1 ? mapped.toUpperCase() : mapped;
          }
        }
        const singleMatch = REMAP_KEYCODES.find((k) => k.code === singleCode);
        if (singleMatch) return singleMatch.label;
        return `HID 0x${u.toString(16).toUpperCase().padStart(2, '0')}`;
      };
      return rawUsages.map(formatSingleUsage).join('+');
    }
    if (u2 !== 0) return `HID 0x${u2.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return `0x${(code >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

export const UNITS_PER_MM = 200;
export const TRAVEL_STEP_OPTIONS = [1, 2, 5, 10, 20] as const;
export const TRAVEL_SHIFT_MULTIPLIERS = [2, 5, 10, 20] as const;

export function getTravelStepOptions(unitsPerMm = UNITS_PER_MM): readonly number[] {
  if (unitsPerMm >= 1000) return [1, 5, 10, 50, 100];
  if (unitsPerMm === 200) return TRAVEL_STEP_OPTIONS;
  if (unitsPerMm === 100) return [1, 2, 5, 10];
  return [1, 2, 5];
}

export const unitsToMm = (units: number, unitsPerMm = UNITS_PER_MM): number =>
  Math.round((units / unitsPerMm) * 1000) / 1000;

export const mmToUnits = (mm: number, unitsPerMm = UNITS_PER_MM): number =>
  Math.round(mm * unitsPerMm);

export const formatUnitsMm = (
  units: number,
  alwaysThreeDecimals = false,
  unitsPerMm = UNITS_PER_MM
): string => {
  const mm = unitsToMm(units, unitsPerMm);
  if (unitsPerMm <= 10) return mm.toFixed(1);
  if (unitsPerMm <= 100) return mm.toFixed(2);
  return alwaysThreeDecimals || Math.round(mm * 1000) % 10 !== 0 ? mm.toFixed(3) : mm.toFixed(2);
};
