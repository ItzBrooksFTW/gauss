import { POLLING_RATES, RGB_EFFECTS, UK_ISO_KEYS } from '../data/ukIsoLayout';
import {
  hasNativeBackend,
  loadProfileLibraryNative,
  saveProfileLibraryNative,
  type GamepadProfileSlot,
} from './desktopHid';
import type { KeyHallConfig, KeyboardSnapshot } from './types';

export const PROFILE_LIBRARY_STORAGE_KEY = 'gauss-profile-library-v1';

export type ProfileAccentColor = 'amber' | 'sky' | 'emerald' | 'rose' | 'violet' | 'teal';

export const PROFILE_ACCENT_COLORS: readonly ProfileAccentColor[] = [
  'amber',
  'sky',
  'emerald',
  'rose',
  'violet',
  'teal',
] as const;

export const PRESET_PROFILE_TAGS: readonly string[] = [
  'FPS',
  'Tac-Shooter',
  'Racing',
  'MOBA',
  'Typing',
  'Work',
] as const;

export const PROFILE_ACCENT_RGB: Record<ProfileAccentColor, { r: number; g: number; b: number }> = {
  amber: { r: 245, g: 158, b: 11 },
  sky: { r: 56, g: 189, b: 248 },
  emerald: { r: 16, g: 185, b: 129 },
  rose: { r: 244, g: 63, b: 94 },
  violet: { r: 168, g: 85, b: 247 },
  teal: { r: 20, g: 184, b: 166 },
};

export function normalizeHexColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  const match = /^#?([0-9a-fA-F]{6})$/.exec(trimmed);
  if (!match) return undefined;
  return `#${match[1].toLowerCase()}`;
}

