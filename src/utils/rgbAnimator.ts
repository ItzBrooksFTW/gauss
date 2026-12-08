import type { BoardLayoutDef, PhysicalKeyDef } from '../data/ukIsoLayout';
import type { RgbColor, RgbSettings } from '../protocol/types';

export interface KeyRgbMeta {
  keyIdx: number;
  ledIdx: number;
  col: number;
  row: number;
  gridRow: number;
  gridCol: number;
  cx: number;
  cy: number;
}

export interface RgbBoardTopology {
  id: string;
  ledCount: number;
  rows: number;
  cols: number;
  grid: readonly (readonly number[])[];
  snakePath0: readonly number[];
  snakePath1: readonly number[];
  convergeLeds: readonly number[];
  convergeCounts: readonly number[];
  radiantRings: readonly (readonly number[])[];
  sineRows: readonly number[];
  metas: readonly KeyRgbMeta[];
  centerKeyIdx: number;
  demoKeyIndices: readonly number[];
}

/**
 * Smooth 60 FPS Continuous-Time Port of the Stock V509 AT32F405 RGB Engine (FUN_08007d98).
 *
 * Uses exact V509 ROM LED tables, event cadences, and hardware speed divisor
 * (`speedDelay = rgb.speed + 1`, where 0 = fastest and 4 = slowest) derived from
 * the firmware's 8,000 Hz TMR6 clock — evaluated once per animation frame with
 * continuous floating-point phases so it is ultra-lightweight and completely flicker-free.
 *
 * For non-MOD007 boards (60%, 65%, Alice, 75%, TKL, 98%, 100%, etc.), builds a
 * physical-coordinate topology dynamically so every animation and reactive effect
 * maps cleanly to the actual keycap positions.
 */
const V509_TICK_HZ = 8000;
const V509_LED_COUNT = 83;
const FADE_VISITS_PER_SEC = V509_TICK_HZ / V509_LED_COUNT; // ~96.3855 visits/sec per LED

/** Brightness perception curve for on-screen rendering (hardware LUT: [0, 5, 10, 15, 20]) */
const BRIGHTNESS_CURVE = [0, 0.34, 0.56, 0.78, 1.0] as const;

/** Stock V509 ROM preset palette @ 0x08020271 (indices 0..6; 7=Rainbow, 8=Custom) */
const V509_PALETTE: readonly [number, number, number][] = [
  [255, 0, 0],     // 0: Red
  [0, 255, 0],     // 1: Green
  [0, 0, 255],     // 2: Blue
  [255, 128, 0],   // 3: Orange / Yellow
  [255, 0, 255],   // 4: Purple / Magenta
  [200, 200, 0],   // 5: Firmware preset 5 (Yellow-Green)
  [244, 244, 248], // 6: White (firmware [200,200,200] brightened for screen)
];

/** Stock V509 6x16 matrix -> LED index table @ 0x0801fee0 (255 = empty cell) */
const GRID_6X16: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 255, 255],
  [28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 255],
  [29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 255, 42, 255],
  [57, 56, 55, 54, 53, 52, 51, 50, 49, 48, 47, 46, 45, 44, 43, 255],
  [58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 255],
  [82, 255, 81, 80, 255, 255, 79, 255, 255, 78, 77, 76, 75, 74, 73, 255],
];

/** Mode 7 (Snake) dir=0 path @ 0x08020090: linear serpentine LED chain 0..82 */
const SNAKE_PATH_0: readonly number[] = Array.from({ length: V509_LED_COUNT }, (_, i) => i);

/** Mode 7 (Snake) dir=1 path @ 0x080200e3: perimeter-to-center spiral */
const SNAKE_PATH_1: readonly number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 42, 43, 72, 73, 74, 75,
  76, 77, 78, 79, 80, 81, 82, 58, 57, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20,
  19, 18, 17, 16, 15, 44, 71, 70, 69, 68, 67, 66, 65, 64, 63, 62, 61, 60, 59,
  56, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 45, 46, 47, 48, 49, 50,
  51, 52, 53, 54, 55,
];

/** Mode 9 (Converge) LED sequence @ 0x08020136: inward -> center spiral -> outward explosion */
const CONVERGE_LEDS: readonly number[] = [
  0, 28, 29, 73, 72, 43, 1, 27, 30, 74, 71, 44, 2, 26, 31, 75, 70, 45, 3, 25,
  32, 76, 69, 46, 4, 24, 33, 77, 68, 47, 5, 23, 78, 67, 48, 22, 66, 21, 65,
  20, 64, 37, 52, 49, 34, 22, 66, 21, 65, 20, 64, 37, 52, 49, 34, 35, 36, 50,
  51, 35, 36, 50, 51, 255, 51, 50, 36, 35, 51, 50, 36, 35, 49, 34, 37, 52, 20,
  64, 21, 65, 22, 66, 49, 34, 37, 52, 20, 64, 21, 65, 22, 66, 7, 8, 19, 38,
  48, 67, 78, 5, 6, 23, 33, 53, 63, 79, 9, 18, 39, 47, 68, 77, 4, 24, 32, 54,
  62, 10, 17, 40, 46, 69, 76, 3, 25, 31, 55, 61, 80, 11, 16, 41, 45, 70, 75,
  2, 26, 30, 56, 60, 12, 15, 44, 71, 74, 1, 27, 59, 81, 0, 28, 29, 57, 58, 82,
  13, 14, 42, 43, 72, 73,
];

/** Mode 9 (Converge) group-size sequence @ 0x080201d7 (255 = brief pause, 0 = cycle reset) */
const CONVERGE_COUNTS: readonly number[] = [
  6, 6, 6, 6, 6, 5, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1,
  255,
  1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 14, 11, 12, 11, 9, 12,
  0,
];

/** Mode 10 (Sine Wave) row spawn sequence @ 0x200000f4 */
const SINE_ROWS: readonly number[] = [
  0, 1, 2, 3, 4, 5, 4, 3, 2, 1,
  0, 1, 2, 3, 4, 5, 4, 3, 2, 1,
  0, 1, 2, 3, 4, 5, 4, 3, 2, 1,
];

/** Mode 11 (Radiant Wave) 13x8 concentric ring table @ 0x08020209 */
const RADIANT_13X8: readonly (readonly number[])[] = [
  [22, 6, 8, 9, 10, 11, 12, 14],
  [35, 7, 19, 18, 17, 16, 15, 42],
  [51, 20, 38, 39, 40, 41, 44, 43],
  [21, 37, 48, 47, 46, 45, 71, 72],
  [36, 49, 67, 68, 69, 70, 74, 73],
  [50, 66, 78, 77, 76, 75, 255, 13],
  [255, 65, 4, 255, 2, 1, 0, 255],
  [255, 5, 24, 3, 26, 27, 28, 255],
  [255, 23, 33, 25, 31, 30, 29, 255],
  [255, 34, 53, 32, 55, 56, 57, 255],
  [255, 52, 63, 54, 61, 60, 58, 255],
  [255, 64, 255, 62, 80, 81, 82, 255],
  [255, 79, 255, 255, 255, 59, 255, 255],
];

const V509_RADIANT_RINGS: readonly (readonly number[])[] = Array.from({ length: 8 }, (_, ring) => {
  const leds: number[] = [];
  for (let k = 0; k < RADIANT_13X8.length; k++) {
    const led = RADIANT_13X8[k][ring];
    if (led !== 255) leds.push(led);
  }
  return leds;
});

