import { UK_ISO_KEYS } from '../data/ukIsoLayout';
import {
  hasNativeBackend,
  loadProfileIndicatorNative,
  saveProfileIndicatorNative,
} from './desktopHid';
import {
  getProfileRgbColor,
  getSlotBindingsForDevice,
  type LocalProfileLibrary,
} from './profileLibrary';
import type { KeymapLayerId, RgbColor, RgbSettings } from './types';

export const PROFILE_INDICATOR_STORAGE_KEY = 'gauss-profile-indicator-v1';

export type ProfileIndicatorTargetMode = 'profileKeys' | 'singleKey';
export type ProfileIndicatorColorSource = 'savedProfiles' | 'perProfile' | 'static';

export type ProfileIndicatorBackgroundOrigin =
  | { kind: 'perKeyCustom' }
  | { kind: 'staticColor'; rgb: RgbSettings }
  | { kind: 'off'; ledPowerOff: boolean; rgb: RgbSettings };

export interface ProfileIndicatorConfig {
  version: 1;
  enabled: boolean;
  targetMode: ProfileIndicatorTargetMode;
  /** Physical keyIdx used when targetMode === 'singleKey' (default 54 = F9) */
  singleKeyIdx: number;
  colorSource: ProfileIndicatorColorSource;
  /** Used when colorSource === 'static' */
  staticColor: RgbColor;
  /** Used when colorSource === 'perProfile', and as fallback for unlinked slots in 'savedProfiles' */
  perProfileColors: [RgbColor, RgbColor, RgbColor, RgbColor];
  /**
   * Preserved Per-Key Custom layout backed up before seeding a Static Color / Off
   * background into CMD 0x0C, so switching back to Per-Key Custom or disabling the
   * indicator restores the user's painted layout intact.
   */
  savedPerKeyCustom?: Record<number, RgbColor>;
  /** Tracks what lighting mode was active when the indicator took over mode 13 */
  backgroundOrigin?: ProfileIndicatorBackgroundOrigin;
}

/** Compact payload synced to Gauss Helper so background profile switches update CMD 0x0C autonomously */
export interface HelperProfileIndicatorSync {
  enabled: boolean;
  targetMode: ProfileIndicatorTargetMode;
  singleKeyIdx: number;
  profileKeys: [number, number, number, number];
  slotColors: [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
  /** 90-entry [r,g,b] base per-key table (without the indicator overlay) */
  baseColors: [number, number, number][];
}

export const MAX_PER_KEY_INDEX = 128;

export interface IndicatorLayoutKey {
  keyIdx: number;
  defaultCode?: number;
  col?: number;
  x?: number;
  w?: number;
}

/** Default Akko Fn-layer Profile 1..4 key indices: F9, F10, F11, F12 */
export const DEFAULT_PROFILE_SWITCH_KEYS: readonly [number, number, number, number] = [54, 60, 66, 72];

const DEFAULT_F9_TO_F12_KEYCODES: readonly [number, number, number, number] = [
  0x00420000, // F9
  0x00430000, // F10
  0x00440000, // F11
  0x00450000, // F12
];

const PROFILE_KEYCODES: readonly [number, number, number, number] = [
  0x00040008, // Profile 1
  0x01040008, // Profile 2
  0x02040008, // Profile 3
  0x03040008, // Profile 4
];

export const DEFAULT_PER_PROFILE_COLORS: readonly [RgbColor, RgbColor, RgbColor, RgbColor] = [
  { r: 245, g: 158, b: 11 }, // P1: Amber
  { r: 239, g: 68, b: 68 },  // P2: Red
  { r: 56, g: 189, b: 248 }, // P3: Sky
  { r: 16, g: 185, b: 129 }, // P4: Emerald
];

const V509_PRESET_PALETTE: readonly RgbColor[] = [
  { r: 255, g: 0, b: 0 },     // 0: Red
  { r: 0, g: 255, b: 0 },     // 1: Green
  { r: 0, g: 0, b: 255 },     // 2: Blue
  { r: 255, g: 180, b: 0 },   // 3: Yellow
  { r: 168, g: 85, b: 247 },  // 4: Purple
  { r: 0, g: 255, b: 255 },   // 5: Cyan
  { r: 255, g: 255, b: 255 }, // 6: White
];

function clampByte(n: unknown, fallback = 0): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(255, Math.round(num)));
}

function normalizeRgbColor(raw: Partial<RgbColor> | null | undefined, fallback: RgbColor): RgbColor {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  return {
    r: clampByte(raw.r, fallback.r),
    g: clampByte(raw.g, fallback.g),
    b: clampByte(raw.b, fallback.b),
  };
}

