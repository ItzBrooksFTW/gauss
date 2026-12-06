import { formatAkkoKeycode, POLLING_RATES, RGB_EFFECTS, UK_ISO_KEYS } from '../data/ukIsoLayout';
import {
  hasNativeBackend,
  loadProfileLibraryNative,
  saveProfileLibraryNative,
  type GamepadProfileSlot,
} from './desktopHid';
import type { KeyHallConfig, KeyboardSnapshot, RgbSettings } from './types';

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

export type ProfileSlotBindings = [string | null, string | null, string | null, string | null];

export interface LocalProfileLibrary {
  version: 1;
  profiles: LocalProfile[];
  /** Informational host-side record of which local profile ID was last flashed to P1..P4 (legacy / MOD007) */
  slotBindings: ProfileSlotBindings;
  /** Per-device onboard slot bindings keyed by firmware deviceId */
  slotBindingsByDevice?: Record<number, ProfileSlotBindings>;
}

export function getSlotBindingsForDevice(
  lib: LocalProfileLibrary,
  deviceId?: number
): ProfileSlotBindings {
  if (deviceId !== undefined && lib.slotBindingsByDevice?.[deviceId]) {
    return lib.slotBindingsByDevice[deviceId];
  }
  if (deviceId === undefined || deviceId === 2704) {
    return lib.slotBindings;
  }
  return [null, null, null, null];
}

export function setSlotBindingForDevice(
  lib: LocalProfileLibrary,
  deviceId: number,
  slot: 0 | 1 | 2 | 3,
  profileId: string | null
): LocalProfileLibrary {
  const curForDevice = [...getSlotBindingsForDevice(lib, deviceId)] as ProfileSlotBindings;
  curForDevice[slot] = profileId;
  const nextByDevice: Record<number, ProfileSlotBindings> = {
    ...(lib.slotBindingsByDevice ?? {}),
    [deviceId]: curForDevice,
  };
  const nextLegacy =
    deviceId === 2704
      ? curForDevice
      : ([...lib.slotBindings] as ProfileSlotBindings);
  return {
    ...lib,
    slotBindings: nextLegacy,
    slotBindingsByDevice: nextByDevice,
  };
}