const V509_DEMO_KEYS: readonly number[] = [33, 14, 51, 21, 56, 40, 26, 57, 15, 45];

const DEFAULT_V509_TOPOLOGY: RgbBoardTopology = {
  id: 'mod007-v509-iso',
  ledCount: V509_LED_COUNT,
  rows: 6,
  cols: 16,
  grid: GRID_6X16,
  snakePath0: SNAKE_PATH_0,
  snakePath1: SNAKE_PATH_1,
  convergeLeds: CONVERGE_LEDS,
  convergeCounts: CONVERGE_COUNTS,
  radiantRings: V509_RADIANT_RINGS,
  sineRows: SINE_ROWS,
  metas: [],
  centerKeyIdx: 33,
  demoKeyIndices: V509_DEMO_KEYS,
};

export const REACTIVE_RGB_MODES = new Set([5, 8, 14, 19]);

export function isAnimatedRgbMode(mode: number): boolean {
  return mode !== 0 && mode !== 1 && mode !== 13;
}

export function getBrightnessScale(brightness: number): number {
  const idx = Math.max(0, Math.min(4, Math.round(brightness)));
  return BRIGHTNESS_CURVE[idx];
}

export function buildKeyRgbMeta(boardKeys: PhysicalKeyDef[]): KeyRgbMeta[] {
  return boardKeys.map((k) => ({
    keyIdx: k.keyIdx,
    ledIdx: k.ledIdx,
    col: k.col,
    row: k.row,
    gridRow: k.row,
    gridCol: k.col,
    cx: k.x + k.w * 0.5,
    cy: k.y + k.h * 0.5,
  }));
}

/**
 * Builds the lighting topology for any keyboard layout.
 * - MOD007 YOTD V2 (`mod007-v509-iso`) uses exact stock V509 ROM tables.
 * - All other boards derive their grid, serpentine/spiral paths, concentric rings,
 *   converge groups, and reactive grid coordinates from physical keycap geometry.
 */
export function buildRgbTopology(layout: BoardLayoutDef): RgbBoardTopology {
  const boardKeys = layout.keys;
  if (layout.id === 'mod007-v509-iso') {
    return {
      ...DEFAULT_V509_TOPOLOGY,
      metas: buildKeyRgbMeta(boardKeys),
    };
  }

  const ledCount = boardKeys.length;
  if (ledCount === 0) {
    return {
      id: layout.id,
      ledCount: 0,
      rows: 1,
      cols: 1,
      grid: [[255]],
      snakePath0: [],
      snakePath1: [],
      convergeLeds: [],
      convergeCounts: [0],
      radiantRings: Array.from({ length: 8 }, () => []),
      sineRows: Array.from({ length: 30 }, () => 0),
      metas: [],
      centerKeyIdx: 0,
      demoKeyIndices: [],
    };
  }

  // 1. Cluster keys into physical rows by top-edge `y` (0.45u gap cleanly separates rows
  //    even on angled Alice split layouts where adjacent keys within a row shift by 0.05u).
  const sortedIndices = Array.from({ length: ledCount }, (_, i) => i).sort((a, b) => {
    const dy = boardKeys[a].y - boardKeys[b].y;
    if (Math.abs(dy) > 1e-4) return dy;
    return boardKeys[a].x - boardKeys[b].x;
  });

  const physicalRows: number[][] = [];
  let curRow: number[] = [];
  let prevY = boardKeys[sortedIndices[0]].y;
  for (const idx of sortedIndices) {
    const ky = boardKeys[idx].y;
    if (curRow.length > 0 && ky - prevY > 0.45) {
      physicalRows.push(curRow);
      curRow = [];
    }
    curRow.push(idx);
    prevY = ky;
  }
  if (curRow.length > 0) physicalRows.push(curRow);

  for (const row of physicalRows) {
    row.sort((a, b) => {
      const ca = boardKeys[a].x + boardKeys[a].w * 0.5;
      const cb = boardKeys[b].x + boardKeys[b].w * 0.5;
      return ca - cb;
    });
  }

  // 2. Quantize horizontal centers into a collision-free physical grid (rows x cols).
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const k of boardKeys) {
    if (k.x < minX) minX = k.x;
    if (k.x + k.w > maxX) maxX = k.x + k.w;
    if (k.y < minY) minY = k.y;
    if (k.y + k.h > maxY) maxY = k.y + k.h;
  }
  const spanX = Math.max(1, maxX - minX);
  const maxRowLen = physicalRows.reduce((m, r) => Math.max(m, r.length), 1);
  const rows = physicalRows.length;
  const cols = Math.max(maxRowLen, Math.ceil(spanX));

  const grid: number[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => 255)
  );
  const keyGridRow = new Int16Array(ledCount);
  const keyGridCol = new Int16Array(ledCount);

  for (let r = 0; r < rows; r++) {
    const row = physicalRows[r];
    const m = row.length;
    const assigned = new Int16Array(m);
    for (let j = 0; j < m; j++) {
      const k = boardKeys[row[j]];
      const cx = k.x + k.w * 0.5;
      const target = Math.round(((cx - minX) / spanX) * (cols - 1));
      const minAllowed = j === 0 ? 0 : assigned[j - 1] + 1;
      const maxAllowed = cols - (m - j);
      assigned[j] = Math.max(minAllowed, Math.min(maxAllowed, target));
    }
    for (let j = m - 2; j >= 0; j--) {
      if (assigned[j] >= assigned[j + 1]) {
        assigned[j] = assigned[j + 1] - 1;
      }
    }
    for (let j = 0; j < m; j++) {
      const led = row[j];
      const c = assigned[j];
      grid[r][c] = led;
      keyGridRow[led] = r;
      keyGridCol[led] = c;
    }
  }

  // 3. Build metas (using dense ledIdx = i matching grid entries 0..ledCount-1).
  const metas: KeyRgbMeta[] = boardKeys.map((k, i) => ({
    keyIdx: k.keyIdx,
    ledIdx: i,
    col: k.col,
    row: k.row,
    gridRow: keyGridRow[i],
    gridCol: keyGridCol[i],
    cx: k.x + k.w * 0.5,
    cy: k.y + k.h * 0.5,
  }));

  // 4. Snake dir=0 (serpentine sweep across physical rows).
  const snakePath0: number[] = [];
  for (let r = 0; r < rows; r++) {
    if ((r & 1) === 0) {
      for (let c = 0; c < cols; c++) {
        const led = grid[r][c];
        if (led !== 255) snakePath0.push(led);
      }
    } else {
      for (let c = cols - 1; c >= 0; c--) {
        const led = grid[r][c];
        if (led !== 255) snakePath0.push(led);
      }
    }
  }

  // 5. Snake dir=1 (perimeter-to-center spiral).
  const snakePath1: number[] = [];
  let top = 0;
  let bottom = rows - 1;
  let left = 0;
  let right = cols - 1;
  while (top <= bottom && left <= right) {
    for (let c = left; c <= right; c++) {
      const led = grid[top][c];
      if (led !== 255) snakePath1.push(led);
    }
    top++;
    for (let r = top; r <= bottom; r++) {
      const led = grid[r][right];
      if (led !== 255) snakePath1.push(led);
    }
    right--;
    if (top <= bottom) {
      for (let c = right; c >= left; c--) {
        const led = grid[bottom][c];
        if (led !== 255) snakePath1.push(led);
      }
      bottom--;
    }
    if (left <= right) {
      for (let r = bottom; r >= top; r--) {
        const led = grid[r][left];
        if (led !== 255) snakePath1.push(led);
      }
      left++;
    }
  }

  // 6. Radiant Wave: 8 concentric rings from physical board center.
  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;
  const halfW = Math.max(0.5, (maxX - minX) * 0.5);
  const halfH = Math.max(0.5, (maxY - minY) * 0.5);
  const dists = new Float32Array(ledCount);
  let maxDist = 0.001;
  let centerLed = 0;
  let minCenterDist = Infinity;
  for (let i = 0; i < ledCount; i++) {
    const dx = (metas[i].cx - midX) / halfW;
    const dy = (metas[i].cy - midY) / halfH;
    const d = Math.hypot(dx, dy);
    dists[i] = d;
    if (d > maxDist) maxDist = d;
    if (d < minCenterDist) {
      minCenterDist = d;
      centerLed = i;
    }
  }
  const radiantRings: number[][] = Array.from({ length: 8 }, () => []);
  for (let i = 0; i < ledCount; i++) {
    const ring = Math.min(7, Math.floor((dists[i] / maxDist) * 7.999));
    radiantRings[ring].push(i);
  }

  // 7. Converge: paired outer-to-inner columns -> brief pause -> outward ring explosion.
  const convergeLeds: number[] = [];
  const convergeCounts: number[] = [];
  const halfPairs = Math.ceil(cols / 2);
  for (let step = 0; step < halfPairs; step++) {
    const cLeft = step;
    const cRight = cols - 1 - step;
    const group: number[] = [];
    for (let r = 0; r < rows; r++) {
      const l = grid[r][cLeft];
      if (l !== 255) group.push(l);
      if (cRight !== cLeft) {
        const rr = grid[r][cRight];
        if (rr !== 255) group.push(rr);
      }
    }
    if (group.length > 0) {
      convergeLeds.push(...group);
      convergeCounts.push(group.length);
    }
  }
  // Brief pause at center
  convergeLeds.push(255);
  convergeCounts.push(255);
  // Outward burst along concentric rings
  for (let ring = 0; ring < 8; ring++) {
    const rLeds = radiantRings[ring];
    if (rLeds.length > 0) {
      convergeLeds.push(...rLeds);
      convergeCounts.push(rLeds.length);
    }
  }
  convergeCounts.push(0);

  // 8. Sine Wave row bounce sequence (30 entries).
  const bouncePeriod: number[] = [];
  for (let r = 0; r < rows; r++) bouncePeriod.push(r);
  for (let r = rows - 2; r >= 1; r--) bouncePeriod.push(r);
  if (bouncePeriod.length === 0) bouncePeriod.push(0);
  const sineRows: number[] = Array.from(
    { length: 30 },
    (_, i) => bouncePeriod[i % bouncePeriod.length]
  );

  // 9. Well-distributed demo keys for idle reactive preview.
  const demoKeyIndices: number[] = [metas[centerLed].keyIdx];
  const sampleCount = Math.min(10, ledCount);
  for (let s = 1; s < sampleCount; s++) {
    const idx = Math.floor(((s * 7) % sampleCount) * (ledCount / sampleCount));
    const keyIdx = metas[Math.min(ledCount - 1, idx)].keyIdx;
    if (!demoKeyIndices.includes(keyIdx)) {
      demoKeyIndices.push(keyIdx);
    }
  }

  return {
    id: layout.id,
    ledCount,
    rows,
    cols,
    grid,
    snakePath0,
    snakePath1,
    convergeLeds,
    convergeCounts,
    radiantRings,
    sineRows,
    metas,
    centerKeyIdx: metas[centerLed].keyIdx,
    demoKeyIndices,
  };
}

