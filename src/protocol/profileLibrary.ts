import { formatAkkoKeycode, KNOB_ACTIONS, POLLING_RATES, RGB_EFFECTS, UK_ISO_KEYS } from '../data/ukIsoLayout';
import {
  hasNativeBackend,
  loadProfileLibraryNative,
  saveProfileLibraryNative,
  type GamepadProfileSlot,
} from './desktopHid';
import { buildSlotsFromDefaultMatrix } from './rongyuan/matrix';
import { resolveRongyuanProfileByDevId } from './rongyuan/registry';
import type { RongyuanMatrixSlot } from './rongyuan/types';
import {
  BinReader,
  BinWriter,
  base64UrlToBytes,
  bytesToBase64Url,
  deflateBytes,
  inflateBytes,
} from './shareCodec';
import type { DeviceInfo, KeyHallConfig, KeyboardSnapshot, RgbColor, RgbSettings } from './types';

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
  /** Optional creator/author name shown when shared */
  author?: string;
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
  /** Device IDs opted into restoring lighting from the bound profile on slot changes. */
  profileLightingDevices?: number[];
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

export function sanitizeProfileAuthor(raw: string): string {
  return raw.trim().slice(0, 32);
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
    switchTypeId: typeof raw.switchTypeId === 'number' ? raw.switchTypeId : 0x18,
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
  const cleanAuthor = typeof raw.author === 'string' ? sanitizeProfileAuthor(raw.author) : '';
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : makeProfileId(),
    name: sanitizeProfileName(typeof raw.name === 'string' ? raw.name : '', 'Saved Profile'),
    ...(cleanAuthor ? { author: cleanAuthor } : {}),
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
    ...(Array.isArray(raw.profileLightingDevices)
      ? { profileLightingDevices: raw.profileLightingDevices.filter(Number.isInteger) }
      : {}),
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

  const supportsPollingRate = profile.snapshot.info?.capabilities?.supportsPollingRate !== false;
  const polling = POLLING_RATES.find((p) => p.code === profile.snapshot.settings.pollingRateCode);
  const pollingShort = supportsPollingRate ? (polling?.short ?? '8K') : '—';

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
      ...(profile.author ? { author: profile.author } : {}),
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
      author?: string;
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
    author: meta?.author ?? '',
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
// Compact Shareable Profile Codes (GAUSS-PROF1:... / GAUSS-PROF1U:...)
// ============================================================================

type CompactRgbTuple = [number, number, number, number, number, number, number, number];
/**
 * Compact Hall config tuple:
 * - 5 elements: [act, rel, rtP, rtR, rtEn] (mode=0, topDz=0, botDz=0, default socd/dks/mt/switch)
 * - 8 elements: [act, rel, rtP, rtR, rtEn, mode, topDz, botDz] (mode=0, default socd/dks/mt/switch)
 * - 13 elements: full tuple [act, rel, rtP, rtR, rtEn, mode, topDz, botDz, socd, dksAct, dksActions, mtDelay, swId]
 */
type CompactHallTuple =
  | [number, number, number, number, 0 | 1]
  | [number, number, number, number, 0 | 1, number, number, number]
  | [
      number,
      number,
      number,
      number,
      0 | 1,
      number,
      number,
      number,
      number,
      number,
      [number, number, number, number],
      number,
      number,
    ];
type CompactSlotTuple = [number, number, number, number, number];
type CompactCodeMap = Record<string, number | string>;

interface CompactProfileSharePayload {
  v: 1 | 2;
  n: string;
  a?: string;
  d?: string;
  t?: string[];
  col?: ProfileAccentColor;
  cc?: string;
  i: {
    id: number;
    fw: string;
    pt: DeviceInfo['protocolType'];
    pn: string;
    tm?: number;
    mt?: number;
    kl?: string;
  };
  s: [number, number, 0 | 1, 0 | 1, 0 | 1, number, 0 | 1, 0 | 1, 0 | 1, number];
  rgb: CompactRgbTuple;
  srgb?: CompactRgbTuple;
  /** Per-key RGB palette (6-char hex). In v2, pal[0] is majority baseline and pk stores deltas only. */
  pal?: string[];
  pk?: Record<string, number>;
  /** Hall config palette. In v2, hpal[0] is majority baseline and hk stores deltas only. */
  hpal: CompactHallTuple[];
  hk?: Record<string, number>;
  /** v2 optional run-length keyIdx ranges [[start, end], ...] when differing from catalog board defaults */
  kr?: [number, number][];
  /** Keymaps: v1 uses `b`, v2 uses `bd` (delta against board defaults) or `b` fallback */
  km?: {
    b?: CompactCodeMap;
    bd?: CompactCodeMap;
    f1?: CompactCodeMap;
    f2?: CompactCodeMap;
  };
  as?: Partial<Record<'0' | '1' | '2' | '3', CompactCodeMap>>;
  sl?: CompactSlotTuple[];
  gp?: GamepadProfileSlot;
}

interface DefaultBoardMatrixInfo {
  keyIndices: number[];
  defaultCodes: Record<number, number>;
  slots?: RongyuanMatrixSlot[];
  productName: string;
  protocolType: DeviceInfo['protocolType'];
  profileMaxTravelMm: number;
  keyLayout?: string;
}

async function resolveDefaultBoardMatrix(deviceId: number): Promise<DefaultBoardMatrixInfo | null> {
  if (deviceId === 2704) {
    const keyIndices: number[] = [];
    const defaultCodes: Record<number, number> = {};
    for (const k of UK_ISO_KEYS) {
      keyIndices.push(k.keyIdx);
      defaultCodes[k.keyIdx] = k.defaultCode >>> 0;
    }
    for (const knob of KNOB_ACTIONS) {
      keyIndices.push(knob.keyIdx);
      defaultCodes[knob.keyIdx] = knob.defaultCode >>> 0;
    }
    keyIndices.sort((a, b) => a - b);
    return {
      keyIndices,
      defaultCodes,
      productName: 'Akko MOD007S V3 HE / YOTD V2',
      protocolType: 'akko-v509',
      profileMaxTravelMm: 3.55,
    };
  }
  const boardProfile = await resolveRongyuanProfileByDevId(deviceId, true);
  if (!boardProfile) return null;
  const slots = buildSlotsFromDefaultMatrix(boardProfile.defaultMatrix);
  const keyIndices: number[] = [];
  const defaultCodes: Record<number, number> = {};
  for (const s of slots) {
    keyIndices.push(s.keyIdx);
    defaultCodes[s.keyIdx] = s.defaultCode >>> 0;
  }
  keyIndices.sort((a, b) => a - b);
  return {
    keyIndices,
    defaultCodes,
    slots,
    productName: boardProfile.displayName,
    protocolType: 'rongyuan-config',
    profileMaxTravelMm: boardProfile.travelSetting.maxTravelMm || 4.0,
    keyLayout: boardProfile.keyLayout,
  };
}

function encodeKeyRanges(sortedIndices: number[]): [number, number][] {
  if (sortedIndices.length === 0) return [];
  const ranges: [number, number][] = [];
  let start = sortedIndices[0];
  let prev = sortedIndices[0];
  for (let i = 1; i < sortedIndices.length; i++) {
    const cur = sortedIndices[i];
    if (cur === prev + 1) {
      prev = cur;
    } else {
      ranges.push([start, prev]);
      start = cur;
      prev = cur;
    }
  }
  ranges.push([start, prev]);
  return ranges;
}

function decodeKeyRanges(ranges: unknown): number[] {
  if (!Array.isArray(ranges)) return [];
  const out: number[] = [];
  for (const r of ranges) {
    if (!Array.isArray(r) || r.length < 2) continue;
    const a = Number(r[0]);
    const b = Number(r[1]);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a > b || b - a > 256) continue;
    for (let k = a; k <= b; k++) out.push(k);
  }
  return out;
}

