import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Keyboard, Loader2, Monitor, PlugZap, Radio, Search, Sparkles, X } from 'lucide-react';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';
import {
  MOD007_PID,
  MOD007_PROVEN_DEV_ID,
  MOD007_VID,
  getExperimentalBoardSummaries,
  getStagedBoardSummaries,
} from '../protocol/rongyuan/registry';
import type { BoardFormFactor, BoardPhysicalStandard } from '../protocol/rongyuan/types';
import { KeyboardSilhouette } from './KeyboardSilhouette';
import { SlidingPill } from './SlidingPill';

export interface RecognizedDeviceEntry {
  id: string;
  devId?: number;
  vid: number;
  pid: number;
  company: string;
  displayName: string;
  physicalLayout: BoardPhysicalStandard;
  formFactor: BoardFormFactor;
  hasKnob?: boolean;
  hasScreen?: boolean;
  transportLabel?: string;
  connectionType?: 'usb' | '24g' | 'bt';
  battery?: number | null;
}

export interface BoardPickerPageProps {
  busy?: boolean;
  onBack: () => void;
  onSelectMod007: () => void;
  onSelectRongyuanBoard: (devId: number) => void;
  /** Phase 2 hook: currently recognized/paired HID devices */
  recognizedDevices?: RecognizedDeviceEntry[];
  onSelectRecognizedDevice?: (device: RecognizedDeviceEntry) => void;
  onPairNewDevice?: () => void;
}

type FilterMode = 'all' | 'featured' | 'iso' | 'hybrid';
type SizeFilter = 'all' | BoardFormFactor;

interface CatalogBoardEntry {
  id: number;
  vid: number;
  pid: number;
  company: string;
  displayName: string;
  tier: 'proven' | 'staged' | 'experimental';
  physicalLayout: BoardPhysicalStandard;
  formFactor: BoardFormFactor;
  variantTag?: string;
  supportsMechanicalSwitch: boolean;
  supportsWireless: boolean;
  hasKnob: boolean;
  hasScreen: boolean;
  isMod007?: boolean;
  /** All underlying firmware dev_ids represented by this deduplicated model card */
  revisionIds: number[];
}

function fmtHex4(v: number): string {
  return `0x${v.toString(16).toUpperCase().padStart(4, '0')}`;
}

function normalizeModelGroupName(displayName: string, isTmr: boolean): string {
  let s = displayName
    .toLowerCase()
    .replace(/\(us\)|\(uk\)/g, '')
    .replace(/\b(iso|uk|us|jp)\b/g, '');
  if (isTmr) {
    s = s.replace(/\btmr\b/g, '');
  }
  return s.replace(/[-_\s]+/g, ' ').trim();
}

function pickRepresentativeBoard(group: CatalogBoardEntry[]): CatalogBoardEntry {
  // Prefer richer demo capabilities (screen, wireless, knob), then newest firmware dev_id
  const sorted = [...group].sort((a, b) => {
    const score = (x: CatalogBoardEntry) =>
      (x.hasScreen ? 4 : 0) + (x.supportsWireless ? 2 : 0) + (x.hasKnob ? 1 : 0);
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return b.id - a.id;
  });
  const best = sorted[0];
  const revisionIds = group.map((g) => g.id).sort((a, b) => a - b);
  return {
    ...best,
    // Strip noisy internal revision tags (e.g. "Rev D · Wired · #2304") when collapsed into one model card
    variantTag: undefined,
    supportsWireless: group.some((g) => g.supportsWireless),
    hasKnob: group.some((g) => g.hasKnob),
    hasScreen: group.some((g) => g.hasScreen),
    revisionIds,
  };
}

const SIZE_FILTERS: readonly SizeFilter[] = ['all', '60%', '65%', '75%', 'TKL', '98%', '100%', 'Alice'];

const BoardCardVisual: React.FC<{
  board: {
    physicalLayout: BoardPhysicalStandard;
    formFactor: BoardFormFactor;
    hasKnob?: boolean;
    hasScreen?: boolean;
  };
}> = ({ board }) => (
  <div className="flex h-full w-full items-center justify-center p-5">
    <KeyboardSilhouette
      formFactor={board.formFactor}
      physicalLayout={board.physicalLayout}
      hasKnob={board.hasKnob}
      hasScreen={board.hasScreen}
      className="h-full max-h-24 w-full max-w-[85%] transition-transform duration-200 group-hover:scale-[1.03]"
    />
  </div>
);