/** Smooth continuous equivalent of FUN_0800702a RGB color wheel (period 765: R -> G -> B -> R) */
function evalRainbowWheel(pos: number, outRgb: Uint8Array, offset: number): void {
  const p = ((pos % 765) + 765) % 765;
  if (p < 255) {
    outRgb[offset] = Math.round(255 - p);
    outRgb[offset + 1] = Math.round(p);
    outRgb[offset + 2] = 0;
  } else if (p < 510) {
    const q = p - 255;
    outRgb[offset] = 0;
    outRgb[offset + 1] = Math.round(255 - q);
    outRgb[offset + 2] = Math.round(q);
  } else {
    const q = p - 510;
    outRgb[offset] = Math.round(q);
    outRgb[offset + 1] = 0;
    outRgb[offset + 2] = Math.round(255 - q);
  }
}

/** Smooth continuous triangle wave [0..1] equivalent to FUN_08006fd8 (period = 2 * maxVal) */
function evalTriangle01(pos: number, maxVal: number): number {
  const period = maxVal * 2;
  const p = ((pos % period) + period) % period;
  return (p <= maxVal ? p : period - p) / maxVal;
}

function resolveBaseColor(
  rgb: RgbSettings,
  palette: readonly [number, number, number][] = V509_PALETTE
): [number, number, number] {
  if (rgb.colorPreset === 8) {
    return [
      Math.max(0, Math.min(255, rgb.r)),
      Math.max(0, Math.min(255, rgb.g)),
      Math.max(0, Math.min(255, rgb.b)),
    ];
  }
  return palette[rgb.colorPreset] ?? [245, 158, 11];
}

interface RippleSlot {
  row: number;
  col: number;
  radius: number;
}

/**
 * Lightweight, flicker-free 60 FPS port of stock V509 `FUN_08007d98`.
 * Updates all LEDs once per animation frame with zero per-frame heap allocations.
 */
export class V509RgbEngine {
  private topology: RgbBoardTopology = DEFAULT_V509_TOPOLOGY;
  private palette: readonly [number, number, number][] = V509_PALETTE;
  private paletteSource: Record<number, number> | undefined = undefined;

  /** Raw unscaled RGB per LED index (0..ledCount-1), 3 bytes each */
  private ledRgb = new Uint8Array(V509_LED_COUNT * 3);
  /** Per-LED fade state: 0=off, 1=fading in / held, 2=fading out (or fading up in mode 19) */
  private fadeState = new Uint8Array(V509_LED_COUNT);
  /** Smooth floating-point per-LED fade intensity 0..100 */
  private fadeVal = new Float32Array(V509_LED_COUNT);
  /** Per-LED latched target RGB for fade-based modes */
  private fadeColor = new Uint8Array(V509_LED_COUNT * 3);

  /** Continuous wave phase accumulator (wheel or triangle units) for modes 2, 3, 4, 11, 12, 15 */
  private wavePhase = 0;
  /** Per-LED smooth phases & speeds for Mode 16 (Sparkle) */
  private sparklePhase = new Float32Array(V509_LED_COUNT);
  private sparkleRate = new Float32Array(V509_LED_COUNT);

  /** Matrix rain column bitmasks (`cols` columns) */
  private rainCols = new Uint16Array(16);

  /** Multi-band ripple state (`rows` bands x 30 slots, modes 5 & 24; band 0 also used for mode 10 & 14) */
  private bandMasks = new Uint32Array(6);
  private bandSlots: RippleSlot[][] = Array.from({ length: 6 }, () =>
    Array.from({ length: 30 }, () => ({ row: 0, col: 0, radius: 0 }))
  );

  /** Mode configuration key to detect re-init triggers (mode, direction, colorPreset) */
  private mode = -1;
  private direction = -1;
  private colorPreset = -1;

