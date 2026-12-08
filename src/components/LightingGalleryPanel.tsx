import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  Edit3,
  FolderPlus,
  LayoutGrid,
  Palette,
  RefreshCw,
  Save,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { describeBoardLayout } from '../data/keyboardLayouts';
import { getMod007V509Layout, type BoardLayoutDef, type PhysicalKeyDef } from '../data/ukIsoLayout';
import type { RongyuanMatrixSlot } from '../protocol/rongyuan/types';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';
import {
  PRESET_LIGHTING_TAGS,
  buildBuiltInLightingLayouts,
  decodeLightingShareCode,
  encodeLightingShareCode,
  getLayoutCompatibility,
  parseLightingLayoutFromJson,
  resolveLightingLayoutForBoard,
  sanitizeLightingAuthor,
  sanitizeLightingName,
  sanitizeLightingTags,
  type LightingGalleryStore,
  type SavedLightingLayout,
} from '../protocol/lightingGallery';
import type { RgbColor } from '../protocol/types';
import { LightingMiniPreview } from './LightingMiniPreview';
import { SlidingPill } from './SlidingPill';
import { Tooltip } from './Tooltip';

type SourceFilter = 'all' | 'saved' | 'builtin';
type LayoutScopeFilter = 'matching' | 'all';

export interface SaveLightingLayoutMeta {
  name: string;
  author: string;
  notes: string;
  tags: string[];
}

interface LightingGalleryPanelProps {
  gallery: LightingGalleryStore;
  /** Current base per-key RGB map (without Profile Indicator LED overlay) */
  currentPerKeyRgb: Record<number, RgbColor>;
  boardLayout?: BoardLayoutDef;
  slots?: RongyuanMatrixSlot[];
  busy: boolean;
  /** Set true to open the Save Current Layout modal immediately upon mount/update */
  autoOpenSaveModal?: boolean;
  onConsumeAutoOpenSaveModal?: () => void;
  onSaveCurrentLayout: (meta: SaveLightingLayoutMeta, overwriteId?: string) => void;
  onUpdateLayoutMeta: (id: string, meta: SaveLightingLayoutMeta) => void;
  onOverwriteLayoutColors: (id: string) => void;
  onDuplicateLayout: (id: string) => void;
  onDeleteLayout: (id: string) => void;
  onImportLayout: (layout: SavedLightingLayout, applyImmediately: boolean) => Promise<void>;
  onExportLayout: (layout: SavedLightingLayout) => Promise<void>;
  onApplyLayout: (layout: SavedLightingLayout) => Promise<void>;
  onNotify: (msg: string) => void;
}

function synthesizeGridBoardLayout(slots: RongyuanMatrixSlot[]): BoardLayoutDef {
  const cols = 15;
  const keys: PhysicalKeyDef[] = slots.map((s, idx) => ({
    keyIdx: s.keyIdx,
    col: idx % cols,
    row: Math.floor(idx / cols),
    ledIdx: s.keyIdx,
    label: s.label,
    x: idx % cols,
    y: Math.floor(idx / cols),
    w: 1,
    h: 1,
    defaultCode: s.defaultCode,
    category: 'alpha',
  }));
  return {
    id: 'matrix-grid',
    physicalLayout: 'ansi',
    keys,
    keyByIdx: new Map(keys.map((k) => [k.keyIdx, k])),
    wasdIndices: [],
    fpsIndices: [],
    alphaIndices: keys.map((k) => k.keyIdx),
    modifierIndices: [],
  };
}