function sameSortedNumbers(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameSlotsAsDefault(
  snapSlots: RongyuanMatrixSlot[],
  defaultSlots: RongyuanMatrixSlot[]
): boolean {
  if (snapSlots.length !== defaultSlots.length) return false;
  for (let i = 0; i < snapSlots.length; i++) {
    const a = snapSlots[i];
    const b = defaultSlots[i];
    if (a.keyIdx !== b.keyIdx || (a.defaultCode >>> 0) !== (b.defaultCode >>> 0)) {
      return false;
    }
  }
  return true;
}

function packHallTuple(cfg: KeyHallConfig): CompactHallTuple {
  const dksAct = Array.isArray(cfg.dksActions) ? cfg.dksActions : [0, 0, 0, 0];
  const d0 = dksAct[0] ?? 0;
  const d1 = dksAct[1] ?? 0;
  const d2 = dksAct[2] ?? 0;
  const d3 = dksAct[3] ?? 0;
  const isNormalDefaults =
    cfg.mode === 0 &&
    cfg.socdPartnerIdx === 0xff &&
    d0 === 0 &&
    d1 === 0 &&
    d2 === 0 &&
    d3 === 0 &&
    cfg.modTapDelay === 40 &&
    cfg.switchTypeId === 0x3f;
  if (isNormalDefaults) {
    if (cfg.topDeadzoneUnits === 0 && cfg.bottomDeadzoneUnits === 0) {
      return [
        cfg.actuationUnits,
        cfg.releaseUnits,
        cfg.rtPressUnits,
        cfg.rtReleaseUnits,
        cfg.rtEnabled ? 1 : 0,
      ];
    }
    return [
      cfg.actuationUnits,
      cfg.releaseUnits,
      cfg.rtPressUnits,
      cfg.rtReleaseUnits,
      cfg.rtEnabled ? 1 : 0,
      0,
      cfg.topDeadzoneUnits,
      cfg.bottomDeadzoneUnits,
    ];
  }
  return [
    cfg.actuationUnits,
    cfg.releaseUnits,
    cfg.rtPressUnits,
    cfg.rtReleaseUnits,
    cfg.rtEnabled ? 1 : 0,
    cfg.mode,
    cfg.topDeadzoneUnits,
    cfg.bottomDeadzoneUnits,
    cfg.socdPartnerIdx,
    cfg.dksActuationUnits,
    [d0, d1, d2, d3],
    cfg.modTapDelay,
    cfg.switchTypeId,
  ];
}

function unpackHallTuple(keyIdx: number, tuple: unknown, defaultDksUnits: number): KeyHallConfig | null {
  if (!Array.isArray(tuple) || tuple.length < 5) return null;
  const dksAct = tuple.length >= 11 && Array.isArray(tuple[10]) ? tuple[10] : [0, 0, 0, 0];
  return {
    keyIdx,
    actuationUnits: Number(tuple[0]) || 400,
    releaseUnits: Number(tuple[1]) || 400,
    rtPressUnits: Number(tuple[2]) || 40,
    rtReleaseUnits: Number(tuple[3]) || 40,
    rtEnabled: Boolean(tuple[4]),
    mode: (tuple.length >= 6 ? Number(tuple[5]) : 0) as KeyHallConfig['mode'],
    topDeadzoneUnits: tuple.length >= 7 ? Number(tuple[6]) || 0 : 0,
    bottomDeadzoneUnits: tuple.length >= 8 ? Number(tuple[7]) || 0 : 0,
    socdPartnerIdx: tuple.length >= 9 ? Number(tuple[8]) : 0xff,
    dksActuationUnits: tuple.length >= 10 ? Number(tuple[9]) || defaultDksUnits : defaultDksUnits,
    dksActions: [
      Number(dksAct[0]) || 0,
      Number(dksAct[1]) || 0,
      Number(dksAct[2]) || 0,
      Number(dksAct[3]) || 0,
    ],
    modTapDelay: tuple.length >= 12 ? Number(tuple[11]) || 40 : 40,
    switchTypeId: tuple.length >= 13 ? Number(tuple[12]) : 0x3f,
  };
}

function unpackRgbTuple(t: unknown): Partial<RgbSettings> | undefined {
  if (!Array.isArray(t) || t.length < 8) return undefined;
  return {
    mode: Number(t[0]) || 0,
    brightness: Number(t[1]) || 0,
    speed: Number(t[2]) || 0,
    colorPreset: Number(t[3]) || 0,
    direction: Number(t[4]) || 0,
    r: Number(t[5]) || 0,
    g: Number(t[6]) || 0,
    b: Number(t[7]) || 0,
  };
}

function recordsEqualNum(
  a: Record<number, number> | undefined,
  b: Record<number, number> | undefined
): boolean {
  const keysA = a ? Object.keys(a) : [];
  const keysB = b ? Object.keys(b) : [];
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if ((a as Record<string, number>)[k] !== (b as Record<string, number>)[k]) return false;
  }
  return true;
}

function decodeCodeVal(raw: number | string): number {
  if (typeof raw === 'string') return parseInt(raw, 16) >>> 0;
  return Number(raw) >>> 0;
}

function decodeCodeMap(raw: CompactCodeMap | undefined): Record<number, number> {
  const out: Record<number, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const numK = Number(k);
    if (Number.isFinite(numK)) out[numK] = decodeCodeVal(v);
  }
  return out;
}