  /** Event-driven mode counters (in firmware 8 kHz tick units) */
  private eventAccumTicks = 0;
  private pauseTicks = 0;
  private stepIdx = 0;
  private lastRandLed = -1;
  private subStep = 0;
  private activeFlag = 0;
  private flipFlag = 0;

  /** Deterministic fast PRNG (xorshift32) */
  private rngState = 0x12345678;

  /** Switch engine to a new keyboard topology (allocates only when board changes) */
  public setTopology(topology: RgbBoardTopology): void {
    if (
      this.topology.id === topology.id &&
      this.topology.ledCount === topology.ledCount &&
      this.topology.rows === topology.rows &&
      this.topology.cols === topology.cols
    ) {
      this.topology = topology;
      return;
    }

    this.topology = topology;
    const n = Math.max(1, topology.ledCount);
    if (this.fadeState.length !== n) {
      this.ledRgb = new Uint8Array(n * 3);
      this.fadeState = new Uint8Array(n);
      this.fadeVal = new Float32Array(n);
      this.fadeColor = new Uint8Array(n * 3);
      this.sparklePhase = new Float32Array(n);
      this.sparkleRate = new Float32Array(n);
    }
    if (this.rainCols.length !== topology.cols) {
      this.rainCols = new Uint16Array(Math.max(1, topology.cols));
    }
    const bandCount = Math.max(1, topology.rows);
    if (this.bandMasks.length !== bandCount) {
      this.bandMasks = new Uint32Array(bandCount);
      this.bandSlots = Array.from({ length: bandCount }, () =>
        Array.from({ length: 30 }, () => ({ row: 0, col: 0, radius: 0 }))
      );
    }
    // Force re-init on next syncConfig/advance
    this.mode = -1;
  }

  /** Override the 7 preset palette slots (0..6) from a Rongyuan board's `rgbConstants.commonColor` map. */
  public setPalette(commonColor?: Record<number, number>): void {
    if (this.paletteSource === commonColor) return;
    this.paletteSource = commonColor;
    if (!commonColor) {
      this.palette = V509_PALETTE;
      return;
    }
    const next: [number, number, number][] = [];
    for (let i = 0; i < 7; i++) {
      const hex = commonColor[i];
      if (typeof hex === 'number' && Number.isFinite(hex)) {
        next.push([(hex >>> 16) & 0xff, (hex >>> 8) & 0xff, hex & 0xff]);
      } else {
        next.push(V509_PALETTE[i]);
      }
    }
    this.palette = next;
  }

  private nextRand(): number {
    let x = this.rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return x >>> 0;
  }

  private pickColor(rgb: RgbSettings, rand6: number): [number, number, number] {
    if (rgb.colorPreset < 7) {
      return this.palette[rgb.colorPreset] ?? [255, 0, 0];
    }
    if (rgb.colorPreset === 7) {
      return this.palette[rand6 % 6];
    }
    return [
      Math.max(0, Math.min(255, rgb.r)),
      Math.max(0, Math.min(255, rgb.g)),
      Math.max(0, Math.min(255, rgb.b)),
    ];
  }

  private setLedRaw(ledIdx: number, scale01: number, r: number, g: number, b: number): void {
    if (ledIdx < 0 || ledIdx >= this.topology.ledCount) return;
    const o = ledIdx * 3;
    this.ledRgb[o] = Math.round(r * scale01);
    this.ledRgb[o + 1] = Math.round(g * scale01);
    this.ledRgb[o + 2] = Math.round(b * scale01);
  }

  private triggerFadeLed(
    ledIdx: number,
    rgb: RgbSettings,
    onlyIfOff: boolean,
    rand6Override?: number
  ): void {
    if (ledIdx < 0 || ledIdx >= this.topology.ledCount) return;
    if (onlyIfOff && this.fadeState[ledIdx] !== 0) return;
    this.fadeVal[ledIdx] = 0;
    this.fadeState[ledIdx] = 1;
    const [r, g, b] = this.pickColor(rgb, rand6Override ?? this.nextRand());
    const o = ledIdx * 3;
    this.fadeColor[o] = r;
    this.fadeColor[o + 1] = g;
    this.fadeColor[o + 2] = b;
  }

  /** Smooth single-pass per-frame fade update for all LEDs */
  private advanceStandardFades(dtSec: number, fadeStep: number): void {
    const delta = dtSec * FADE_VISITS_PER_SEC * fadeStep;
    const ledCount = this.topology.ledCount;
    for (let led = 0; led < ledCount; led++) {
      const st = this.fadeState[led];
      const o = led * 3;
      if (st === 1) {
        const next = this.fadeVal[led] + delta;
        if (next < 100) {
          this.fadeVal[led] = next;
          this.setLedRaw(led, next / 100, this.fadeColor[o], this.fadeColor[o + 1], this.fadeColor[o + 2]);
        } else {
          this.fadeState[led] = 2;
          const overshoot = next - 100;
          const v = Math.max(0, 100 - overshoot);
          this.fadeVal[led] = v;
          this.setLedRaw(led, v / 100, this.fadeColor[o], this.fadeColor[o + 1], this.fadeColor[o + 2]);
        }
      } else if (st === 2) {
        const next = this.fadeVal[led] - delta;
        if (next <= 0) {
          this.fadeState[led] = 0;
          this.fadeVal[led] = 0;
          this.setLedRaw(led, 0, 0, 0, 0);
        } else {
          this.fadeVal[led] = next;
          this.setLedRaw(led, next / 100, this.fadeColor[o], this.fadeColor[o + 1], this.fadeColor[o + 2]);
        }
      } else {
        this.ledRgb[o] = 0;
        this.ledRgb[o + 1] = 0;
        this.ledRgb[o + 2] = 0;
      }
    }
  }

  /** FUN_080125c8: emits left/right LEDs at (row, col ± radius) */
  private emitRippleRow(row: number, col: number, radius: number, rgb: RgbSettings): number {
    const { rows, cols, grid } = this.topology;
    if (row < 0 || row >= rows) return 0;
    const rand6 = this.nextRand() % 6;
    const gridRow = grid[row];
    let hit = 0;
    if (radius <= col) {
      hit++;
      const led = gridRow[col - radius];
      if (led !== undefined && led !== 255) this.triggerFadeLed(led, rgb, true, rand6);
    }
    if (col + radius < cols) {
      hit++;
      const led = gridRow[col + radius];
      if (led !== undefined && led !== 255) this.triggerFadeLed(led, rgb, true, rand6);
    }
    return hit;
  }

  private spawnMultiBandRipple(row: number, col: number): void {
    const bandCount = this.bandMasks.length;
    let allBusy = 0;
    for (let b = 0; b < bandCount; b++) {
      allBusy |= this.bandMasks[b];
    }
    for (let s = 0; s < 16; s++) {
      const bit = 1 << s;
      if ((allBusy & bit) === 0) {
        for (let b = 0; b < bandCount; b++) {
          this.bandSlots[b][s].row = row;
          this.bandSlots[b][s].col = col;
          this.bandSlots[b][s].radius = 0;
          this.bandMasks[b] |= bit;
        }
        return;
      }
    }
  }

