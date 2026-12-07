import {
  describeBoardLayout,
  getPreviewLayoutGeometry,
  normalizeCanonicalLayoutId,
  type LightingFormFactor,
} from '../data/keyboardLayouts';
import type { BoardLayoutDef, PhysicalKeyDef, PhysicalLayout } from '../data/ukIsoLayout';
import {
  hasNativeBackend,
  loadLightingGalleryNative,
  saveLightingGalleryNative,
} from './desktopHid';
import { hexToRgbColor, normalizeHexColor, rgbColorToHex } from './profileLibrary';
import {
  BinReader,
  BinWriter,
  base64UrlToBytes,
  bytesToBase64Url,
  deflateBytes,
  inflateBytes,
} from './shareCodec';
import type { RgbColor } from './types';

export const LIGHTING_GALLERY_STORAGE_KEY = 'gauss-lighting-gallery-v1';

export const PRESET_LIGHTING_TAGS: readonly string[] = [
  'FPS',
  'MOBA',
  'Gradient',
  'Minimal',
  'Aesthetic',
  'Work',
] as const;

export interface SavedLightingLayout {
  id: string;
  schemaVersion: 1;
  name: string;
  author: string;
  notes: string;
  tags: string[];
  layoutId: string;
  layoutLabel: string;
  formFactor: LightingFormFactor;
  physicalLayout: PhysicalLayout;
  /** Canonical key token (e.g. "KeyW", "Escape", "code:0000010a") -> "#rrggbb" */
  colors: Record<string, string>;
  /** Optional physical-position fallback ("x*100,y*100" -> "#rrggbb") for alternate nav keys */
  posColors?: Record<string, string>;
  createdAt: number;
  updatedAt: number;
  /** Runtime-only flag for built-in starter presets (never persisted to disk) */
  builtIn?: boolean;
}

export interface LightingGalleryStore {
  version: 1;
  items: SavedLightingLayout[];
}

export type LightingLayoutCompatibility = 'exact' | 'same-layout' | 'partial';

export interface ResolvedLightingApply {
  perKeyRgb: Record<number, RgbColor>;
  matchedCount: number;
  totalKeys: number;
  compatibility: LightingLayoutCompatibility;
}

export function makeLightingLayoutId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rgb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function sanitizeLightingName(raw: string, fallback = 'Untitled Lighting'): string {
  const clean = raw.trim().slice(0, 42);
  return clean || fallback;
}

export function sanitizeLightingAuthor(raw: string): string {
  return raw.trim().slice(0, 32);
}