function normalizePerKeyMap(raw: unknown): Record<number, RgbColor> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<number, RgbColor> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const idx = Number(k);
    if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_PER_KEY_INDEX) continue;
    if (!v || typeof v !== 'object') continue;
    const c = v as Partial<RgbColor>;
    out[idx] = {
      r: clampByte(c.r, 0),
      g: clampByte(c.g, 0),
      b: clampByte(c.b, 0),
    };
    count += 1;
  }
  return count > 0 ? out : undefined;
}

export function makeDefaultProfileIndicatorConfig(): ProfileIndicatorConfig {
  return {
    version: 1,
    enabled: false,
    targetMode: 'profileKeys',
    singleKeyIdx: DEFAULT_PROFILE_SWITCH_KEYS[0],
    colorSource: 'savedProfiles',
    staticColor: { r: 239, g: 68, b: 68 },
    perProfileColors: [
      { ...DEFAULT_PER_PROFILE_COLORS[0] },
      { ...DEFAULT_PER_PROFILE_COLORS[1] },
      { ...DEFAULT_PER_PROFILE_COLORS[2] },
      { ...DEFAULT_PER_PROFILE_COLORS[3] },
    ],
  };
}

export function normalizeProfileIndicatorConfig(
  raw: Partial<ProfileIndicatorConfig> | null | undefined
): ProfileIndicatorConfig {
  const def = makeDefaultProfileIndicatorConfig();
  if (!raw || typeof raw !== 'object') return def;

  const rawColors = Array.isArray(raw.perProfileColors) ? raw.perProfileColors : [];
  const perProfileColors: [RgbColor, RgbColor, RgbColor, RgbColor] = [0, 1, 2, 3].map((i) =>
    normalizeRgbColor(rawColors[i], DEFAULT_PER_PROFILE_COLORS[i])
  ) as [RgbColor, RgbColor, RgbColor, RgbColor];

  const singleKeyIdx =
    typeof raw.singleKeyIdx === 'number' &&
    Number.isInteger(raw.singleKeyIdx) &&
    raw.singleKeyIdx >= 0 &&
    raw.singleKeyIdx < MAX_PER_KEY_INDEX
      ? raw.singleKeyIdx
      : def.singleKeyIdx;

  let backgroundOrigin: ProfileIndicatorBackgroundOrigin | undefined;
  if (raw.backgroundOrigin && typeof raw.backgroundOrigin === 'object') {
    const orig = raw.backgroundOrigin;
    if (orig.kind === 'perKeyCustom') {
      backgroundOrigin = { kind: 'perKeyCustom' };
    } else if (orig.kind === 'staticColor' && orig.rgb) {
      backgroundOrigin = { kind: 'staticColor', rgb: { ...orig.rgb } };
    } else if (orig.kind === 'off' && orig.rgb) {
      backgroundOrigin = {
        kind: 'off',
        ledPowerOff: Boolean(orig.ledPowerOff),
        rgb: { ...orig.rgb },
      };
    }
  }

  const targetMode: ProfileIndicatorTargetMode =
    raw.targetMode === 'singleKey' ? 'singleKey' : 'profileKeys';
  const rawColorSource: ProfileIndicatorColorSource =
    raw.colorSource === 'perProfile' || raw.colorSource === 'static'
      ? raw.colorSource
      : 'savedProfiles';

  return {
    version: 1,
    enabled: Boolean(raw.enabled),
    targetMode,
    singleKeyIdx,
    colorSource: targetMode === 'singleKey' && rawColorSource === 'static' ? 'savedProfiles' : rawColorSource,
    staticColor: normalizeRgbColor(raw.staticColor, def.staticColor),
    perProfileColors,
    savedPerKeyCustom: normalizePerKeyMap(raw.savedPerKeyCustom),
    backgroundOrigin,
  };
}

export function loadProfileIndicatorConfigFromCache(): ProfileIndicatorConfig {
  try {
    const raw = localStorage.getItem(PROFILE_INDICATOR_STORAGE_KEY);
    if (raw) {
      return normalizeProfileIndicatorConfig(JSON.parse(raw) as Partial<ProfileIndicatorConfig>);
    }
  } catch {
    // ignore malformed localStorage
  }
  return makeDefaultProfileIndicatorConfig();
}