  private stepMultiBandRipples(rgb: RgbSettings): void {
    const { rows } = this.topology;
    const bandCount = this.bandMasks.length;

    for (let s = 0; s < 16; s++) {
      const bit = 1 << s;
      if ((this.bandMasks[0] & bit) === 0) continue;
      const slot = this.bandSlots[0][s];
      const hit = this.emitRippleRow(slot.row, slot.col, slot.radius, rgb);
      for (let b = 1; b < bandCount; b++) {
        if (slot.row + b >= rows && slot.row - b < 0) {
          this.bandMasks[b] &= ~bit;
        }
      }
      if (hit === 0) {
        this.bandMasks[0] &= ~bit;
      } else {
        slot.radius++;
      }
    }

    for (let b = 1; b < bandCount; b++) {
      for (let s = 0; s < 16; s++) {
        const bit = 1 << s;
        if ((this.bandMasks[b] & bit) === 0) continue;
        if (this.bandSlots[b - 1][s].radius <= 2) continue;
        const slot = this.bandSlots[b][s];
        let hit = 0;
        if (slot.row + b < rows) {
          hit += this.emitRippleRow(slot.row + b, slot.col, slot.radius, rgb);
        }
        if (slot.row - b >= 0) {
          hit += this.emitRippleRow(slot.row - b, slot.col, slot.radius, rgb);
        }
        if (hit === 0) {
          this.bandMasks[b] &= ~bit;
        } else {
          slot.radius++;
        }
      }
    }
  }

  /** Re-initialize engine state when mode, direction, preset type, or topology changes */
  public resetForConfig(rgb: RgbSettings): void {
    this.mode = rgb.mode;
    this.direction = rgb.direction ?? 0;
    this.colorPreset = rgb.colorPreset;

    this.ledRgb.fill(0);
    this.fadeState.fill(0);
    this.fadeVal.fill(0);
    this.fadeColor.fill(0);
    this.rainCols.fill(0);
    this.bandMasks.fill(0);

    this.wavePhase = 0;
    this.eventAccumTicks = 0;
    this.pauseTicks = 0;
    this.stepIdx = 0;
    this.lastRandLed = -1;
    this.subStep = 0;
    this.activeFlag = 0;
    this.flipFlag = 0;

    const { ledCount, rows, cols, grid, sineRows } = this.topology;
    const isRainbow = rgb.colorPreset === 7;

    switch (rgb.mode) {
      case 1:
      case 2:
      case 3:
      case 4:
      case 11:
      case 12:
      case 15:
        this.renderContinuousMode(rgb);
        break;

      case 16: {
        // Sparkle: random initial phases and subtle organic speed variation per LED
        for (let led = 0; led < ledCount; led++) {
          this.sparklePhase[led] = (this.nextRand() % 7650) / 10;
          this.sparkleRate[led] = 0.55 + (this.nextRand() % 90) / 100;
        }
        this.renderContinuousMode(rgb);
        break;
      }

      case 10: {
        // Sine Wave: start first row wave immediately
        this.stepIdx = 0;
        this.bandMasks[0] = 1;
        this.bandSlots[0][0].row = sineRows[0] ?? 0;
        this.bandSlots[0][0].col = Math.floor(Math.max(0, cols - 1) * 0.4);
        this.bandSlots[0][0].radius = 0;
        break;
      }

      case 17: {
        if (this.rainCols.length > 0) this.rainCols[0] |= 1;
        break;
      }

      case 18: {
        this.stepIdx = Math.min(1, Math.max(0, rows - 1));
        this.subStep = 0;
        this.activeFlag = 1;
        break;
      }

      case 19: {
        // Reactive Reverse (all keys start lit; pressed keys dim and fade back in)
        const tmpRgb = new Uint8Array(3);
        if (isRainbow) {
          const colStep = cols > 1 ? Math.round((15 * 0x25) / (cols - 1)) : 0x25;
          for (let c = 0; c < cols; c++) {
            evalRainbowWheel((c + 1) * colStep, tmpRgb, 0);
            for (let r = 0; r < rows; r++) {
              const led = grid[r][c];
              if (led === undefined || led === 255) continue;
              const o = led * 3;
              this.fadeColor[o] = tmpRgb[0];
              this.fadeColor[o + 1] = tmpRgb[1];
              this.fadeColor[o + 2] = tmpRgb[2];
              this.fadeState[led] = 2;
              this.fadeVal[led] = 100;
              this.setLedRaw(led, 1, tmpRgb[0], tmpRgb[1], tmpRgb[2]);
            }
          }
        } else {
          const [br, bg, bb] = resolveBaseColor(rgb, this.palette);
          for (let led = 0; led < ledCount; led++) {
            const o = led * 3;
            this.fadeColor[o] = br;
            this.fadeColor[o + 1] = bg;
            this.fadeColor[o + 2] = bb;
            this.fadeState[led] = 2;
            this.fadeVal[led] = 100;
            this.setLedRaw(led, 1, br, bg, bb);
          }
        }
        break;
      }

      default:
        break;
    }
  }

  /** Render smooth continuous-phase modes (1, 2, 3, 4, 11, 12, 15, 16) in one pass */
  private renderContinuousMode(rgb: RgbSettings): void {
    const mode = rgb.mode;
    const dir = rgb.direction ?? 0;
    const isRainbow = rgb.colorPreset === 7;
    const [br, bg, bb] = resolveBaseColor(rgb, this.palette);
    const { ledCount, rows, cols, grid, radiantRings } = this.topology;

    switch (mode) {
      case 1: {
        // Static Color
        const colStep = cols > 1 ? Math.round((15 * 0x32) / (cols - 1)) : 0x32;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const led = grid[r][c];
            if (led === undefined || led === 255) continue;
            if (isRainbow) {
              evalRainbowWheel(c * colStep, this.ledRgb, led * 3);
            } else {
              this.setLedRaw(led, 1, br, bg, bb);
            }
          }
        }
        return;
      }

      case 2: {
        // Breathing (triangle wave 0..255..0, full cycle = 510 units)
        const v = evalTriangle01(this.wavePhase, 255);
        let cr = br, cg = bg, cb = bb;
        if (isRainbow) {
          const cycleIdx = Math.floor(this.wavePhase / 510) % 7;
          [cr, cg, cb] = this.palette[cycleIdx];
        }
        for (let led = 0; led < ledCount; led++) {
          this.setLedRaw(led, v, cr, cg, cb);
        }
        return;
      }

      case 3: {
        // Color Cycle (whole board smoothly cycles RGB wheel)
        const tmp = new Uint8Array(3);
        evalRainbowWheel(this.wavePhase, tmp, 0);
        for (let led = 0; led < ledCount; led++) {
          const o = led * 3;
          this.ledRgb[o] = tmp[0];
          this.ledRgb[o + 1] = tmp[1];
          this.ledRgb[o + 2] = tmp[2];
        }
        return;
      }

