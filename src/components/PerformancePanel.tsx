import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Link,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Unlink2,
  Zap,
} from 'lucide-react';
import {
  KEY_BY_IDX,
  SWITCH_TYPES,
  TRAVEL_SHIFT_MULTIPLIERS,
  TRAVEL_STEP_OPTIONS,
  formatUnitsMm,
  mmToUnits,
  normalizeSwitchTypeId,
} from '../data/ukIsoLayout';
import type { DeviceSettings, KeyHallConfig } from '../protocol/types';
import { CommitSlider } from './CommitSlider';
import type { KeyboardHighlightFeature } from './KeyboardVisual';
import { SlidingPill } from './SlidingPill';
import { StudioSelect } from './StudioSelect';
import { StudioSwitch } from './StudioSwitch';
import { SwitchVisualizer } from './SwitchVisualizer';
import { Tooltip } from './Tooltip';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';

interface PerformancePanelProps {
  selectedKeys: Set<number>;
  keys: Record<number, KeyHallConfig>;
  settings: DeviceSettings;
  liveTravel: Record<number, number>;
  hardwareActuatedKeys?: Record<number, boolean>;
  lastTravelEvent: { keyIdx: number; seq: number; ts: number } | null;
  osLayoutMap: Map<string, string>;
  busy: boolean;
  travelStepUnits: number;
  travelShiftMultiplier: number;
  onChangeTravelStepUnits: (units: number) => void;
  onChangeTravelShiftMultiplier: (mult: number) => void;
  onUpdateKeys: (indices: number[], patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>) => Promise<void>;
  onRestoreDefaultBaseKeys?: (indices: number[]) => Promise<void>;
  onHoverFeature?: (feature: KeyboardHighlightFeature) => void;
}

const ACTUATION_PILLS_MM = [0.1, 0.2, 0.3, 0.5, 1.0, 1.5, 2.0];
const RT_PILLS_MM = [0.005, 0.01, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5];