const PROFILE_BIN_V3 = 0x03;
const PROFILE_BIN_V4 = 0x04;
const PROTOCOL_TYPES: readonly DeviceInfo['protocolType'][] = [
  'akko-v509',
  'rongyuan-config',
  'custom-v1',
  'simulator',
];
const STANDARD_TRAVEL_MULTS = [200, 1000, 100, 10] as const;

function writeRgbBin(w: BinWriter, rgb: RgbSettings): void {
  w.u8(rgb.mode);
  w.u8((rgb.brightness & 0x0f) | ((rgb.speed & 0x0f) << 4));
  w.u8((rgb.colorPreset & 0x0f) | ((rgb.direction & 0x0f) << 4));
  w.u8(rgb.r);
  w.u8(rgb.g);
  w.u8(rgb.b);
}

function readRgbBin(r: BinReader): RgbSettings {
  const mode = r.u8();
  const bs = r.u8();
  const cd = r.u8();
  return normalizeRgbSettings({
    mode,
    brightness: bs & 0x0f,
    speed: (bs >>> 4) & 0x0f,
    colorPreset: cd & 0x0f,
    direction: (cd >>> 4) & 0x0f,
    r: r.u8(),
    g: r.u8(),
    b: r.u8(),
  });
}

function writeHallConfigBin(w: BinWriter, cfg: KeyHallConfig): void {
  const dksAct = Array.isArray(cfg.dksActions) ? cfg.dksActions : [0, 0, 0, 0];
  const d0 = dksAct[0] ?? 0;
  const d1 = dksAct[1] ?? 0;
  const d2 = dksAct[2] ?? 0;
  const d3 = dksAct[3] ?? 0;
  const hasDeadzones = cfg.topDeadzoneUnits !== 0 || cfg.bottomDeadzoneUnits !== 0;
  const hasNonNormal =
    cfg.mode !== 0 ||
    cfg.socdPartnerIdx !== 0xff ||
    d0 !== 0 ||
    d1 !== 0 ||
    d2 !== 0 ||
    d3 !== 0 ||
    cfg.modTapDelay !== 40 ||
    cfg.switchTypeId !== 0x3f;
  const sameActRel = cfg.releaseUnits === cfg.actuationUnits;
  const sameRtPR = cfg.rtReleaseUnits === cfg.rtPressUnits;

  const hFlags =
    (cfg.rtEnabled ? 1 : 0) |
    (hasDeadzones ? 2 : 0) |
    (hasNonNormal ? 4 : 0) |
    (sameActRel ? 8 : 0) |
    (sameRtPR ? 16 : 0);

  w.u8(hFlags);
  w.varint(cfg.actuationUnits);
  if (!sameActRel) w.varint(cfg.releaseUnits);
  w.varint(cfg.rtPressUnits);
  if (!sameRtPR) w.varint(cfg.rtReleaseUnits);
  if (hasDeadzones) {
    w.varint(cfg.topDeadzoneUnits);
    w.varint(cfg.bottomDeadzoneUnits);
  }
  if (hasNonNormal) {
    w.u8(cfg.mode);
    w.u8(cfg.socdPartnerIdx);
    w.varint(cfg.dksActuationUnits);
    w.u8(d0 & 0xff);
    w.u8(d1 & 0xff);
    w.u8(d2 & 0xff);
    w.u8(d3 & 0xff);
    w.u8(cfg.modTapDelay);
    w.u8(cfg.switchTypeId);
  }
}

function readHallConfigBin(
  r: BinReader,
  defaultDksUnits: number,
  ver: number
): Omit<KeyHallConfig, 'keyIdx'> {
  const hFlags = r.u8();
  const rtEnabled = (hFlags & 1) !== 0;
  const hasDeadzones = (hFlags & 2) !== 0;
  const hasNonNormal = (hFlags & 4) !== 0;
  const sameActRel = (hFlags & 8) !== 0;
  const sameRtPR = (hFlags & 16) !== 0;

  const actuationUnits = r.varint();
  const releaseUnits = sameActRel ? actuationUnits : r.varint();
  const rtPressUnits = r.varint();
  const rtReleaseUnits = sameRtPR ? rtPressUnits : r.varint();
  const topDeadzoneUnits = hasDeadzones ? r.varint() : 0;
  const bottomDeadzoneUnits = hasDeadzones ? r.varint() : 0;

  let mode: KeyHallConfig['mode'] = 0;
  let socdPartnerIdx = 0xff;
  let dksActuationUnits = defaultDksUnits;
  let dksActions: [number, number, number, number] = [0, 0, 0, 0];
  let modTapDelay = 40;
  let switchTypeId = 0x3f;

  if (hasNonNormal) {
    mode = r.u8() as KeyHallConfig['mode'];
    socdPartnerIdx = r.u8();
    dksActuationUnits = r.varint();
    if (ver >= PROFILE_BIN_V4) {
      dksActions = [r.u8(), r.u8(), r.u8(), r.u8()];
    } else {
      const packedDks = r.u8();
      dksActions = [
        packedDks & 3,
        (packedDks >>> 2) & 3,
        (packedDks >>> 4) & 3,
        (packedDks >>> 6) & 3,
      ];
    }
    modTapDelay = r.u8();
    switchTypeId = r.u8();
  }

  return {
    actuationUnits,
    releaseUnits,
    rtPressUnits,
    rtReleaseUnits,
    rtEnabled,
    mode,
    topDeadzoneUnits,
    bottomDeadzoneUnits,
    socdPartnerIdx,
    dksActuationUnits,
    dksActions,
    modTapDelay,
    switchTypeId,
  };
}

function writeCodeMapBin(w: BinWriter, entries: [number, number][]): void {
  w.varint(entries.length);
  for (const [keyIdx, code] of entries) {
    w.u8(keyIdx);
    w.varint(code >>> 0);
  }
}

function readCodeMapBin(r: BinReader): Record<number, number> {
  const count = r.varint();
  const out: Record<number, number> = {};
  for (let i = 0; i < count; i++) {
    const keyIdx = r.u8();
    out[keyIdx] = r.varint() >>> 0;
  }
  return out;
}

