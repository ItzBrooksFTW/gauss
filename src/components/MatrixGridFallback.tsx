import React, { useMemo, useState } from 'react';
import { Grid3X3, List, Search } from 'lucide-react';
import {
  formatAkkoKeycode,
  formatUnitsMm,
  getSwitchMaxTravelMm,
  isMechanicalSwitch,
  mmToUnits,
} from '../data/ukIsoLayout';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';
import {
  findAlphaSlotIndices,
  findWasdSlotIndices,
} from '../protocol/rongyuan/matrix';
import type { RongyuanMatrixSlot } from '../protocol/rongyuan/types';
import type {
  DeviceInfo,
  KeyHallConfig,
  KeymapLayerId,
  RgbColor,
  RgbSettings,
} from '../protocol/types';
import type { StudioTab } from './KeyboardVisual';
import { SlidingPill } from './SlidingPill';
import { Tooltip } from './Tooltip';

interface MatrixGridFallbackProps {
  info: DeviceInfo;
  slots: RongyuanMatrixSlot[];
  keys: Record<number, KeyHallConfig>;
  keymaps: Record<KeymapLayerId, Record<number, number>>;
  activeLayer: KeymapLayerId;
  activeTab: StudioTab;
  rgb: RgbSettings;
  ledPowerOff?: boolean;
  perKeyRgb: Record<number, RgbColor>;
  paintBrushActive?: boolean;
  onPaintKey?: (keyIdx: number, clear?: boolean) => void;
  onPaintStrokeEnd?: () => void;
  selectedKeys: Set<number>;
  maxSelect?: number;
  liveTravel: Record<number, number>;
  osLayoutMap: Map<string, string>;
  onSelectKeys: (next: Set<number>) => void;
  onToggleKey: (idx: number, additive: boolean) => void;
}

type FallbackViewMode = 'grid' | 'list';