export const PerformancePanel: React.FC<PerformancePanelProps> = ({
  selectedKeys,
  keys,
  settings,
  liveTravel,
  hardwareActuatedKeys,
  lastTravelEvent,
  osLayoutMap,
  busy,
  travelStepUnits,
  travelShiftMultiplier,
  onChangeTravelStepUnits,
  onChangeTravelShiftMultiplier,
  onUpdateKeys,
  onRestoreDefaultBaseKeys,
  onHoverFeature,
}) => {
  const selectedList = Array.from(selectedKeys);
  const primaryIdx = selectedList[0];
  const primaryCfg = primaryIdx !== undefined ? keys[primaryIdx] : undefined;

  const [liveKeyIdx, setLiveKeyIdx] = useState<number | null>(null);
  const lastSeenSeqRef = useRef<number>(lastTravelEvent?.seq ?? 0);

  // Follow any newly pressed physical key for live switch visualization
  useEffect(() => {
    if (lastTravelEvent !== null && lastTravelEvent.seq !== lastSeenSeqRef.current) {
      lastSeenSeqRef.current = lastTravelEvent.seq;
      if (keys[lastTravelEvent.keyIdx]) {
        setLiveKeyIdx(lastTravelEvent.keyIdx);
      }
    }
  }, [lastTravelEvent, keys]);

  // Snap visualizer back to selected key (or waiting state) when selection changes
  useEffect(() => {
    setLiveKeyIdx(null);
  }, [selectedKeys]);

  const [linkRt, setLinkRt] = useState(true);
  const [separateRelease, setSeparateRelease] = useState(false);
  const [stepMenuOpen, setStepMenuOpen] = useState(false);
  const stepMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!stepMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (stepMenuRef.current && !stepMenuRef.current.contains(e.target as Node)) {
        setStepMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStepMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [stepMenuOpen]);

  const formatDeltaMm = (units: number) => `${formatUnitsMm(units)} mm`;

  const [draftAct, setDraftAct] = useState<number | null>(null);
  const [draftRel, setDraftRel] = useState<number | null>(null);
  const [draftRtPress, setDraftRtPress] = useState<number | null>(null);
  const [draftRtRel, setDraftRtRel] = useState<number | null>(null);
  const [draftTopDz, setDraftTopDz] = useState<number | null>(null);
  const [draftBotDz, setDraftBotDz] = useState<number | null>(null);

  const isDrafting =
    draftAct !== null ||
    draftRel !== null ||
    draftRtPress !== null ||
    draftRtRel !== null ||
    draftTopDz !== null ||
    draftBotDz !== null;

  useEffect(() => {
    if (isDrafting) {
      setLiveKeyIdx(null);
    }
  }, [isDrafting]);

  useEffect(() => {
    setDraftAct(null);
    setDraftRel(null);
    setDraftRtPress(null);
    setDraftRtRel(null);
    setDraftTopDz(null);
    setDraftBotDz(null);
    setLiveKeyIdx(null);
    if (primaryCfg) {
      setLinkRt(primaryCfg.rtPressUnits === primaryCfg.rtReleaseUnits);
      setSeparateRelease(primaryCfg.actuationUnits !== primaryCfg.releaseUnits);
    } else {
      setLinkRt(true);
      setSeparateRelease(false);
    }
  }, [
    primaryIdx,
    primaryCfg?.actuationUnits,
    primaryCfg?.releaseUnits,
    primaryCfg?.rtEnabled,
    primaryCfg?.rtPressUnits,
    primaryCfg?.rtReleaseUnits,
    primaryCfg?.topDeadzoneUnits,
    primaryCfg?.bottomDeadzoneUnits,
  ]);

  const shownAct = draftAct ?? primaryCfg?.actuationUnits ?? 320;
  const shownRel = draftRel ?? primaryCfg?.releaseUnits ?? shownAct;
  const shownRtPress = draftRtPress ?? primaryCfg?.rtPressUnits ?? 30;
  const shownRtRel = draftRtRel ?? primaryCfg?.rtReleaseUnits ?? 30;
  const shownTopDz = draftTopDz ?? primaryCfg?.topDeadzoneUnits ?? 0;
  const shownBotDz = draftBotDz ?? primaryCfg?.bottomDeadzoneUnits ?? 20;

  const getKeyLabel = (idx: number | undefined): string => {
    const def = idx !== undefined ? KEY_BY_IDX.get(idx) : undefined;
    if (!def) return '—';
    if (def.domCode && osLayoutMap.has(def.domCode)) {
      const ch = osLayoutMap.get(def.domCode);
      if (ch && ch.trim().length > 0) return ch.length === 1 ? ch.toUpperCase() : ch;
    }
    return def.label;
  };

  const primaryLabel = getKeyLabel(primaryIdx);

  const applyPreset = async (preset: 'fps' | 'ultra' | 'typing' | 'reset') => {
    if (selectedList.length === 0) return;
    if (preset === 'fps') {
      await onUpdateKeys(selectedList, {
        actuationUnits: mmToUnits(0.3),
        releaseUnits: mmToUnits(0.3),
        rtEnabled: true,
        rtPressUnits: mmToUnits(0.15),
        rtReleaseUnits: mmToUnits(0.15),
        topDeadzoneUnits: 0,
        bottomDeadzoneUnits: mmToUnits(0.1),
      });
    } else if (preset === 'ultra') {
      await onUpdateKeys(selectedList, {
        actuationUnits: mmToUnits(0.1),
        releaseUnits: mmToUnits(0.1),
        rtEnabled: true,
        rtPressUnits: mmToUnits(0.1),
        rtReleaseUnits: mmToUnits(0.1),
        topDeadzoneUnits: 0,
        bottomDeadzoneUnits: mmToUnits(0.05),
      });
    } else if (preset === 'typing') {
      await onUpdateKeys(selectedList, {
        actuationUnits: mmToUnits(1.8),
        releaseUnits: mmToUnits(1.6),
        rtEnabled: false,
        topDeadzoneUnits: mmToUnits(0.1),
        bottomDeadzoneUnits: mmToUnits(0.1),
      });
    } else {
      const modTapIndices = selectedList.filter((idx) => keys[idx]?.mode === 3);
      await onUpdateKeys(selectedList, {
        actuationUnits: mmToUnits(1.6),
        releaseUnits: mmToUnits(1.6),
        rtEnabled: false,
        rtPressUnits: mmToUnits(0.3),
        rtReleaseUnits: mmToUnits(0.3),
        mode: 0,
        socdPartnerIdx: 0xff,
        topDeadzoneUnits: 0,
        bottomDeadzoneUnits: mmToUnits(0.1),
      });
      if (modTapIndices.length > 0 && onRestoreDefaultBaseKeys) {
        await onRestoreDefaultBaseKeys(modTapIndices);
      }
    }
  };

  const hasSelection = Boolean(primaryCfg);
  const controlsDisabled = busy || !hasSelection;
  const rtEnabled = primaryCfg?.rtEnabled ?? false;
  const disabledCardClass = !hasSelection ? 'opacity-50 grayscale-[30%] select-none' : '';

  const stepPill = useSlidingIndicator(travelStepUnits, [stepMenuOpen]);
  const multPill = useSlidingIndicator(travelShiftMultiplier, [stepMenuOpen]);
  const actPill = useSlidingIndicator(hasSelection ? shownAct : null);
  const rtPill = useSlidingIndicator(
    hasSelection && rtEnabled && shownRtPress === shownRtRel ? shownRtPress : null
  );

  const activeLiveCfg = liveKeyIdx !== null ? keys[liveKeyIdx] : undefined;
  const showingUnselectedLive = Boolean(activeLiveCfg) && (liveKeyIdx === null || !selectedKeys.has(liveKeyIdx));
  const isWaitingForKey = !hasSelection && !activeLiveCfg;
  const vizKeyIdx = activeLiveCfg ? (liveKeyIdx ?? undefined) : primaryIdx;
  const vizCfg = vizKeyIdx !== undefined ? keys[vizKeyIdx] : undefined;
  const vizSwitchMaxMm =
    SWITCH_TYPES.find((sw) => sw.id === normalizeSwitchTypeId(vizCfg?.switchTypeId ?? 0x18))
      ?.maxTravelMm ?? 3.4;
  const useDrafts = hasSelection && !showingUnselectedLive;
  const vizKeyLabel = showingUnselectedLive
    ? getKeyLabel(vizKeyIdx)
    : hasSelection
      ? selectedList.length === 1
        ? primaryLabel
        : liveKeyIdx !== null && selectedKeys.has(liveKeyIdx)
          ? `${getKeyLabel(liveKeyIdx)} · ${selectedList.length} Keys`
          : `${selectedList.length} Keys`
      : 'Press any key';

  return (
    <div className="grid gap-3 lg:grid-cols-[268px_1fr]">
      {/* Left: Animated Switch Cross-Section SVG */}
      <SwitchVisualizer
        keyId={vizKeyIdx}
        keyLabel={vizKeyLabel}
        actuationUnits={useDrafts ? (draftAct ?? vizCfg?.actuationUnits ?? 320) : (vizCfg?.actuationUnits ?? 320)}
        releaseUnits={
          useDrafts
            ? (draftRel ?? vizCfg?.releaseUnits ?? vizCfg?.actuationUnits ?? 320)
            : (vizCfg?.releaseUnits ?? vizCfg?.actuationUnits ?? 320)
        }
        rtEnabled={vizCfg?.rtEnabled ?? false}
        rtPressUnits={useDrafts ? (draftRtPress ?? vizCfg?.rtPressUnits ?? 30) : (vizCfg?.rtPressUnits ?? 30)}
        rtReleaseUnits={useDrafts ? (draftRtRel ?? vizCfg?.rtReleaseUnits ?? 30) : (vizCfg?.rtReleaseUnits ?? 30)}
        topDeadzoneUnits={useDrafts ? (draftTopDz ?? vizCfg?.topDeadzoneUnits ?? 0) : (vizCfg?.topDeadzoneUnits ?? 0)}
        bottomDeadzoneUnits={
          useDrafts ? (draftBotDz ?? vizCfg?.bottomDeadzoneUnits ?? 20) : (vizCfg?.bottomDeadzoneUnits ?? 20)
        }
        liveTravelUnits={vizKeyIdx !== undefined ? (liveTravel[vizKeyIdx] ?? 0) : 0}
        hardwareActuated={vizKeyIdx !== undefined ? hardwareActuatedKeys?.[vizKeyIdx] : undefined}
        antiJitter={settings.antiJitter}
        stabilizerLevel={settings.stabilizerLevel}
        maxTravelMm={vizSwitchMaxMm}
        autoDetected={showingUnselectedLive}
        waitingForKey={isWaitingForKey}
      />

      {/* Right: Clean Flagship Tuning Controls */}
      <div className="space-y-3">
        {/* Preset Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800/80 bg-[#0d1017] px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className={`text-xs font-semibold ${hasSelection ? 'text-zinc-200' : 'text-zinc-500'}`}>
              {!hasSelection
                ? 'Select a key above to configure'
                : selectedList.length === 1
                  ? `Tuning ${primaryLabel}`
                  : `Batch Tuning ${selectedList.length} Selected Keys`}
            </div>
            {/* Compact Step Size & Shift Multiplier Popover */}
            <div ref={stepMenuRef} className="relative">
              <Tooltip content="Configure -/+ click step size and Shift-click multiplier">
                <button
                  type="button"
                  onClick={() => setStepMenuOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10.5px] transition ${
                    stepMenuOpen
                      ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                  }`}
                >
                  <SlidersHorizontal className="h-3 w-3 text-amber-400/80" />
                  <span>{formatUnitsMm(travelStepUnits)}</span>
                  <span className="text-zinc-600">·</span>
                  <span>⇧×{travelShiftMultiplier}</span>
                  <ChevronDown
                    className={`h-3 w-3 transition-transform duration-150 ${
                      stepMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </Tooltip>
              {stepMenuOpen && (
                <div className="animate-menu-in absolute left-0 top-full z-40 mt-1.5 w-64 rounded-xl border border-zinc-700/90 bg-[#0b0e15]/98 p-3 shadow-2xl shadow-black/85 backdrop-blur-md">
                  <div className="mb-2.5">
                    <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                      <span className="font-semibold text-zinc-200">Click Step Size</span>
                      <span className="font-mono text-amber-300">
                        {formatUnitsMm(travelStepUnits)} mm
                      </span>
                    </div>
                    <div
                      ref={stepPill.containerRef}
                      className="relative grid grid-cols-5 gap-1"
                    >
                      <SlidingPill
                        above
                        rect={stepPill.rect}
                        className="rounded-md border border-amber-400 bg-amber-500/20"
                      />
                      {TRAVEL_STEP_OPTIONS.map((u) => {
                        const active = travelStepUnits === u;
                        return (
                          <button
                            key={u}
                            type="button"
                            data-sliding-active={active ? 'true' : undefined}
                            onClick={() => onChangeTravelStepUnits(u)}
                            className={`relative z-10 rounded-md border py-1 font-mono text-[10px] font-semibold transition active:scale-95 ${
                              active
                                ? 'border-transparent text-amber-200'
                                : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                            }`}
                          >
                            {formatUnitsMm(u)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                      <span className="font-semibold text-zinc-200">Shift Multiplier</span>
                      <span className="font-mono text-sky-300">
                        {formatUnitsMm(travelStepUnits * travelShiftMultiplier)} mm
                      </span>
                    </div>
                    <div
                      ref={multPill.containerRef}
                      className="relative grid grid-cols-4 gap-1"
                    >
                      <SlidingPill
                        above
                        rect={multPill.rect}
                        className="rounded-md border border-sky-400 bg-sky-500/20"
                      />
                      {TRAVEL_SHIFT_MULTIPLIERS.map((m) => {
                        const active = travelShiftMultiplier === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            data-sliding-active={active ? 'true' : undefined}
                            onClick={() => onChangeTravelShiftMultiplier(m)}
                            className={`relative z-10 rounded-md border py-1 font-mono text-[10px] font-semibold transition active:scale-95 ${
                              active
                                ? 'border-transparent text-sky-200'
                                : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                            }`}
                          >
                            ×{m}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <Tooltip content="Actuation 0.30 mm · Rapid Trigger 0.15 mm · 0.10 mm bottom deadzone — balanced for competitive FPS">
              <button
                disabled={controlsDisabled}
                onClick={() => applyPreset('fps')}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 font-semibold text-sky-300 transition hover:border-sky-400/70 hover:bg-sky-500/20 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
              >
                <Sparkles className="h-3 w-3" /> FPS Consistent (0.3 / 0.15)
              </button>
            </Tooltip>
            <Tooltip content="Actuation 0.10 mm · Rapid Trigger 0.10 mm — fastest possible response (may require 0.10 mm travel floor)">
              <button
                disabled={controlsDisabled}
                onClick={() => applyPreset('ultra')}
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 font-semibold text-amber-300 transition hover:border-amber-400/70 hover:bg-amber-500/20 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
              >
                Hair-Trigger (0.1 / 0.1)
              </button>
            </Tooltip>
            <Tooltip content="Actuation 1.80 mm · Release 1.60 mm · Rapid Trigger OFF — comfortable for typing">
              <button
                disabled={controlsDisabled}
                onClick={() => applyPreset('typing')}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-medium text-zinc-300 transition hover:border-zinc-500 hover:bg-zinc-800/80 hover:text-zinc-100 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
              >
                Typing (1.8)
              </button>
            </Tooltip>
            <Tooltip content="Restore default 1.60 mm actuation, disable Rapid Trigger & clear special key mode">
              <button
                disabled={controlsDisabled}
                onClick={() => applyPreset('reset')}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-400 transition hover:border-zinc-600 hover:bg-zinc-900 hover:text-zinc-200 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </Tooltip>
          </div>
        </div>

        {/* Actuation + Rapid Trigger Grid */}
        <div className={`grid gap-3 transition-opacity md:grid-cols-2 ${disabledCardClass}`}>
          {/* Actuation Point Card */}
          <div
            onMouseEnter={() => onHoverFeature?.('actuation')}
            onMouseLeave={() => onHoverFeature?.(null)}
            className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5 transition-colors duration-150 hover:border-zinc-700/90"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-zinc-100">
                  {separateRelease && !rtEnabled ? 'Actuation Point (↓)' : 'Actuation Point'}
                </div>
                <div className="text-[11px] text-zinc-500">
                  {primaryCfg?.mode === 2
                    ? 'Overridden by DKS (configured in Advanced Keys)'
                    : rtEnabled
                      ? 'Initial trigger depth (RT handles release)'
                      : separateRelease
                        ? 'Press trigger depth (↓)'
                        : 'Press & release depth'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="font-mono text-base font-bold tabular-nums text-amber-400">
                  {formatUnitsMm(shownAct, true)}{' '}
                  <span className="text-[11px] font-normal text-zinc-500">mm</span>
                </div>
                <Tooltip
                  content={
                    rtEnabled
                      ? 'Disable Rapid Trigger to unlink Release Point'
                      : separateRelease
                        ? 'Link Actuation & Release depths together'
                        : 'Set a separate Release Point depth'
                  }
                >
                  <button
                    type="button"
                    disabled={controlsDisabled || rtEnabled}
                    onClick={() => {
                      const nextSeparate = !separateRelease;
                      setSeparateRelease(nextSeparate);
                      if (
                        !nextSeparate &&
                        primaryCfg &&
                        primaryCfg.releaseUnits !== primaryCfg.actuationUnits
                      ) {
                        onUpdateKeys(selectedList, { releaseUnits: primaryCfg.actuationUnits });
                      }
                    }}
                    className="rounded border border-zinc-700 bg-zinc-900 p-1 text-zinc-400 transition hover:border-amber-400 hover:text-amber-300 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
                  >
                    {separateRelease && !rtEnabled ? <Unlink2 className="h-3 w-3" /> : <Link className="h-3 w-3" />}
                  </button>
                </Tooltip>
              </div>
            </div>

            <CommitSlider
              min={20}
              max={660}
              step={1}
              stepperStep={travelStepUnits}
              shiftMultiplier={travelShiftMultiplier}
              formatDelta={formatDeltaMm}
              showSteppers
              disabled={controlsDisabled}
              value={primaryCfg?.actuationUnits ?? 320}
              onDraftChange={(v) => {
                setDraftAct(v);
                if (!separateRelease) setDraftRel(v);
              }}
              onCommit={(v) =>
                onUpdateKeys(
                  selectedList,
                  separateRelease ? { actuationUnits: v } : { actuationUnits: v, releaseUnits: v }
                )
              }
            />

            {/* Quick mm pills */}
            <div ref={actPill.containerRef} className="relative mt-3 flex flex-wrap gap-1">
              <SlidingPill
                above
                rect={actPill.rect}
                className="rounded-md border border-amber-400 bg-amber-500/20"
              />
              {ACTUATION_PILLS_MM.map((mm) => {
                const u = mmToUnits(mm);
                const active = hasSelection && shownAct === u;
                return (
                  <button
                    key={mm}
                    type="button"
                    data-sliding-active={active ? 'true' : undefined}
                    disabled={controlsDisabled}
                    onClick={() =>
                      onUpdateKeys(
                        selectedList,
                        separateRelease ? { actuationUnits: u } : { actuationUnits: u, releaseUnits: u }
                      )
                    }
                    className={`relative z-10 rounded-md border px-2 py-0.5 font-mono text-[10px] transition active:scale-95 disabled:pointer-events-none disabled:opacity-40 ${
                      active
                        ? 'border-transparent text-amber-200'
                        : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                    }`}
                  >
                    {mm.toFixed(1)}
                  </button>
                );
              })}
            </div>

            {/* Unlinked Release Point (when RT is off) */}
            {separateRelease && !rtEnabled && (
              <div className="animate-panel-in mt-3 border-t border-zinc-800/80 pt-3">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="text-zinc-300">Release Point (↑)</span>
                  <span className="font-mono font-semibold tabular-nums text-emerald-300">
                    {formatUnitsMm(shownRel, true)} mm
                  </span>
                </div>
                <CommitSlider
                  min={20}
                  max={660}
                  step={1}
                  stepperStep={travelStepUnits}
                  shiftMultiplier={travelShiftMultiplier}
                  formatDelta={formatDeltaMm}
                  accent="emerald"
                  showSteppers
                  disabled={controlsDisabled}
                  value={primaryCfg?.releaseUnits ?? shownAct}
                  onDraftChange={setDraftRel}
                  onCommit={(v) => onUpdateKeys(selectedList, { releaseUnits: v })}
                />
              </div>
            )}
          </div>

          {/* Rapid Trigger Card */}
          <div
            onMouseEnter={() => onHoverFeature?.('rt')}
            onMouseLeave={() => onHoverFeature?.(null)}
            className="rounded-2xl border border-sky-500/25 bg-gradient-to-b from-sky-500/[0.06] to-[#0d1017] p-3.5 transition-colors duration-150 hover:border-sky-400/45"
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-sky-400" />
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Rapid Trigger</div>
                  <div className="text-[11px] text-zinc-500">Dynamic reset &amp; re-actuation</div>
                </div>
              </div>
              <Tooltip content="Reset and re-actuate key dynamically at any depth based on travel direction">
                <StudioSwitch
                  checked={rtEnabled}
                  disabled={controlsDisabled}
                  accent="sky"
                  showText
                  label="Toggle Rapid Trigger"
                  onChange={() => {
                    const nextRt = !rtEnabled;
                    onUpdateKeys(
                      selectedList,
                      nextRt && primaryCfg?.mode === 2
                        ? { rtEnabled: true, mode: 0 }
                        : { rtEnabled: nextRt }
                    );
                  }}
                />
              </Tooltip>
            </div>

            <div className="space-y-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="text-zinc-300">
                    {linkRt ? 'Press & Release Sensitivity' : 'Press Sensitivity (↓)'}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold tabular-nums text-sky-300">
                      {formatUnitsMm(shownRtPress, true)} mm
                    </span>
                    <Tooltip content={linkRt ? 'Unlink Press & Release sensitivity' : 'Link Press & Release sensitivity'}>
                      <button
                        type="button"
                        disabled={controlsDisabled}
                        onClick={() => {
                          const nextLink = !linkRt;
                          setLinkRt(nextLink);
                          if (
                            nextLink &&
                            primaryCfg &&
                            primaryCfg.rtReleaseUnits !== primaryCfg.rtPressUnits
                          ) {
                            onUpdateKeys(selectedList, { rtReleaseUnits: primaryCfg.rtPressUnits });
                          }
                        }}
                        className="rounded border border-zinc-700 bg-zinc-900 p-1 text-zinc-400 transition hover:border-sky-400 hover:text-sky-300 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
                      >
                        {linkRt ? <Link className="h-3 w-3" /> : <Unlink2 className="h-3 w-3" />}
                      </button>
                    </Tooltip>
                  </div>
                </div>
                <CommitSlider
                  min={1}
                  max={500}
                  step={1}
                  stepperStep={travelStepUnits}
                  shiftMultiplier={travelShiftMultiplier}
                  formatDelta={formatDeltaMm}
                  accent="sky"
                  showSteppers
                  disabled={controlsDisabled || !rtEnabled}
                  value={primaryCfg?.rtPressUnits ?? 30}
                  onDraftChange={(v) => {
                    setDraftRtPress(v);
                    if (linkRt) setDraftRtRel(v);
                  }}
                  onCommit={(v) =>
                    onUpdateKeys(
                      selectedList,
                      linkRt ? { rtPressUnits: v, rtReleaseUnits: v } : { rtPressUnits: v }
                    )
                  }
                />
              </div>

              {!linkRt && (
                <div className="animate-panel-in">
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="text-zinc-300">Release Sensitivity (↑)</span>
                    <span className="font-mono font-semibold tabular-nums text-violet-300">
                      {formatUnitsMm(shownRtRel, true)} mm
                    </span>
                  </div>
                  <CommitSlider
                    min={1}
                    max={500}
                    step={1}
                    stepperStep={travelStepUnits}
                    shiftMultiplier={travelShiftMultiplier}
                    formatDelta={formatDeltaMm}
                    accent="violet"
                    showSteppers
                    disabled={controlsDisabled || !rtEnabled}
                    value={primaryCfg?.rtReleaseUnits ?? 30}
                    onDraftChange={setDraftRtRel}
                    onCommit={(v) => onUpdateKeys(selectedList, { rtReleaseUnits: v })}
                  />
                </div>
              )}

              {/* Quick RT pills */}
              <div ref={rtPill.containerRef} className="relative flex flex-wrap gap-1">
                <SlidingPill
                  above
                  rect={rtPill.rect}
                  className="rounded-md border border-sky-400 bg-sky-500/20"
                />
                {RT_PILLS_MM.map((mm) => {
                  const u = mmToUnits(mm);
                  const active =
                    hasSelection && rtEnabled && shownRtPress === u && shownRtRel === u;
                  return (
                    <button
                      key={mm}
                      type="button"
                      data-sliding-active={active ? 'true' : undefined}
                      disabled={controlsDisabled || !rtEnabled}
                      onClick={() =>
                        onUpdateKeys(selectedList, { rtPressUnits: u, rtReleaseUnits: u })
                      }
                      className={`relative z-10 rounded-md border px-2 py-0.5 font-mono text-[10px] transition active:scale-95 disabled:pointer-events-none disabled:opacity-35 ${
                        active
                          ? 'border-transparent text-sky-200'
                          : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-sky-500/60 hover:text-zinc-200'
                      }`}
                    >
                      {mm < 0.01 ? mm.toFixed(3) : mm.toFixed(2)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Deadzones & Switch LUT Row */}
        <div className={`grid gap-3 transition-opacity md:grid-cols-3 ${disabledCardClass}`}>
          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5 transition-colors duration-150 hover:border-zinc-700/90">
            <div className="mb-2 flex items-center justify-between text-xs">
              <Tooltip content="Ignore minor keycap wobble or sensor noise at the top of the keystroke">
                <span className="cursor-help font-medium text-zinc-300 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                  Top Deadzone
                </span>
              </Tooltip>
              <span className="font-mono font-semibold tabular-nums text-emerald-300">
                {formatUnitsMm(shownTopDz)} mm
              </span>
            </div>
            <CommitSlider
              min={0}
              max={200}
              step={10}
              accent="emerald"
              showSteppers
              disabled={controlsDisabled}
              value={primaryCfg?.topDeadzoneUnits ?? 0}
              onDraftChange={setDraftTopDz}
              onCommit={(v) => onUpdateKeys(selectedList, { topDeadzoneUnits: v })}
            />
          </div>

          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5 transition-colors duration-150 hover:border-zinc-700/90">
            <div className="mb-2 flex items-center justify-between text-xs">
              <Tooltip content="Reserve travel at full bottom-out so Rapid Trigger resets reliably before hitting the housing">
                <span className="cursor-help font-medium text-zinc-300 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                  Bottom Deadzone
                </span>
              </Tooltip>
              <span className="font-mono font-semibold tabular-nums text-emerald-300">
                {formatUnitsMm(shownBotDz)} mm
              </span>
            </div>
            <CommitSlider
              min={0}
              max={200}
              step={10}
              accent="emerald"
              showSteppers
              disabled={controlsDisabled}
              value={primaryCfg?.bottomDeadzoneUnits ?? 20}
              onDraftChange={setDraftBotDz}
              onCommit={(v) => onUpdateKeys(selectedList, { bottomDeadzoneUnits: v })}
            />
          </div>

          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5 transition-colors duration-150 hover:border-zinc-700/90">
            <div className="mb-2 flex items-center justify-between text-xs">
              <Tooltip content="Select the magnetic flux LUT matching your physical Hall-effect switch">
                <span className="cursor-help font-medium text-zinc-300 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                  Switch Profile
                </span>
              </Tooltip>
            </div>
            <StudioSelect
              disabled={controlsDisabled}
              ariaLabel="Switch Profile"
              value={normalizeSwitchTypeId(primaryCfg?.switchTypeId ?? 0)}
              options={SWITCH_TYPES.map((sw) => ({
                value: sw.id,
                label: sw.name,
                hint: `${sw.maxTravelMm.toFixed(2)} mm`,
              }))}
              onChange={(id) => onUpdateKeys(selectedList, { switchTypeId: id })}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