export function hexToRgbColor(hex: string): { r: number; g: number; b: number } | null {
  const norm = normalizeHexColor(hex);
  if (!norm) return null;
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

export function rgbColorToHex(c: { r: number; g: number; b: number }): string {
  return (
    '#' +
    [c.r, c.g, c.b]
      .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0'))
      .join('')
  );
}

export function getProfileRgbColor(profile: Pick<LocalProfile, 'color' | 'customColor'>): {
  r: number;
  g: number;
  b: number;
} {
  if (profile.customColor) {
    const parsed = hexToRgbColor(profile.customColor);
    if (parsed) return parsed;
  }
  return PROFILE_ACCENT_RGB[profile.color] ?? PROFILE_ACCENT_RGB.amber;
}

export function getProfileHexColor(profile: Pick<LocalProfile, 'color' | 'customColor'>): string {
  return rgbColorToHex(getProfileRgbColor(profile));
}

export interface LocalProfile {
  id: string;
  name: string;
  notes: string;
  tags: string[];
  color: ProfileAccentColor;
  /** Optional custom hex color (#rrggbb); overrides the preset `color` swatch when set */
  customColor?: string;
  createdAt: number;
  updatedAt: number;
  schemaVersion: 1;
  snapshot: KeyboardSnapshot;
  gamepadProfile?: GamepadProfileSlot;
}

export interface LocalProfileLibrary {
  version: 1;
  profiles: LocalProfile[];
  /** Informational host-side record of which local profile ID was last flashed to P1..P4 */
  slotBindings: [string | null, string | null, string | null, string | null];
}

export interface ProfileSummary {
  actuationLabel: string;
  rtCount: number;
  totalKeys: number;
  socdCount: number;
  dksCount: number;
  modTapCount: number;
  toggleCount: number;
  pollingShort: string;
  rgbLabel: string;
  rgbHex: string;
  ledOff: boolean;
  hasGamepad: boolean;
  gamepadEnabled: boolean;
  gamepadPreset: string | null;
}

export function makeProfileId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `prof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function makeEmptyProfileLibrary(): LocalProfileLibrary {
  return {
    version: 1,
    profiles: [],
    slotBindings: [null, null, null, null],
  };
}

export function sanitizeProfileName(raw: string, fallback = 'Untitled Profile'): string {
  const clean = raw.trim().slice(0, 40);
  return clean || fallback;
}

export function sanitizeProfileTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = raw.trim().slice(0, 18);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

export function normalizeAccentColor(raw: unknown): ProfileAccentColor {
  if (
    raw === 'amber' ||
    raw === 'sky' ||
    raw === 'emerald' ||
    raw === 'rose' ||
    raw === 'violet' ||
    raw === 'teal'
  ) {
    return raw;
  }
  return 'amber';
}

export function normalizeKeyHallConfig(raw: KeyHallConfig): KeyHallConfig {
  const legacyDks = (raw as unknown as { dksPoint2Units?: number }).dksPoint2Units;
  return {
    keyIdx: raw.keyIdx,
    actuationUnits: Math.max(20, Math.min(660, Number(raw.actuationUnits) || 400)),
    releaseUnits: Math.max(20, Math.min(660, Number(raw.releaseUnits) || 400)),
    rtPressUnits: Math.max(1, Math.min(500, Number(raw.rtPressUnits) || 40)),
    rtReleaseUnits: Math.max(1, Math.min(500, Number(raw.rtReleaseUnits) || 40)),
    rtEnabled: Boolean(raw.rtEnabled),
    mode: (raw.mode === 2 || raw.mode === 3 || raw.mode === 4 || raw.mode === 5 || raw.mode === 7
      ? raw.mode
      : 0),
    topDeadzoneUnits: Math.max(0, Math.min(200, Number(raw.topDeadzoneUnits) || 0)),
    bottomDeadzoneUnits: Math.max(0, Math.min(200, Number(raw.bottomDeadzoneUnits) || 0)),
    socdPartnerIdx: typeof raw.socdPartnerIdx === 'number' ? raw.socdPartnerIdx : 0xff,
    dksActuationUnits: Math.max(20, Math.min(660, Number(raw.dksActuationUnits ?? legacyDks) || 200)),
    dksActions: Array.isArray(raw.dksActions) && raw.dksActions.length === 4
      ? [
          Number(raw.dksActions[0]) || 0,
          Number(raw.dksActions[1]) || 0,
          Number(raw.dksActions[2]) || 0,
          Number(raw.dksActions[3]) || 0,
        ]
      : [0, 0, 0, 0],
    modTapDelay: Math.max(1, Math.min(255, Number(raw.modTapDelay) || 40)),
    switchTypeId: typeof raw.switchTypeId === 'number' ? raw.switchTypeId : 0x3f,
  };
}

export function cloneSnapshot(snap: KeyboardSnapshot): KeyboardSnapshot {
  return JSON.parse(JSON.stringify(snap)) as KeyboardSnapshot;
}

export function normalizeLocalProfile(raw: Partial<LocalProfile> | null | undefined): LocalProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const snap = raw.snapshot;
  if (!snap || typeof snap !== 'object' || !snap.settings || !snap.keys) return null;

  const normalizedKeys: Record<number, KeyHallConfig> = {};
  for (const val of Object.values(snap.keys)) {
    if (val && typeof val === 'object' && typeof val.keyIdx === 'number') {
      normalizedKeys[val.keyIdx] = normalizeKeyHallConfig(val);
    }
  }

  const normalizedSnap: KeyboardSnapshot = {
    info: snap.info ?? {
      deviceId: 2704,
      firmwareVersion: 'V509',
      protocolType: 'akko-v509',
      productName: 'Akko MOD007S V3 HE / YOTD V2',
    },
    settings: {
      profile: (snap.settings.profile ?? 0) & 3,
      pollingRateCode: typeof snap.settings.pollingRateCode === 'number' ? snap.settings.pollingRateCode : 0,
      osMode: snap.settings.osMode === 'mac' ? 'mac' : 'win',
      activeFnLayer: snap.settings.activeFnLayer === 1 ? 1 : 0,
      antiJitter: Boolean(snap.settings.antiJitter),
      stabilizerLevel: typeof snap.settings.stabilizerLevel === 'number' ? snap.settings.stabilizerLevel : 0,
      wasdArrowSwap: Boolean(snap.settings.wasdArrowSwap),
      ledPowerOff: Boolean(snap.settings.ledPowerOff),
      winLock: Boolean(snap.settings.winLock),
      debounceMisc: typeof snap.settings.debounceMisc === 'number' ? snap.settings.debounceMisc : 0,
    },
    rgb: snap.rgb
      ? {
          mode: Number(snap.rgb.mode) || 0,
          brightness: Math.max(0, Math.min(4, Number(snap.rgb.brightness) || 0)),
          speed: Math.max(0, Math.min(4, Number(snap.rgb.speed) || 0)),
          colorPreset: Number(snap.rgb.colorPreset) || 0,
          direction: Number(snap.rgb.direction) || 0,
          r: Math.max(0, Math.min(255, Number(snap.rgb.r) || 0)),
          g: Math.max(0, Math.min(255, Number(snap.rgb.g) || 0)),
          b: Math.max(0, Math.min(255, Number(snap.rgb.b) || 0)),
        }
      : { mode: 0, brightness: 4, speed: 2, colorPreset: 7, direction: 0, r: 255, g: 180, b: 0 },
    perKeyRgb: snap.perKeyRgb && typeof snap.perKeyRgb === 'object' ? { ...snap.perKeyRgb } : {},
    keys: normalizedKeys,
    keymaps: {
      base: snap.keymaps?.base && typeof snap.keymaps.base === 'object' ? { ...snap.keymaps.base } : {},
      fn1: snap.keymaps?.fn1 && typeof snap.keymaps.fn1 === 'object' ? { ...snap.keymaps.fn1 } : {},
      fn2: snap.keymaps?.fn2 && typeof snap.keymaps.fn2 === 'object' ? { ...snap.keymaps.fn2 } : {},
    },
    actionSlots: {
      0:
        snap.actionSlots?.[0] && typeof snap.actionSlots[0] === 'object'
          ? { ...snap.actionSlots[0] }
          : snap.keymaps?.base && typeof snap.keymaps.base === 'object'
            ? { ...snap.keymaps.base }
            : {},
      1: snap.actionSlots?.[1] && typeof snap.actionSlots[1] === 'object' ? { ...snap.actionSlots[1] } : {},
      2: snap.actionSlots?.[2] && typeof snap.actionSlots[2] === 'object' ? { ...snap.actionSlots[2] } : {},
      3: snap.actionSlots?.[3] && typeof snap.actionSlots[3] === 'object' ? { ...snap.actionSlots[3] } : {},
    },
  };

  const now = Date.now();
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : makeProfileId(),
    name: sanitizeProfileName(typeof raw.name === 'string' ? raw.name : '', 'Saved Profile'),
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 240) : '',
    tags: Array.isArray(raw.tags)
      ? sanitizeProfileTags(raw.tags.filter((t): t is string => typeof t === 'string'))
      : [],
    color: normalizeAccentColor(raw.color),
    customColor: normalizeHexColor(raw.customColor),
    createdAt: typeof raw.createdAt === 'number' && raw.createdAt > 0 ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' && raw.updatedAt > 0 ? raw.updatedAt : now,
    schemaVersion: 1,
    snapshot: normalizedSnap,
    gamepadProfile:
      raw.gamepadProfile && typeof raw.gamepadProfile === 'object'
        ? (JSON.parse(JSON.stringify(raw.gamepadProfile)) as GamepadProfileSlot)
        : undefined,
  };
}

export function normalizeLocalProfileLibrary(
  raw: Partial<LocalProfileLibrary> | null | undefined
): LocalProfileLibrary {
  if (!raw || typeof raw !== 'object') return makeEmptyProfileLibrary();
  const seenIds = new Set<string>();
  const profiles: LocalProfile[] = [];
  if (Array.isArray(raw.profiles)) {
    for (const item of raw.profiles) {
      const norm = normalizeLocalProfile(item);
      if (!norm) continue;
      if (seenIds.has(norm.id)) {
        norm.id = makeProfileId();
      }
      seenIds.add(norm.id);
      profiles.push(norm);
    }
  }
  const rawBindings = Array.isArray(raw.slotBindings) ? raw.slotBindings : [];
  const slotBindings: [string | null, string | null, string | null, string | null] = [0, 1, 2, 3].map(
    (i) => {
      const id = rawBindings[i];
      return typeof id === 'string' && seenIds.has(id) ? id : null;
    }
  ) as [string | null, string | null, string | null, string | null];

  return {
    version: 1,
    profiles,
    slotBindings,
  };
}

export function loadLocalProfileLibraryFromCache(): LocalProfileLibrary {
  try {
    const raw = localStorage.getItem(PROFILE_LIBRARY_STORAGE_KEY);
    if (raw) {
      return normalizeLocalProfileLibrary(JSON.parse(raw) as Partial<LocalProfileLibrary>);
    }
  } catch {
    // ignore malformed localStorage cache
  }
  return makeEmptyProfileLibrary();
}

export function saveLocalProfileLibraryToCache(lib: LocalProfileLibrary): void {
  try {
    localStorage.setItem(PROFILE_LIBRARY_STORAGE_KEY, JSON.stringify(lib));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Loads the profile library from Desktop/Helper disk store when available,
 * automatically migrating any existing localStorage profiles to disk if disk is empty.
 */
export async function loadLocalProfileLibrary(): Promise<LocalProfileLibrary> {
  const cached = loadLocalProfileLibraryFromCache();
  if (!hasNativeBackend()) return cached;

  const nativeRaw = await loadProfileLibraryNative();
  if (nativeRaw) {
    try {
      const parsed = normalizeLocalProfileLibrary(JSON.parse(nativeRaw) as Partial<LocalProfileLibrary>);
      saveLocalProfileLibraryToCache(parsed);
      return parsed;
    } catch {
      // fall through to cached copy if disk file was unreadable
    }
  } else if (cached.profiles.length > 0) {
    // First time running with Desktop/Helper after using Web-only: migrate localStorage to disk
    void saveProfileLibraryNative(JSON.stringify(cached, null, 2));
  }
  return cached;
}

export async function persistLocalProfileLibrary(lib: LocalProfileLibrary): Promise<void> {
  saveLocalProfileLibraryToCache(lib);
  if (hasNativeBackend()) {
    await saveProfileLibraryNative(JSON.stringify(lib, null, 2));
  }
}

export function summarizeLocalProfile(profile: LocalProfile): ProfileSummary {
  const keys = Object.values(profile.snapshot.keys);
  const totalKeys = keys.length || UK_ISO_KEYS.length;
  let minAct = Infinity;
  let maxAct = 0;
  let rtCount = 0;
  let socdCount = 0;
  let dksCount = 0;
  let modTapCount = 0;
  let toggleCount = 0;

  for (const k of keys) {
    if (k.actuationUnits < minAct) minAct = k.actuationUnits;
    if (k.actuationUnits > maxAct) maxAct = k.actuationUnits;
    if (k.rtEnabled) rtCount += 1;
    if (k.mode === 7) socdCount += 1;
    else if (k.mode === 2) dksCount += 1;
    else if (k.mode === 3) modTapCount += 1;
    else if (k.mode === 4 || k.mode === 5) toggleCount += 1;
  }

  let actuationLabel = '2.00 mm';
  if (minAct !== Infinity && maxAct > 0) {
    const minMm = (minAct / 200).toFixed(2);
    const maxMm = (maxAct / 200).toFixed(2);
    actuationLabel = minMm === maxMm ? `${minMm} mm` : `${minMm}–${maxMm} mm`;
  }

  const polling = POLLING_RATES.find((p) => p.code === profile.snapshot.settings.pollingRateCode);
  const pollingShort = polling?.short ?? '8K';

  const ledOff = Boolean(profile.snapshot.settings.ledPowerOff || profile.snapshot.rgb.mode === 0);
  const rgbMode = RGB_EFFECTS.find((m) => m.id === profile.snapshot.rgb.mode);
  const rgbLabel = ledOff ? 'RGB Off' : rgbMode?.name ?? `Mode ${profile.snapshot.rgb.mode}`;
  const { r, g, b } = profile.snapshot.rgb;
  const rgbHex = `#${[r, g, b].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('')}`;

  return {
    actuationLabel,
    rtCount,
    totalKeys,
    socdCount: Math.ceil(socdCount / 2), // pairs
    dksCount,
    modTapCount,
    toggleCount,
    pollingShort,
    rgbLabel,
    rgbHex,
    ledOff,
    hasGamepad: Boolean(profile.gamepadProfile),
    gamepadEnabled: Boolean(profile.gamepadProfile?.enabled),
    gamepadPreset: profile.gamepadProfile?.presetName ?? null,
  };
}

