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
  formatUnitsMm,
  getSelectableSwitchTypes,
  getTravelStepOptions,
  isMechanicalSwitch,
  mmToUnits,
  normalizeSwitchTypeId,
  type BoardLayoutDef,
} from '../data/ukIsoLayout';
import type { RongyuanMatrixSlot } from '../protocol/rongyuan/types';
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
  unitsPerMm?: number;
  boardLayout?: BoardLayoutDef;
  slots?: RongyuanMatrixSlot[];
  supportsMechanicalSwitch?: boolean;
  supportsTopDeadzone?: boolean;
  supportsSwitchTypes?: boolean;
  supportsSnapKey?: boolean;
  supportsRtStabilizer?: boolean;
  supportsFalsetouchGuard?: boolean;
  profileMaxTravelMm?: number;
  busy: boolean;
  travelStepUnits: number;
  travelShiftMultiplier: number;
  onChangeTravelStepUnits: (units: number) => void;
  onChangeTravelShiftMultiplier: (mult: number) => void;
  onUpdateKeys: (indices: number[], patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>) => Promise<void>;
  onRestoreDefaultBaseKeys?: (indices: number[]) => Promise<void>;
  onRunHistoryGroup?: <T>(label: string, fn: () => Promise<T> | T) => Promise<T>;
  onHoverFeature?: (feature: KeyboardHighlightFeature) => void;
}

const ACTUATION_PILLS_MM = [0.1, 0.2, 0.3, 0.5, 1.0, 1.5, 2.0];
const RT_PILLS_MM = [0.001, 0.005, 0.01, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5];