export function sanitizeLightingTags(tags: string[]): string[] {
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

export function formatPosKey(x: number, y: number): string {
  return `${Math.round(x * 100)},${Math.round(y * 100)}`;
}

function parsePosKey(raw: string): { x: number; y: number } | null {
  const parts = raw.split(',');
  if (parts.length !== 2) return null;
  const x = Number(parts[0]);
  const y = Number(parts[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

/**
 * Assigns a deterministic, layout-independent canonical token to every physical key
 * on a board so per-key lighting layouts transfer cleanly across different keyboard
 * models that share the same physical layout (regardless of firmware matrix keyIdx).
 */
export function buildCanonicalKeyTokens(keys: readonly PhysicalKeyDef[]): Map<number, string> {
  const sorted = [...keys].sort((a, b) => a.y - b.y || a.x - b.x || a.keyIdx - b.keyIdx);
  const counts = new Map<string, number>();
  const map = new Map<number, string>();
  for (const k of sorted) {
    const base = k.domCode
      ? k.domCode
      : `code:${(k.defaultCode >>> 0).toString(16).padStart(8, '0')}`;
    const n = (counts.get(base) ?? 0) + 1;
    counts.set(base, n);
    map.set(k.keyIdx, n === 1 ? base : `${base}#${n}`);
  }
  return map;
}

export function getLayoutCompatibility(
  layout: Pick<SavedLightingLayout, 'layoutId' | 'formFactor' | 'physicalLayout'>,
  boardLayout: BoardLayoutDef
): LightingLayoutCompatibility {
  const targetInfo = describeBoardLayout(boardLayout.id, boardLayout.physicalLayout);
  const srcId = normalizeCanonicalLayoutId(layout.layoutId);
  if (srcId === targetInfo.layoutId) return 'exact';
  if (
    layout.formFactor === targetInfo.formFactor &&
    layout.physicalLayout === targetInfo.physicalLayout
  ) {
    return 'same-layout';
  }
  return 'partial';
}

export function captureLightingLayoutFromBoard(
  perKeyRgb: Record<number, RgbColor>,
  boardLayout: BoardLayoutDef,
  meta: {
    id?: string;
    name: string;
    author?: string;
    notes?: string;
    tags?: string[];
    createdAt?: number;
  }
): SavedLightingLayout {
  const info = describeBoardLayout(boardLayout.id, boardLayout.physicalLayout);
  const tokens = buildCanonicalKeyTokens(boardLayout.keys);
  const colors: Record<string, string> = {};
  const posColors: Record<string, string> = {};

  for (const k of boardLayout.keys) {
    const token = tokens.get(k.keyIdx);
    if (!token) continue;
    const c = perKeyRgb[k.keyIdx] ?? { r: 0, g: 0, b: 0 };
    const hex = rgbColorToHex(c);
    colors[token] = hex;
    posColors[formatPosKey(k.x, k.y)] = hex;
  }

  const now = Date.now();
  return {
    id: meta.id ?? makeLightingLayoutId(),
    schemaVersion: 1,
    name: sanitizeLightingName(meta.name),
    author: sanitizeLightingAuthor(meta.author ?? ''),
    notes: (meta.notes ?? '').trim().slice(0, 240),
    tags: sanitizeLightingTags(meta.tags ?? []),
    layoutId: info.layoutId,
    layoutLabel: info.layoutLabel,
    formFactor: info.formFactor,
    physicalLayout: info.physicalLayout,
    colors,
    posColors,
    createdAt: meta.createdAt ?? now,
    updatedAt: now,
  };
}

/**
 * Resolves a saved lighting layout onto any target keyboard's `BoardLayoutDef`,
 * mapping keys by canonical token first and falling back to nearest physical (x, y)
 * position for same-layout boards that swap right-column nav keys (e.g. Del/End).
 */
export function resolveLightingLayoutForBoard(
  layout: SavedLightingLayout,
  boardLayout: BoardLayoutDef
): ResolvedLightingApply {
  const compatibility = getLayoutCompatibility(layout, boardLayout);
  const tokens = buildCanonicalKeyTokens(boardLayout.keys);
  const perKeyRgb: Record<number, RgbColor> = {};
  let matchedCount = 0;

  const parsedPositions: { x: number; y: number; hex: string }[] = [];
  if (layout.posColors) {
    for (const [pk, hex] of Object.entries(layout.posColors)) {
      const p = parsePosKey(pk);
      if (p) parsedPositions.push({ x: p.x, y: p.y, hex });
    }
  }

  const allowPosFallback = compatibility !== 'partial' && parsedPositions.length > 0;

  for (const k of boardLayout.keys) {
    const token = tokens.get(k.keyIdx);
    let hex: string | undefined = token ? layout.colors[token] : undefined;

    if (!hex && allowPosFallback) {
      const kx = Math.round(k.x * 100);
      const ky = Math.round(k.y * 100);
      let bestDist = Infinity;
      let bestHex: string | undefined;
      for (const p of parsedPositions) {
        const dx = Math.abs(p.x - kx);
        const dy = Math.abs(p.y - ky);
        if (dx <= 15 && dy <= 15) {
          const d = dx * dx + dy * dy;
          if (d < bestDist) {
            bestDist = d;
            bestHex = p.hex;
          }
        }
      }
      hex = bestHex;
    }

    const parsed = hex ? hexToRgbColor(hex) : null;
    if (parsed) {
      perKeyRgb[k.keyIdx] = parsed;
      matchedCount += 1;
    } else {
      perKeyRgb[k.keyIdx] = { r: 0, g: 0, b: 0 };
    }
  }

  return {
    perKeyRgb,
    matchedCount,
    totalKeys: boardLayout.keys.length,
    compatibility,
  };
}

// ---------------------------------------------------------------------------
// Normalization & Persistence
// ---------------------------------------------------------------------------

export function makeEmptyLightingGallery(): LightingGalleryStore {
  return { version: 1, items: [] };
}

export function normalizeSavedLightingLayout(
  raw: Partial<SavedLightingLayout> | null | undefined
): SavedLightingLayout | null {
  if (!raw || typeof raw !== 'object') return null;
  if (!raw.colors || typeof raw.colors !== 'object') return null;

  const colors: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw.colors)) {
    const key = k.trim();
    const hex = normalizeHexColor(v);
    if (key && hex) colors[key] = hex;
  }
  if (Object.keys(colors).length === 0) return null;

  let posColors: Record<string, string> | undefined;
  if (raw.posColors && typeof raw.posColors === 'object') {
    posColors = {};
    for (const [pk, v] of Object.entries(raw.posColors)) {
      const hex = normalizeHexColor(v);
      if (parsePosKey(pk) && hex) posColors[pk] = hex;
    }
    if (Object.keys(posColors).length === 0) posColors = undefined;
  }

  const fallbackPhys: PhysicalLayout =
    raw.physicalLayout === 'ansi' || raw.physicalLayout === 'jis' ? raw.physicalLayout : 'iso';
  const info = describeBoardLayout(raw.layoutId, fallbackPhys);
  const now = Date.now();

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : makeLightingLayoutId(),
    schemaVersion: 1,
    name: sanitizeLightingName(typeof raw.name === 'string' ? raw.name : '', 'Saved Lighting'),
    author: sanitizeLightingAuthor(typeof raw.author === 'string' ? raw.author : ''),
    notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 240) : '',
    tags: Array.isArray(raw.tags)
      ? sanitizeLightingTags(raw.tags.filter((t): t is string => typeof t === 'string'))
      : [],
    layoutId: info.layoutId,
    layoutLabel: info.layoutLabel,
    formFactor: info.formFactor,
    physicalLayout: info.physicalLayout,
    colors,
    ...(posColors ? { posColors } : {}),
    createdAt: typeof raw.createdAt === 'number' && raw.createdAt > 0 ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' && raw.updatedAt > 0 ? raw.updatedAt : now,
  };
}