function writePerKeyRgbBin(w: BinWriter, keyIndices: number[], perKeyRgb: Record<number, RgbColor>): void {
  const rgbList: RgbColor[] = keyIndices.map((k) => perKeyRgb[k] ?? { r: 0, g: 0, b: 0 });
  const counts = new Map<number, number>();
  for (const c of rgbList) {
    const k = (c.r << 16) | (c.g << 8) | c.b;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const pal = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const palMap = new Map<number, number>(pal.map((k, i) => [k, i]));
  const indices = rgbList.map((c) => palMap.get((c.r << 16) | (c.g << 8) | c.b) ?? 0);

  // Pick smallest raw encoding: 0=sparse majority, 1=packed 4/8-bit, 2=planar delta RGB
  const sparsePairs: [number, number][] = [];
  for (let i = 0; i < indices.length; i++) {
    if (indices[i] !== 0) sparsePairs.push([i, indices[i]]);
  }
  const canPalette = pal.length <= 255;
  const sparseBytes = canPalette ? 2 + pal.length * 3 + sparsePairs.length * 2 : Infinity;
  const packedBytes = canPalette
    ? 2 + pal.length * 3 + (pal.length <= 16 ? Math.ceil(indices.length / 2) : indices.length)
    : Infinity;
  const planarBytes = 1 + rgbList.length * 3;

  if (sparseBytes <= packedBytes && sparseBytes <= planarBytes) {
    w.u8(0);
    w.u8(pal.length);
    for (const c of pal) {
      w.u8((c >>> 16) & 0xff);
      w.u8((c >>> 8) & 0xff);
      w.u8(c & 0xff);
    }
    w.varint(sparsePairs.length);
    for (const [slotPos, palIdx] of sparsePairs) {
      w.u8(slotPos);
      w.u8(palIdx);
    }
  } else if (packedBytes <= planarBytes) {
    w.u8(1);
    w.u8(pal.length);
    for (const c of pal) {
      w.u8((c >>> 16) & 0xff);
      w.u8((c >>> 8) & 0xff);
      w.u8(c & 0xff);
    }
    if (pal.length <= 16) {
      for (let i = 0; i < indices.length; i += 2) {
        w.u8(((indices[i] & 0x0f) << 4) | ((indices[i + 1] ?? 0) & 0x0f));
      }
    } else {
      for (const idx of indices) w.u8(idx);
    }
  } else {
    w.u8(2);
    const channels: ('r' | 'g' | 'b')[] = ['r', 'g', 'b'];
    for (const ch of channels) {
      let prev = 0;
      for (const rgb of rgbList) {
        w.u8((rgb[ch] - prev) & 0xff);
        prev = rgb[ch];
      }
    }
  }
}

function readPerKeyRgbBin(r: BinReader, keyIndices: number[]): Record<number, RgbColor> {
  const mode = r.u8();
  const out: Record<number, RgbColor> = {};
  const n = keyIndices.length;

  if (mode === 0 || mode === 1) {
    const palLen = r.u8();
    const pal: RgbColor[] = [];
    for (let i = 0; i < palLen; i++) {
      pal.push({ r: r.u8(), g: r.u8(), b: r.u8() });
    }
    if (mode === 0) {
      const base = pal[0] ?? { r: 0, g: 0, b: 0 };
      for (const k of keyIndices) out[k] = { ...base };
      const count = r.varint();
      for (let i = 0; i < count; i++) {
        const pos = r.u8();
        const palIdx = r.u8();
        if (pos < n && pal[palIdx]) {
          out[keyIndices[pos]] = { ...pal[palIdx] };
        }
      }
    } else if (palLen <= 16) {
      for (let i = 0; i < n; i += 2) {
        const packed = r.u8();
        out[keyIndices[i]] = { ...(pal[(packed >>> 4) & 0x0f] ?? { r: 0, g: 0, b: 0 }) };
        if (i + 1 < n) {
          out[keyIndices[i + 1]] = { ...(pal[packed & 0x0f] ?? { r: 0, g: 0, b: 0 }) };
        }
      }
    } else {
      for (let i = 0; i < n; i++) {
        out[keyIndices[i]] = { ...(pal[r.u8()] ?? { r: 0, g: 0, b: 0 }) };
      }
    }
  } else if (mode === 2) {
    const chData: [number[], number[], number[]] = [[], [], []];
    for (let ch = 0; ch < 3; ch++) {
      let prev = 0;
      for (let i = 0; i < n; i++) {
        prev = (prev + r.u8()) & 0xff;
        chData[ch].push(prev);
      }
    }
    for (let i = 0; i < n; i++) {
      out[keyIndices[i]] = { r: chData[0][i], g: chData[1][i], b: chData[2][i] };
    }
  }
  return out;
}

/**
 * Encodes a LocalProfile into an ultra-compact, paste-friendly share code (`GAUSS-PROF1:...`).
 * Uses v3 binary encoding with catalog board reconstruction, delta-encoded base keymaps,
 * majority-baseline Hall & per-key RGB palettes, and deflate-raw compression.
 */
export async function encodeProfileShareCode(profile: LocalProfile): Promise<string> {
  const snap = profile.snapshot;
  const deviceId = snap.info.deviceId ?? 2704;
  const boardDefaults = await resolveDefaultBoardMatrix(deviceId);

  // Deduplicate Hall key configs via frequency-sorted palette (hpal[0] = majority baseline)
  const rawHallEntries: { keyIdx: number; sig: string; cfg: KeyHallConfig }[] = [];
  const hallCounts = new Map<string, { cfg: KeyHallConfig; count: number }>();
  for (const cfg of Object.values(snap.keys ?? {})) {
    const sig = JSON.stringify(packHallTuple(cfg));
    rawHallEntries.push({ keyIdx: cfg.keyIdx, sig, cfg });
    const prev = hallCounts.get(sig);
    if (prev) prev.count += 1;
    else hallCounts.set(sig, { cfg, count: 1 });
  }
  const sortedHallPalette = [...hallCounts.entries()].sort((a, b) => b[1].count - a[1].count);
  const hpalCfgs = sortedHallPalette.map(([, v]) => v.cfg);
  const hpalIdx = new Map<string, number>(sortedHallPalette.map(([sig], idx) => [sig, idx]));

  const hkDeltas: [number, number][] = [];
  const keyIndices = rawHallEntries.map((e) => e.keyIdx).sort((a, b) => a - b);
  for (const entry of rawHallEntries) {
    const idx = hpalIdx.get(entry.sig) ?? 0;
    if (idx !== 0) hkDeltas.push([entry.keyIdx, idx]);
  }
  const kr =
    !boardDefaults || !sameSortedNumbers(keyIndices, boardDefaults.keyIndices)
      ? encodeKeyRanges(keyIndices)
      : undefined;

  // Check if perKeyRgb has any non-black color
  let hasPerKeyRgb = false;
  for (const c of Object.values(snap.perKeyRgb ?? {})) {
    if (c && typeof c === 'object' && (c.r > 0 || c.g > 0 || c.b > 0)) {
      hasPerKeyRgb = true;
      break;
    }
  }

  // Delta-encode base keymap against board defaults when available
  const kmFullBase: [number, number][] = [];
  const kmDeltaBase: [number, number][] = [];
  if (boardDefaults) {
    for (const [k, v] of Object.entries(snap.keymaps?.base ?? {})) {
      const keyIdx = Number(k);
      const code = Number(v) >>> 0;
      if (boardDefaults.defaultCodes[keyIdx] !== code) {
        kmDeltaBase.push([keyIdx, code]);
      }
    }
  } else {
    for (const [k, v] of Object.entries(snap.keymaps?.base ?? {})) {
      kmFullBase.push([Number(k), Number(v) >>> 0]);
    }
  }
  const nonZeroPairs = (map: Record<number, number> | undefined): [number, number][] => {
    const out: [number, number][] = [];
    if (!map) return out;
    for (const [k, v] of Object.entries(map)) {
      const num = Number(v) >>> 0;
      if (num !== 0) out.push([Number(k), num]);
    }
    return out;
  };
  const kmFn1 = nonZeroPairs(snap.keymaps?.fn1);
  const kmFn2 = nonZeroPairs(snap.keymaps?.fn2);
  const kmFlags =
    (kmFullBase.length > 0 ? 1 : 0) |
    (kmDeltaBase.length > 0 ? 2 : 0) |
    (kmFn1.length > 0 ? 4 : 0) |
    (kmFn2.length > 0 ? 8 : 0);

  const as0: [number, number][] =
    snap.actionSlots?.[0] && !recordsEqualNum(snap.actionSlots[0], snap.keymaps?.base)
      ? Object.entries(snap.actionSlots[0]).map(([k, v]) => [Number(k), Number(v) >>> 0])
      : [];
  const as1 = nonZeroPairs(snap.actionSlots?.[1]);
  const as2 = nonZeroPairs(snap.actionSlots?.[2]);
  const as3 = nonZeroPairs(snap.actionSlots?.[3]);
  const asFlags =
    (as0.length > 0 ? 1 : 0) |
    (as1.length > 0 ? 2 : 0) |
    (as2.length > 0 ? 4 : 0) |
    (as3.length > 0 ? 8 : 0);

  const needsCustomSlots =
    Array.isArray(snap.slots) &&
    snap.slots.length > 0 &&
    (!boardDefaults?.slots || !sameSlotsAsDefault(snap.slots, boardDefaults.slots));

  const tmVal = snap.info.travelMultiplier ?? 200;
  const tmStdIdx = STANDARD_TRAVEL_MULTS.indexOf(tmVal as (typeof STANDARD_TRAVEL_MULTS)[number]);
  const hasCustomInfo =
    !boardDefaults ||
    tmStdIdx === -1 ||
    (snap.info.productName && snap.info.productName !== boardDefaults.productName) ||
    (typeof snap.info.profileMaxTravelMm === 'number' &&
      Math.abs(snap.info.profileMaxTravelMm - boardDefaults.profileMaxTravelMm) > 0.01);

  const customColorRgb = profile.customColor ? hexToRgbColor(profile.customColor) : null;
  const accentIdx = Math.max(0, PROFILE_ACCENT_COLORS.indexOf(profile.color));
  const fw = snap.info.firmwareVersion ?? '';
  const hasFwVersion = Boolean(fw && !(deviceId === 2704 && fw === 'V509'));

  const flags =
    (hasCustomInfo ? 1 : 0) |
    (customColorRgb ? 2 : 0) |
    (snap.sideRgb ? 4 : 0) |
    (hasPerKeyRgb ? 8 : 0) |
    (kr && kr.length > 0 ? 16 : 0) |
    (kmFlags !== 0 ? 32 : 0) |
    (asFlags !== 0 ? 64 : 0) |
    (needsCustomSlots ? 128 : 0) |
    (profile.gamepadProfile ? 256 : 0) |
    (hasFwVersion ? 512 : 0) |
    ((accentIdx & 7) << 10) |
    (((tmStdIdx >= 0 ? tmStdIdx : 0) & 3) << 13);

  const w = new BinWriter();
  w.u8(PROFILE_BIN_V4);
  w.u16(deviceId);
  w.u16(flags);

  w.str(profile.name);
  w.str(profile.author ?? '');
  w.str(profile.notes ?? '');
  w.u8(Math.min(255, profile.tags.length));
  for (const tag of profile.tags) w.str(tag);

  if (customColorRgb) {
    w.u8(customColorRgb.r);
    w.u8(customColorRgb.g);
    w.u8(customColorRgb.b);
  }
  if (hasFwVersion) {
    w.str(fw);
  }
  if (hasCustomInfo) {
    const ptIdx = Math.max(0, PROTOCOL_TYPES.indexOf(snap.info.protocolType));
    w.u8(ptIdx);
    w.str(snap.info.productName ?? '');
    w.varint(tmVal);
    w.u16(Math.round((snap.info.profileMaxTravelMm ?? 4.0) * 100));
    w.str(snap.info.keyLayout ?? '');
  }

  const st = snap.settings;
  w.u8((st.profile & 3) | ((st.pollingRateCode & 0x3f) << 2));
  w.u8(
    (st.osMode === 'mac' ? 1 : 0) |
      (st.activeFnLayer === 1 ? 2 : 0) |
      (st.antiJitter ? 4 : 0) |
      (st.wasdArrowSwap ? 8 : 0) |
      (st.ledPowerOff ? 16 : 0) |
      (st.winLock ? 32 : 0)
  );
  w.u8(st.stabilizerLevel);
  w.u8(st.debounceMisc);

  writeRgbBin(w, snap.rgb);
  if (snap.sideRgb) writeRgbBin(w, snap.sideRgb);

  if (kr && kr.length > 0) {
    w.u8(kr.length);
    for (const [start, end] of kr) {
      w.u8(start);
      w.u8(end);
    }
  }

  w.varint(hpalCfgs.length);
  for (const cfg of hpalCfgs) writeHallConfigBin(w, cfg);

  w.varint(hkDeltas.length);
  for (const [keyIdx, palIdx] of hkDeltas) {
    w.u8(keyIdx);
    w.varint(palIdx);
  }

  if (hasPerKeyRgb) {
    writePerKeyRgbBin(w, keyIndices, snap.perKeyRgb ?? {});
  }

  if (kmFlags !== 0) {
    w.u8(kmFlags);
    if (kmFlags & 1) writeCodeMapBin(w, kmFullBase);
    if (kmFlags & 2) writeCodeMapBin(w, kmDeltaBase);
    if (kmFlags & 4) writeCodeMapBin(w, kmFn1);
    if (kmFlags & 8) writeCodeMapBin(w, kmFn2);
  }

  if (asFlags !== 0) {
    w.u8(asFlags);
    if (asFlags & 1) writeCodeMapBin(w, as0);
    if (asFlags & 2) writeCodeMapBin(w, as1);
    if (asFlags & 4) writeCodeMapBin(w, as2);
    if (asFlags & 8) writeCodeMapBin(w, as3);
  }

  if (needsCustomSlots && snap.slots) {
    w.varint(snap.slots.length);
    for (const sl of snap.slots) {
      w.u8(sl.keyIdx);
      w.u8(sl.col);
      w.u8(sl.row);
      w.varint(sl.defaultCode >>> 0);
      w.u8(sl.hidUsage);
    }
  }

  if (profile.gamepadProfile) {
    w.str(JSON.stringify(profile.gamepadProfile));
  }

  const raw = w.finish();
  const compressed = await deflateBytes(raw);
  if (compressed && compressed.length < raw.length) {
    return `GAUSS-PROF1:${bytesToBase64Url(compressed)}`;
  }
  return `GAUSS-PROF1U:${bytesToBase64Url(raw)}`;
}

async function decodeProfileBinaryV3(bytes: Uint8Array): Promise<LocalProfile> {
  const r = new BinReader(bytes);
  const ver = r.u8();
  if (ver !== PROFILE_BIN_V3 && ver !== PROFILE_BIN_V4) {
    throw new Error('Corrupted Gauss profile share code');
  }
  const deviceId = r.u16();
  const flags = r.u16();

  const hasCustomInfo = (flags & 1) !== 0;
  const hasCustomColor = (flags & 2) !== 0;
  const hasSideRgb = (flags & 4) !== 0;
  const hasPerKeyRgb = (flags & 8) !== 0;
  const hasKeyRanges = (flags & 16) !== 0;
  const hasKeymaps = (flags & 32) !== 0;
  const hasActionSlots = (flags & 64) !== 0;
  const hasCustomSlots = (flags & 128) !== 0;
  const hasGamepad = (flags & 256) !== 0;
  const hasFwVersion = (flags & 512) !== 0;
  const accentIdx = (flags >>> 10) & 7;
  const tmStdIdx = (flags >>> 13) & 3;

  const boardDefaults = await resolveDefaultBoardMatrix(deviceId);

  const name = r.str();
  const author = r.str();
  const notes = r.str();
  const tagCount = r.u8();
  const tags: string[] = [];
  for (let i = 0; i < tagCount; i++) tags.push(r.str());

  let customColor: string | undefined;
  if (hasCustomColor) {
    customColor = rgbColorToHex({ r: r.u8(), g: r.u8(), b: r.u8() });
  }

  const firmwareVersion = hasFwVersion ? r.str() : deviceId === 2704 ? 'V509' : '';

  let protocolType: DeviceInfo['protocolType'] = boardDefaults?.protocolType ?? 'akko-v509';
  let productName = boardDefaults?.productName ?? `Board #${deviceId}`;
  let travelMultiplier: number = STANDARD_TRAVEL_MULTS[tmStdIdx] ?? 200;
  let profileMaxTravelMm: number = boardDefaults?.profileMaxTravelMm ?? 4.0;
  let keyLayout: string | undefined = boardDefaults?.keyLayout;

  if (hasCustomInfo) {
    protocolType = PROTOCOL_TYPES[r.u8()] ?? 'akko-v509';
    productName = r.str() || productName;
    const tm = r.varint();
    if (tm > 0) travelMultiplier = tm;
    const mt100 = r.u16();
    if (mt100 > 0) profileMaxTravelMm = mt100 / 100;
    const kl = r.str();
    if (kl) keyLayout = kl;
  }

  const stByte0 = r.u8();
  const stByte1 = r.u8();
  const stabilizerLevel = r.u8();
  const debounceMisc = r.u8();

  const rgb = readRgbBin(r);
  const sideRgb = hasSideRgb ? readRgbBin(r) : undefined;

  let keyIndices: number[] = [];
  if (hasKeyRanges) {
    const rangeCount = r.u8();
    const ranges: [number, number][] = [];
    for (let i = 0; i < rangeCount; i++) {
      ranges.push([r.u8(), r.u8()]);
    }
    keyIndices = decodeKeyRanges(ranges);
  } else if (boardDefaults) {
    keyIndices = [...boardDefaults.keyIndices];
  }

  const defaultDksUnits = Math.round(1.0 * travelMultiplier);
  const hpalLen = r.varint();
  const hpal: Omit<KeyHallConfig, 'keyIdx'>[] = [];
  for (let i = 0; i < hpalLen; i++) {
    hpal.push(readHallConfigBin(r, defaultDksUnits, ver));
  }

  const hkDeltaCount = r.varint();
  const hkDeltas = new Map<number, number>();
  const idxSet = new Set<number>(keyIndices);
  for (let i = 0; i < hkDeltaCount; i++) {
    const keyIdx = r.u8();
    const palIdx = r.varint();
    hkDeltas.set(keyIdx, palIdx);
    idxSet.add(keyIdx);
  }
  keyIndices = [...idxSet].sort((a, b) => a - b);

  const keys: Record<number, KeyHallConfig> = {};
  for (const keyIdx of keyIndices) {
    const palIdx = hkDeltas.get(keyIdx) ?? 0;
    const cfg = hpal[palIdx] ?? hpal[0];
    if (cfg) keys[keyIdx] = { keyIdx, ...cfg, dksActions: [...cfg.dksActions] };
  }

  const perKeyRgb = hasPerKeyRgb ? readPerKeyRgbBin(r, keyIndices) : {};

  let baseMap: Record<number, number> = boardDefaults ? { ...boardDefaults.defaultCodes } : {};
  let fn1Map: Record<number, number> = {};
  let fn2Map: Record<number, number> = {};
  if (hasKeymaps) {
    const kmFlags = r.u8();
    if (kmFlags & 1) baseMap = readCodeMapBin(r);
    if (kmFlags & 2) {
      const deltas = readCodeMapBin(r);
      for (const [k, v] of Object.entries(deltas)) {
        baseMap[Number(k)] = v;
      }
    }
    if (kmFlags & 4) fn1Map = readCodeMapBin(r);
    if (kmFlags & 8) fn2Map = readCodeMapBin(r);
  }

  let as0: Record<number, number> | null = null;
  let as1: Record<number, number> = {};
  let as2: Record<number, number> = {};
  let as3: Record<number, number> = {};
  if (hasActionSlots) {
    const asFlags = r.u8();
    if (asFlags & 1) as0 = readCodeMapBin(r);
    if (asFlags & 2) as1 = readCodeMapBin(r);
    if (asFlags & 4) as2 = readCodeMapBin(r);
    if (asFlags & 8) as3 = readCodeMapBin(r);
  }

  let slots: RongyuanMatrixSlot[] | undefined = boardDefaults?.slots;
  if (hasCustomSlots) {
    const count = r.varint();
    slots = [];
    for (let i = 0; i < count; i++) {
      const keyIdx = r.u8();
      const col = r.u8();
      const row = r.u8();
      const defaultCode = r.varint() >>> 0;
      const hidUsage = r.u8();
      slots.push({
        keyIdx,
        col,
        row,
        defaultCode,
        hidUsage,
        label: formatAkkoKeycode(defaultCode),
      });
    }
  }

  let gamepadProfile: GamepadProfileSlot | undefined;
  if (hasGamepad) {
    try {
      gamepadProfile = JSON.parse(r.str()) as GamepadProfileSlot;
    } catch {
      gamepadProfile = undefined;
    }
  }

  const snap: KeyboardSnapshot = {
    info: {
      deviceId,
      firmwareVersion,
      protocolType,
      productName,
      travelMultiplier,
      profileMaxTravelMm,
      ...(keyLayout ? { keyLayout } : {}),
    },
    settings: {
      profile: stByte0 & 3,
      pollingRateCode: (stByte0 >>> 2) & 0x3f,
      osMode: (stByte1 & 1) !== 0 ? 'mac' : 'win',
      activeFnLayer: (stByte1 & 2) !== 0 ? 1 : 0,
      antiJitter: (stByte1 & 4) !== 0,
      wasdArrowSwap: (stByte1 & 8) !== 0,
      ledPowerOff: (stByte1 & 16) !== 0,
      winLock: (stByte1 & 32) !== 0,
      stabilizerLevel,
      debounceMisc,
    },
    rgb,
    ...(sideRgb ? { sideRgb } : {}),
    perKeyRgb,
    keys,
    keymaps: { base: baseMap, fn1: fn1Map, fn2: fn2Map },
    actionSlots: {
      0: as0 ?? { ...baseMap },
      1: as1,
      2: as2,
      3: as3,
    },
    ...(slots && slots.length > 0 ? { slots } : {}),
  };

  const normalized = normalizeLocalProfile({
    id: makeProfileId(),
    name: name || 'Shared Profile',
    author,
    notes,
    tags,
    color: PROFILE_ACCENT_COLORS[accentIdx] ?? 'amber',
    customColor,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    schemaVersion: 1,
    snapshot: snap,
    gamepadProfile,
  });

  if (!normalized) {
    throw new Error('Share code contains no valid profile data');
  }
  return normalized;
}

/**
 * Decodes a `GAUSS-PROF1:...` / `GAUSS-PROF1U:...` share code (v3 binary, v1/v2 JSON,
 * or raw exported JSON) into a normalized `LocalProfile`.
 */
export async function decodeProfileShareCode(rawInput: string): Promise<LocalProfile> {
  const trimmed = rawInput.trim();
  if (!trimmed) throw new Error('Paste a Gauss profile share code or JSON');

  if (trimmed.startsWith('{')) {
    return parseImportedLocalProfile(trimmed);
  }

  if (trimmed.startsWith('GAUSS-RGB1:') || trimmed.startsWith('GAUSS-RGB1U:')) {
    throw new Error('This is a Lighting Gallery share code (GAUSS-RGB1). Paste it in Lighting → Gallery instead.');
  }

  let payloadBytes: Uint8Array;
  if (trimmed.startsWith('GAUSS-PROF1:')) {
    const b64 = trimmed.slice('GAUSS-PROF1:'.length).replace(/\s+/g, '');
    payloadBytes = await inflateBytes(base64UrlToBytes(b64));
  } else if (trimmed.startsWith('GAUSS-PROF1U:')) {
    const b64 = trimmed.slice('GAUSS-PROF1U:'.length).replace(/\s+/g, '');
    payloadBytes = base64UrlToBytes(b64);
  } else {
    throw new Error('Unrecognized share code format (expected GAUSS-PROF1:...)');
  }

  if (
    payloadBytes.length > 0 &&
    (payloadBytes[0] === PROFILE_BIN_V3 || payloadBytes[0] === PROFILE_BIN_V4)
  ) {
    return decodeProfileBinaryV3(payloadBytes);
  }

  const jsonStr = new TextDecoder().decode(payloadBytes);
  const compact = JSON.parse(jsonStr) as Partial<CompactProfileSharePayload>;
  if (
    !compact ||
    (compact.v !== 1 && compact.v !== 2) ||
    !compact.i ||
    !Array.isArray(compact.s) ||
    !Array.isArray(compact.hpal) ||
    compact.hpal.length === 0
  ) {
    throw new Error('Corrupted Gauss profile share code');
  }

  const deviceId = Number(compact.i.id) || 2704;
  const travelMult =
    typeof compact.i.tm === 'number' && compact.i.tm > 0 ? compact.i.tm : 200;
  const defaultDksUnits = Math.round(1.0 * travelMult);
  const boardDefaults = compact.v === 2 ? await resolveDefaultBoardMatrix(deviceId) : null;

  const keys: Record<number, KeyHallConfig> = {};
  let resolvedKeyIndices: number[] = [];

  if (compact.v === 1) {
    if (!compact.hk || typeof compact.hk !== 'object') {
      throw new Error('Corrupted Gauss profile share code');
    }
    for (const [kStr, palIdx] of Object.entries(compact.hk)) {
      const keyIdx = Number(kStr);
      if (!Number.isFinite(keyIdx)) continue;
      const cfg = unpackHallTuple(keyIdx, compact.hpal[Number(palIdx)], defaultDksUnits);
      if (cfg) {
        keys[keyIdx] = cfg;
        resolvedKeyIndices.push(keyIdx);
      }
    }
  } else {
    const idxSet = new Set<number>(
      compact.kr ? decodeKeyRanges(compact.kr) : (boardDefaults?.keyIndices ?? [])
    );
    if (compact.hk && typeof compact.hk === 'object') {
      for (const kStr of Object.keys(compact.hk)) {
        const keyIdx = Number(kStr);
        if (Number.isFinite(keyIdx)) idxSet.add(keyIdx);
      }
    }
    resolvedKeyIndices = [...idxSet].sort((a, b) => a - b);
    for (const keyIdx of resolvedKeyIndices) {
      const palIdx =
        compact.hk && Object.prototype.hasOwnProperty.call(compact.hk, String(keyIdx))
          ? Number(compact.hk[String(keyIdx)])
          : 0;
      const cfg = unpackHallTuple(keyIdx, compact.hpal[palIdx], defaultDksUnits);
      if (cfg) keys[keyIdx] = cfg;
    }
  }

  const perKeyRgb: Record<number, RgbColor> = {};
  if (Array.isArray(compact.pal) && compact.pal.length > 0) {
    if (compact.v === 2) {
      const baseColor = hexToRgbColor(compact.pal[0]);
      if (baseColor) {
        for (const keyIdx of resolvedKeyIndices) {
          perKeyRgb[keyIdx] = { ...baseColor };
        }
      }
    }
    if (compact.pk && typeof compact.pk === 'object') {
      for (const [kStr, idx] of Object.entries(compact.pk)) {
        const keyIdx = Number(kStr);
        const hex = compact.pal[Number(idx)];
        const parsed = typeof hex === 'string' ? hexToRgbColor(hex) : null;
        if (Number.isFinite(keyIdx) && parsed) {
          perKeyRgb[keyIdx] = parsed;
        }
      }
    }
  }

  let baseMap: Record<number, number>;
  if (compact.v === 2 && boardDefaults && !compact.km?.b) {
    baseMap = { ...boardDefaults.defaultCodes };
    if (compact.km?.bd) {
      for (const [k, v] of Object.entries(compact.km.bd)) {
        const numK = Number(k);
        if (Number.isFinite(numK)) baseMap[numK] = decodeCodeVal(v);
      }
    }
  } else {
    baseMap = decodeCodeMap(compact.km?.b);
  }
  const fn1Map = decodeCodeMap(compact.km?.f1);
  const fn2Map = decodeCodeMap(compact.km?.f2);

  let slots: RongyuanMatrixSlot[] | undefined;
  if (Array.isArray(compact.sl) && compact.sl.length > 0) {
    slots = compact.sl
      .filter((t): t is CompactSlotTuple => Array.isArray(t) && t.length >= 5)
      .map((t) => {
        const defaultCode = Number(t[3]) >>> 0;
        return {
          keyIdx: Number(t[0]) || 0,
          col: Number(t[1]) || 0,
          row: Number(t[2]) || 0,
          defaultCode,
          hidUsage: Number(t[4]) || 0,
          label: formatAkkoKeycode(defaultCode),
        };
      });
  } else if (boardDefaults?.slots) {
    slots = boardDefaults.slots;
  }

  const s = compact.s;
  const sideRgbParsed = compact.srgb ? unpackRgbTuple(compact.srgb) : undefined;
  const snap: KeyboardSnapshot = {
    info: {
      deviceId,
      firmwareVersion: typeof compact.i.fw === 'string' ? compact.i.fw : 'V509',
      protocolType: compact.i.pt || 'akko-v509',
      productName: typeof compact.i.pn === 'string' ? compact.i.pn : 'Akko MOD007S V3 HE / YOTD V2',
      ...(typeof compact.i.tm === 'number' ? { travelMultiplier: compact.i.tm } : {}),
      ...(typeof compact.i.mt === 'number' ? { profileMaxTravelMm: compact.i.mt } : {}),
      ...(typeof compact.i.kl === 'string' ? { keyLayout: compact.i.kl } : {}),
    },
    settings: {
      profile: (Number(s[0]) || 0) & 3,
      pollingRateCode: Number(s[1]) || 0,
      osMode: s[2] ? 'mac' : 'win',
      activeFnLayer: s[3] ? 1 : 0,
      antiJitter: Boolean(s[4]),
      stabilizerLevel: Number(s[5]) || 0,
      wasdArrowSwap: Boolean(s[6]),
      ledPowerOff: Boolean(s[7]),
      winLock: Boolean(s[8]),
      debounceMisc: Number(s[9]) || 0,
    },
    rgb: normalizeRgbSettings(unpackRgbTuple(compact.rgb)),
    ...(sideRgbParsed ? { sideRgb: normalizeRgbSettings(sideRgbParsed) } : {}),
    perKeyRgb,
    keys,
    keymaps: {
      base: baseMap,
      fn1: fn1Map,
      fn2: fn2Map,
    },
    actionSlots: {
      0: compact.as?.['0'] ? decodeCodeMap(compact.as['0']) : { ...baseMap },
      1: decodeCodeMap(compact.as?.['1']),
      2: decodeCodeMap(compact.as?.['2']),
      3: decodeCodeMap(compact.as?.['3']),
    },
    ...(slots && slots.length > 0 ? { slots } : {}),
  };

  const normalized = normalizeLocalProfile({
    id: makeProfileId(),
    name: compact.n ?? 'Shared Profile',
    author: compact.a ?? '',
    notes: compact.d ?? '',
    tags: compact.t ?? [],
    color: compact.col ?? 'amber',
    customColor: normalizeHexColor(compact.cc),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    schemaVersion: 1,
    snapshot: snap,
    gamepadProfile: compact.gp,
  });

  if (!normalized) {
    throw new Error('Share code contains no valid profile data');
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
    if (sourceSocdKeys > 0 && targetCaps?.supportsSocd === false) {
      cannotTransfer.push('SOCD — not supported on this keyboard firmware');
    } else if (droppedSocdPairs > 0) {
      cannotTransfer.push(
        `${droppedSocdPairs} SOCD binding(s) whose partner key does not exist on this layout`
      );
    } else if (sourceSocdKeys > 0 && !isSameBoard) {
      adaptations.push('SOCD partner indices auto-remapped to target layout');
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

  const srcMtTickMs = compat.sourceDeviceId === 2704 ? 5 : 10;
  const dstMtTickMs =
    targetCaps?.modTapTickMs ?? (targetSnap.info?.deviceId === 2704 ? 5 : 10);
  const scaledModTapDelay =
    srcMtTickMs === dstMtTickMs
      ? sourceCfg.modTapDelay
      : Math.max(1, Math.min(255, Math.round((sourceCfg.modTapDelay * srcMtTickMs) / dstMtTickMs)));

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
    modTapDelay: scaledModTapDelay,
  };

  const normalized = normalizeKeyHallConfig(scaled, dstMult, targetMaxTravelMm);

  // Capability & cross-board safety guards
  if (targetCaps?.supportsTopDeadzone === false) {
    normalized.topDeadzoneUnits = baseTargetCfg.topDeadzoneUnits;
  }

  if (normalized.mode === 7) {
    if (targetCaps?.supportsSocd === false) {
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