export const LightingGalleryPanel: React.FC<LightingGalleryPanelProps> = ({
  gallery,
  currentPerKeyRgb,
  boardLayout,
  slots,
  busy,
  autoOpenSaveModal = false,
  onConsumeAutoOpenSaveModal,
  onSaveCurrentLayout,
  onUpdateLayoutMeta,
  onOverwriteLayoutColors,
  onDuplicateLayout,
  onDeleteLayout,
  onImportLayout,
  onExportLayout,
  onApplyLayout,
  onNotify,
}) => {
  const activeBoard = useMemo(
    () =>
      boardLayout ??
      (slots && slots.length > 0 ? synthesizeGridBoardLayout(slots) : getMod007V509Layout()),
    [boardLayout, slots]
  );
  const activeBoardInfo = useMemo(
    () => describeBoardLayout(activeBoard.id, activeBoard.physicalLayout),
    [activeBoard.id, activeBoard.physicalLayout]
  );

  const builtInLayouts = useMemo(
    () => buildBuiltInLightingLayouts(activeBoard),
    [activeBoard]
  );

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [layoutScope, setLayoutScope] = useState<LayoutScopeFilter>('matching');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Save / Edit Modal
  const [saveModalMode, setSaveModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingLayoutId, setEditingLayoutId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftAuthor, setDraftAuthor] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [customTagInput, setCustomTagInput] = useState('');
  const [overwriteTargetId, setOverwriteTargetId] = useState<string>('');
  const saveModalPresence = useAnimatedPresence(saveModalMode !== null, 150);

  // Share Modal
  const [shareLayout, setShareLayout] = useState<SavedLightingLayout | null>(null);
  const [shareCode, setShareCode] = useState('');
  const [shareCodeCopied, setShareCodeCopied] = useState(false);
  const shareModalPresence = useAnimatedPresence(shareLayout !== null, 150);

  // Import Modal
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<SavedLightingLayout | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importDragActive, setImportDragActive] = useState(false);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const importModalPresence = useAnimatedPresence(importOpen, 150);

  const backdropPointerDownRef = useRef(false);

  const sourcePill = useSlidingIndicator(sourceFilter, [gallery.items.length]);
  const layoutScopePill = useSlidingIndicator(layoutScope, [gallery.items.length]);

  const openSaveCurrentModal = () => {
    setSaveModalMode('create');
    setEditingLayoutId(null);
    setOverwriteTargetId('');
    setDraftName('');
    setDraftNotes('');
    setDraftTags([]);
    setCustomTagInput('');
  };

  const openEditMetaModal = (item: SavedLightingLayout) => {
    setSaveModalMode('edit');
    setEditingLayoutId(item.id);
    setOverwriteTargetId('');
    setDraftName(item.name);
    setDraftAuthor(item.author);
    setDraftNotes(item.notes);
    setDraftTags(item.tags);
    setCustomTagInput('');
  };

  // Allow parent (Per-Key Painter header button) to open the Save modal when switching to Gallery
  useEffect(() => {
    if (autoOpenSaveModal) {
      openSaveCurrentModal();
      onConsumeAutoOpenSaveModal?.();
    }
  }, [autoOpenSaveModal, onConsumeAutoOpenSaveModal]);

  // Generate share code whenever Share modal opens
  useEffect(() => {
    if (!shareLayout) {
      setShareCode('');
      setShareCodeCopied(false);
      return;
    }
    let cancelled = false;
    setShareCode('');
    setShareCodeCopied(false);
    void encodeLightingShareCode(shareLayout).then((code) => {
      if (!cancelled) setShareCode(code);
    });
    return () => {
      cancelled = true;
    };
  }, [shareLayout]);

  // Live-decode pasted share code / JSON inside Import modal
  useEffect(() => {
    if (!importOpen) return;
    const raw = importText.trim();
    if (!raw) {
      setImportPreview(null);
      setImportError(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void decodeLightingShareCode(raw)
        .then((decoded) => {
          if (!cancelled) {
            setImportPreview(decoded);
            setImportError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setImportPreview(null);
            setImportError(err instanceof Error ? err.message : 'Invalid lighting layout');
          }
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [importText, importOpen]);

  const savedForCurrentLayout = useMemo(
    () =>
      gallery.items.filter(
        (item) => getLayoutCompatibility(item, activeBoard) !== 'partial'
      ),
    [gallery.items, activeBoard]
  );

  const otherLayoutSavedCount = gallery.items.length - savedForCurrentLayout.length;

  const displayedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const combined: SavedLightingLayout[] = [];
    if (sourceFilter === 'all' || sourceFilter === 'saved') {
      combined.push(...gallery.items);
    }
    if (sourceFilter === 'all' || sourceFilter === 'builtin') {
      combined.push(...builtInLayouts);
    }

    return combined.filter((item) => {
      if (layoutScope === 'matching' && !item.builtIn) {
        if (getLayoutCompatibility(item, activeBoard) === 'partial') return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q) ||
        item.layoutLabel.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [gallery.items, builtInLayouts, sourceFilter, layoutScope, searchQuery, activeBoard]);

  const toggleDraftTag = (tag: string) => {
    setDraftTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === tag.toLowerCase());
      if (exists) return prev.filter((t) => t.toLowerCase() !== tag.toLowerCase());
      if (prev.length >= 6) return prev;
      return [...prev, tag];
    });
  };

  const addCustomDraftTag = () => {
    const clean = customTagInput.trim().slice(0, 18);
    if (!clean) return;
    setDraftTags((prev) => sanitizeLightingTags([...prev, clean]));
    setCustomTagInput('');
  };

  const handleConfirmSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    const meta: SaveLightingLayoutMeta = {
      name: sanitizeLightingName(draftName, 'Custom Lighting'),
      author: sanitizeLightingAuthor(draftAuthor),
      notes: draftNotes.trim().slice(0, 240),
      tags: sanitizeLightingTags(draftTags),
    };
    if (saveModalMode === 'edit' && editingLayoutId) {
      onUpdateLayoutMeta(editingLayoutId, meta);
    } else {
      onSaveCurrentLayout(meta, overwriteTargetId || undefined);
    }
    setSaveModalMode(null);
  };

  const handleQuickCopyShareCode = async (item: SavedLightingLayout) => {
    try {
      const code = await encodeLightingShareCode(item);
      await navigator.clipboard.writeText(code);
      setCopiedId(item.id);
      onNotify(`Copied share code for "${item.name}"`);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === item.id ? null : cur));
      }, 1800);
    } catch {
      setShareLayout(item);
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseLightingLayoutFromJson(text, file.name);
      setImportPreview(parsed);
      setImportError(null);
      setImportText(text);
    } catch (err) {
      setImportPreview(null);
      setImportError(err instanceof Error ? err.message : 'Failed to parse lighting JSON file');
    }
  };

  const importCompatibility = useMemo(() => {
    if (!importPreview) return null;
    return resolveLightingLayoutForBoard(importPreview, activeBoard);
  }, [importPreview, activeBoard]);

  const editingLayoutObj = useMemo(
    () => (editingLayoutId ? gallery.items.find((i) => i.id === editingLayoutId) ?? null : null),
    [editingLayoutId, gallery.items]
  );

  return (
    <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <LayoutGrid className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">Per-Key Lighting Gallery</h3>
              <span className="rounded-full border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-300">
                {activeBoardInfo.layoutLabel}
              </span>
              {gallery.items.length > 0 && (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                  {gallery.items.length} Saved
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400">
              Save, apply, and share custom per-key RGB designs across any keyboard with the same layout.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setImportOpen(true);
              setImportText('');
              setImportPreview(null);
              setImportError(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-sky-400/70 hover:bg-zinc-800 hover:text-sky-200 active:scale-95 disabled:opacity-40"
          >
            <Upload className="h-3.5 w-3.5" /> Import / Code
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={openSaveCurrentModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" /> Save Current Layout
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* All / My Saved / Built-in */}
          <div
            ref={sourcePill.containerRef}
            className="relative inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5"
          >
            <SlidingPill
              above
              rect={sourcePill.rect}
              className="rounded-md border border-amber-400/70 bg-amber-500/15"
            />
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'saved', label: `My Saved (${gallery.items.length})` },
                { id: 'builtin', label: `Built-in (${builtInLayouts.length})` },
              ] as { id: SourceFilter; label: string }[]
            ).map((opt) => {
              const active = sourceFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-sliding-active={active ? 'true' : undefined}
                  onClick={() => setSourceFilter(opt.id)}
                  className={`relative z-10 rounded-md px-2.5 py-1 text-xs font-medium transition active:scale-95 ${
                    active ? 'text-amber-200' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Layout Match Scope (only shown when user has saved layouts from other board layouts) */}
          {otherLayoutSavedCount > 0 && (
            <div
              ref={layoutScopePill.containerRef}
              className="relative inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5"
            >
              <SlidingPill
                above
                rect={layoutScopePill.rect}
                className="rounded-md border border-sky-400/70 bg-sky-500/15"
              />
              {(
                [
                  { id: 'matching', label: 'This Layout' },
                  { id: 'all', label: `All Layouts (+${otherLayoutSavedCount})` },
                ] as { id: LayoutScopeFilter; label: string }[]
              ).map((opt) => {
                const active = layoutScope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-sliding-active={active ? 'true' : undefined}
                    onClick={() => setLayoutScope(opt.id)}
                    className={`relative z-10 rounded-md px-2.5 py-1 text-xs font-medium transition active:scale-95 ${
                      active ? 'text-sky-200' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Search */}
        <div className="relative min-w-[180px] flex-1 sm:max-w-[240px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search layouts, tags, author…"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-7 text-xs text-zinc-200 placeholder-zinc-500 outline-none transition focus:border-amber-400/60"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Gallery Grid */}
      {displayedItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 px-6 py-10 text-center">
          <Palette className="mb-2.5 h-7 w-7 text-zinc-600" />
          <p className="text-xs font-semibold text-zinc-300">
            {sourceFilter === 'saved' && gallery.items.length === 0
              ? 'No saved lighting layouts yet'
              : 'No lighting layouts match your filter'}
          </p>
          <p className="mt-1 max-w-sm text-[11px] text-zinc-500">
            {sourceFilter === 'saved' && gallery.items.length === 0
              ? 'Paint your keyboard in Per-Key Custom mode and click "Save Current Layout", or import a share code from a friend.'
              : 'Try clearing your search or switching to "All Layouts".'}
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {displayedItems.map((item) => {
            const compat = getLayoutCompatibility(item, activeBoard);
            const isDeleting = confirmDeleteId === item.id;

            return (
              <div
                key={item.id}
                className="group flex flex-col rounded-xl border border-zinc-800/90 bg-zinc-950/75 p-3 transition hover:border-zinc-700"
              >
                {/* Live Mini Keyboard Preview */}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onApplyLayout(item)}
                  title={`Apply "${item.name}" to keyboard`}
                  className="relative mb-2.5 block w-full overflow-hidden rounded-lg border border-zinc-800/80 bg-[#07090e] p-1.5 text-left transition hover:border-amber-400/60 active:scale-[0.99] disabled:opacity-50"
                >
                  <LightingMiniPreview
                    layout={item}
                    boardLayout={activeBoard}
                    className="h-auto w-full"
                  />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 shadow-lg">
                      <Sparkles className="h-3 w-3" /> Apply to Keyboard
                    </span>
                  </div>
                </button>

                {/* Title + Badges */}
                <div className="mb-1.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h4 className="truncate text-xs font-semibold text-zinc-100">{item.name}</h4>
                      {item.builtIn && (
                        <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[9px] font-medium text-zinc-400">
                          Built-in
                        </span>
                      )}
                    </div>
                    {item.author && !item.builtIn && (
                      <div className="mt-0.5 flex items-center gap-1 text-[10px] text-zinc-500">
                        <User className="h-2.5 w-2.5" />
                        <span className="truncate">{item.author}</span>
                      </div>
                    )}
                  </div>

                  <Tooltip
                    content={
                      compat === 'exact'
                        ? `Exact match for your ${activeBoardInfo.layoutLabel} layout`
                        : compat === 'same-layout'
                          ? `Compatible with your ${activeBoardInfo.layoutLabel} layout`
                          : `Created for ${item.layoutLabel} — matching keys will be mapped best-effort`
                    }
                  >
                    <span
                      className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-medium ${
                        compat === 'partial'
                          ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                          : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      }`}
                    >
                      {item.layoutLabel}
                    </span>
                  </Tooltip>
                </div>

                {/* Notes */}
                {item.notes && (
                  <p className="mb-2 line-clamp-2 text-[11px] leading-relaxed text-zinc-400">
                    {item.notes}
                  </p>
                )}

                {/* Tags */}
                {item.tags.length > 0 && (
                  <div className="mb-2.5 flex flex-wrap gap-1">
                    {item.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 text-[10px] text-zinc-400"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                {/* Card Footer Actions */}
                <div className="mt-auto flex items-center justify-between gap-1.5 border-t border-zinc-800/70 pt-2">
                  <span className="text-[10px] text-zinc-500">Click preview to apply</span>

                  <div className="flex items-center gap-1">
                    <Tooltip content="Copy compact share code (for Discord, Reddit, chat)">
                      <button
                        type="button"
                        onClick={() => void handleQuickCopyShareCode(item)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition hover:border-sky-400/60 hover:text-sky-300 active:scale-95"
                        aria-label="Copy share code"
                      >
                        {copiedId === item.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Share2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </Tooltip>

                    <Tooltip content="Export as .gauss-lighting.json file">
                      <button
                        type="button"
                        onClick={() => void onExportLayout(item)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-200 active:scale-95"
                        aria-label="Export lighting JSON"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>

                    {!item.builtIn && (
                      <>
                        <Tooltip content="Overwrite this layout's colors with your current keyboard paint">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onOverwriteLayoutColors(item.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition hover:border-amber-400/60 hover:text-amber-300 active:scale-95 disabled:opacity-40"
                            aria-label="Update colors from current keyboard"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>

                        <Tooltip content="Edit name, author, notes & tags">
                          <button
                            type="button"
                            onClick={() => openEditMetaModal(item)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-200 active:scale-95"
                            aria-label="Edit layout details"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>

                        <Tooltip content="Duplicate layout">
                          <button
                            type="button"
                            onClick={() => onDuplicateLayout(item.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-200 active:scale-95"
                            aria-label="Duplicate layout"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>

                        {isDeleting ? (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteLayout(item.id);
                              setConfirmDeleteId(null);
                            }}
                            onBlur={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-red-500/60 bg-red-500/20 px-2 py-1 text-[10px] font-semibold text-red-200 transition hover:bg-red-500 hover:text-white active:scale-95"
                          >
                            Delete?
                          </button>
                        ) : (
                          <Tooltip content="Delete saved layout">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-300 active:scale-95"
                              aria-label="Delete layout"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </Tooltip>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Save / Edit Modal */}
      {saveModalPresence.mounted &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm ${
              saveModalPresence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
            }`}
            onPointerDown={(e) => {
              backdropPointerDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget && backdropPointerDownRef.current) {
                setSaveModalMode(null);
              }
            }}
          >
            <form
              onSubmit={handleConfirmSaveModal}
              className={`max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-800 bg-[#0d1017] p-5 shadow-2xl ${
                saveModalPresence.exiting ? 'animate-modal-out' : 'animate-modal-in'
              }`}
            >
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Save className="h-4 w-4 text-amber-400" />
                  <h3 className="text-sm font-semibold text-zinc-100">
                    {saveModalMode === 'edit' ? 'Edit Lighting Layout' : 'Save Per-Key Lighting'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSaveModalMode(null)}
                  className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Live Preview */}
              <div className="mb-4 rounded-xl border border-zinc-800/80 bg-[#07090e] p-2">
                {saveModalMode === 'edit' && editingLayoutObj ? (
                  <LightingMiniPreview
                    layout={editingLayoutObj}
                    boardLayout={activeBoard}
                    className="h-auto w-full"
                  />
                ) : (
                  <LightingMiniPreview
                    perKeyRgb={currentPerKeyRgb}
                    boardLayout={activeBoard}
                    className="h-auto w-full"
                  />
                )}
                <div className="mt-1.5 flex items-center justify-between px-1 text-[10px] text-zinc-400">
                  <span>
                    Layout:{' '}
                    <strong className="text-zinc-200">
                      {saveModalMode === 'edit' && editingLayoutObj
                        ? editingLayoutObj.layoutLabel
                        : activeBoardInfo.layoutLabel}
                    </strong>
                  </span>
                  <span>Portable across same-layout boards</span>
                </div>
              </div>

              {/* Overwrite Existing selector when creating */}
              {saveModalMode === 'create' && savedForCurrentLayout.length > 0 && (
                <div className="mb-3">
                  <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                    Save Mode
                  </label>
                  <select
                    value={overwriteTargetId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setOverwriteTargetId(val);
                      if (val) {
                        const existing = gallery.items.find((i) => i.id === val);
                        if (existing) {
                          setDraftName(existing.name);
                          setDraftAuthor(existing.author);
                          setDraftNotes(existing.notes);
                          setDraftTags(existing.tags);
                        }
                      }
                    }}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 outline-none focus:border-amber-400/70"
                  >
                    <option value="">Save as New Layout</option>
                    {savedForCurrentLayout.map((item) => (
                      <option key={item.id} value={item.id}>
                        Overwrite "{item.name}"
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                    Name <span className="text-amber-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={42}
                    autoFocus
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="e.g. Valorant Neon, Midnight Amber…"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-amber-400/70"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                    Author / Creator <span className="text-zinc-500">(optional, shown when shared)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={draftAuthor}
                    onChange={(e) => setDraftAuthor(e.target.value)}
                    placeholder="Your name or handle"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-amber-400/70"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                    Description / Notes
                  </label>
                  <textarea
                    rows={2}
                    maxLength={240}
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                    placeholder="Optional notes about this lighting theme…"
                    className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-amber-400/70"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                    Tags
                  </label>
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {PRESET_LIGHTING_TAGS.map((tag) => {
                      const active = draftTags.some(
                        (t) => t.toLowerCase() === tag.toLowerCase()
                      );
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleDraftTag(tag)}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition active:scale-95 ${
                            active
                              ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                    {draftTags
                      .filter(
                        (t) =>
                          !PRESET_LIGHTING_TAGS.some(
                            (p) => p.toLowerCase() === t.toLowerCase()
                          )
                      )
                      .map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleDraftTag(tag)}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-400/60 bg-sky-500/15 px-2 py-1 text-[11px] font-medium text-sky-200"
                        >
                          {tag} <X className="h-3 w-3" />
                        </button>
                      ))}
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      maxLength={18}
                      value={customTagInput}
                      onChange={(e) => setCustomTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomDraftTag();
                        }
                      }}
                      placeholder="Add custom tag…"
                      className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-amber-400/70"
                    />
                    <button
                      type="button"
                      onClick={addCustomDraftTag}
                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 active:scale-95"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSaveModalMode(null)}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saveModalMode === 'edit'
                    ? 'Save Changes'
                    : overwriteTargetId
                      ? 'Overwrite Layout'
                      : 'Save to Gallery'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Share Modal (fallback when clipboard isn't available directly) */}
      {shareModalPresence.mounted &&
        shareLayout &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm ${
              shareModalPresence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
            }`}
            onPointerDown={(e) => {
              backdropPointerDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget && backdropPointerDownRef.current) {
                setShareLayout(null);
              }
            }}
          >
            <div
              className={`w-full max-w-md rounded-2xl border border-zinc-800 bg-[#0d1017] p-5 shadow-2xl ${
                shareModalPresence.exiting ? 'animate-modal-out' : 'animate-modal-in'
              }`}
            >
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Share2 className="h-4 w-4 text-sky-400" />
                  <h3 className="text-sm font-semibold text-zinc-100">Share "{shareLayout.name}"</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShareLayout(null)}
                  className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <textarea
                readOnly
                rows={4}
                value={shareCode}
                onFocus={(e) => e.currentTarget.select()}
                className="mb-3 w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] text-zinc-300 outline-none"
              />

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void onExportLayout(shareLayout)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 active:scale-95"
                >
                  <Download className="h-3.5 w-3.5" /> Download JSON
                </button>

                <button
                  type="button"
                  disabled={!shareCode}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(shareCode);
                      setShareCodeCopied(true);
                      onNotify(`Copied share code for "${shareLayout.name}"`);
                    } catch {
                      // user can still copy from selected textarea
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95 disabled:opacity-40"
                >
                  {shareCodeCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {shareCodeCopied ? 'Copied!' : 'Copy Share Code'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Import Modal (Share Code OR JSON File) */}
      {importModalPresence.mounted &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm ${
              importModalPresence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
            }`}
            onPointerDown={(e) => {
              backdropPointerDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget && backdropPointerDownRef.current) {
                setImportOpen(false);
              }
            }}
          >
            <div
              className={`max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-800 bg-[#0d1017] p-5 shadow-2xl ${
                importModalPresence.exiting ? 'animate-modal-out' : 'animate-modal-in'
              }`}
            >
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FolderPlus className="h-4 w-4 text-sky-400" />
                  <h3 className="text-sm font-semibold text-zinc-100">Import Lighting Layout</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* File Drop Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setImportDragActive(true);
                }}
                onDragLeave={() => setImportDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setImportDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleImportFile(file);
                }}
                className={`mb-3 flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-4 text-center transition ${
                  importDragActive
                    ? 'border-sky-400 bg-sky-500/10'
                    : 'border-zinc-700/80 bg-zinc-950/60 hover:border-zinc-600'
                }`}
              >
                <input
                  ref={importFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleImportFile(file);
                    e.target.value = '';
                  }}
                />
                <p className="text-xs text-zinc-300">
                  Drop a <span className="font-mono text-sky-300">.gauss-lighting.json</span> file here, or{' '}
                  <button
                    type="button"
                    onClick={() => importFileInputRef.current?.click()}
                    className="font-semibold text-amber-400 underline-offset-2 hover:underline"
                  >
                    browse files
                  </button>
                </p>
              </div>

              {/* Or Paste Share Code */}
              <div className="mb-3">
                <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                  Or paste a Share Code (<span className="font-mono">GAUSS-RGB1:...</span>) or JSON
                </label>
                <textarea
                  rows={3}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="GAUSS-RGB1:..."
                  className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] text-zinc-200 placeholder-zinc-600 outline-none focus:border-sky-400/70"
                />
              </div>

              {importError && (
                <div className="animate-panel-in mb-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {importError}
                </div>
              )}

              {/* Live Preview of Decoded Import */}
              {importPreview && importCompatibility && (
                <div className="animate-panel-in mb-4 rounded-xl border border-zinc-800 bg-zinc-950/80 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-zinc-100">
                        {importPreview.name}
                      </div>
                      {importPreview.author && (
                        <div className="text-[10px] text-zinc-400">by {importPreview.author}</div>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium ${
                        importCompatibility.compatibility === 'partial'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      }`}
                    >
                      {importPreview.layoutLabel} · {importCompatibility.matchedCount}/
                      {importCompatibility.totalKeys} keys match
                    </span>
                  </div>

                  <div className="rounded-lg border border-zinc-800/80 bg-[#07090e] p-1.5">
                    <LightingMiniPreview
                      layout={importPreview}
                      boardLayout={activeBoard}
                      className="h-auto w-full"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-600"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!importPreview || busy}
                  onClick={async () => {
                    if (!importPreview) return;
                    await onImportLayout(importPreview, false);
                    setImportOpen(false);
                  }}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-100 transition hover:border-amber-400 active:scale-95 disabled:opacity-40"
                >
                  Save to Gallery
                </button>
                <button
                  type="button"
                  disabled={!importPreview || busy}
                  onClick={async () => {
                    if (!importPreview) return;
                    await onImportLayout(importPreview, true);
                    setImportOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95 disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Save &amp; Apply
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