export function normalizeLightingGalleryStore(
  raw: Partial<LightingGalleryStore> | null | undefined
): LightingGalleryStore {
  if (!raw || typeof raw !== 'object') return makeEmptyLightingGallery();
  const seen = new Set<string>();
  const items: SavedLightingLayout[] = [];
  if (Array.isArray(raw.items)) {
    for (const item of raw.items) {
      const norm = normalizeSavedLightingLayout(item);
      if (!norm) continue;
      if (seen.has(norm.id)) norm.id = makeLightingLayoutId();
      seen.add(norm.id);
      items.push(norm);
    }
  }
  return { version: 1, items };
}

export function loadLightingGalleryFromCache(): LightingGalleryStore {
  try {
    const raw = localStorage.getItem(LIGHTING_GALLERY_STORAGE_KEY);
    if (raw) {
      return normalizeLightingGalleryStore(JSON.parse(raw) as Partial<LightingGalleryStore>);
    }
  } catch {
    // ignore malformed localStorage cache
  }
  return makeEmptyLightingGallery();
}

export function saveLightingGalleryToCache(store: LightingGalleryStore): void {
  try {
    const clean: LightingGalleryStore = {
      version: 1,
      items: store.items.filter((i) => !i.builtIn),
    };
    localStorage.setItem(LIGHTING_GALLERY_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore quota errors
  }
}

export async function loadLightingGallery(): Promise<LightingGalleryStore> {
  const cached = loadLightingGalleryFromCache();
  if (!hasNativeBackend()) return cached;

  const nativeRaw = await loadLightingGalleryNative();
  if (nativeRaw) {
    try {
      const parsed = normalizeLightingGalleryStore(
        JSON.parse(nativeRaw) as Partial<LightingGalleryStore>
      );
      saveLightingGalleryToCache(parsed);
      return parsed;
    } catch {
      // fall back to cached copy
    }
  } else if (cached.items.length > 0) {
    void saveLightingGalleryNative(JSON.stringify(cached, null, 2));
  }
  return cached;
}

export async function persistLightingGallery(store: LightingGalleryStore): Promise<void> {
  const clean: LightingGalleryStore = {
    version: 1,
    items: store.items.filter((i) => !i.builtIn),
  };
  saveLightingGalleryToCache(clean);
  if (hasNativeBackend()) {
    await saveLightingGalleryNative(JSON.stringify(clean, null, 2));
  }
}

// ---------------------------------------------------------------------------
// Shareable Export / Import (JSON File + Compact Share Code)
// ---------------------------------------------------------------------------

interface ExportedLightingPayload {
  gaussLightingLayout: 1;
  name: string;
  author?: string;
  notes?: string;
  tags?: string[];
  layoutId: string;
  layoutLabel: string;
  formFactor: LightingFormFactor;
  physicalLayout: PhysicalLayout;
  colors: Record<string, string>;
  posColors?: Record<string, string>;
  createdAt?: number;
}

export function serializeLightingLayoutToJson(layout: SavedLightingLayout): string {
  const payload: ExportedLightingPayload = {
    gaussLightingLayout: 1,
    name: layout.name,
    ...(layout.author ? { author: layout.author } : {}),
    ...(layout.notes ? { notes: layout.notes } : {}),
    ...(layout.tags.length > 0 ? { tags: layout.tags } : {}),
    layoutId: layout.layoutId,
    layoutLabel: layout.layoutLabel,
    formFactor: layout.formFactor,
    physicalLayout: layout.physicalLayout,
    colors: layout.colors,
    ...(layout.posColors ? { posColors: layout.posColors } : {}),
    createdAt: layout.createdAt,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseLightingLayoutFromJson(
  jsonText: string,
  fileName?: string
): SavedLightingLayout {
  const parsed = JSON.parse(jsonText) as Partial<ExportedLightingPayload>;
  if (!parsed || typeof parsed !== 'object' || !parsed.colors || typeof parsed.colors !== 'object') {
    throw new Error('Invalid Gauss lighting layout JSON');
  }
  const fallbackName = fileName
    ? fileName
        .replace(/\.gauss-lighting\.json$/i, '')
        .replace(/\.json$/i, '')
        .replace(/[-_]+/g, ' ')
        .trim()
    : 'Imported Lighting';

  const normalized = normalizeSavedLightingLayout({
    id: makeLightingLayoutId(),
    name: parsed.name || fallbackName || 'Imported Lighting',
    author: parsed.author ?? '',
    notes: parsed.notes ?? '',
    tags: parsed.tags ?? [],
    layoutId: parsed.layoutId,
    physicalLayout: parsed.physicalLayout,
    colors: parsed.colors,
    posColors: parsed.posColors,
    createdAt: parsed.createdAt ?? Date.now(),
    updatedAt: Date.now(),
  });
  if (!normalized) {
    throw new Error('Lighting layout contains no valid key colors');
  }
  return normalized;
}

interface CompactSharePayload {
  v: 1;
  n: string;
  a?: string;
  d?: string;
  t?: string[];
  l: string;
  p: PhysicalLayout;
  /** Compact palette + key index map to keep share codes short */
  pal: string[];
  c: Record<string, number>;
}

const LIGHTING_BIN_V2 = 0x02;

function writeLightingHeaderV2(
  w: BinWriter,
  layout: SavedLightingLayout,
  mode: 0 | 1 | 2 | 3,
  hasExtra: boolean
): void {
  const phys = layout.physicalLayout === 'ansi' ? 1 : layout.physicalLayout === 'jis' ? 2 : 0;
  w.u8(LIGHTING_BIN_V2);
  w.u8(phys | (mode << 2) | (hasExtra ? 16 : 0));
  w.str(layout.layoutId);
  w.str(layout.name);
  w.str(layout.author ?? '');
  w.str(layout.notes ?? '');
  w.u8(Math.min(255, layout.tags.length));
  for (const tag of layout.tags) w.str(tag);
}

function writeExtraTokensV2(w: BinWriter, extra: [string, RgbColor][]): void {
  w.varint(extra.length);
  for (const [tok, rgb] of extra) {
    w.str(tok);
    w.u8(rgb.r);
    w.u8(rgb.g);
    w.u8(rgb.b);
  }
}

/**
 * Encodes a lighting layout into a compact, paste-friendly share code (`GAUSS-RGB1:...`).
 * Uses v2 binary encoding (auto-selecting the smallest of Planar Delta-RGB, 4/8-bit Packed
 * Palette, or Sparse Majority Palette) + deflate-raw compression.
 */
export async function encodeLightingShareCode(layout: SavedLightingLayout): Promise<string> {
  const geom = getPreviewLayoutGeometry(layout.layoutId);
  const candidates: Uint8Array[] = [];

  if (geom && geom.keys.length > 0 && geom.keys.length <= 255) {
    const tokenMap = buildCanonicalKeyTokens(geom.keys);
    const templateTokens: string[] = [];
    const templateSet = new Set<string>();
    for (const k of geom.keys) {
      const tok = tokenMap.get(k.keyIdx);
      if (tok) {
        templateTokens.push(tok);
        templateSet.add(tok);
      }
    }

    const rgbList: RgbColor[] = templateTokens.map((tok) => {
      const parsed = layout.colors[tok] ? hexToRgbColor(layout.colors[tok]) : null;
      return parsed ?? { r: 0, g: 0, b: 0 };
    });

    const extra: [string, RgbColor][] = [];
    for (const [tok, rawHex] of Object.entries(layout.colors)) {
      if (templateSet.has(tok)) continue;
      const parsed = hexToRgbColor(rawHex);
      if (parsed) extra.push([tok, parsed]);
    }
    const hasExtra = extra.length > 0;

    // Mode 0: Planar Delta-RGB (optimal for gradients)
    {
      const w = new BinWriter();
      writeLightingHeaderV2(w, layout, 0, hasExtra);
      const channels: ('r' | 'g' | 'b')[] = ['r', 'g', 'b'];
      for (const ch of channels) {
        let prev = 0;
        for (const rgb of rgbList) {
          w.u8((rgb[ch] - prev) & 0xff);
          prev = rgb[ch];
        }
      }
      if (hasExtra) writeExtraTokensV2(w, extra);
      candidates.push(w.finish());
    }

    // Build frequency-sorted palette for Modes 1 & 2
    const counts = new Map<number, number>();
    for (const rgb of rgbList) {
      const key = (rgb.r << 16) | (rgb.g << 8) | rgb.b;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const pal = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);

    if (pal.length <= 255) {
      const palMap = new Map<number, number>(pal.map((k, i) => [k, i]));
      const indices = rgbList.map((rgb) => palMap.get((rgb.r << 16) | (rgb.g << 8) | rgb.b) ?? 0);

      // Mode 1: Packed Palette (4-bit if <=16 colors, else 8-bit)
      {
        const w = new BinWriter();
        writeLightingHeaderV2(w, layout, 1, hasExtra);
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
        if (hasExtra) writeExtraTokensV2(w, extra);
        candidates.push(w.finish());
      }

      // Mode 2: Sparse Majority Palette (pal[0] baseline + [slotIdx, palIdx] deltas)
      {
        const sparse: [number, number][] = [];
        for (let i = 0; i < indices.length; i++) {
          if (indices[i] !== 0) sparse.push([i, indices[i]]);
        }
        const w = new BinWriter();
        writeLightingHeaderV2(w, layout, 2, hasExtra);
        w.u8(pal.length);
        for (const c of pal) {
          w.u8((c >>> 16) & 0xff);
          w.u8((c >>> 8) & 0xff);
          w.u8(c & 0xff);
        }
        w.varint(sparse.length);
        for (const [slotIdx, palIdx] of sparse) {
          w.u8(slotIdx);
          w.u8(palIdx);
        }
        if (hasExtra) writeExtraTokensV2(w, extra);
        candidates.push(w.finish());
      }
    }
  } else {
    // Fallback Mode 3: Token-keyed binary for unknown custom layoutIds
    const w = new BinWriter();
    const entries: [string, RgbColor][] = [];
    for (const [tok, rawHex] of Object.entries(layout.colors)) {
      const parsed = hexToRgbColor(rawHex);
      if (parsed) entries.push([tok, parsed]);
    }
    writeLightingHeaderV2(w, layout, 3, false);
    writeExtraTokensV2(w, entries);
    candidates.push(w.finish());
  }

  let bestBytes: Uint8Array | null = null;
  let bestCompressed = false;
  for (const raw of candidates) {
    const compressed = await deflateBytes(raw);
    const useComp = Boolean(compressed && compressed.length < raw.length);
    const chosen = useComp ? compressed! : raw;
    if (!bestBytes || chosen.length < bestBytes.length) {
      bestBytes = chosen;
      bestCompressed = useComp;
    }
  }

  return `${bestCompressed ? 'GAUSS-RGB1:' : 'GAUSS-RGB1U:'}${bytesToBase64Url(bestBytes!)}`;
}

function decodeLightingBinaryV2(bytes: Uint8Array): SavedLightingLayout {
  const r = new BinReader(bytes);
  const ver = r.u8();
  if (ver !== LIGHTING_BIN_V2) {
    throw new Error('Corrupted Gauss lighting share code');
  }
  const flags = r.u8();
  const physCode = flags & 0x03;
  const physicalLayout: PhysicalLayout =
    physCode === 1 ? 'ansi' : physCode === 2 ? 'jis' : 'iso';
  const mode = (flags >>> 2) & 0x03;
  const hasExtra = (flags & 16) !== 0;

  const layoutId = r.str();
  const name = r.str();
  const author = r.str();
  const notes = r.str();
  const tagCount = r.u8();
  const tags: string[] = [];
  for (let i = 0; i < tagCount; i++) tags.push(r.str());

  const colors: Record<string, string> = {};

  if (mode === 3) {
    const count = r.varint();
    for (let i = 0; i < count; i++) {
      const tok = r.str();
      const rgb = { r: r.u8(), g: r.u8(), b: r.u8() };
      colors[tok] = rgbColorToHex(rgb);
    }
  } else {
    const geom = getPreviewLayoutGeometry(layoutId);
    if (!geom || geom.keys.length === 0) {
      throw new Error(`Unknown lighting layout "${layoutId}" in share code`);
    }
    const tokenMap = buildCanonicalKeyTokens(geom.keys);
    const templateTokens: string[] = [];
    for (const k of geom.keys) {
      const tok = tokenMap.get(k.keyIdx);
      if (tok) templateTokens.push(tok);
    }
    const n = templateTokens.length;

    if (mode === 0) {
      const chData: [number[], number[], number[]] = [[], [], []];
      for (let ch = 0; ch < 3; ch++) {
        let prev = 0;
        for (let i = 0; i < n; i++) {
          prev = (prev + r.u8()) & 0xff;
          chData[ch].push(prev);
        }
      }
      for (let i = 0; i < n; i++) {
        colors[templateTokens[i]] = rgbColorToHex({
          r: chData[0][i],
          g: chData[1][i],
          b: chData[2][i],
        });
      }
    } else if (mode === 1 || mode === 2) {
      const palLen = r.u8();
      const pal: string[] = [];
      for (let i = 0; i < palLen; i++) {
        pal.push(rgbColorToHex({ r: r.u8(), g: r.u8(), b: r.u8() }));
      }
      if (mode === 1) {
        if (palLen <= 16) {
          for (let i = 0; i < n; i += 2) {
            const packed = r.u8();
            const hi = (packed >>> 4) & 0x0f;
            const lo = packed & 0x0f;
            colors[templateTokens[i]] = pal[hi] ?? '#000000';
            if (i + 1 < n) {
              colors[templateTokens[i + 1]] = pal[lo] ?? '#000000';
            }
          }
        } else {
          for (let i = 0; i < n; i++) {
            colors[templateTokens[i]] = pal[r.u8()] ?? '#000000';
          }
        }
      } else {
        const baseHex = pal[0] ?? '#000000';
        for (let i = 0; i < n; i++) colors[templateTokens[i]] = baseHex;
        const deltaCount = r.varint();
        for (let i = 0; i < deltaCount; i++) {
          const slotIdx = r.u8();
          const palIdx = r.u8();
          if (slotIdx < n && pal[palIdx]) {
            colors[templateTokens[slotIdx]] = pal[palIdx];
          }
        }
      }
    }

    if (hasExtra) {
      const extraCount = r.varint();
      for (let i = 0; i < extraCount; i++) {
        const tok = r.str();
        colors[tok] = rgbColorToHex({ r: r.u8(), g: r.u8(), b: r.u8() });
      }
    }
  }

  const normalized = normalizeSavedLightingLayout({
    id: makeLightingLayoutId(),
    name: name || 'Shared Lighting',
    author,
    notes,
    tags,
    layoutId,
    physicalLayout,
    colors,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  if (!normalized) {
    throw new Error('Share code contains no valid key colors');
  }
  return normalized;
}

/**
 * Decodes a `GAUSS-RGB1:...` / `GAUSS-RGB1U:...` share code (v2 binary, v1 JSON,
 * or raw exported JSON) into a ready-to-preview `SavedLightingLayout`.
 */
export async function decodeLightingShareCode(rawInput: string): Promise<SavedLightingLayout> {
  const trimmed = rawInput.trim();
  if (!trimmed) throw new Error('Paste a Gauss share code or JSON');

  if (trimmed.startsWith('{')) {
    return parseLightingLayoutFromJson(trimmed);
  }

  if (trimmed.startsWith('GAUSS-PROF1:') || trimmed.startsWith('GAUSS-PROF1U:')) {
    throw new Error('This is a Profile Library share code (GAUSS-PROF1). Paste it in Profiles → Import / Code instead.');
  }

  let payloadBytes: Uint8Array;
  if (trimmed.startsWith('GAUSS-RGB1:')) {
    const b64 = trimmed.slice('GAUSS-RGB1:'.length).replace(/\s+/g, '');
    payloadBytes = await inflateBytes(base64UrlToBytes(b64));
  } else if (trimmed.startsWith('GAUSS-RGB1U:')) {
    const b64 = trimmed.slice('GAUSS-RGB1U:'.length).replace(/\s+/g, '');
    payloadBytes = base64UrlToBytes(b64);
  } else {
    throw new Error('Unrecognized share code format (expected GAUSS-RGB1:...)');
  }

  if (payloadBytes.length > 0 && payloadBytes[0] === LIGHTING_BIN_V2) {
    return decodeLightingBinaryV2(payloadBytes);
  }

  const jsonStr = new TextDecoder().decode(payloadBytes);
  const compact = JSON.parse(jsonStr) as Partial<CompactSharePayload>;
  if (
    !compact ||
    compact.v !== 1 ||
    !Array.isArray(compact.pal) ||
    !compact.c ||
    typeof compact.c !== 'object'
  ) {
    throw new Error('Corrupted Gauss lighting share code');
  }

  const colors: Record<string, string> = {};
  for (const [token, idx] of Object.entries(compact.c)) {
    const short = compact.pal[Number(idx)];
    const hex = typeof short === 'string' ? normalizeHexColor(short) : undefined;
    if (hex) colors[token] = hex;
  }

  const normalized = normalizeSavedLightingLayout({
    id: makeLightingLayoutId(),
    name: compact.n ?? 'Shared Lighting',
    author: compact.a ?? '',
    notes: compact.d ?? '',
    tags: compact.t ?? [],
    layoutId: compact.l,
    physicalLayout: compact.p,
    colors,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  if (!normalized) {
    throw new Error('Share code contains no valid key colors');
  }
  return normalized;
}

// ---------------------------------------------------------------------------
// Built-In Starter Gallery Presets (dynamically adapted to any BoardLayoutDef)
// ---------------------------------------------------------------------------

function lerpColor(a: RgbColor, b: RgbColor, t: number): RgbColor {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: Math.round(a.r + (b.r - a.r) * k),
    g: Math.round(a.g + (b.g - a.g) * k),
    b: Math.round(a.b + (b.b - a.b) * k),
  };
}

function sampleGradient(stops: readonly RgbColor[], t: number): RgbColor {
  if (stops.length === 0) return { r: 0, g: 0, b: 0 };
  if (stops.length === 1) return stops[0];
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(scaled));
  return lerpColor(stops[i], stops[i + 1], scaled - i);
}

function keyUsage(k: PhysicalKeyDef): number {
  return (k.defaultCode & 0xff00ffff) === 0 ? (k.defaultCode >>> 16) & 0xff : -1;
}

export function buildBuiltInLightingLayouts(boardLayout: BoardLayoutDef): SavedLightingLayout[] {
  const keys = boardLayout.keys;
  if (keys.length === 0) return [];

  let minX = Infinity;
  let maxX = 1;
  let minY = Infinity;
  let maxY = 1;
  for (const k of keys) {
    if (k.x < minX) minX = k.x;
    if (k.x + k.w > maxX) maxX = k.x + k.w;
    if (k.y < minY) minY = k.y;
    if (k.y + k.h > maxY) maxY = k.y + k.h;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const wasdSet = new Set(boardLayout.wasdIndices);
  const fpsSet = new Set(boardLayout.fpsIndices);

  const make = (
    slug: string,
    name: string,
    notes: string,
    tags: string[],
    painter: (k: PhysicalKeyDef, nx: number, ny: number, usage: number) => RgbColor
  ): SavedLightingLayout => {
    const map: Record<number, RgbColor> = {};
    for (const k of keys) {
      const nx = (k.x + k.w * 0.5 - minX) / spanX;
      const ny = (k.y + k.h * 0.5 - minY) / spanY;
      map[k.keyIdx] = painter(k, nx, ny, keyUsage(k));
    }
    return {
      ...captureLightingLayoutFromBoard(map, boardLayout, {
        id: `builtin-${slug}`,
        name,
        author: 'Gauss',
        notes,
        tags,
        createdAt: 1,
      }),
      builtIn: true,
    };
  };

  const mobaQwer = new Set([0x14, 0x1a, 0x08, 0x15]); // Q W E R
  const mobaSpells = new Set([0x07, 0x09]); // D F
  const mobaItems = new Set([0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23]); // 1-6

  return [
    make(
      'fps-zones',
      'FPS Zones',
      'Amber WASD, Cyan FPS utility keys, Red Escape, Violet Nav & Arrows.',
      ['FPS', 'Minimal'],
      (k, _nx, _ny, u) => {
        if (wasdSet.has(k.keyIdx)) return { r: 245, g: 158, b: 11 };
        if (fpsSet.has(k.keyIdx)) return { r: 56, g: 189, b: 248 };
        if (u === 0x29) return { r: 239, g: 68, b: 68 };
        if (k.category === 'nav') return { r: 168, g: 85, b: 247 };
        return { r: 18, g: 22, b: 30 };
      }
    ),
    make(
      'stealth-amber',
      'Stealth Amber',
      'Signature Gauss dark stealth with warm amber accents on Esc, WASD, Enter & Arrows.',
      ['Minimal', 'FPS'],
      (k, _nx, _ny, u) => {
        if (wasdSet.has(k.keyIdx) || u === 0x29 || u === 0x28) {
          return { r: 245, g: 158, b: 11 };
        }
        if (u === 0x4f || u === 0x50 || u === 0x51 || u === 0x52) {
          return { r: 217, g: 119, b: 6 };
        }
        if (k.category === 'mod') return { r: 20, g: 20, b: 26 };
        return { r: 8, g: 10, b: 14 };
      }
    ),
    make(
      'cyberpunk-neon',
      'Cyberpunk Neon',
      'Electric cyan to violet to hot magenta sweep with acid-yellow Esc & Enter.',
      ['Gradient', 'Aesthetic'],
      (_k, nx, ny, u) => {
        if (u === 0x29 || u === 0x28) return { r: 250, g: 204, b: 21 };
        return sampleGradient(
          [
            { r: 6, g: 214, b: 245 },
            { r: 99, g: 102, b: 241 },
            { r: 236, g: 72, b: 153 },
          ],
          nx * 0.8 + ny * 0.2
        );
      }
    ),
    make(
      'sunset-horizon',
      'Sunset Horizon',
      'Warm golden amber fading through coral rose into deep twilight violet.',
      ['Gradient', 'Aesthetic'],
      (_k, nx, ny) =>
        sampleGradient(
          [
            { r: 251, g: 191, b: 36 },
            { r: 249, g: 115, b: 22 },
            { r: 244, g: 63, b: 94 },
            { r: 124, g: 58, b: 237 },
          ],
          ny * 0.65 + nx * 0.35
        )
    ),
    make(
      'moba-action',
      'MOBA / Action',
      'Emerald QWER abilities, Amber D/F spells, Sky 1–6 items, Rose Recall & Space.',
      ['MOBA'],
      (_k, _nx, _ny, u) => {
        if (mobaQwer.has(u)) return { r: 16, g: 185, b: 129 };
        if (mobaSpells.has(u)) return { r: 245, g: 158, b: 11 };
        if (mobaItems.has(u)) return { r: 56, g: 189, b: 248 };
        if (u === 0x05 || u === 0x2c) return { r: 244, g: 63, b: 94 };
        if (u === 0x29 || u === 0x2b) return { r: 168, g: 85, b: 247 };
        return { r: 14, g: 18, b: 28 };
      }
    ),
    make(
      'nordic-frost',
      'Nordic Frost',
      'Crisp glacier-white alphas framed by ice-blue modifiers and deep arctic nav keys.',
      ['Minimal', 'Work'],
      (k) => {
        if (k.category === 'alpha') return { r: 226, g: 242, b: 255 };
        if (k.category === 'number') return { r: 147, g: 213, b: 252 };
        if (k.category === 'mod') return { r: 56, g: 189, b: 248 };
        if (k.category === 'nav') return { r: 37, g: 99, b: 235 };
        if (k.category === 'fn') return { r: 30, g: 64, b: 175 };
        return { r: 125, g: 211, b: 252 };
      }
    ),
    make(
      'vaporwave',
      'Vaporwave',
      'Mint cyan top rows melting into pastel orchid pink and synthwave purple.',
      ['Gradient', 'Aesthetic'],
      (_k, nx, ny) =>
        sampleGradient(
          [
            { r: 45, g: 212, b: 191 },
            { r: 129, g: 140, b: 248 },
            { r: 244, g: 114, b: 182 },
          ],
          ny * 0.75 + (1 - nx) * 0.25
        )
    ),
    make(
      'studio-coding',
      'Studio Coding',
      'Soft warm-white alphas, amber brackets & symbols, sky nav keys, calm slate mods.',
      ['Work', 'Minimal'],
      (k, _nx, _ny, u) => {
        if (u === 0x29) return { r: 245, g: 158, b: 11 };
        if (k.category === 'alpha') return { r: 235, g: 230, b: 220 };
        if (k.category === 'punct') return { r: 245, g: 158, b: 11 };
        if (k.category === 'number') return { r: 148, g: 163, b: 184 };
        if (k.category === 'nav') return { r: 56, g: 189, b: 248 };
        if (k.category === 'fn') return { r: 99, g: 102, b: 241 };
        return { r: 51, g: 65, b: 85 };
      }
    ),
  ];
}