export const PerformancePanel: React.FC<PerformancePanelProps> = ({
  selectedKeys,
  keys,
  settings,
  liveTravel,
  hardwareActuatedKeys,
  lastTravelEvent,
  osLayoutMap,
  unitsPerMm = 200,
  boardLayout,
  slots,
  supportsMechanicalSwitch = false,
  supportsTopDeadzone = true,
  supportsSwitchTypes = true,
  supportsSnapKey = true,
  supportsRtStabilizer = true,
  supportsFalsetouchGuard = true,
  profileMaxTravelMm,
  busy,
  travelStepUnits,
  travelShiftMultiplier,
  onChangeTravelStepUnits,
  onChangeTravelShiftMultiplier,
  onUpdateKeys,
  onRestoreDefaultBaseKeys,
  onRunHistoryGroup,
  onHoverFeature,
}) => {
  const stepOptions = getTravelStepOptions(unitsPerMm);
  const minStepMm = 1 / unitsPerMm;
  const rtPillsMm = RT_PILLS_MM.filter(
    (mm) =>
      mm + 1e-6 >= minStepMm &&
      (unitsPerMm >= 1000 || mm >= 0.005) &&
      Math.abs(mm * unitsPerMm - Math.round(mm * unitsPerMm)) < 1e-4
  );
  const minActUnits = Math.max(1, mmToUnits(0.1, unitsPerMm));
  const maxRtUnits = mmToUnits(2.5, unitsPerMm);
  const maxDzUnits = mmToUnits(1.0, unitsPerMm);
  const dzStepUnits = Math.max(1, mmToUnits(0.05, unitsPerMm));
  const defaultActUnits = mmToUnits(1.6, unitsPerMm);
  const defaultRtUnits = mmToUnits(0.15, unitsPerMm);
  const defaultBotDzUnits = mmToUnits(0.1, unitsPerMm);
  const slotByIdx = React.useMemo(
    () => (slots ? new Map(slots.map((s) => [s.keyIdx, s])) : null),
    [slots]
  );
  const selectedList = Array.from(selectedKeys);
  const primaryIdx = selectedList[0];
  const primaryCfg = primaryIdx !== undefined ? keys[primaryIdx] : undefined;
  const resolveSwitchMaxMm = (switchTypeId?: number): number => {
    if (!supportsSwitchTypes) return profileMaxTravelMm ?? 3.4;
    const sw = SWITCH_TYPES.find((s) => s.id === normalizeSwitchTypeId(switchTypeId ?? 0x18));
    return sw?.maxTravelMm ?? profileMaxTravelMm ?? 3.4;
  };
  const primarySwitchMaxMm = resolveSwitchMaxMm(primaryCfg?.switchTypeId);
  const maxActUnits = mmToUnits(
    Math.max(0.2, Number((primarySwitchMaxMm - 0.1).toFixed(2))),
    unitsPerMm
  );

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

  const formatDeltaMm = (units: number) => `${formatUnitsMm(units, false, unitsPerMm)} mm`;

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

  const shownAct = draftAct ?? primaryCfg?.actuationUnits ?? defaultActUnits;
  const shownRel = draftRel ?? primaryCfg?.releaseUnits ?? shownAct;
  const shownRtPress = draftRtPress ?? primaryCfg?.rtPressUnits ?? defaultRtUnits;
  const shownRtRel = draftRtRel ?? primaryCfg?.rtReleaseUnits ?? defaultRtUnits;
  const shownTopDz = draftTopDz ?? primaryCfg?.topDeadzoneUnits ?? 0;
  const shownBotDz = draftBotDz ?? primaryCfg?.bottomDeadzoneUnits ?? defaultBotDzUnits;

  const getKeyLabel = (idx: number | undefined): string => {
    if (idx === undefined) return '—';
    const def = boardLayout?.keyByIdx.get(idx) ?? (!slotByIdx ? KEY_BY_IDX.get(idx) : undefined);
    if (def) {
      if (def.domCode && osLayoutMap.has(def.domCode)) {
        const ch = osLayoutMap.get(def.domCode);
        if (ch && ch.trim().length > 0) return ch.length === 1 ? ch.toUpperCase() : ch;
      }
      return def.label;
    }
    if (slotByIdx) {
      const slot = slotByIdx.get(idx);
      if (slot) return slot.label;
    }
    return `k${idx}`;
  };

  const primaryLabel = getKeyLabel(primaryIdx);

  const fpsActUnits = Math.max(minActUnits, mmToUnits(0.3, unitsPerMm));
  const fpsRtUnits = Math.max(1, mmToUnits(0.15, unitsPerMm));
  const fpsBotDzUnits = Math.max(1, mmToUnits(0.1, unitsPerMm));
  const ultraActUnits = Math.max(minActUnits, mmToUnits(0.1, unitsPerMm));
  const ultraRtUnits = Math.max(1, mmToUnits(0.1, unitsPerMm));
  const ultraBotDzUnits = Math.max(1, mmToUnits(0.05, unitsPerMm));
  const typingActUnits = Math.min(maxActUnits, mmToUnits(1.8, unitsPerMm));
  const typingRelUnits = Math.min(maxActUnits, mmToUnits(1.6, unitsPerMm));
  const typingDzUnits = Math.max(1, mmToUnits(0.1, unitsPerMm));

  const applyPreset = async (preset: 'fps' | 'ultra' | 'typing' | 'reset') => {
    const targetList = preset === 'reset' ? selectedList : magneticSelectedList;
    if (targetList.length === 0) return;
    if (preset === 'fps') {
      const patch: Partial<Omit<KeyHallConfig, 'keyIdx'>> = {
        actuationUnits: fpsActUnits,
        releaseUnits: fpsActUnits,
        rtEnabled: true,
        rtPressUnits: fpsRtUnits,
        rtReleaseUnits: fpsRtUnits,
        bottomDeadzoneUnits: fpsBotDzUnits,
      };
      if (supportsTopDeadzone) patch.topDeadzoneUnits = 0;
      await onUpdateKeys(targetList, patch);
    } else if (preset === 'ultra') {
      const patch: Partial<Omit<KeyHallConfig, 'keyIdx'>> = {
        actuationUnits: ultraActUnits,
        releaseUnits: ultraActUnits,
        rtEnabled: true,
        rtPressUnits: ultraRtUnits,
        rtReleaseUnits: ultraRtUnits,
        bottomDeadzoneUnits: ultraBotDzUnits,
      };
      if (supportsTopDeadzone) patch.topDeadzoneUnits = 0;
      await onUpdateKeys(targetList, patch);
    } else if (preset === 'typing') {
      const patch: Partial<Omit<KeyHallConfig, 'keyIdx'>> = {
        actuationUnits: typingActUnits,
        releaseUnits: typingRelUnits,
        rtEnabled: false,
        bottomDeadzoneUnits: typingDzUnits,
      };
      if (supportsTopDeadzone) patch.topDeadzoneUnits = typingDzUnits;
      await onUpdateKeys(targetList, patch);
    } else {
      const modTapIndices = targetList.filter((idx) => keys[idx]?.mode === 3);
      const patch: Partial<Omit<KeyHallConfig, 'keyIdx'>> = {
        actuationUnits: Math.min(maxActUnits, mmToUnits(1.6, unitsPerMm)),
        releaseUnits: Math.min(maxActUnits, mmToUnits(1.6, unitsPerMm)),
        rtEnabled: false,
        rtPressUnits: Math.max(1, mmToUnits(0.3, unitsPerMm)),
        rtReleaseUnits: Math.max(1, mmToUnits(0.3, unitsPerMm)),
        mode: 0,
        bottomDeadzoneUnits: typingDzUnits,
      };
      if (supportsTopDeadzone) patch.topDeadzoneUnits = 0;
      if (supportsSnapKey) patch.socdPartnerIdx = 0xff;
      const executeReset = async () => {
        await onUpdateKeys(targetList, patch);
        if (modTapIndices.length > 0 && onRestoreDefaultBaseKeys) {
          await onRestoreDefaultBaseKeys(modTapIndices);
        }
      };
      if (onRunHistoryGroup) {
        await onRunHistoryGroup('Reset keys to default actuation', executeReset);
      } else {
        await executeReset();
      }
    }
  };

  const hasSelection = Boolean(primaryCfg);
  const magneticSelectedList = selectedList.filter(
    (idx) => !isMechanicalSwitch(keys[idx]?.switchTypeId)
  );
  const mechanicalSelectedCount = selectedList.length - magneticSelectedList.length;
  const allSelectedMechanical = hasSelection && magneticSelectedList.length === 0;
  const hasMixedMechanical =
    hasSelection && mechanicalSelectedCount > 0 && magneticSelectedList.length > 0;
  const controlsDisabled = busy || !hasSelection;
  const magneticControlsDisabled = controlsDisabled || allSelectedMechanical;
  const rtEnabled = primaryCfg?.rtEnabled ?? false;
  const disabledCardClass = !hasSelection ? 'opacity-50 grayscale-[30%] select-none' : '';
  const magneticCardClass =
    !hasSelection || allSelectedMechanical ? 'opacity-50 grayscale-[30%] select-none' : '';
  const selectableSwitchTypes = getSelectableSwitchTypes(
    supportsMechanicalSwitch,
    primaryCfg?.switchTypeId
  );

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
  const vizSwitchMaxMm = resolveSwitchMaxMm(vizCfg?.switchTypeId);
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
        actuationUnits={useDrafts ? (draftAct ?? vizCfg?.actuationUnits ?? defaultActUnits) : (vizCfg?.actuationUnits ?? defaultActUnits)}
        releaseUnits={
          useDrafts
            ? (draftRel ?? vizCfg?.releaseUnits ?? vizCfg?.actuationUnits ?? defaultActUnits)
            : (vizCfg?.releaseUnits ?? vizCfg?.actuationUnits ?? defaultActUnits)
        }
        rtEnabled={vizCfg?.rtEnabled ?? false}
        rtPressUnits={useDrafts ? (draftRtPress ?? vizCfg?.rtPressUnits ?? defaultRtUnits) : (vizCfg?.rtPressUnits ?? defaultRtUnits)}
        rtReleaseUnits={useDrafts ? (draftRtRel ?? vizCfg?.rtReleaseUnits ?? defaultRtUnits) : (vizCfg?.rtReleaseUnits ?? defaultRtUnits)}
        topDeadzoneUnits={useDrafts ? (draftTopDz ?? vizCfg?.topDeadzoneUnits ?? 0) : (vizCfg?.topDeadzoneUnits ?? 0)}
        bottomDeadzoneUnits={
          useDrafts ? (draftBotDz ?? vizCfg?.bottomDeadzoneUnits ?? defaultBotDzUnits) : (vizCfg?.bottomDeadzoneUnits ?? defaultBotDzUnits)
        }
        liveTravelUnits={vizKeyIdx !== undefined ? (liveTravel[vizKeyIdx] ?? 0) : 0}
        hardwareActuated={vizKeyIdx !== undefined ? hardwareActuatedKeys?.[vizKeyIdx] : undefined}
        antiJitter={settings.antiJitter}
        stabilizerLevel={settings.stabilizerLevel}
        maxTravelMm={vizSwitchMaxMm}
        unitsPerMm={unitsPerMm}
        supportsTopDeadzone={supportsTopDeadzone}
        supportsFalsetouchGuard={supportsFalsetouchGuard}
        supportsRtStabilizer={supportsRtStabilizer}
        autoDetected={showingUnselectedLive}
        waitingForKey={isWaitingForKey}
        isMechanical={isMechanicalSwitch(vizCfg?.switchTypeId)}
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
                  <span>{formatUnitsMm(travelStepUnits, false, unitsPerMm)}</span>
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
                        {formatUnitsMm(travelStepUnits, false, unitsPerMm)} mm
                      </span>
                    </div>
                    <div
                      ref={stepPill.containerRef}
                      className="relative grid gap-1"
                      style={{
                        gridTemplateColumns: `repeat(${Math.max(1, stepOptions.length)}, minmax(0, 1fr))`,
                      }}
                    >
                      <SlidingPill
                        above
                        rect={stepPill.rect}
                        className="rounded-md border border-amber-400 bg-amber-500/20"
                      />
                      {stepOptions.map((u) => {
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
                            {formatUnitsMm(u, false, unitsPerMm)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                      <span className="font-semibold text-zinc-200">Shift Multiplier</span>
                      <span className="font-mono text-sky-300">
                        {formatUnitsMm(travelStepUnits * travelShiftMultiplier, false, unitsPerMm)} mm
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
            <Tooltip
              content={`Actuation ${formatUnitsMm(fpsActUnits, false, unitsPerMm)} mm · Rapid Trigger ${formatUnitsMm(fpsRtUnits, false, unitsPerMm)} mm · ${formatUnitsMm(fpsBotDzUnits, false, unitsPerMm)} mm bottom deadzone — balanced for competitive FPS`}
            >
              <button
                disabled={magneticControlsDisabled}
                onClick={() => applyPreset('fps')}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 font-semibold text-sky-300 transition hover:border-sky-400/70 hover:bg-sky-500/20 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
              >
                <Sparkles className="h-3 w-3" /> FPS Consistent ({formatUnitsMm(fpsActUnits, false, unitsPerMm)} / {formatUnitsMm(fpsRtUnits, false, unitsPerMm)})
              </button>
            </Tooltip>
            <Tooltip
              content={`Actuation ${formatUnitsMm(ultraActUnits, false, unitsPerMm)} mm · Rapid Trigger ${formatUnitsMm(ultraRtUnits, false, unitsPerMm)} mm — fastest possible response${supportsRtStabilizer ? ' (may require 0.10 mm travel floor)' : ''}`}
            >
              <button
                disabled={magneticControlsDisabled}
                onClick={() => applyPreset('ultra')}
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 font-semibold text-amber-300 transition hover:border-amber-400/70 hover:bg-amber-500/20 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
              >
                Hair-Trigger ({formatUnitsMm(ultraActUnits, false, unitsPerMm)} / {formatUnitsMm(ultraRtUnits, false, unitsPerMm)})
              </button>
            </Tooltip>
            <Tooltip
              content={`Actuation ${formatUnitsMm(typingActUnits, false, unitsPerMm)} mm · Release ${formatUnitsMm(typingRelUnits, false, unitsPerMm)} mm · Rapid Trigger OFF — comfortable for typing`}
            >
              <button
                disabled={magneticControlsDisabled}
                onClick={() => applyPreset('typing')}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-medium text-zinc-300 transition hover:border-zinc-500 hover:bg-zinc-800/80 hover:text-zinc-100 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
              >
                Typing ({formatUnitsMm(typingActUnits, false, unitsPerMm)})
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

        {/* Mechanical Switch Info Banner */}
        {(allSelectedMechanical || hasMixedMechanical) && (
          <div className="animate-panel-in flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-2 text-[11px] text-amber-200/90">
            <span>
              {allSelectedMechanical
                ? 'Mechanical Switch mode (0x07) — fixed MX contact actuation; magnetic travel, Rapid Trigger, and deadzones are bypassed. Change Switch Profile below to return to magnetic mode.'
                : `${mechanicalSelectedCount} of ${selectedList.length} selected keys use Mechanical Switch mode (0x07). Magnetic travel & RT changes will apply only to the ${magneticSelectedList.length} magnetic key${magneticSelectedList.length === 1 ? '' : 's'}.`}
            </span>
          </div>
        )}

        {/* Actuation + Rapid Trigger Grid */}
        <div className={`grid gap-3 transition-opacity md:grid-cols-2 ${magneticCardClass}`}>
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
                  {formatUnitsMm(shownAct, true, unitsPerMm)}{' '}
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
                    disabled={magneticControlsDisabled || rtEnabled}
                    onClick={() => {
                      const nextSeparate = !separateRelease;
                      setSeparateRelease(nextSeparate);
                      if (
                        !nextSeparate &&
                        primaryCfg &&
                        primaryCfg.releaseUnits !== primaryCfg.actuationUnits &&
                        magneticSelectedList.length > 0
                      ) {
                        onUpdateKeys(magneticSelectedList, { releaseUnits: primaryCfg.actuationUnits });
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
              min={minActUnits}
              max={maxActUnits}
              step={1}
              stepperStep={travelStepUnits}
              shiftMultiplier={travelShiftMultiplier}
              formatDelta={formatDeltaMm}
              showSteppers
              disabled={magneticControlsDisabled}
              value={primaryCfg?.actuationUnits ?? defaultActUnits}
              onDraftChange={(v) => {
                setDraftAct(v);
                if (!separateRelease) setDraftRel(v);
              }}
              onCommit={(v) =>
                magneticSelectedList.length > 0 &&
                onUpdateKeys(
                  magneticSelectedList,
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
                const u = mmToUnits(mm, unitsPerMm);
                const active = hasSelection && shownAct === u;
                return (
                  <button
                    key={mm}
                    type="button"
                    data-sliding-active={active ? 'true' : undefined}
                    disabled={magneticControlsDisabled}
                    onClick={() =>
                      magneticSelectedList.length > 0 &&
                      onUpdateKeys(
                        magneticSelectedList,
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
                    {formatUnitsMm(shownRel, true, unitsPerMm)} mm
                  </span>
                </div>
                <CommitSlider
                  min={minActUnits}
                  max={maxActUnits}
                  step={1}
                  stepperStep={travelStepUnits}
                  shiftMultiplier={travelShiftMultiplier}
                  formatDelta={formatDeltaMm}
                  accent="emerald"
                  showSteppers
                  disabled={magneticControlsDisabled}
                  value={primaryCfg?.releaseUnits ?? shownAct}
                  onDraftChange={setDraftRel}
                  onCommit={(v) =>
                    magneticSelectedList.length > 0 &&
                    onUpdateKeys(magneticSelectedList, { releaseUnits: v })
                  }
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
                  disabled={magneticControlsDisabled}
                  accent="sky"
                  showText
                  label="Toggle Rapid Trigger"
                  onChange={() => {
                    if (magneticSelectedList.length === 0) return;
                    const nextRt = !rtEnabled;
                    onUpdateKeys(
                      magneticSelectedList,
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
                      {formatUnitsMm(shownRtPress, true, unitsPerMm)} mm
                    </span>
                    <Tooltip content={linkRt ? 'Unlink Press & Release sensitivity' : 'Link Press & Release sensitivity'}>
                      <button
                        type="button"
                        disabled={magneticControlsDisabled}
                        onClick={() => {
                          const nextLink = !linkRt;
                          setLinkRt(nextLink);
                          if (
                            nextLink &&
                            primaryCfg &&
                            primaryCfg.rtReleaseUnits !== primaryCfg.rtPressUnits &&
                            magneticSelectedList.length > 0
                          ) {
                            onUpdateKeys(magneticSelectedList, { rtReleaseUnits: primaryCfg.rtPressUnits });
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
                  max={maxRtUnits}
                  step={1}
                  stepperStep={travelStepUnits}
                  shiftMultiplier={travelShiftMultiplier}
                  formatDelta={formatDeltaMm}
                  accent="sky"
                  showSteppers
                  disabled={magneticControlsDisabled || !rtEnabled}
                  value={primaryCfg?.rtPressUnits ?? defaultRtUnits}
                  onDraftChange={(v) => {
                    setDraftRtPress(v);
                    if (linkRt) setDraftRtRel(v);
                  }}
                  onCommit={(v) =>
                    magneticSelectedList.length > 0 &&
                    onUpdateKeys(
                      magneticSelectedList,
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
                      {formatUnitsMm(shownRtRel, true, unitsPerMm)} mm
                    </span>
                  </div>
                  <CommitSlider
                    min={1}
                    max={maxRtUnits}
                    step={1}
                    stepperStep={travelStepUnits}
                    shiftMultiplier={travelShiftMultiplier}
                    formatDelta={formatDeltaMm}
                    accent="violet"
                    showSteppers
                    disabled={magneticControlsDisabled || !rtEnabled}
                    value={primaryCfg?.rtReleaseUnits ?? defaultRtUnits}
                    onDraftChange={setDraftRtRel}
                    onCommit={(v) =>
                      magneticSelectedList.length > 0 &&
                      onUpdateKeys(magneticSelectedList, { rtReleaseUnits: v })
                    }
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
                {rtPillsMm.map((mm) => {
                  const u = mmToUnits(mm, unitsPerMm);
                  const active =
                    hasSelection && rtEnabled && shownRtPress === u && shownRtRel === u;
                  return (
                    <button
                      key={mm}
                      type="button"
                      data-sliding-active={active ? 'true' : undefined}
                      disabled={magneticControlsDisabled || !rtEnabled}
                      onClick={() =>
                        magneticSelectedList.length > 0 &&
                        onUpdateKeys(magneticSelectedList, { rtPressUnits: u, rtReleaseUnits: u })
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
        <div
          className={`grid gap-3 ${
            supportsTopDeadzone && supportsSwitchTypes
              ? 'md:grid-cols-3'
              : supportsTopDeadzone || supportsSwitchTypes
                ? 'md:grid-cols-2'
                : 'grid-cols-1'
          }`}
        >
          {supportsTopDeadzone && (
            <div className={`rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5 transition duration-150 hover:border-zinc-700/90 ${magneticCardClass}`}>
              <div className="mb-2 flex items-center justify-between text-xs">
                <Tooltip content="Ignore minor keycap wobble or sensor noise at the top of the keystroke">
                  <span className="cursor-help font-medium text-zinc-300 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                    Top Deadzone
                  </span>
                </Tooltip>
                <span className="font-mono font-semibold tabular-nums text-emerald-300">
                  {formatUnitsMm(shownTopDz, false, unitsPerMm)} mm
                </span>
              </div>
              <CommitSlider
                min={0}
                max={maxDzUnits}
                step={dzStepUnits}
                accent="emerald"
                showSteppers
                disabled={magneticControlsDisabled}
                value={primaryCfg?.topDeadzoneUnits ?? 0}
                onDraftChange={setDraftTopDz}
                onCommit={(v) =>
                  magneticSelectedList.length > 0 &&
                  onUpdateKeys(magneticSelectedList, { topDeadzoneUnits: v })
                }
              />
            </div>
          )}

          <div className={`rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5 transition duration-150 hover:border-zinc-700/90 ${magneticCardClass}`}>
            <div className="mb-2 flex items-center justify-between text-xs">
              <Tooltip content="Reserve travel at full bottom-out so Rapid Trigger resets reliably before hitting the housing">
                <span className="cursor-help font-medium text-zinc-300 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                  Bottom Deadzone
                </span>
              </Tooltip>
              <span className="font-mono font-semibold tabular-nums text-emerald-300">
                {formatUnitsMm(shownBotDz, false, unitsPerMm)} mm
              </span>
            </div>
            <CommitSlider
              min={0}
              max={maxDzUnits}
              step={dzStepUnits}
              accent="emerald"
              showSteppers
              disabled={magneticControlsDisabled}
              value={primaryCfg?.bottomDeadzoneUnits ?? defaultBotDzUnits}
              onDraftChange={setDraftBotDz}
              onCommit={(v) =>
                magneticSelectedList.length > 0 &&
                onUpdateKeys(magneticSelectedList, { bottomDeadzoneUnits: v })
              }
            />
          </div>

          {supportsSwitchTypes && (
            <div
              onMouseEnter={() => onHoverFeature?.('switch')}
              onMouseLeave={() => onHoverFeature?.(null)}
              className={`rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5 transition duration-150 hover:border-zinc-700/90 ${disabledCardClass}`}
            >
              <div className="mb-2 flex items-center justify-between text-xs">
                <Tooltip
                  content={
                    supportsMechanicalSwitch
                      ? 'Select the magnetic flux LUT for Hall/TMR switches, or Mechanical Switch (0x07) for MX contact switches'
                      : 'Select the magnetic flux LUT matching your physical Hall-effect switch'
                  }
                >
                  <span className="cursor-help font-medium text-zinc-300 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                    Switch Profile
                  </span>
                </Tooltip>
                {allSelectedMechanical && (
                  <span className="rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-300">
                    MX
                  </span>
                )}
              </div>
              <StudioSelect
                disabled={controlsDisabled}
                ariaLabel="Switch Profile"
                value={normalizeSwitchTypeId(primaryCfg?.switchTypeId ?? 0)}
                options={selectableSwitchTypes.map((sw) => ({
                  value: sw.id,
                  label: sw.name,
                  hint: sw.isMechanical ? 'MX Contact' : `${sw.maxTravelMm.toFixed(2)} mm`,
                }))}
                onChange={(id) => onUpdateKeys(selectedList, { switchTypeId: id })}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