      case 4: {
        // Rainbow Wave (0=Right, 1=Left, 2=Down, 3=Up)
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const led = grid[r][c];
            if (led === undefined || led === 255) continue;
            let spatial: number;
            if (dir === 0) spatial = (cols - 1) - c;
            else if (dir === 1) spatial = c;
            else if (dir === 2) spatial = (rows - 1) - r;
            else spatial = r;

            if (isRainbow) {
              evalRainbowWheel(this.wavePhase + spatial * 24, this.ledRgb, led * 3);
            } else {
              const v = evalTriangle01(this.wavePhase + spatial * 8, 100);
              this.setLedRaw(led, v, br, bg, bb);
            }
          }
        }
        return;
      }

      case 11: {
        // Radiant Wave (concentric rings; 0=Outward, 1=Inward)
        const ringCount = radiantRings.length;
        for (let ring = 0; ring < ringCount; ring++) {
          const spatial = dir === 0 ? (ringCount - 1) - ring : ring;
          const leds = radiantRings[ring];
          for (let k = 0; k < leds.length; k++) {
            const led = leds[k];
            if (isRainbow) {
              evalRainbowWheel(this.wavePhase + spatial * 24, this.ledRgb, led * 3);
            } else {
              const v = evalTriangle01(this.wavePhase + spatial * 8, 100);
              this.setLedRaw(led, v, br, bg, bb);
            }
          }
        }
        return;
      }

      case 12: {
        // Alternating Wave (staggered even/odd rows; 0=Right, 1=Left)
        const mirrorBase = cols + 7;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const led = grid[r][c];
            if (led === undefined || led === 255) continue;
            const srcCol = (r & 1) === 0 ? c + 3 : c;
            const spatial = dir === 0 ? mirrorBase - srcCol : srcCol;
            if (isRainbow) {
              evalRainbowWheel(this.wavePhase + spatial * 24, this.ledRgb, led * 3);
            } else {
              const v = evalTriangle01(this.wavePhase + spatial * 8, 100);
              this.setLedRaw(led, v, br, bg, bb);
            }
          }
        }
        return;
      }

      case 15: {
        // Split Wave (left half rows 0..rows-1, right half mirrored rows-1..0; 0=Outward, 1=Inward)
        const halfCols = Math.ceil(cols / 2);
        const totalBands = rows * 2;
        for (let b = 0; b < totalBands; b++) {
          const spatial = dir === 0 ? (totalBands - 1) - b : b;
          for (let c = 0; c < halfCols; c++) {
            const led =
              b < rows
                ? grid[b][c]
                : c + halfCols < cols
                  ? grid[totalBands - 1 - b][c + halfCols]
                  : 255;
            if (led === undefined || led === 255) continue;
            if (isRainbow) {
              evalRainbowWheel(this.wavePhase + spatial * 24, this.ledRgb, led * 3);
            } else {
              const v = evalTriangle01(this.wavePhase + spatial * 8, 100);
              this.setLedRaw(led, v, br, bg, bb);
            }
          }
        }
        return;
      }

      case 16: {
        // Sparkle (independent per-LED smooth oscillation)
        for (let led = 0; led < ledCount; led++) {
          if (isRainbow) {
            evalRainbowWheel(this.sparklePhase[led], this.ledRgb, led * 3);
          } else {
            const v = evalTriangle01(this.sparklePhase[led], 100);
            this.setLedRaw(led, v, br, bg, bb);
          }
        }
        return;
      }

      default:
        return;
    }
  }

  /** Sync engine config (re-initializes only when mode, direction, or preset type changes) */
  public syncConfig(rgb: RgbSettings): void {
    const dir = rgb.direction ?? 0;
    if (rgb.mode !== this.mode || dir !== this.direction || rgb.colorPreset !== this.colorPreset) {
      this.resetForConfig(rgb);
    } else if (rgb.mode === 1) {
      this.renderContinuousMode(rgb);
    } else if (rgb.mode === 19 && rgb.colorPreset === 8) {
      const [br, bg, bb] = resolveBaseColor(rgb, this.palette);
      const ledCount = this.topology.ledCount;
      for (let led = 0; led < ledCount; led++) {
        const o = led * 3;
        this.fadeColor[o] = br;
        this.fadeColor[o + 1] = bg;
        this.fadeColor[o + 2] = bb;
        if (this.fadeState[led] === 2) {
          this.setLedRaw(led, this.fadeVal[led] / 100, br, bg, bb);
        }
      }
    }
  }

  /** Trigger a key press/release event for reactive modes (5, 8, 14, 19) using physical grid cell */
  public triggerKey(row: number, col: number, pressed: boolean, rgb: RgbSettings): void {
    const { rows, cols, grid } = this.topology;
    if (row < 0 || row >= rows || col < 0 || col >= cols) return;
    const led = grid[row][col];
    if (led === undefined || led === 255) return;

    if (rgb.mode === 5) {
      if (pressed) this.spawnMultiBandRipple(row, col);
    } else if (rgb.mode === 8) {
      if (pressed) {
        const [r, g, b] = this.pickColor(rgb, this.nextRand());
        const o = led * 3;
        this.fadeColor[o] = r;
        this.fadeColor[o + 1] = g;
        this.fadeColor[o + 2] = b;
        this.fadeState[led] = 1;
        this.fadeVal[led] = 100;
      } else {
        this.fadeState[led] = 2;
        this.fadeVal[led] = 100;
      }
    } else if (rgb.mode === 14) {
      if (!pressed) return;
      for (let s = 0; s < 16; s++) {
        const bit = 1 << s;
        if ((this.bandMasks[0] & bit) === 0) {
          this.bandSlots[0][s].row = row;
          this.bandSlots[0][s].col = col;
          this.bandSlots[0][s].radius = 0;
          this.bandMasks[0] |= bit;
          return;
        }
      }
    } else if (rgb.mode === 19) {
      if (pressed) {
        this.fadeState[led] = 1;
        this.fadeVal[led] = 0;
      } else {
        this.fadeState[led] = 2;
        this.fadeVal[led] = 0;
      }
    }
  }

  /** Trigger a momentary tap pulse (for visual clicks, Hall travel spikes, and auto-demo) */
  public triggerTap(row: number, col: number, rgb: RgbSettings): void {
    const { rows, cols, grid } = this.topology;
    if (row < 0 || row >= rows || col < 0 || col >= cols) return;
    const led = grid[row][col];
    if (led === undefined || led === 255) return;

    if (rgb.mode === 8) {
      const [r, g, b] = this.pickColor(rgb, this.nextRand());
      const o = led * 3;
      this.fadeColor[o] = r;
      this.fadeColor[o + 1] = g;
      this.fadeColor[o + 2] = b;
      this.fadeState[led] = 2;
      this.fadeVal[led] = 100;
    } else if (rgb.mode === 19) {
      this.fadeState[led] = 2;
      this.fadeVal[led] = 0;
    } else {
      this.triggerKey(row, col, true, rgb);
    }
  }

  /** Advance the engine smoothly by `dtSec` seconds (single frame-rate pass, zero 8 kHz loop) */
  public advance(dtSec: number, rgb: RgbSettings): void {
    this.syncConfig(rgb);
    if (!isAnimatedRgbMode(rgb.mode) || rgb.brightness <= 0 || this.topology.ledCount === 0) return;

    const dt = Math.min(0.1, Math.max(0, dtSec));
    const speedDelay = Math.max(1, Math.min(5, Math.round(rgb.speed) + 1));
    const isRainbow = rgb.colorPreset === 7;
    const dir = rgb.direction ?? 0;
    const {
      ledCount,
      rows,
      cols,
      grid,
      snakePath0,
      snakePath1,
      convergeLeds,
      convergeCounts,
      sineRows,
    } = this.topology;

    // 1. Continuous-phase modes (100% smooth floating-point evaluation, zero flicker)
    switch (rgb.mode) {
      case 2: // Breathing: 3 units per (96 * speedDelay) ticks @ 8kHz = 250 / speedDelay units/sec
        this.wavePhase += dt * (250 / speedDelay);
        this.renderContinuousMode(rgb);
        return;

      case 3: // Color Cycle: 3 wheel-units per (96 * speedDelay) ticks @ 8kHz = 250 / speedDelay
        this.wavePhase += dt * (250 / speedDelay);
        this.renderContinuousMode(rgb);
        return;

      case 4: // Rainbow Wave: 6 wheel-units or 4 triangle-units per (96 * speedDelay) ticks
        this.wavePhase += dt * ((isRainbow ? 500 : 333.3333) / speedDelay);
        this.renderContinuousMode(rgb);
        return;

      case 11: // Radiant Wave: 13*8 = 104 cells -> 6 or 4 units per (104 * speedDelay) ticks
        this.wavePhase += dt * ((isRainbow ? 461.5385 : 307.6923) / speedDelay);
        this.renderContinuousMode(rgb);
        return;

      case 12: // Alternating Wave: 6*24 = 144 cells -> 6 or 4 units per (144 * speedDelay) ticks
        this.wavePhase += dt * ((isRainbow ? 333.3333 : 222.2222) / speedDelay);
        this.renderContinuousMode(rgb);
        return;

      case 15: // Split Wave: 12*8 = 96 cells -> 6 or 4 units per (96 * speedDelay) ticks
        this.wavePhase += dt * ((isRainbow ? 500 : 333.3333) / speedDelay);
        this.renderContinuousMode(rgb);
        return;

      case 16: {
        // Sparkle: average 4 units per (83 * speedDelay) ticks @ 8kHz = 385.54 / speedDelay
        const baseStep = dt * (385.54 / speedDelay);
        for (let led = 0; led < ledCount; led++) {
          this.sparklePhase[led] += baseStep * this.sparkleRate[led];
        }
        this.renderContinuousMode(rgb);
        return;
      }

      default:
        break;
    }

    // 2. Event-driven & reactive fade modes (single event check + single LED fade pass)
    let dtTicks = dt * V509_TICK_HZ;

    switch (rgb.mode) {
      case 5: {
        // Reactive Ripple
        const interval = speedDelay * 200 + 200;
        this.eventAccumTicks += dtTicks;
        while (this.eventAccumTicks >= interval) {
          this.eventAccumTicks -= interval;
          this.stepMultiBandRipples(rgb);
        }
        this.advanceStandardFades(dt, 10 - speedDelay);
        return;
      }

      case 6: {
        // Starlight
        const interval = speedDelay * 250 + 250;
        this.eventAccumTicks += dtTicks;
        while (this.eventAccumTicks >= interval) {
          this.eventAccumTicks -= interval;
          const pick = this.nextRand() % ledCount;
          if (pick !== this.lastRandLed && this.fadeState[pick] === 0) {
            this.lastRandLed = pick;
            this.triggerFadeLed(pick, rgb, true);
          }
        }
        this.advanceStandardFades(dt, 6 - speedDelay);
        return;
      }

      case 7: {
        // Snake (0=Loop serpentine, 1=Bounce perimeter spiral)
        const interval = speedDelay * 200 + 200;
        const path0Len = snakePath0.length;
        const path1Len = snakePath1.length;
        this.eventAccumTicks += dtTicks;
        while (this.eventAccumTicks >= interval) {
          this.eventAccumTicks -= interval;
          if (dir === 0) {
            if (path0Len === 0) break;
            if (this.stepIdx >= path0Len) this.stepIdx = 0;
            this.triggerFadeLed(snakePath0[this.stepIdx], rgb, false);
            this.stepIdx = (this.stepIdx + 1) % path0Len;
          } else {
            if (path1Len === 0) break;
            if (this.pauseTicks > 0) {
              this.pauseTicks--;
            } else {
              if (this.stepIdx >= path1Len) this.stepIdx = path1Len - 1;
              this.triggerFadeLed(snakePath1[this.stepIdx], rgb, false);
              if (this.flipFlag === 0) {
                this.stepIdx++;
                if (this.stepIdx >= path1Len) {
                  this.flipFlag = 1;
                  this.pauseTicks = 15;
                  this.stepIdx = path1Len - 1;
                }
              } else if (this.stepIdx === 0) {
                this.flipFlag = 0;
                this.pauseTicks = 15;
              } else {
                this.stepIdx--;
              }
            }
          }
        }
        this.advanceStandardFades(dt, 6 - speedDelay);
        return;
      }

      case 8: {
        // Reactive Fade
        const delta = dt * FADE_VISITS_PER_SEC * (6 - speedDelay);
        for (let led = 0; led < ledCount; led++) {
          const st = this.fadeState[led];
          const o = led * 3;
          if (st === 1) {
            this.setLedRaw(led, this.fadeVal[led] / 100, this.fadeColor[o], this.fadeColor[o + 1], this.fadeColor[o + 2]);
          } else if (st === 2) {
            const next = this.fadeVal[led] - delta;
            if (next <= 0) {
              this.fadeState[led] = 0;
              this.fadeVal[led] = 0;
              this.setLedRaw(led, 0, 0, 0, 0);
            } else {
              this.fadeVal[led] = next;
              this.setLedRaw(led, next / 100, this.fadeColor[o], this.fadeColor[o + 1], this.fadeColor[o + 2]);
            }
          } else {
            this.ledRgb[o] = 0;
            this.ledRgb[o + 1] = 0;
            this.ledRgb[o + 2] = 0;
          }
        }
        return;
      }

      case 9: {
        // Converge (inward -> center pause -> outward explosion)
        const interval = speedDelay * 100 + 100;
        while (dtTicks > 0) {
          if (this.pauseTicks > 0) {
            const take = Math.min(this.pauseTicks, dtTicks);
            this.pauseTicks -= take;
            dtTicks -= take;
          } else {
            const need = interval - this.eventAccumTicks;
            if (dtTicks < need) {
              this.eventAccumTicks += dtTicks;
              dtTicks = 0;
            } else {
              dtTicks -= need;
              this.eventAccumTicks = 0;
              const count = convergeCounts[this.subStep] ?? 0;
              if (count === 0) {
                this.stepIdx = 0;
                this.subStep = 0;
                this.pauseTicks = 10000;
              } else if (count === 255) {
                this.pauseTicks = 5;
                this.stepIdx++;
                this.subStep++;
              } else {
                for (let k = 0; k < count; k++) {
                  const led = convergeLeds[this.stepIdx];
                  if (led !== undefined && led !== 255) {
                    this.triggerFadeLed(led, rgb, false);
                  }
                  this.stepIdx++;
                }
                this.subStep++;
              }
            }
          }
        }
        this.advanceStandardFades(dt, 14 - 2 * speedDelay);
        return;
      }

      case 10: {
        // Sine Wave
        const interval = speedDelay * 250 + 500;
        const spawnCol = Math.floor(Math.max(0, cols - 1) * 0.4);
        const sineLen = Math.max(1, sineRows.length);
        this.eventAccumTicks += dtTicks;
        while (this.eventAccumTicks >= interval) {
          this.eventAccumTicks -= interval;
          for (let s = 0; s < 30; s++) {
            const bit = 1 << s;
            if ((this.bandMasks[0] & bit) === 0) continue;
            const slot = this.bandSlots[0][s];
            const hit = this.emitRippleRow(slot.row, slot.col, slot.radius, rgb);
            if (hit === 0) {
              this.bandMasks[0] &= ~bit;
              slot.radius = 0;
            } else {
              slot.radius++;
            }
          }
          this.stepIdx = (this.stepIdx + 1) % sineLen;
          this.bandMasks[0] |= 1 << (this.stepIdx % 30);
          const slotIdx = this.stepIdx % 30;
          this.bandSlots[0][slotIdx].row = sineRows[this.stepIdx] ?? 0;
          this.bandSlots[0][slotIdx].col = spawnCol;
          this.bandSlots[0][slotIdx].radius = 0;
        }
        this.advanceStandardFades(dt, 14 - 2 * speedDelay);
        return;
      }

      case 14: {
        // Reactive Laser
        const interval = speedDelay * 200 + 200;
        this.eventAccumTicks += dtTicks;
        while (this.eventAccumTicks >= interval) {
          this.eventAccumTicks -= interval;
          for (let s = 0; s < 16; s++) {
            const bit = 1 << s;
            if ((this.bandMasks[0] & bit) === 0) continue;
            const slot = this.bandSlots[0][s];
            const hit = this.emitRippleRow(slot.row, slot.col, slot.radius, rgb);
            if (hit === 0) {
              this.bandMasks[0] &= ~bit;
            } else {
              slot.radius++;
            }
          }
        }
        this.advanceStandardFades(dt, 10 - speedDelay);
        return;
      }

      case 17: {
        // Matrix Rain
        const interval = speedDelay * 250 + 250;
        const endBit = 1 << rows;
        const bitMask = (endBit << 1) - 1;
        this.eventAccumTicks += dtTicks;
        while (this.eventAccumTicks >= interval) {
          this.eventAccumTicks -= interval;
          const randCol = this.nextRand() % cols;
          if (this.rainCols[randCol] === 0) {
            this.rainCols[randCol] |= 1;
          }
          for (let c = 0; c < cols; c++) {
            const mask = this.rainCols[c];
            if (mask === 0) continue;
            for (let r = 0; r < rows; r++) {
              if (((mask >> r) & 1) !== 0) {
                const led = grid[r][c];
                if (led !== undefined && led !== 255) this.triggerFadeLed(led, rgb, true);
              }
            }
            this.rainCols[c] = (mask & endBit) !== 0 ? 0 : (mask << 1) & bitMask;
          }
        }
        this.advanceStandardFades(dt, 14 - 2 * speedDelay);
        return;
      }

      case 18: {
        // Meteor
        const interval = speedDelay * 150 + 150;
        this.eventAccumTicks += dtTicks;
        while (this.eventAccumTicks >= interval) {
          this.eventAccumTicks -= interval;
          if (this.activeFlag === 0) {
            this.stepIdx = this.nextRand() % rows;
            this.subStep = 0;
            this.activeFlag = 1;
          }
          const led = grid[this.stepIdx]?.[this.subStep];
          if (led !== undefined && led !== 255) this.triggerFadeLed(led, rgb, true);
          if (this.subStep < cols - 1) {
            this.subStep++;
          } else {
            this.activeFlag = 0;
          }
        }
        this.advanceStandardFades(dt, 14 - 2 * speedDelay);
        return;
      }

      case 19: {
        // Reactive Reverse
        const delta = dt * FADE_VISITS_PER_SEC * (6 - speedDelay);
        for (let led = 0; led < ledCount; led++) {
          const st = this.fadeState[led];
          const o = led * 3;
          if (st === 1) {
            this.setLedRaw(led, this.fadeVal[led] / 100, this.fadeColor[o], this.fadeColor[o + 1], this.fadeColor[o + 2]);
          } else if (st === 2) {
            if (this.fadeVal[led] < 100) {
              this.fadeVal[led] = Math.min(100, this.fadeVal[led] + delta);
            }
            this.setLedRaw(led, this.fadeVal[led] / 100, this.fadeColor[o], this.fadeColor[o + 1], this.fadeColor[o + 2]);
          }
        }
        return;
      }

      case 23: {
        // Interleaved Sweep (horizontal alternating rows sweeping back & forth)
        const interval = speedDelay * 25 + 25;
        while (dtTicks > 0) {
          if (this.pauseTicks > 0) {
            const take = Math.min(this.pauseTicks, dtTicks);
            this.pauseTicks -= take;
            dtTicks -= take;
          } else {
            const need = interval - this.eventAccumTicks;
            if (dtTicks < need) {
              this.eventAccumTicks += dtTicks;
              dtTicks = 0;
            } else {
              dtTicks -= need;
              this.eventAccumTicks = 0;
              const row = this.stepIdx;
              const isEven = (row & 1) === 0;
              const col =
                this.flipFlag === 0
                  ? isEven
                    ? (cols - 1) - this.subStep
                    : this.subStep
                  : isEven
                    ? this.subStep
                    : (cols - 1) - this.subStep;
              const led = grid[row]?.[col];
              if (led !== undefined && led !== 255) {
                this.triggerFadeLed(led, rgb, true);
              }
              this.stepIdx++;
              if (this.stepIdx > rows - 1) {
                this.stepIdx = 0;
                this.subStep++;
                if (this.subStep > cols - 1) {
                  this.subStep = 0;
                  this.flipFlag ^= 1;
                  this.pauseTicks = 2500;
                }
              }
            }
          }
        }
        this.advanceStandardFades(dt, 12 - 2 * speedDelay);
        return;
      }

      case 24: {
        // Auto Ripple (0=Bottom-Left, 1=Top-Right)
        let anyBusy = 0;
        for (let b = 0; b < this.bandMasks.length; b++) {
          anyBusy |= this.bandMasks[b];
        }
        if (anyBusy === 0) {
          const spawnRow = dir === 0 ? rows - 1 : Math.min(1, rows - 1);
          const spawnCol = dir === 0 ? 0 : Math.max(0, cols - 3);
          this.spawnMultiBandRipple(spawnRow, spawnCol);
        }
        const interval = speedDelay * 100 + 100;
        this.eventAccumTicks += dtTicks;
        while (this.eventAccumTicks >= interval) {
          this.eventAccumTicks -= interval;
          this.stepMultiBandRipples(rgb);
        }
        this.advanceStandardFades(dt, 12 - 2 * speedDelay);
        return;
      }

      default:
        return;
    }
  }

  /** Copy current LED framebuffer into `out` (ordered by `metas` board keys) with brightness scaling */
  public writeFrame(
    out: Uint8Array,
    metas: readonly KeyRgbMeta[],
    rgb: RgbSettings,
    perKeyRgb: Record<number, RgbColor>
  ): void {
    const brScale = getBrightnessScale(rgb.brightness);
    if (brScale <= 0 || rgb.mode === 0) {
      out.fill(0);
      return;
    }

    if (rgb.mode === 13) {
      for (let i = 0; i < metas.length; i++) {
        const pk = perKeyRgb[metas[i].keyIdx];
        const o = i * 3;
        if (pk) {
          out[o] = Math.round(pk.r * brScale);
          out[o + 1] = Math.round(pk.g * brScale);
          out[o + 2] = Math.round(pk.b * brScale);
        } else {
          out[o] = 0;
          out[o + 1] = 0;
          out[o + 2] = 0;
        }
      }
      return;
    }

    const ledCount = this.topology.ledCount;
    for (let i = 0; i < metas.length; i++) {
      const led = metas[i].ledIdx;
      const o = i * 3;
      if (led >= 0 && led < ledCount) {
        const lo = led * 3;
        out[o] = Math.min(255, Math.round(this.ledRgb[lo] * brScale));
        out[o + 1] = Math.min(255, Math.round(this.ledRgb[lo + 1] * brScale));
        out[o + 2] = Math.min(255, Math.round(this.ledRgb[lo + 2] * brScale));
      } else {
        out[o] = 0;
        out[o + 1] = 0;
        out[o + 2] = 0;
      }
    }
  }
}