/**
 * Serializes a LocalProfile to JSON that is both rich for Library re-import
 * and 100% backwards-compatible with legacy single-profile Import JSON.
 */
export function serializeLocalProfileForExport(profile: LocalProfile): string {
  const payload = {
    ...profile.snapshot,
    gamepadProfile: profile.gamepadProfile,
    gaussLocalProfile: {
      schemaVersion: 1,
      name: profile.name,
      notes: profile.notes,
      tags: profile.tags,
      color: profile.color,
      ...(profile.customColor ? { customColor: profile.customColor } : {}),
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    },
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses either a Gauss Local Profile JSON or a legacy `gauss-profile-N.json` export
 * into a ready-to-store LocalProfile.
 */
export function parseImportedLocalProfile(jsonText: string, fileName?: string): LocalProfile {
  const parsed = JSON.parse(jsonText) as Partial<KeyboardSnapshot> & {
    gamepadProfile?: GamepadProfileSlot;
    gaussLocalProfile?: {
      name?: string;
      notes?: string;
      tags?: string[];
      color?: ProfileAccentColor;
      customColor?: string;
      createdAt?: number;
      updatedAt?: number;
    };
  };

  if (!parsed || typeof parsed !== 'object' || !parsed.settings || !parsed.keys) {
    throw new Error('Invalid Gauss profile JSON format');
  }

  const meta = parsed.gaussLocalProfile;
  const fallbackName = fileName
    ? fileName
        .replace(/\.json$/i, '')
        .replace(/[-_]+/g, ' ')
        .trim()
    : 'Imported Profile';

  const snap: KeyboardSnapshot = {
    info: parsed.info ?? {
      deviceId: 2704,
      firmwareVersion: 'V509',
      protocolType: 'akko-v509',
      productName: 'Akko MOD007S V3 HE / YOTD V2',
    },
    settings: parsed.settings,
    rgb: parsed.rgb ?? { mode: 0, brightness: 4, speed: 2, colorPreset: 7, direction: 0, r: 255, g: 180, b: 0 },
    perKeyRgb: parsed.perKeyRgb ?? {},
    keys: parsed.keys,
    keymaps: parsed.keymaps ?? { base: {}, fn1: {}, fn2: {} },
    actionSlots: parsed.actionSlots ?? { 0: parsed.keymaps?.base ?? {}, 1: {}, 2: {}, 3: {} },
  };

  const normalized = normalizeLocalProfile({
    id: makeProfileId(),
    name: meta?.name || fallbackName || 'Imported Profile',
    notes: meta?.notes ?? '',
    tags: meta?.tags ?? [],
    color: meta?.color ?? 'sky',
    customColor: normalizeHexColor(meta?.customColor),
    createdAt: meta?.createdAt ?? Date.now(),
    updatedAt: Date.now(),
    schemaVersion: 1,
    snapshot: snap,
    gamepadProfile: parsed.gamepadProfile,
  });

  if (!normalized) {
    throw new Error('Could not normalize imported profile');
  }
  return normalized;
}