export const MatrixGridFallback: React.FC<MatrixGridFallbackProps> = ({
  info,
  slots,
  keys,
  keymaps,
  activeLayer,
  activeTab,
  rgb,
  ledPowerOff = false,
  perKeyRgb,
  paintBrushActive = false,
  onPaintKey,
  onPaintStrokeEnd,
  selectedKeys,
  maxSelect,
  liveTravel,
  osLayoutMap,
  onSelectKeys,
  onToggleKey,
}) => {
  const [viewMode, setViewMode] = useState<FallbackViewMode>('grid');
  const [search, setSearch] = useState('');
  const [paintMode, setPaintMode] = useState<'paint' | 'erase' | null>(null);

  const viewPill = useSlidingIndicator(viewMode);
  const unitsPerMm = info.travelMultiplier ?? 200;
  const precisionMm = 1 / unitsPerMm;

  const activeLayerMap = keymaps[activeLayer] ?? keymaps.base;

  const { maxCol, maxRow, cellMap } = useMemo(() => {
    let mc = 0;
    let mr = 0;
    const map = new Map<string, RongyuanMatrixSlot>();
    for (const s of slots) {
      if (s.col > mc) mc = s.col;
      if (s.row > mr) mr = s.row;
      map.set(`${s.row}:${s.col}`, s);
    }
    return { maxCol: mc, maxRow: Math.max(5, mr), cellMap: map };
  }, [slots]);

  const wasdIndices = useMemo(() => findWasdSlotIndices(slots), [slots]);
  const alphaIndices = useMemo(() => findAlphaSlotIndices(slots), [slots]);

  const filteredSlots = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return slots;
    return slots.filter((s) => {
      const mapped = activeLayerMap[s.keyIdx];
      const disp = mapped ? formatAkkoKeycode(mapped, osLayoutMap) : s.label;
      return (
        disp.toLowerCase().includes(q) ||
        s.label.toLowerCase().includes(q) ||
        `k${s.keyIdx}`.includes(q) ||
        `0x${s.hidUsage.toString(16)}`.includes(q)
      );
    });
  }, [slots, search, activeLayerMap, osLayoutMap]);

  const handleSlotPointerDown = (
    e: React.PointerEvent,
    keyIdx: number
  ) => {
    if (paintBrushActive && activeTab === 'lighting' && onPaintKey) {
      if (e.button === 2) {
        e.preventDefault();
        setPaintMode('erase');
        onPaintKey(keyIdx, true);
        return;
      }
      if (e.button !== 0) return;
      e.preventDefault();
      setPaintMode('paint');
      onPaintKey(keyIdx);
      return;
    }
    if (e.button !== 0) return;
    const additive = maxSelect !== 1 && (e.ctrlKey || e.metaKey || e.shiftKey);
    if (additive && maxSelect !== undefined && !selectedKeys.has(keyIdx) && selectedKeys.size >= maxSelect) {
      return;
    }
    onToggleKey(keyIdx, additive);
  };

  const handleSlotPointerEnter = (keyIdx: number) => {
    if (paintMode && paintBrushActive && activeTab === 'lighting' && onPaintKey) {
      onPaintKey(keyIdx, paintMode === 'erase');
    }
  };

  const renderBadge = (cfg: KeyHallConfig | undefined) => {
    if (!cfg) return null;
    if (isMechanicalSwitch(cfg.switchTypeId)) {
      return (
        <span className="rounded bg-amber-500/20 px-1 font-mono text-[8px] font-bold text-amber-300">
          MECH
        </span>
      );
    }
    if (cfg.mode === 7) {
      return (
        <span className="rounded bg-rose-500/20 px-1 font-mono text-[8px] font-bold text-rose-300">
          SOCD
        </span>
      );
    }
    if (cfg.mode === 2) {
      return (
        <span className="rounded bg-violet-500/20 px-1 font-mono text-[8px] font-bold text-violet-300">
          DKS
        </span>
      );
    }
    if (cfg.mode === 3) {
      return (
        <span className="rounded bg-fuchsia-500/20 px-1 font-mono text-[8px] font-bold text-fuchsia-300">
          MT
        </span>
      );
    }
    if (cfg.mode === 4 || cfg.mode === 5) {
      return (
        <span className="rounded bg-emerald-500/20 px-1 font-mono text-[8px] font-bold text-emerald-300">
          TGL
        </span>
      );
    }
    if (cfg.rtEnabled) {
      return (
        <span className="rounded bg-sky-500/20 px-1 font-mono text-[8px] font-bold text-sky-300">
          RT
        </span>
      );
    }
    return null;
  };

  const getSlotRgbBg = (keyIdx: number): string | undefined => {
    if (activeTab !== 'lighting' || ledPowerOff || rgb.brightness <= 0) return undefined;
    if (rgb.mode === 13) {
      const c = perKeyRgb[keyIdx];
      if (!c || (c.r === 0 && c.g === 0 && c.b === 0)) return undefined;
      return `rgba(${c.r}, ${c.g}, ${c.b}, 0.24)`;
    }
    if (rgb.mode === 1) {
      return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.18)`;
    }
    return undefined;
  };

  const endPaint = () => {
    if (paintMode) {
      setPaintMode(null);
      onPaintStrokeEnd?.();
    }
  };

  return (
    <div
      onContextMenu={(e) => {
        if (paintBrushActive && activeTab === 'lighting') e.preventDefault();
      }}
      onPointerUp={endPaint}
      onPointerLeave={endPaint}
      className="animate-panel-in rounded-2xl border border-zinc-800/90 bg-[#0c0f16]/95 p-3.5 shadow-xl"
    >
      {/* Top Bar: Device Metadata, View Switcher & Quick Selection */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-zinc-100">{info.productName}</span>
          <span className="rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            dev_id {info.deviceId}
          </span>
          <span className="rounded-md border border-sky-500/35 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
            {precisionMm < 0.01 ? precisionMm.toFixed(3) : precisionMm.toFixed(2)} mm step
          </span>
          {info.boardTier === 'staged' && (
            <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
              Staged · Matrix Fallback
            </span>
          )}
          {info.boardTier === 'experimental' && (
            <span className="rounded-md border border-orange-500/45 bg-orange-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-orange-300">
              Experimental · Matrix Fallback
            </span>
          )}
          {info.capabilities?.supportsMechanicalSwitch && (
            <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
              Hybrid MX + Magnetic
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Selection Pills */}
          <div className="flex items-center gap-1 text-[10px]">
            {maxSelect === undefined && (
              <>
                <button
                  type="button"
                  onClick={() => onSelectKeys(new Set(slots.map((s) => s.keyIdx)))}
                  className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 font-semibold text-zinc-300 transition hover:border-amber-400/60 hover:text-amber-200 active:scale-95"
                >
                  All ({slots.length})
                </button>
                {wasdIndices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSelectKeys(new Set(wasdIndices))}
                    className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 font-semibold text-zinc-300 transition hover:border-sky-400/60 hover:text-sky-200 active:scale-95"
                  >
                    WASD
                  </button>
                )}
                {alphaIndices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSelectKeys(new Set(alphaIndices))}
                    className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 font-semibold text-zinc-300 transition hover:border-zinc-600 hover:text-zinc-100 active:scale-95"
                  >
                    Alphas
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => onSelectKeys(new Set())}
              className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 font-semibold text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-200 active:scale-95"
            >
              Clear
            </button>
          </div>

          {/* Matrix Grid / Slot List Switcher */}
          <div
            ref={viewPill.containerRef}
            className="relative flex items-center gap-0.5 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5"
          >
            <SlidingPill
              rect={viewPill.rect}
              className="rounded-md bg-amber-500/20 ring-1 ring-inset ring-amber-400/50"
            />
            <button
              type="button"
              data-sliding-active={viewMode === 'grid' ? 'true' : undefined}
              onClick={() => setViewMode('grid')}
              className={`relative z-10 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-semibold transition active:scale-95 ${
                viewMode === 'grid' ? 'text-amber-200' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Grid3X3 className="h-3 w-3" />
              Matrix Grid
            </button>
            <button
              type="button"
              data-sliding-active={viewMode === 'list' ? 'true' : undefined}
              onClick={() => setViewMode('list')}
              className={`relative z-10 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-semibold transition active:scale-95 ${
                viewMode === 'list' ? 'text-amber-200' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <List className="h-3 w-3" />
              Slot List
            </button>
          </div>
        </div>
      </div>

      {/* Matrix Grid View (Row 0..maxRow x Col 0..maxCol matching Rongyuan 6-row scan matrix) */}
      {viewMode === 'grid' ? (
        <div className="overflow-x-auto pb-1">
          <div
            className="grid min-w-[780px] gap-1"
            style={{
              gridTemplateColumns: `repeat(${maxCol + 1}, minmax(40px, 1fr))`,
            }}
          >
            {Array.from({ length: maxRow + 1 }, (_, row) =>
              Array.from({ length: maxCol + 1 }, (_, col) => {
                const slot = cellMap.get(`${row}:${col}`);
                if (!slot) {
                  return (
                    <div
                      key={`${row}:${col}`}
                      className="h-11 rounded-lg border border-transparent bg-zinc-950/20"
                    />
                  );
                }
                const cfg = keys[slot.keyIdx];
                const isSelected = selectedKeys.has(slot.keyIdx);
                const mappedCode = activeLayerMap[slot.keyIdx];
                const displayLabel =
                  mappedCode !== undefined && mappedCode !== 0
                    ? formatAkkoKeycode(mappedCode, osLayoutMap)
                    : activeLayer === 'base'
                      ? slot.label
                      : '—';
                const isRemapped =
                  activeLayer === 'base' &&
                  mappedCode !== undefined &&
                  mappedCode !== slot.defaultCode;
                const isMechKey = isMechanicalSwitch(cfg?.switchTypeId);
                const keyMaxTravelMm = info.profileMaxTravelMm ?? getSwitchMaxTravelMm(cfg?.switchTypeId);
                const keyMaxUnits = Math.max(1, mmToUnits(keyMaxTravelMm, unitsPerMm));
                const travel = liveTravel[slot.keyIdx] ?? 0;
                const travelFrac = keyMaxUnits > 0 ? Math.min(1, Math.max(0, travel / keyMaxUnits)) : 0;
                const rgbTint = getSlotRgbBg(slot.keyIdx);

                return (
                  <Tooltip
                    key={slot.keyIdx}
                    content={`Slot k${slot.keyIdx} (R${row}·C${col}) · Default: ${slot.label}${
                      cfg
                        ? isMechanicalSwitch(cfg.switchTypeId)
                          ? ' · Mechanical Switch (MX Contact)'
                          : ` · Act ${formatUnitsMm(cfg.actuationUnits, false, unitsPerMm)} mm${
                              cfg.rtEnabled
                                ? ` · RT ↓${formatUnitsMm(cfg.rtPressUnits, false, unitsPerMm)}`
                                : ''
                            }`
                        : ''
                    }`}
                  >
                    <button
                      type="button"
                      onPointerDown={(e) => handleSlotPointerDown(e, slot.keyIdx)}
                      onPointerEnter={() => handleSlotPointerEnter(slot.keyIdx)}
                      style={rgbTint ? { backgroundColor: rgbTint } : undefined}
                      className={`group relative flex h-11 w-full flex-col justify-between overflow-hidden rounded-lg border px-1.5 py-1 text-left transition active:scale-[0.97] ${
                        isSelected
                          ? 'border-amber-400 bg-amber-500/15 shadow-[0_0_0_1px_rgba(251,191,36,0.35)]'
                          : isRemapped
                            ? 'border-sky-500/45 bg-zinc-900/90 hover:border-sky-400/70'
                            : 'border-zinc-800/90 bg-zinc-950/85 hover:border-zinc-600'
                      }`}
                    >
                      {/* Live Travel Fill Bar (direct GPU scaleY, 0ms lag — locked 1:1 with SwitchVisualizer) */}
                      {!isMechKey && travelFrac > 0.002 && (
                        <div
                          className="pointer-events-none absolute inset-0 origin-bottom bg-sky-400/25"
                          style={{ transform: `scaleY(${travelFrac.toFixed(4)})` }}
                        />
                      )}
                      <div className="relative z-10 flex w-full items-center justify-between gap-0.5">
                        <span
                          className={`truncate text-[10px] font-bold leading-tight ${
                            isSelected ? 'text-amber-200' : 'text-zinc-100'
                          }`}
                        >
                          {displayLabel}
                        </span>
                        {renderBadge(cfg)}
                      </div>
                      <div className="relative z-10 flex w-full items-center justify-between font-mono text-[8.5px] leading-none text-zinc-500">
                        <span>k{slot.keyIdx}</span>
                        {cfg && (
                          <span
                            className={
                              isMechanicalSwitch(cfg.switchTypeId)
                                ? 'text-amber-300/90'
                                : cfg.rtEnabled
                                  ? 'text-sky-300/90'
                                  : 'text-zinc-400'
                            }
                          >
                            {isMechanicalSwitch(cfg.switchTypeId)
                              ? 'MX'
                              : formatUnitsMm(cfg.actuationUnits, false, unitsPerMm)}
                          </span>
                        )}
                      </div>
                    </button>
                  </Tooltip>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* Searchable Slot List View */
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by key label, matrix slot (e.g. k14), or HID hex…"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-3 text-xs text-zinc-200 placeholder-zinc-500 outline-none transition focus:border-amber-400/70"
            />
          </div>
          <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {filteredSlots.map((slot) => {
              const cfg = keys[slot.keyIdx];
              const isSelected = selectedKeys.has(slot.keyIdx);
              const mappedCode = activeLayerMap[slot.keyIdx];
              const displayLabel =
                mappedCode !== undefined && mappedCode !== 0
                  ? formatAkkoKeycode(mappedCode, osLayoutMap)
                  : activeLayer === 'base'
                    ? slot.label
                    : '—';
              const rgbTint = getSlotRgbBg(slot.keyIdx);

              return (
                <button
                  key={slot.keyIdx}
                  type="button"
                  onPointerDown={(e) => handleSlotPointerDown(e, slot.keyIdx)}
                  onPointerEnter={() => handleSlotPointerEnter(slot.keyIdx)}
                  style={rgbTint ? { backgroundColor: rgbTint } : undefined}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition active:scale-[0.98] ${
                    isSelected
                      ? 'border-amber-400 bg-amber-500/15'
                      : 'border-zinc-800/90 bg-zinc-950/85 hover:border-zinc-600'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-zinc-100">{displayLabel}</div>
                    <div className="font-mono text-[9.5px] text-zinc-500">
                      k{slot.keyIdx} · R{slot.row}C{slot.col}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-0.5">
                    {renderBadge(cfg)}
                    {cfg && (
                      <span
                        className={`font-mono text-[9.5px] ${
                          isMechanicalSwitch(cfg.switchTypeId) ? 'font-semibold text-amber-300' : 'text-zinc-400'
                        }`}
                      >
                        {isMechanicalSwitch(cfg.switchTypeId)
                          ? 'MX'
                          : `${formatUnitsMm(cfg.actuationUnits, false, unitsPerMm)}mm`}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