export function removeProfileFromSlotBindings(
  lib: LocalProfileLibrary,
  profileId: string
): Pick<LocalProfileLibrary, 'slotBindings' | 'slotBindingsByDevice'> {
  const nextLegacy = lib.slotBindings.map((b) => (b === profileId ? null : b)) as ProfileSlotBindings;
  let nextByDevice: Record<number, ProfileSlotBindings> | undefined;
  if (lib.slotBindingsByDevice) {
    nextByDevice = {};
    for (const [devKey, arr] of Object.entries(lib.slotBindingsByDevice)) {
      const devNum = Number(devKey);
      if (!Number.isFinite(devNum)) continue;
      nextByDevice[devNum] = arr.map((b) => (b === profileId ? null : b)) as ProfileSlotBindings;
    }
  }
  return { slotBindings: nextLegacy, slotBindingsByDevice: nextByDevice };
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

function normalizeRgbSettings(raw: Partial<RgbSettings> | null | undefined): RgbSettings {
  if (!raw || typeof raw !== 'object') {
    return { mode: 0, brightness: 4, speed: 2, colorPreset: 7, direction: 0, r: 255, g: 180, b: 0 };
  }
  return {
    mode: Number(raw.mode) || 0,
    brightness: Math.max(0, Math.min(4, Number(raw.brightness) || 0)),
    speed: Math.max(0, Math.min(4, Number(raw.speed) || 0)),
    colorPreset: Number(raw.colorPreset) || 0,
    direction: Number(raw.direction) || 0,
    r: Math.max(0, Math.min(255, Number(raw.r) || 0)),
    g: Math.max(0, Math.min(255, Number(raw.g) || 0)),
    b: Math.max(0, Math.min(255, Number(raw.b) || 0)),
  };
}

export function normalizeKeyHallConfig(
  raw: KeyHallConfig,
  travelMultiplier = 200,
  maxTravelMm = 4.0
): KeyHallConfig {
  const mult = travelMultiplier > 0 ? travelMultiplier : 200;
  const minAct = Math.max(1, Math.round(0.1 * mult));
  const maxAct = Math.max(minAct, Math.round(Math.max(3.3, maxTravelMm) * mult));
  const maxRt = Math.max(1, Math.round(2.5 * mult));
  const maxDz = Math.max(1, Math.round(1.0 * mult));
  const defaultAct = Math.round(2.0 * mult);
  const defaultRt = Math.max(1, Math.round(0.2 * mult));
  const defaultDks = Math.round(1.0 * mult);
  const legacyDks = (raw as unknown as { dksPoint2Units?: number }).dksPoint2Units;
  const rawAct = Number(raw.actuationUnits);
  const rawRel = Number(raw.releaseUnits);
  const rawRtP = Number(raw.rtPressUnits);
  const rawRtR = Number(raw.rtReleaseUnits);
  const rawTopDz = Number(raw.topDeadzoneUnits);
  const rawBotDz = Number(raw.bottomDeadzoneUnits);
  const rawDks = Number(raw.dksActuationUnits ?? legacyDks);

  return {
    keyIdx: raw.keyIdx,
    actuationUnits: Math.max(
      minAct,
      Math.min(maxAct, Number.isFinite(rawAct) && rawAct > 0 ? Math.round(rawAct) : defaultAct)
    ),
    releaseUnits: Math.max(
      minAct,
      Math.min(maxAct, Number.isFinite(rawRel) && rawRel > 0 ? Math.round(rawRel) : defaultAct)
    ),
    rtPressUnits: Math.max(
      1,
      Math.min(maxRt, Number.isFinite(rawRtP) && rawRtP > 0 ? Math.round(rawRtP) : defaultRt)
    ),
    rtReleaseUnits: Math.max(
      1,
      Math.min(maxRt, Number.isFinite(rawRtR) && rawRtR > 0 ? Math.round(rawRtR) : defaultRt)
    ),
    rtEnabled: Boolean(raw.rtEnabled),
    mode:
      raw.mode === 2 || raw.mode === 3 || raw.mode === 4 || raw.mode === 5 || raw.mode === 7
        ? raw.mode
        : 0,
    topDeadzoneUnits: Math.max(
      0,
      Math.min(maxDz, Number.isFinite(rawTopDz) && rawTopDz >= 0 ? Math.round(rawTopDz) : 0)
    ),
    bottomDeadzoneUnits: Math.max(
      0,
      Math.min(maxDz, Number.isFinite(rawBotDz) && rawBotDz >= 0 ? Math.round(rawBotDz) : 0)
    ),
    socdPartnerIdx: typeof raw.socdPartnerIdx === 'number' ? raw.socdPartnerIdx : 0xff,
    dksActuationUnits: Math.max(
      minAct,
      Math.min(maxAct, Number.isFinite(rawDks) && rawDks > 0 ? Math.round(rawDks) : defaultDks)
    ),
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

  const snapMult =
    typeof snap.info?.travelMultiplier === 'number' && snap.info.travelMultiplier > 0
      ? snap.info.travelMultiplier
      : 200;
  const snapMaxTravelMm =
    typeof snap.info?.profileMaxTravelMm === 'number' && snap.info.profileMaxTravelMm > 0
      ? snap.info.profileMaxTravelMm
      : 4.0;

  const normalizedKeys: Record<number, KeyHallConfig> = {};
  for (const val of Object.values(snap.keys)) {
    if (val && typeof val === 'object' && typeof val.keyIdx === 'number') {
      normalizedKeys[val.keyIdx] = normalizeKeyHallConfig(val, snapMult, snapMaxTravelMm);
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
    rgb: normalizeRgbSettings(snap.rgb),
    ...(snap.sideRgb ? { sideRgb: normalizeRgbSettings(snap.sideRgb) } : {}),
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
    ...(Array.isArray(snap.slots) && snap.slots.length > 0
      ? {
          slots: snap.slots
            .filter((s) => s && typeof s === 'object' && typeof s.keyIdx === 'number')
            .map((s) => ({
              keyIdx: s.keyIdx,
              col: Number(s.col) || 0,
              row: Number(s.row) || 0,
              defaultCode: Number(s.defaultCode) >>> 0,
              hidUsage: Number(s.hidUsage) || 0,
              label: typeof s.label === 'string' ? s.label : formatAkkoKeycode(Number(s.defaultCode) >>> 0),
            })),
        }
      : {}),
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
  const slotBindings: ProfileSlotBindings = [0, 1, 2, 3].map((i) => {
    const id = rawBindings[i];
    return typeof id === 'string' && seenIds.has(id) ? id : null;
  }) as ProfileSlotBindings;

  let slotBindingsByDevice: Record<number, ProfileSlotBindings> | undefined;
  if (raw.slotBindingsByDevice && typeof raw.slotBindingsByDevice === 'object') {
    slotBindingsByDevice = {};
    for (const [devKey, devRaw] of Object.entries(raw.slotBindingsByDevice)) {
      const devId = Number(devKey);
      if (!Number.isFinite(devId) || !Array.isArray(devRaw)) continue;
      slotBindingsByDevice[devId] = [0, 1, 2, 3].map((i) => {
        const id = devRaw[i];
        return typeof id === 'string' && seenIds.has(id) ? id : null;
      }) as ProfileSlotBindings;
    }
  }

  return {
    version: 1,
    profiles,
    slotBindings,
    ...(slotBindingsByDevice ? { slotBindingsByDevice } : {}),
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

  const mult =
    typeof profile.snapshot.info?.travelMultiplier === 'number' &&
    profile.snapshot.info.travelMultiplier > 0
      ? profile.snapshot.info.travelMultiplier
      : 200;
  let actuationLabel = '2.00 mm';
  if (minAct !== Infinity && maxAct > 0) {
    const minMm = (minAct / mult).toFixed(2);
    const maxMm = (maxAct / mult).toFixed(2);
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
    ...(parsed.sideRgb ? { sideRgb: parsed.sideRgb } : {}),
    perKeyRgb: parsed.perKeyRgb ?? {},
    keys: parsed.keys,
    keymaps: parsed.keymaps ?? { base: {}, fn1: {}, fn2: {} },
    actionSlots: parsed.actionSlots ?? { 0: parsed.keymaps?.base ?? {}, 1: {}, 2: {}, 3: {} },
    ...(Array.isArray(parsed.slots) && parsed.slots.length > 0 ? { slots: parsed.slots } : {}),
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

// ============================================================================
// Cross-Board Semantic Key Mapping & Compatibility Analysis
// ============================================================================

export interface SnapshotKeyIdentity {
  keyIdx: number;
  defaultCode: number;
  label: string;
}

export interface ProfileCompatibilityReport {
  isSameBoard: boolean;
  sourceBoardName: string;
  targetBoardName: string;
  sourceDeviceId: number;
  targetDeviceId: number;
  sourceTravelMultiplier: number;
  targetTravelMultiplier: number;
  willRescaleTravel: boolean;
  matchedCount: number;
  sourceTotalKeys: number;
  targetTotalKeys: number;
  /** Target keyIdx -> Source keyIdx */
  targetToSourceKeyIdx: Map<number, number>;
  /** Source keyIdx -> Target keyIdx */
  sourceToTargetKeyIdx: Map<number, number>;
  /** Labels of keys present in source profile that don't exist on target board (will be skipped) */
  skippedSourceKeyLabels: string[];
  /** Labels of keys present on target board that aren't in source profile (will keep current settings) */
  unmatchedTargetKeyLabels: string[];
  /** Source keyIdx -> factory default keycode (for 'remaps-only' filtering) */
  sourceDefaultCodes: Map<number, number>;
  /** Concise list of what WILL transfer */
  canTransfer: string[];
  /** Concise list of automatic adaptations (e.g. unit rescaling, layout remapping) */
  adaptations: string[];
  /** Concise list of what CANNOT transfer and will be skipped */
  cannotTransfer: string[];
}

export function extractSnapshotKeyIdentities(snap: KeyboardSnapshot): SnapshotKeyIdentity[] {
  if (Array.isArray(snap.slots) && snap.slots.length > 0) {
    return snap.slots.map((s) => ({
      keyIdx: s.keyIdx,
      defaultCode: s.defaultCode >>> 0,
      label: s.label || formatAkkoKeycode(s.defaultCode >>> 0),
    }));
  }

  if (snap.info?.protocolType === 'akko-v509' || snap.info?.deviceId === 2704) {
    return UK_ISO_KEYS.map((k) => ({
      keyIdx: k.keyIdx,
      defaultCode: k.defaultCode >>> 0,
      label: k.label,
    }));
  }

  // Fallback for legacy/imported JSON without slots metadata
  const out: SnapshotKeyIdentity[] = [];
  for (const cfg of Object.values(snap.keys ?? {})) {
    const code = (snap.keymaps?.base?.[cfg.keyIdx] ?? snap.actionSlots?.[0]?.[cfg.keyIdx] ?? 0) >>> 0;
    out.push({
      keyIdx: cfg.keyIdx,
      defaultCode: code,
      label: code ? formatAkkoKeycode(code) : `K${cfg.keyIdx}`,
    });
  }
  return out;
}

function summarizeKeyLabelList(labels: string[], maxShown = 6): string {
  if (labels.length === 0) return '';
  if (labels.length <= maxShown) return labels.join(', ');
  return `${labels.slice(0, maxShown).join(', ')} +${labels.length - maxShown} more`;
}

export type PerformanceApplyScope = 'all' | 'actuation-rt' | 'advanced-only';
export type RgbApplyScope = 'all' | 'main-side' | 'per-key';
export type KeymapApplyScope = 'all' | 'remaps-only';
export type SettingsApplyScope = 'all' | 'performance' | 'behavior';
export type FnSourceChoice = 'none' | 'fn1' | 'fn2';

export interface FnLayerMapping {
  fn1Target: FnSourceChoice;
  fn2Target: FnSourceChoice;
}

export interface ProfileApplySections {
  includePerformance: boolean;
  performanceScope: PerformanceApplyScope;
  includeRgb: boolean;
  rgbScope: RgbApplyScope;
  includeKeymaps: boolean;
  keymapScope: KeymapApplyScope;
  includeSettings: boolean;
  settingsScope: SettingsApplyScope;
  fnLayerMapping: FnLayerMapping;
}

export const DEFAULT_PROFILE_APPLY_SECTIONS: ProfileApplySections = {
  includePerformance: true,
  performanceScope: 'all',
  includeRgb: true,
  rgbScope: 'all',
  includeKeymaps: true,
  keymapScope: 'all',
  includeSettings: true,
  settingsScope: 'all',
  fnLayerMapping: { fn1Target: 'none', fn2Target: 'none' },
};

/**
 * Analyzes how a saved/imported LocalProfile (`sourceSnap`) maps onto the currently
 * connected keyboard (`targetSnap`), producing both the exact keyIdx translation maps
 * (supporting cross-layout transfers such as 65% ↔ 75% ↔ TKL ↔ 60% ↔ ISO/ANSI) and
 * a user-facing breakdown of what will transfer, adapt, or be skipped.
 */
export function analyzeProfileCompatibility(
  sourceSnap: KeyboardSnapshot,
  targetSnap: KeyboardSnapshot,
  opts?: Partial<ProfileApplySections>
): ProfileCompatibilityReport {
  const sections: ProfileApplySections = {
    ...DEFAULT_PROFILE_APPLY_SECTIONS,
    ...opts,
    fnLayerMapping: {
      ...DEFAULT_PROFILE_APPLY_SECTIONS.fnLayerMapping,
      ...opts?.fnLayerMapping,
    },
  };
  const sourceDeviceId = sourceSnap.info?.deviceId ?? 2704;
  const targetDeviceId = targetSnap.info?.deviceId ?? 2704;
  const isSameBoard = sourceDeviceId === targetDeviceId;
  const sourceBoardName = sourceSnap.info?.productName || `Board #${sourceDeviceId}`;
  const targetBoardName = targetSnap.info?.productName || `Board #${targetDeviceId}`;

  const sourceMult =
    typeof sourceSnap.info?.travelMultiplier === 'number' && sourceSnap.info.travelMultiplier > 0
      ? sourceSnap.info.travelMultiplier
      : 200;
  const targetMult =
    typeof targetSnap.info?.travelMultiplier === 'number' && targetSnap.info.travelMultiplier > 0
      ? targetSnap.info.travelMultiplier
      : 200;
  const willRescaleTravel = sourceMult !== targetMult;

  const sourceIds = extractSnapshotKeyIdentities(sourceSnap);
  const targetIds = extractSnapshotKeyIdentities(targetSnap);

  const targetToSourceKeyIdx = new Map<number, number>();
  const sourceToTargetKeyIdx = new Map<number, number>();

  if (isSameBoard) {
    const targetKeySet = new Set<number>([
      ...targetIds.map((t) => t.keyIdx),
      ...Object.keys(targetSnap.keys).map(Number),
    ]);
    for (const srcIdxStr of Object.keys(sourceSnap.keys)) {
      const idx = Number(srcIdxStr);
      if (Number.isFinite(idx) && targetKeySet.has(idx)) {
        targetToSourceKeyIdx.set(idx, idx);
        sourceToTargetKeyIdx.set(idx, idx);
      }
    }
  } else {
    // Pass 1: Match keys by factory default USB HID keycode (exact semantic identity)
    const sourceByCode = new Map<number, SnapshotKeyIdentity[]>();
    for (const s of sourceIds) {
      if (s.defaultCode === 0) continue;
      const arr = sourceByCode.get(s.defaultCode) ?? [];
      arr.push(s);
      sourceByCode.set(s.defaultCode, arr);
    }

    const usedSource = new Set<number>();
    const matchedTarget = new Set<number>();

    for (const t of targetIds) {
      if (t.defaultCode === 0) continue;
      const candidates = sourceByCode.get(t.defaultCode);
      if (!candidates) continue;
      const pick = candidates.find((c) => !usedSource.has(c.keyIdx));
      if (pick) {
        usedSource.add(pick.keyIdx);
        matchedTarget.add(t.keyIdx);
        targetToSourceKeyIdx.set(t.keyIdx, pick.keyIdx);
        sourceToTargetKeyIdx.set(pick.keyIdx, t.keyIdx);
      }
    }

    // Pass 2: ISO (#/~ 0x32) <-> ANSI (\| 0x31) equivalence for remaining unmatched keys
    const ISO_HASH_CODE = 0x00320000;
    const ANSI_BSLASH_CODE = 0x00310000;
    const tryPairEquivalent = (codeA: number, codeB: number) => {
      const tKey = targetIds.find((t) => !matchedTarget.has(t.keyIdx) && t.defaultCode === codeA);
      const sKey = sourceIds.find((s) => !usedSource.has(s.keyIdx) && s.defaultCode === codeB);
      if (tKey && sKey) {
        usedSource.add(sKey.keyIdx);
        matchedTarget.add(tKey.keyIdx);
        targetToSourceKeyIdx.set(tKey.keyIdx, sKey.keyIdx);
        sourceToTargetKeyIdx.set(sKey.keyIdx, tKey.keyIdx);
      }
    };
    tryPairEquivalent(ISO_HASH_CODE, ANSI_BSLASH_CODE);
    tryPairEquivalent(ANSI_BSLASH_CODE, ISO_HASH_CODE);
  }

  const sourceDefaultCodes = new Map<number, number>();
  for (const s of sourceIds) {
    if (s.defaultCode !== 0) {
      sourceDefaultCodes.set(s.keyIdx, s.defaultCode);
    }
  }

  const skippedSourceKeyLabels = sourceIds
    .filter((s) => !sourceToTargetKeyIdx.has(s.keyIdx))
    .map((s) => s.label);
  const unmatchedTargetKeyLabels = targetIds
    .filter((t) => !targetToSourceKeyIdx.has(t.keyIdx))
    .map((t) => t.label);

  const canTransfer: string[] = [];
  const adaptations: string[] = [];
  const cannotTransfer: string[] = [];

  const targetCaps = targetSnap.info?.capabilities;
  const matchedCount = targetToSourceKeyIdx.size;
  const sourceTotalKeys = sourceIds.length || Object.keys(sourceSnap.keys).length;
  const targetTotalKeys = targetIds.length || Object.keys(targetSnap.keys).length;

  const fn1Selected = sections.fnLayerMapping.fn1Target !== 'none';
  const fn2Selected = sections.fnLayerMapping.fn2Target !== 'none';
  const hasAnyFn = fn1Selected || fn2Selected;

  const hasPerKeySection =
    sections.includePerformance ||
    sections.includeKeymaps ||
    (sections.includeRgb && sections.rgbScope !== 'main-side') ||
    hasAnyFn;

  const selectedPerKeyParts: string[] = [];
  if (sections.includePerformance) {
    selectedPerKeyParts.push(
      sections.performanceScope === 'actuation-rt'
        ? 'Actuation & RT only'
        : sections.performanceScope === 'advanced-only'
          ? 'DKS / Mod-Tap / Toggle / SOCD only'
          : 'Hall actuation, RT & DKS/Mod-Tap'
    );
  }
  if (sections.includeKeymaps) {
    selectedPerKeyParts.push(
      sections.keymapScope === 'remaps-only' ? 'custom base remaps only' : 'base keymap'
    );
  }
  if (sections.includeRgb) {
    selectedPerKeyParts.push(
      sections.rgbScope === 'per-key'
        ? 'Per-Key RGB only'
        : sections.rgbScope === 'main-side'
          ? 'Main FX & Side LED'
          : 'RGB'
    );
  }
  if (fn1Selected) {
    selectedPerKeyParts.push(`Target Fn1 ← ${sections.fnLayerMapping.fn1Target.toUpperCase()}`);
  }
  if (fn2Selected && (targetCaps?.fnLayerCount ?? 2) >= 2) {
    selectedPerKeyParts.push(`Target Fn2 ← ${sections.fnLayerMapping.fn2Target.toUpperCase()}`);
  }

  if (hasPerKeySection && selectedPerKeyParts.length > 0) {
    canTransfer.push(
      isSameBoard
        ? `All ${matchedCount} keys (${selectedPerKeyParts.join(', ')})`
        : `${matchedCount} matching keys (${selectedPerKeyParts.join(', ')})`
    );
  } else if (sections.includeRgb && sections.rgbScope === 'main-side') {
    canTransfer.push('Main RGB FX & brightness/speed');
  }
  if (sections.includeSettings) {
    canTransfer.push(
      sections.settingsScope === 'performance'
        ? 'Device settings (Polling rate, Anti-Jitter & RT Stabilizer)'
        : sections.settingsScope === 'behavior'
          ? 'Device settings (OS mode, Win Lock & WASD swap)'
          : 'Device settings (OS mode, Win Lock, WASD swap & guards)'
    );
  }

  const includesActuationRt =
    sections.includePerformance && sections.performanceScope !== 'advanced-only';
  const includesAdvancedKeys =
    sections.includePerformance && sections.performanceScope !== 'actuation-rt';

  if (includesActuationRt && willRescaleTravel) {
    adaptations.push(
      `Hall travel units auto-converted (${sourceMult}x → ${targetMult}x precision)`
    );
  }

  // Check if source exceeds target max travel
  const targetMaxTravelMm =
    typeof targetSnap.info?.profileMaxTravelMm === 'number' && targetSnap.info.profileMaxTravelMm > 0
      ? targetSnap.info.profileMaxTravelMm
      : 4.0;
  let clampedTravelCount = 0;
  let sourceHasTopDeadzone = false;
  let sourceSocdKeys = 0;
  let droppedSocdPairs = 0;

  if (sections.includePerformance) {
    for (const [tIdx, sIdx] of targetToSourceKeyIdx.entries()) {
      const sCfg = sourceSnap.keys[sIdx];
      if (!sCfg) continue;
      if (includesActuationRt && sCfg.actuationUnits / sourceMult > targetMaxTravelMm + 0.001) {
        clampedTravelCount += 1;
      }
      if (includesActuationRt && sCfg.topDeadzoneUnits > 0) sourceHasTopDeadzone = true;
      if (includesAdvancedKeys && sCfg.mode === 7) {
        sourceSocdKeys += 1;
        if (
          sCfg.socdPartnerIdx !== 0xff &&
          !sourceToTargetKeyIdx.has(sCfg.socdPartnerIdx)
        ) {
          droppedSocdPairs += 1;
        }
      }
      void tIdx;
    }

    if (clampedTravelCount > 0) {
      adaptations.push(
        `${clampedTravelCount} key(s) clamped to target max travel (${targetMaxTravelMm.toFixed(1)} mm)`
      );
    }

    if (!isSameBoard) {
      adaptations.push('Per-key switch type / calibration LUT kept from target board');
    }
  }

  if (hasPerKeySection && skippedSourceKeyLabels.length > 0) {
    cannotTransfer.push(
      `${skippedSourceKeyLabels.length} source key(s) not on this board (${summarizeKeyLabelList(skippedSourceKeyLabels)}) — skipped`
    );
  }

  if (hasPerKeySection && unmatchedTargetKeyLabels.length > 0) {
    adaptations.push(
      `${unmatchedTargetKeyLabels.length} extra key(s) on this board (${summarizeKeyLabelList(unmatchedTargetKeyLabels)}) keep their current settings`
    );
  }

  if (includesAdvancedKeys) {
    if (sourceSocdKeys > 0 && targetCaps?.supportsSnapKey === false) {
      cannotTransfer.push('Snap Key (SOCD) — not supported on this keyboard firmware');
    } else if (droppedSocdPairs > 0) {
      cannotTransfer.push(
        `${droppedSocdPairs} Snap Key (SOCD) binding(s) whose partner key does not exist on this layout`
      );
    } else if (sourceSocdKeys > 0 && !isSameBoard) {
      adaptations.push('Snap Key (SOCD) partner indices auto-remapped to target layout');
    }
  }

  if (includesActuationRt && sourceHasTopDeadzone && targetCaps?.supportsTopDeadzone === false) {
    cannotTransfer.push('Top deadzone — not supported on this keyboard');
  }

  if (sections.includeSettings && sections.settingsScope !== 'behavior') {
    if (targetCaps?.supportsPollingRate === false) {
      cannotTransfer.push('USB polling rate — not configurable on this keyboard');
    }

    if (
      (sourceSnap.settings.antiJitter && targetCaps?.supportsFalsetouchGuard === false) ||
      (sourceSnap.settings.stabilizerLevel > 0 && targetCaps?.supportsRtStabilizer === false)
    ) {
      cannotTransfer.push('Anti-Jitter / RT Stabilizer — not supported on this keyboard');
    }
  }

  if (sections.includeRgb && sections.rgbScope !== 'per-key' && sourceSnap.sideRgb) {
    if (targetCaps?.supportsSideLed) {
      canTransfer.push('Side LED strip settings');
    } else {
      cannotTransfer.push('Side LED strip — this keyboard has no side LED strip');
    }
  }

  if (fn2Selected && (targetCaps?.fnLayerCount ?? 2) < 2) {
    cannotTransfer.push('Target Fn2 — this keyboard only has a single Fn1 layer');
  }

  return {
    isSameBoard,
    sourceBoardName,
    targetBoardName,
    sourceDeviceId,
    targetDeviceId,
    sourceTravelMultiplier: sourceMult,
    targetTravelMultiplier: targetMult,
    willRescaleTravel,
    matchedCount,
    sourceTotalKeys,
    targetTotalKeys,
    targetToSourceKeyIdx,
    sourceToTargetKeyIdx,
    sourceDefaultCodes,
    skippedSourceKeyLabels,
    unmatchedTargetKeyLabels,
    canTransfer,
    adaptations,
    cannotTransfer,
  };
}

/**
 * Rescales and capability-sanitizes a source key's Hall config so it can be safely
 * written to `targetKeyIdx` on `targetSnap`.
 */
export function adaptKeyHallConfigForTarget(
  sourceCfg: KeyHallConfig,
  targetKeyIdx: number,
  baseTargetCfg: KeyHallConfig,
  compat: ProfileCompatibilityReport,
  targetSnap: KeyboardSnapshot,
  scope: PerformanceApplyScope = 'all'
): KeyHallConfig {
  const srcMult = compat.sourceTravelMultiplier;
  const dstMult = compat.targetTravelMultiplier;
  const targetCaps = targetSnap.info?.capabilities;
  const targetMaxTravelMm =
    typeof targetSnap.info?.profileMaxTravelMm === 'number' && targetSnap.info.profileMaxTravelMm > 0
      ? targetSnap.info.profileMaxTravelMm
      : 4.0;

  const scale = (units: number): number =>
    srcMult === dstMult ? units : Math.round((units * dstMult) / srcMult);

  const scaled: KeyHallConfig = {
    ...sourceCfg,
    keyIdx: targetKeyIdx,
    actuationUnits: scale(sourceCfg.actuationUnits),
    releaseUnits: scale(sourceCfg.releaseUnits),
    rtPressUnits: sourceCfg.rtPressUnits > 0 ? Math.max(1, scale(sourceCfg.rtPressUnits)) : 0,
    rtReleaseUnits: sourceCfg.rtReleaseUnits > 0 ? Math.max(1, scale(sourceCfg.rtReleaseUnits)) : 0,
    topDeadzoneUnits: sourceCfg.topDeadzoneUnits > 0 ? scale(sourceCfg.topDeadzoneUnits) : 0,
    bottomDeadzoneUnits: sourceCfg.bottomDeadzoneUnits > 0 ? scale(sourceCfg.bottomDeadzoneUnits) : 0,
    dksActuationUnits: scale(sourceCfg.dksActuationUnits),
  };

  const normalized = normalizeKeyHallConfig(scaled, dstMult, targetMaxTravelMm);

  // Capability & cross-board safety guards
  if (targetCaps?.supportsTopDeadzone === false) {
    normalized.topDeadzoneUnits = baseTargetCfg.topDeadzoneUnits;
  }

  if (normalized.mode === 7) {
    if (targetCaps?.supportsSnapKey === false) {
      normalized.mode = 0;
      normalized.socdPartnerIdx = 0xff;
    } else if (normalized.socdPartnerIdx !== 0xff) {
      const mappedPartner = compat.sourceToTargetKeyIdx.get(normalized.socdPartnerIdx);
      if (mappedPartner !== undefined) {
        normalized.socdPartnerIdx = mappedPartner;
      } else {
        normalized.mode = 0;
        normalized.socdPartnerIdx = 0xff;
      }
    }
  }

  // Never overwrite switch LUT ID across different board models or when switch types aren't supported
  if (
    !compat.isSameBoard ||
    targetCaps?.supportsSwitchTypes === false ||
    (!targetCaps?.supportsMechanicalSwitch && normalized.switchTypeId === 0x07)
  ) {
    normalized.switchTypeId = baseTargetCfg.switchTypeId;
  }

  if (scope === 'actuation-rt') {
    return {
      ...normalized,
      mode: baseTargetCfg.mode,
      socdPartnerIdx: baseTargetCfg.socdPartnerIdx,
      dksActuationUnits: baseTargetCfg.dksActuationUnits,
      dksActions: [...baseTargetCfg.dksActions] as [number, number, number, number],
      modTapDelay: baseTargetCfg.modTapDelay,
    };
  }

  if (scope === 'advanced-only') {
    return {
      ...baseTargetCfg,
      mode: normalized.mode,
      socdPartnerIdx: normalized.socdPartnerIdx,
      dksActuationUnits: normalized.dksActuationUnits,
      dksActions: [...normalized.dksActions] as [number, number, number, number],
      modTapDelay: normalized.modTapDelay,
    };
  }

  return normalized;
}