export function saveProfileIndicatorConfigToCache(cfg: ProfileIndicatorConfig): void {
  try {
    localStorage.setItem(PROFILE_INDICATOR_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export async function loadProfileIndicatorConfig(): Promise<ProfileIndicatorConfig> {
  const cached = loadProfileIndicatorConfigFromCache();
  if (!hasNativeBackend()) return cached;

  const nativeRaw = await loadProfileIndicatorNative();
  if (nativeRaw) {
    try {
      const parsed = normalizeProfileIndicatorConfig(
        JSON.parse(nativeRaw) as Partial<ProfileIndicatorConfig>
      );
      saveProfileIndicatorConfigToCache(parsed);
      return parsed;
    } catch {
      // fall through to cached copy
    }
  } else if (cached.enabled || cached.savedPerKeyCustom) {
    void saveProfileIndicatorNative(JSON.stringify(cached, null, 2));
  }
  return cached;
}

export async function persistProfileIndicatorConfig(cfg: ProfileIndicatorConfig): Promise<void> {
  saveProfileIndicatorConfigToCache(cfg);
  if (hasNativeBackend()) {
    await saveProfileIndicatorNative(JSON.stringify(cfg, null, 2));
  }
}

/**
 * Auto-detects the physical key indices bound to Profile 1..4 across Fn1, Fn2, and Base layers,
 * falling back to F9..F12 on the active board layout (or MOD007's F9..F12 indices).
 */
export function detectProfileSwitchKeys(
  keymaps?: Record<KeymapLayerId, Record<number, number>> | null,
  layoutKeys: readonly IndicatorLayoutKey[] = UK_ISO_KEYS
): [number, number, number, number] {
  const layoutIndices = new Set(layoutKeys.map((k) => k.keyIdx));
  const fallbackKeys = layoutKeys.slice(0, 4).map((k) => k.keyIdx);
  const result: [number, number, number, number] = [
    layoutIndices.has(DEFAULT_PROFILE_SWITCH_KEYS[0])
      ? DEFAULT_PROFILE_SWITCH_KEYS[0]
      : (fallbackKeys[0] ?? DEFAULT_PROFILE_SWITCH_KEYS[0]),
    layoutIndices.has(DEFAULT_PROFILE_SWITCH_KEYS[1])
      ? DEFAULT_PROFILE_SWITCH_KEYS[1]
      : (fallbackKeys[1] ?? fallbackKeys[0] ?? DEFAULT_PROFILE_SWITCH_KEYS[1]),
    layoutIndices.has(DEFAULT_PROFILE_SWITCH_KEYS[2])
      ? DEFAULT_PROFILE_SWITCH_KEYS[2]
      : (fallbackKeys[2] ?? fallbackKeys[0] ?? DEFAULT_PROFILE_SWITCH_KEYS[2]),
    layoutIndices.has(DEFAULT_PROFILE_SWITCH_KEYS[3])
      ? DEFAULT_PROFILE_SWITCH_KEYS[3]
      : (fallbackKeys[3] ?? fallbackKeys[0] ?? DEFAULT_PROFILE_SWITCH_KEYS[3]),
  ];
  for (let slot = 0; slot < 4; slot++) {
    const fKey = layoutKeys.find((k) => k.defaultCode === DEFAULT_F9_TO_F12_KEYCODES[slot]);
    if (fKey) result[slot] = fKey.keyIdx;
  }
  if (!keymaps) return result;

  const layers: KeymapLayerId[] = ['fn1', 'fn2', 'base'];
  for (let slot = 0; slot < 4; slot++) {
    const targetCode = PROFILE_KEYCODES[slot];
    let found: number | null = null;
    for (const layer of layers) {
      const map = keymaps[layer];
      if (!map) continue;
      for (const [kStr, code] of Object.entries(map)) {
        if (code === targetCode) {
          const idx = Number(kStr);
          if (Number.isInteger(idx) && idx >= 0 && idx < MAX_PER_KEY_INDEX) {
            found = idx;
            break;
          }
        }
      }
      if (found !== null) break;
    }
    if (found !== null) {
      result[slot] = found;
    }
  }
  return result;
}

/** Resolves a Static Color (mode=1) RgbSettings into a concrete RGB triplet */
export function resolveStaticRgbColor(
  rgb: RgbSettings,
  rgbCommonColor?: Record<number, number>
): RgbColor {
  if (rgb.colorPreset === 8) {
    return { r: clampByte(rgb.r), g: clampByte(rgb.g), b: clampByte(rgb.b) };
  }
  if (rgbCommonColor && rgbCommonColor[rgb.colorPreset] !== undefined) {
    const packed = rgbCommonColor[rgb.colorPreset];
    return {
      r: (packed >>> 16) & 0xff,
      g: (packed >>> 8) & 0xff,
      b: packed & 0xff,
    };
  }
  if (rgb.colorPreset >= 0 && rgb.colorPreset < V509_PRESET_PALETTE.length) {
    return { ...V509_PRESET_PALETTE[rgb.colorPreset] };
  }
  return { r: 245, g: 158, b: 11 };
}

export function buildUniformPerKeyMap(
  color: RgbColor,
  layoutKeys: readonly IndicatorLayoutKey[] = UK_ISO_KEYS
): Record<number, RgbColor> {
  const out: Record<number, RgbColor> = {};
  for (const k of layoutKeys) {
    out[k.keyIdx] = { r: color.r, g: color.g, b: color.b };
  }
  return out;
}

/** Smooth continuous equivalent of V509 FUN_0800702a RGB wheel (period 765: R -> G -> B -> R) */
function evalRainbowWheelColor(pos: number): RgbColor {
  const p = ((pos % 765) + 765) % 765;
  if (p < 255) {
    return { r: Math.round(255 - p), g: Math.round(p), b: 0 };
  }
  if (p < 510) {
    const q = p - 255;
    return { r: 0, g: Math.round(255 - q), b: Math.round(q) };
  }
  const q = p - 510;
  return { r: Math.round(q), g: 0, b: Math.round(255 - q) };
}

/**
 * Builds the Static Color (mode=1) per-key backdrop map, including the horizontal
 * Rainbow gradient (`colorPreset === 7`) matching V509 firmware's static rainbow.
 */
export function buildStaticPerKeyMap(
  rgb: RgbSettings,
  layoutKeys: readonly IndicatorLayoutKey[] = UK_ISO_KEYS,
  rgbCommonColor?: Record<number, number>
): Record<number, RgbColor> {
  if (rgb.colorPreset !== 7) {
    return buildUniformPerKeyMap(resolveStaticRgbColor(rgb, rgbCommonColor), layoutKeys);
  }

  const out: Record<number, RgbColor> = {};
  if (layoutKeys.length === 0) return out;

  // Exact V509 MOD007 formula: col * 0x32 (cols 0..14 -> wheel 0..700)
  if (layoutKeys === UK_ISO_KEYS) {
    for (const k of layoutKeys) {
      out[k.keyIdx] = evalRainbowWheelColor((k.col ?? 0) * 0x32);
    }
    return out;
  }

  const wheelSpan = 14 * 0x32; // 700 across board width, matching V509
  const hasPhysicalX = layoutKeys.every((k) => typeof k.x === 'number');
  if (hasPhysicalX) {
    let minCx = Infinity;
    let maxCx = -Infinity;
    for (const k of layoutKeys) {
      const cx = (k.x as number) + (k.w ?? 1) * 0.5;
      if (cx < minCx) minCx = cx;
      if (cx > maxCx) maxCx = cx;
    }
    const span = maxCx - minCx;
    for (const k of layoutKeys) {
      const cx = (k.x as number) + (k.w ?? 1) * 0.5;
      const t = span > 1e-4 ? (cx - minCx) / span : 0;
      out[k.keyIdx] = evalRainbowWheelColor(t * wheelSpan);
    }
    return out;
  }

  const hasCol = layoutKeys.every((k) => typeof k.col === 'number');
  if (hasCol) {
    let minCol = Infinity;
    let maxCol = -Infinity;
    for (const k of layoutKeys) {
      const c = k.col as number;
      if (c < minCol) minCol = c;
      if (c > maxCol) maxCol = c;
    }
    const span = maxCol - minCol;
    for (const k of layoutKeys) {
      const t = span > 0 ? ((k.col as number) - minCol) / span : 0;
      out[k.keyIdx] = evalRainbowWheelColor(t * wheelSpan);
    }
    return out;
  }

  const denom = Math.max(1, layoutKeys.length - 1);
  for (let i = 0; i < layoutKeys.length; i++) {
    out[layoutKeys[i].keyIdx] = evalRainbowWheelColor((i / denom) * wheelSpan);
  }
  return out;
}

/** Resolves the indicator LED color for a given onboard slot (0..3) */
export function resolveSlotIndicatorColor(
  slot: number,
  config: ProfileIndicatorConfig,
  library: LocalProfileLibrary,
  deviceId?: number
): { color: RgbColor; fromSavedProfile: boolean; profileName?: string } {
  const p = slot & 3;
  if (config.colorSource === 'static') {
    return { color: { ...config.staticColor }, fromSavedProfile: false };
  }
  if (config.colorSource === 'savedProfiles') {
    const boundId = getSlotBindingsForDevice(library, deviceId)[p];
    if (boundId) {
      const prof = library.profiles.find((pr) => pr.id === boundId);
      if (prof) {
        return {
          color: getProfileRgbColor(prof),
          fromSavedProfile: true,
          profileName: prof.name,
        };
      }
    }
  }
  return {
    color: { ...config.perProfileColors[p] },
    fromSavedProfile: false,
  };
}

/**
 * Returns the clean underlying per-key background map (without the indicator overlay)
 * based on `config.backgroundOrigin` and the keyboard's current per-key map.
 */
export function resolveBasePerKeyMap(
  config: ProfileIndicatorConfig,
  fallbackPerKeyRgb: Record<number, RgbColor>,
  layoutKeys: readonly IndicatorLayoutKey[] = UK_ISO_KEYS,
  rgbCommonColor?: Record<number, number>
): Record<number, RgbColor> {
  if (config.backgroundOrigin?.kind === 'staticColor') {
    return buildStaticPerKeyMap(config.backgroundOrigin.rgb, layoutKeys, rgbCommonColor);
  }
  if (config.backgroundOrigin?.kind === 'off') {
    return buildUniformPerKeyMap({ r: 0, g: 0, b: 0 }, layoutKeys);
  }
  if (config.savedPerKeyCustom && Object.keys(config.savedPerKeyCustom).length > 0) {
    const out: Record<number, RgbColor> = {};
    for (const k of layoutKeys) {
      const c = config.savedPerKeyCustom[k.keyIdx] ?? fallbackPerKeyRgb[k.keyIdx] ?? { r: 0, g: 0, b: 0 };
      out[k.keyIdx] = { r: c.r, g: c.g, b: c.b };
    }
    return out;
  }
  const out: Record<number, RgbColor> = {};
  for (const k of layoutKeys) {
    const c = fallbackPerKeyRgb[k.keyIdx] ?? { r: 0, g: 0, b: 0 };
    out[k.keyIdx] = { r: c.r, g: c.g, b: c.b };
  }
  return out;
}

/** Composes the final per-key RGB map with the active profile indicator LED overlaid on top */
export function composePerKeyWithIndicator(
  basePerKeyRgb: Record<number, RgbColor>,
  config: ProfileIndicatorConfig,
  activeProfile: number,
  keymaps: Record<KeymapLayerId, Record<number, number>> | null | undefined,
  library: LocalProfileLibrary,
  layoutKeys: readonly IndicatorLayoutKey[] = UK_ISO_KEYS,
  deviceId?: number
): {
  colors: Record<number, RgbColor>;
  activeKeyIdx: number;
  activeColor: RgbColor;
  profileKeys: [number, number, number, number];
} {
  const p = activeProfile & 3;
  const profileKeys = detectProfileSwitchKeys(keymaps, layoutKeys);
  const activeKeyIdx = config.targetMode === 'singleKey' ? config.singleKeyIdx : profileKeys[p];
  const { color: activeColor } = resolveSlotIndicatorColor(p, config, library, deviceId);

  const colors: Record<number, RgbColor> = {};
  for (const k of layoutKeys) {
    const c = basePerKeyRgb[k.keyIdx] ?? { r: 0, g: 0, b: 0 };
    colors[k.keyIdx] = { r: c.r, g: c.g, b: c.b };
  }
  if (config.enabled) {
    colors[activeKeyIdx] = { ...activeColor };
  }
  return { colors, activeKeyIdx, activeColor, profileKeys };
}

/** Builds the compact sync payload sent to Gauss Helper for autonomous background updates */
export function buildHelperIndicatorSyncPayload(
  config: ProfileIndicatorConfig,
  basePerKeyRgb: Record<number, RgbColor>,
  keymaps: Record<KeymapLayerId, Record<number, number>> | null | undefined,
  library: LocalProfileLibrary,
  layoutKeys: readonly IndicatorLayoutKey[] = UK_ISO_KEYS,
  deviceId?: number
): HelperProfileIndicatorSync {
  const profileKeys = detectProfileSwitchKeys(keymaps, layoutKeys);
  const slotColors = [0, 1, 2, 3].map((slot) => {
    const { color } = resolveSlotIndicatorColor(slot, config, library, deviceId);
    return [color.r & 0xff, color.g & 0xff, color.b & 0xff] as [number, number, number];
  }) as HelperProfileIndicatorSync['slotColors'];

  const baseColors: [number, number, number][] = Array.from({ length: 128 }, (_, idx) => {
    const c = basePerKeyRgb[idx];
    return c ? [c.r & 0xff, c.g & 0xff, c.b & 0xff] : [0, 0, 0];
  });

  return {
    enabled: config.enabled,
    targetMode: config.targetMode,
    singleKeyIdx: config.singleKeyIdx,
    profileKeys,
    slotColors,
    baseColors,
  };
}