export const BoardPickerPage: React.FC<BoardPickerPageProps> = ({
  busy = false,
  onBack,
  onSelectMod007,
  onSelectRongyuanBoard,
  recognizedDevices = [],
  onSelectRecognizedDevice,
  onPairNewDevice,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [sizeFilter, setSizeFilter] = useState<SizeFilter>('all');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const filterPill = useSlidingIndicator(filter, []);
  const sizePill = useSlidingIndicator(sizeFilter, []);

  const { allBoards, totalProfileCount, availableSizeFilters } = useMemo(() => {
    const proven: CatalogBoardEntry = {
      id: MOD007_PROVEN_DEV_ID,
      vid: MOD007_VID,
      pid: MOD007_PID,
      company: 'Akko',
      displayName: 'MOD007S V3 HE / YOTD V2',
      tier: 'proven',
      physicalLayout: 'iso',
      formFactor: '75%',
      supportsMechanicalSwitch: false,
      supportsWireless: false,
      hasKnob: true,
      hasScreen: false,
      isMod007: true,
      revisionIds: [MOD007_PROVEN_DEV_ID],
    };
    const staged = getStagedBoardSummaries().map<CatalogBoardEntry>((s) => ({
      id: s.id,
      vid: s.vid,
      pid: s.pid,
      company: s.company,
      displayName: s.displayName,
      tier: 'staged',
      physicalLayout: s.physicalLayout,
      formFactor: s.formFactor,
      variantTag: s.variantTag,
      supportsMechanicalSwitch: Boolean(s.supportsMechanicalSwitch),
      supportsWireless: Boolean(s.supportsWireless),
      hasKnob: Boolean(s.hasKnob),
      hasScreen: Boolean(s.hasScreen),
      revisionIds: [s.id],
    }));
    const rawExperimental = getExperimentalBoardSummaries().map<CatalogBoardEntry>((s) => ({
      id: s.id,
      vid: s.vid,
      pid: s.pid,
      company: s.company,
      displayName: s.displayName,
      tier: 'experimental',
      physicalLayout: s.physicalLayout,
      formFactor: s.formFactor,
      variantTag: s.variantTag,
      supportsMechanicalSwitch: Boolean(s.supportsMechanicalSwitch),
      supportsWireless: Boolean(s.supportsWireless),
      hasKnob: Boolean(s.hasKnob),
      hasScreen: Boolean(s.hasScreen),
      revisionIds: [s.id],
    }));

    // Deduplicate experimental PCB/firmware revisions in the Demo Picker by model + layout + HE/TMR
    // (all underlying dev_ids remain active in the protocol registry for USB hardware auto-detection)
    const expGroups = new Map<string, CatalogBoardEntry[]>();
    for (const entry of rawExperimental) {
      const key = [
        entry.company.toLowerCase(),
        normalizeModelGroupName(entry.displayName, entry.supportsMechanicalSwitch),
        entry.physicalLayout,
        entry.formFactor,
        entry.supportsMechanicalSwitch ? 'tmr' : 'he',
      ].join('|');
      const list = expGroups.get(key);
      if (list) list.push(entry);
      else expGroups.set(key, [entry]);
    }
    const experimental = [...expGroups.values()].map((group) =>
      group.length === 1 ? group[0] : pickRepresentativeBoard(group)
    );

    const combined = [proven, ...staged, ...experimental];
    const presentSizes = new Set<SizeFilter>(combined.map((b) => b.formFactor));
    const sizes = SIZE_FILTERS.filter((sz) => sz === 'all' || presentSizes.has(sz));
    return {
      allBoards: combined,
      totalProfileCount: 1 + staged.length + rawExperimental.length,
      availableSizeFilters: sizes,
    };
  }, []);

  const isoCount = useMemo(
    () => allBoards.filter((b) => b.physicalLayout === 'iso').length,
    [allBoards]
  );

  const hybridCount = useMemo(
    () => allBoards.filter((b) => b.supportsMechanicalSwitch).length,
    [allBoards]
  );

  const filteredBoards = useMemo(() => {
    const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return allBoards.filter((b) => {
      if (filter === 'iso' && b.physicalLayout !== 'iso') return false;
      if (filter === 'hybrid' && !b.supportsMechanicalSwitch) return false;
      if (filter === 'featured' && b.tier === 'experimental') return false;
      if (sizeFilter !== 'all' && b.formFactor !== sizeFilter) return false;
      if (tokens.length === 0) return true;
      const haystack = [
        b.displayName,
        b.company,
        b.physicalLayout,
        b.formFactor,
        b.tier,
        b.variantTag ?? '',
        b.revisionIds.join(' '),
        `${fmtHex4(b.vid)}:${fmtHex4(b.pid)}`,
        b.supportsMechanicalSwitch ? 'mech mechanical hybrid tmr' : '',
        b.supportsWireless ? 'wireless 2.4g bluetooth bt tri-mode' : '',
        b.hasScreen ? 'screen tft oled display' : '',
        b.hasKnob ? 'knob rotary encoder' : '',
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [allBoards, filter, sizeFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [onBack]);

  return (
    <div className="animate-panel-in flex min-h-0 flex-1 flex-col overflow-hidden bg-[#090c12]">
      {/* Sticky Top Header & Filters */}
      <div className="shrink-0 border-b border-zinc-800/90 bg-[#0c1018]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 active:scale-95 disabled:opacity-45"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
            <div className="flex items-center gap-2.5">
              <div className="hidden h-9 w-9 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-400 sm:flex">
                <Keyboard className="h-4.5 w-4.5" />
              </div>
              <div>
                <h1 className="text-sm font-bold text-zinc-100 sm:text-base">
                  Keyboard Catalog &amp; Demo Picker
                </h1>
                <p className="text-[11px] text-zinc-400">
                  Simulated offline via Gauss&apos;s real protocol transports · {allBoards.length} models ({totalProfileCount} hardware revisions)
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onPairNewDevice && (
              <button
                type="button"
                disabled={busy}
                onClick={onPairNewDevice}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 shadow-sm shadow-amber-500/20 transition hover:bg-amber-400 active:scale-95 disabled:opacity-45"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
                Pair USB Device…
              </button>
            )}
            <span className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-mono text-[11px] text-zinc-400">
              {filteredBoards.length} shown
            </span>
          </div>
        </div>

        {/* Search & Filter Row */}
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2.5 border-t border-zinc-800/70 px-4 py-2.5 sm:px-6">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              ref={inputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search model, ISO/ANSI, 75%/TKL, dev_id, or TMR…"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-1.5 pl-8.5 pr-8 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-amber-400/70"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-500 transition hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div
            ref={filterPill.containerRef}
            className="relative flex items-center gap-0.5 rounded-xl border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]"
          >
            <SlidingPill
              rect={filterPill.rect}
              className="rounded-lg bg-amber-500/20 ring-1 ring-inset ring-amber-400/50"
            />
            {(
              [
                { id: 'all', label: `All (${allBoards.length})` },
                { id: 'featured', label: 'Featured' },
                { id: 'iso', label: `ISO (${isoCount})` },
                { id: 'hybrid', label: `Hybrid MX (${hybridCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-sliding-active={filter === tab.id ? 'true' : undefined}
                onClick={() => setFilter(tab.id)}
                className={`relative z-10 rounded-lg px-2.5 py-1 font-semibold transition active:scale-95 ${
                  filter === tab.id ? 'text-amber-200' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div
            ref={sizePill.containerRef}
            className="relative flex flex-wrap items-center gap-0.5 rounded-xl border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]"
          >
            <SlidingPill
              rect={sizePill.rect}
              className="rounded-lg bg-zinc-800/90 ring-1 ring-inset ring-zinc-600/60"
            />
            {availableSizeFilters.map((sz) => (
              <button
                key={sz}
                type="button"
                data-sliding-active={sizeFilter === sz ? 'true' : undefined}
                onClick={() => setSizeFilter(sz)}
                className={`relative z-10 rounded-lg px-2 py-1 font-mono text-[10.5px] font-semibold transition active:scale-95 ${
                  sizeFilter === sz ? 'text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {sz === 'all' ? 'All Sizes' : sz}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Scrollable Catalog Content */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-7xl space-y-6 px-4 py-5 sm:px-6">
          {/* Phase 2 Hook: Currently Recognized / Connected USB Devices */}
          {recognizedDevices.length > 0 && onSelectRecognizedDevice && (
            <section>
              <div className="mb-3 flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                  Recognized Devices ({recognizedDevices.length})
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {recognizedDevices.map((dev) => (
                  <button
                    key={dev.id}
                    type="button"
                    disabled={busy}
                    onClick={() => onSelectRecognizedDevice(dev)}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-emerald-500/40 bg-[#0d1418] text-left transition hover:border-emerald-400 hover:bg-zinc-900/90 active:scale-[0.985] disabled:opacity-45"
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-emerald-500/20 bg-gradient-to-b from-zinc-900/90 to-[#090c12]">
                      <BoardCardVisual
                        board={{
                          physicalLayout: dev.physicalLayout,
                          formFactor: dev.formFactor,
                          hasKnob: dev.hasKnob,
                          hasScreen: dev.hasScreen,
                        }}
                      />
                      <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
                        {typeof dev.battery === 'number' &&
                          (dev.connectionType === '24g' || dev.connectionType === 'bt') && (
                            <span
                              className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold backdrop-blur-sm ${
                                dev.battery < 20
                                  ? 'border-red-500/45 bg-red-500/20 text-red-200'
                                  : dev.battery < 50
                                    ? 'border-amber-500/45 bg-amber-500/20 text-amber-200'
                                    : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                              }`}
                            >
                              {dev.battery}%
                            </span>
                          )}
                        <span className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300 backdrop-blur-sm">
                          {dev.transportLabel ?? 'Connected'}
                        </span>
                      </div>
                    </div>
                    <div className="p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-zinc-100 group-hover:text-emerald-200">
                          {dev.displayName}
                        </span>
                        <span className="shrink-0 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
                          {dev.formFactor}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[10px] text-zinc-400">
                        <span className="capitalize">{dev.company}</span>
                        <span>·</span>
                        <span>
                          {fmtHex4(dev.vid)}:{fmtHex4(dev.pid)}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Offline Demo Mode Catalog */}
          <section>
            {recognizedDevices.length > 0 && (
              <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-zinc-400">
                Offline Demo Catalog
              </h2>
            )}

            {filteredBoards.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/50 py-14 text-center text-xs text-zinc-500">
                No keyboards match &ldquo;{search}&rdquo;.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {filteredBoards.map((board) => (
                  <button
                    key={`${board.tier}-${board.id}`}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (board.isMod007) {
                        onSelectMod007();
                      } else {
                        onSelectRongyuanBoard(board.id);
                      }
                    }}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-800/85 bg-[#0e121a] text-left transition hover:border-amber-400/60 hover:bg-zinc-900/90 active:scale-[0.985] disabled:opacity-45"
                  >
                    {/* Image Stage */}
                    <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-zinc-800/70 bg-gradient-to-b from-zinc-900/95 via-[#0d1118] to-[#090c12]">
                      <BoardCardVisual board={board} />

                      {/* Top-right Tier / Feature Pills */}
                      <div className="absolute right-2.5 top-2.5 flex flex-wrap justify-end items-center gap-1">
                        {board.tier === 'proven' && (
                          <span className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-300 backdrop-blur-sm">
                            Proven
                          </span>
                        )}
                        {board.tier === 'staged' && (
                          <span className="rounded-md border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-sky-300 backdrop-blur-sm">
                            Staged
                          </span>
                        )}
                        {board.tier === 'experimental' && (
                          <span className="rounded-md border border-zinc-700/80 bg-zinc-900/80 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-zinc-400 backdrop-blur-sm">
                            Experimental
                          </span>
                        )}
                        {board.supportsMechanicalSwitch && (
                          <span className="inline-flex items-center gap-0.5 rounded-md border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-300 backdrop-blur-sm">
                            <Sparkles className="h-2.5 w-2.5" /> Hybrid MX
                          </span>
                        )}
                        {board.hasScreen && (
                          <span className="inline-flex items-center gap-0.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-sky-300 backdrop-blur-sm">
                            <Monitor className="h-2.5 w-2.5" /> Screen
                          </span>
                        )}
                        {board.supportsWireless && (
                          <span className="inline-flex items-center gap-0.5 rounded-md border border-teal-500/40 bg-teal-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-teal-300 backdrop-blur-sm">
                            <Radio className="h-2.5 w-2.5" /> Wireless
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Card Details */}
                    <div className="flex flex-1 flex-col justify-between p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-1 text-xs font-bold text-zinc-100 group-hover:text-amber-200">
                          {board.displayName}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                              board.physicalLayout === 'iso'
                                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                                : board.physicalLayout === 'jis'
                                  ? 'border-violet-500/40 bg-violet-500/15 text-violet-300'
                                  : 'border-zinc-700/80 bg-zinc-800/70 text-zinc-300'
                            }`}
                          >
                            {board.physicalLayout}
                          </span>
                          <span className="rounded border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[9px] font-medium text-zinc-400">
                            {board.formFactor}
                          </span>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                        <span className="font-medium capitalize text-zinc-400">{board.company}</span>
                        <span className="text-zinc-700">·</span>
                        <span className="font-mono text-[10px] text-zinc-500">id {board.id}</span>
                        {board.revisionIds.length > 1 ? (
                          <span
                            title={`Covers ${board.revisionIds.length} hardware revisions: ${board.revisionIds.join(', ')}`}
                            className="ml-auto rounded border border-zinc-700/70 bg-zinc-900/80 px-1.5 py-0.5 font-mono text-[9px] text-zinc-300"
                          >
                            {board.revisionIds.length} revs
                          </span>
                        ) : (
                          board.variantTag && (
                            <span className="ml-auto rounded border border-zinc-700/70 bg-zinc-900/80 px-1.5 py-0.5 font-mono text-[9px] text-zinc-300">
                              {board.variantTag}
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
