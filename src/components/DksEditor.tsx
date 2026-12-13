import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowRight,
  ArrowUp,
  ArrowUpFromLine,
  Eraser,
  Info,
  Keyboard,
  Layers,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import {
  formatUnitsMm,
  mmToUnits,
} from '../data/ukIsoLayout';
import {
  DKS_PRESETS,
  decodeDksByte,
  doesDksRowTapOnTransition,
  firmwareStateToStageColumn,
  getDksDeepPointUnits,
  isDksRowHoldingInState,
  nextDksFirmwareState,
  removeDksSpan,
  resizeDksSpan,
  setDksSpan,
  toggleDksTap,
  type DksFirmwareState,
  type DksSpan,
  type DksStage,
} from '../protocol/dksCodec';
import type { DeviceSettings, KeyHallConfig } from '../protocol/types';
import { CommitSlider } from './CommitSlider';
import type { KeyboardHighlightFeature } from './KeyboardVisual';
import { getKeycodeVisual } from './KeyVisuals';
import { Tooltip } from './Tooltip';

interface DksEditorProps {
  selectedList: number[];
  primaryIdx: number | undefined;
  primaryCfg: KeyHallConfig | undefined;
  primaryDefaultCode?: number;
  disabledByMechanical?: boolean;
  keys: Record<number, KeyHallConfig>;
  liveTravel: Record<number, number>;
  settings: DeviceSettings;
  travelStepUnits: number;
  travelShiftMultiplier: number;
  unitsPerMm?: number;
  profileMaxTravelMm?: number;
  supportsSwitchTypes?: boolean;
  supportsFalsetouchGuard?: boolean;
  isYc500?: boolean;
  osLayoutMap: Map<string, string>;
  busy: boolean;
  labelFor: (idx: number) => string;
  getSlotCode: (slot: 0 | 1 | 2 | 3) => number;
  onOpenPicker: (slot: 0 | 1 | 2 | 3, title: string) => void;
  onUpdateKeys: (indices: number[], patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>) => Promise<void>;
  onWriteActionSlot: (indices: number[], slot: 0 | 1 | 2 | 3, code: number) => Promise<void>;
  onHydrateDksKey?: (keyIdx: number) => Promise<void>;
  onRestoreDefaultBaseKeys?: (indices: number[]) => Promise<void>;
  onRunHistoryGroup?: <T>(label: string, fn: () => Promise<T> | T) => Promise<T>;
  onHoverFeature?: (feature: KeyboardHighlightFeature) => void;
}

const STAGE_COLUMNS: {
  stage: DksStage;
  short: string;
  sub: string;
  group: 'down' | 'up';
  icon: typeof ArrowDown;
  tip: string;
}[] = [
  {
    stage: 0,
    short: 'Light Press',
    sub: 'Shallow ↓',
    group: 'down',
    icon: ArrowDown,
    tip: 'Stage 1 (Downstroke): Fires as the key crosses your Shallow Actuation point going down',
  },
  {
    stage: 1,
    short: 'Bottom Out',
    sub: 'Deep ↓↓',
    group: 'down',
    icon: ArrowDownToLine,
    tip: 'Stage 2 (Downstroke): Fires when the key reaches bottom-out travel',
  },
  {
    stage: 2,
    short: 'Partial Lift',
    sub: 'Up ↑',
    group: 'up',
    icon: ArrowUp,
    tip: 'Stage 3 (Upstroke): Fires as the key lifts back above the bottom-out threshold',
  },
  {
    stage: 3,
    short: 'Full Release',
    sub: 'Top ↑↑',
    group: 'up',
    icon: ArrowUpFromLine,
    tip: 'Stage 4 (Upstroke): Fires as the key returns above your Shallow Actuation point',
  },
];

const SHALLOW_PRESET_PILLS_MM = [0.4, 0.8, 1.0, 1.2, 1.5, 2.0];

type DragState =
  | {
      kind: 'create';
      row: 0 | 1 | 2 | 3;
      anchor: DksStage;
      current: DksStage;
      moved: boolean;
    }
  | {
      kind: 'resize-start';
      row: 0 | 1 | 2 | 3;
      origSpan: DksSpan;
      current: DksStage;
      moved: boolean;
    }
  | {
      kind: 'resize-end';
      row: 0 | 1 | 2 | 3;
      origSpan: DksSpan;
      current: DksStage;
      moved: boolean;
    };

export const DksEditor: React.FC<DksEditorProps> = ({
  selectedList,
  primaryIdx,
  primaryCfg,
  primaryDefaultCode = 0,
  disabledByMechanical = false,
  keys,
  liveTravel,
  settings,
  travelStepUnits,
  travelShiftMultiplier,
  unitsPerMm = 200,
  profileMaxTravelMm,
  supportsSwitchTypes = true,
  supportsFalsetouchGuard = true,
  isYc500 = false,
  osLayoutMap,
  busy,
  labelFor,
  getSlotCode,
  onOpenPicker,
  onUpdateKeys,
  onWriteActionSlot,
  onHydrateDksKey,
  onRestoreDefaultBaseKeys,
  onRunHistoryGroup,
  onHoverFeature,
}) => {
  const [draftShallow, setDraftShallow] = useState<number | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [tapPulseNodes, setTapPulseNodes] = useState<number>(0);
  const [fullReleasePulse, setFullReleasePulse] = useState<boolean>(false);
  const [clickRipple, setClickRipple] = useState<{
    id: number;
    row: number;
    stage: DksStage;
    tone: 'sky' | 'violet';
  } | null>(null);
  const trackRefs = useRef<(HTMLDivElement | null)[]>([null, null, null, null]);
  const liveFwStateRef = useRef<DksFirmwareState>(0);
  const [liveFwState, setLiveFwState] = useState<DksFirmwareState>(0);
  const pulseTimerRef = useRef<number | null>(null);
  const releaseTimerRef = useRef<number | null>(null);
  const rippleTimerRef = useRef<number | null>(null);
  const rippleSeqRef = useRef(0);

  const hasSelection = Boolean(primaryCfg && primaryIdx !== undefined);
  const isDksActive = primaryCfg?.mode === 2;
  const controlsDisabled = busy || !hasSelection || disabledByMechanical;

  // Hydrate stored DKS actions & slots 1..3 from flash on demand when inspecting a key
  useEffect(() => {
    if (primaryIdx !== undefined && onHydrateDksKey) {
      void onHydrateDksKey(primaryIdx);
    }
  }, [primaryIdx, onHydrateDksKey]);

  useEffect(() => {
    setDraftShallow(null);
    setDrag(null);
    liveFwStateRef.current = 0;
    setLiveFwState(0);
    setTapPulseNodes(0);
    setFullReleasePulse(false);
  }, [primaryIdx]);

  useEffect(() => {
    setDraftShallow(null);
  }, [primaryCfg?.dksActuationUnits]);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
      if (releaseTimerRef.current !== null) {
        window.clearTimeout(releaseTimerRef.current);
      }
      if (rippleTimerRef.current !== null) {
        window.clearTimeout(rippleTimerRef.current);
      }
    };
  }, []);

  const triggerNodeRipple = (row: number, stage: DksStage, tone: 'sky' | 'violet') => {
    rippleSeqRef.current += 1;
    setClickRipple({ id: rippleSeqRef.current, row, stage, tone });
    if (rippleTimerRef.current !== null) window.clearTimeout(rippleTimerRef.current);
    rippleTimerRef.current = window.setTimeout(() => {
      setClickRipple(null);
      rippleTimerRef.current = null;
    }, 360);
  };

  // Compute exact hardware Stage 2 depth for the selected switch
  const { maxTravelUnits, deepUnits } = useMemo(
    () =>
      getDksDeepPointUnits(
        primaryCfg?.switchTypeId ?? 0x18,
        primaryCfg?.bottomDeadzoneUnits ?? mmToUnits(0.1, unitsPerMm),
        settings.antiJitter,
        settings.stabilizerLevel,
        unitsPerMm,
        profileMaxTravelMm,
        supportsSwitchTypes
      ),
    [
      primaryCfg?.switchTypeId,
      primaryCfg?.bottomDeadzoneUnits,
      settings.antiJitter,
      settings.stabilizerLevel,
      unitsPerMm,
      profileMaxTravelMm,
      supportsSwitchTypes,
    ]
  );

  // Stage 1 must stay strictly below Stage 2 so the Shallow zone exists
  const minShallowMm = isYc500 ? 0.2 : 0.1;
  const minShallowUnits = Math.max(1, mmToUnits(minShallowMm, unitsPerMm));
  const gapUnits = Math.max(2, mmToUnits(0.2, unitsPerMm));
  const defaultShallowUnits = mmToUnits(1.0, unitsPerMm);
  const maxShallowUnits = Math.max(minShallowUnits * 2, deepUnits - gapUnits);
  const restThresholdUnits = unitsPerMm <= 10 ? 0 : Math.max(1, mmToUnits(0.05, unitsPerMm));
  const rawShallowUnits = draftShallow ?? primaryCfg?.dksActuationUnits ?? defaultShallowUnits;
  const shownShallowUnits = Math.max(minShallowUnits, Math.min(maxShallowUnits, rawShallowUnits));
  const shallowOutOfRange = Boolean(
    primaryCfg && primaryCfg.dksActuationUnits >= deepUnits - minShallowUnits
  );

  const currentTravelUnits = primaryIdx !== undefined ? (liveTravel[primaryIdx] ?? 0) : 0;
  const travelClampedUnits = Math.min(maxTravelUnits, Math.max(0, currentTravelUnits));

  // Mirror stock V509 FUN_0800f2f4 DKS state machine for live visual testing
  useEffect(() => {
    if (!primaryCfg) return;
    const prev = liveFwStateRef.current;
    const next = nextDksFirmwareState(prev, travelClampedUnits, shownShallowUnits, deepUnits);
    if (next !== prev) {
      liveFwStateRef.current = next;
      setLiveFwState(next);

      if (next === 0 && prev !== 0) {
        setFullReleasePulse(true);
        if (releaseTimerRef.current !== null) window.clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = window.setTimeout(() => {
          setFullReleasePulse(false);
          releaseTimerRef.current = null;
        }, 260);
      } else if (next !== 0) {
        if (releaseTimerRef.current !== null) {
          window.clearTimeout(releaseTimerRef.current);
          releaseTimerRef.current = null;
        }
        setFullReleasePulse(false);
      }

      const stageCol = firmwareStateToStageColumn(next);
      let pulseMask = 0;
      for (let r = 0; r < 4; r++) {
        if (doesDksRowTapOnTransition(primaryCfg.dksActions[r] ?? 0, prev, next)) {
          pulseMask |= 1 << (r * 4 + stageCol);
        }
      }
      if (pulseMask !== 0) {
        setTapPulseNodes((old) => old | pulseMask);
        if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
        pulseTimerRef.current = window.setTimeout(() => {
          setTapPulseNodes(0);
          pulseTimerRef.current = null;
        }, 220);
      }
    }
  }, [travelClampedUnits, shownShallowUnits, deepUnits, primaryCfg]);

  // Cleanly unpair any SOCD partner if enabling DKS on a currently SOCD-paired key
  const unpairSocdPartnersIfNeeded = async () => {
    const partnersToClear = new Set<number>();
    for (const idx of selectedList) {
      const c = keys[idx];
      if (c?.mode === 7 && c.socdPartnerIdx !== 0xff && !selectedList.includes(c.socdPartnerIdx)) {
        partnersToClear.add(c.socdPartnerIdx);
      }
    }
    if (partnersToClear.size > 0) {
      await onUpdateKeys(Array.from(partnersToClear), { mode: 0, socdPartnerIdx: 0xff });
    }
  };

  const toggleDksMode = async () => {
    if (!primaryCfg || selectedList.length === 0) return;
    if (primaryCfg.mode === 2) {
      const dksIndices = selectedList.filter((idx) => keys[idx]?.mode === 2);
      await onUpdateKeys(selectedList, { mode: 0, socdPartnerIdx: 0xff });
      if (dksIndices.length > 0 && onRestoreDefaultBaseKeys) {
        await onRestoreDefaultBaseKeys(dksIndices);
      }
    } else {
      await unpairSocdPartnersIfNeeded();
      const patch: Partial<Omit<KeyHallConfig, 'keyIdx'>> = {
        mode: 2,
        rtEnabled: false,
        socdPartnerIdx: 0xff,
      };
      if (primaryCfg.dksActuationUnits >= deepUnits - minShallowUnits) {
        patch.dksActuationUnits = Math.min(defaultShallowUnits, maxShallowUnits);
      }
      await onUpdateKeys(selectedList, patch);
    }
  };

  const commitRowByte = async (row: 0 | 1 | 2 | 3, nextByte: number) => {
    if (!primaryCfg || selectedList.length === 0) return;
    const nextActions: [number, number, number, number] = [
      primaryCfg.dksActions[0] ?? 0,
      primaryCfg.dksActions[1] ?? 0,
      primaryCfg.dksActions[2] ?? 0,
      primaryCfg.dksActions[3] ?? 0,
    ];
    if (nextActions[row] === nextByte && primaryCfg.mode === 2) return;
    nextActions[row] = nextByte;

    const patch: Partial<Omit<KeyHallConfig, 'keyIdx'>> = {
      dksActions: nextActions,
    };

    // Auto-enable DKS cleanly when the user draws or places an action on an inactive key
    if (primaryCfg.mode !== 2 && nextByte !== 0) {
      await unpairSocdPartnersIfNeeded();
      patch.mode = 2;
      patch.rtEnabled = false;
      patch.socdPartnerIdx = 0xff;
      if (primaryCfg.dksActuationUnits >= deepUnits - minShallowUnits) {
        patch.dksActuationUnits = Math.min(defaultShallowUnits, maxShallowUnits);
      }
    }
    await onUpdateKeys(selectedList, patch);
  };

  const applyPreset = async (kind: 'walkSprint' | 'doubleTap' | 'tapHold' | 'clear') => {
    if (!primaryCfg || selectedList.length === 0) return;

    const label =
      kind === 'clear'
        ? 'Clear DKS bindings'
        : kind === 'walkSprint'
          ? 'Apply Walk / Sprint DKS preset'
          : kind === 'doubleTap'
            ? 'Apply Double Tap DKS preset'
            : 'Apply Light Tap / Deep Hold DKS preset';

    const execute = async () => {
      if (kind === 'clear') {
        await onUpdateKeys(selectedList, {
          dksActions: [0, 0, 0, 0],
        });
        for (const s of [1, 2, 3] as const) {
          if (getSlotCode(s) !== 0) {
            await onWriteActionSlot(selectedList, s, 0);
          }
        }
        return;
      }

      await unpairSocdPartnersIfNeeded();

      const baseCode = getSlotCode(0) || primaryDefaultCode;
      if (getSlotCode(0) === 0 && baseCode !== 0) {
        await onWriteActionSlot(selectedList, 0, baseCode);
      }

      if (kind === 'walkSprint') {
        await onWriteActionSlot(selectedList, 1, DKS_PRESETS.WALK_SPRINT.slot1Code);
        await onUpdateKeys(selectedList, {
          mode: 2,
          rtEnabled: false,
          socdPartnerIdx: 0xff,
          dksActuationUnits: Math.min(
            mmToUnits(DKS_PRESETS.WALK_SPRINT.dksActuationMm, unitsPerMm),
            maxShallowUnits
          ),
          dksActions: [...DKS_PRESETS.WALK_SPRINT.dksActions],
        });
      } else if (kind === 'doubleTap') {
        await onUpdateKeys(selectedList, {
          mode: 2,
          rtEnabled: false,
          socdPartnerIdx: 0xff,
          dksActuationUnits: Math.min(
            mmToUnits(DKS_PRESETS.DOUBLE_TAP.dksActuationMm, unitsPerMm),
            maxShallowUnits
          ),
          dksActions: [...DKS_PRESETS.DOUBLE_TAP.dksActions],
        });
      } else {
        const slot1 = getSlotCode(1) || DKS_PRESETS.LIGHT_TAP_DEEP_HOLD.slot1Code;
        if (getSlotCode(1) === 0) {
          await onWriteActionSlot(selectedList, 1, slot1);
        }
        await onUpdateKeys(selectedList, {
          mode: 2,
          rtEnabled: false,
          socdPartnerIdx: 0xff,
          dksActuationUnits: Math.min(
            mmToUnits(DKS_PRESETS.LIGHT_TAP_DEEP_HOLD.dksActuationMm, unitsPerMm),
            maxShallowUnits
          ),
          dksActions: [...DKS_PRESETS.LIGHT_TAP_DEEP_HOLD.dksActions],
        });
      }
    };

    if (onRunHistoryGroup) {
      await onRunHistoryGroup(label, execute);
    } else {
      await execute();
    }
  };

  // Convert pointer clientX inside a row's 4-column track into stage index 0..3
  const stageFromPointer = (row: 0 | 1 | 2 | 3, clientX: number): DksStage => {
    const el = trackRefs.current[row];
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const frac = (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(3, Math.floor(frac * 4))) as DksStage;
  };

  // Compute preview byte for a row during an active pointer drag
  const getEffectiveRowByte = (row: 0 | 1 | 2 | 3): number => {
    const baseByte = primaryCfg?.dksActions[row] ?? 0;
    if (!drag || drag.row !== row) return baseByte;
    if (drag.kind === 'create') {
      if (drag.current === drag.anchor) return baseByte;
      return setDksSpan(baseByte, drag.anchor, drag.current);
    }
    if (drag.kind === 'resize-start') {
      return resizeDksSpan(baseByte, drag.origSpan.start, drag.origSpan.end, drag.current, drag.origSpan.end);
    }
    return resizeDksSpan(baseByte, drag.origSpan.start, drag.origSpan.end, drag.origSpan.start, drag.current);
  };

  const handleTrackPointerMove = (row: 0 | 1 | 2 | 3, e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || drag.row !== row) return;
    const stage = stageFromPointer(row, e.clientX);
    if (stage !== drag.current) {
      setDrag((prev) => (prev && prev.row === row ? { ...prev, current: stage, moved: true } : prev));
    }
  };

  const handleTrackPointerUp = (row: 0 | 1 | 2 | 3, e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || drag.row !== row) return;
    const finalStage = stageFromPointer(row, e.clientX);
    const activeDrag = drag;
    setDrag(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!primaryCfg || controlsDisabled) return;

    const baseByte = primaryCfg.dksActions[row] ?? 0;
    let nextByte = baseByte;

    if (activeDrag.kind === 'create') {
      if (!activeDrag.moved && finalStage === activeDrag.anchor) {
        nextByte = toggleDksTap(baseByte, activeDrag.anchor);
        triggerNodeRipple(row, activeDrag.anchor, 'sky');
      } else {
        nextByte = setDksSpan(baseByte, activeDrag.anchor, finalStage);
        triggerNodeRipple(row, finalStage, 'violet');
      }
    } else if (activeDrag.kind === 'resize-start') {
      if (!activeDrag.moved && finalStage === activeDrag.origSpan.start) {
        nextByte = removeDksSpan(baseByte, activeDrag.origSpan.start, activeDrag.origSpan.end);
        triggerNodeRipple(row, activeDrag.origSpan.start, 'violet');
      } else {
        nextByte = resizeDksSpan(
          baseByte,
          activeDrag.origSpan.start,
          activeDrag.origSpan.end,
          finalStage,
          activeDrag.origSpan.end
        );
        triggerNodeRipple(row, finalStage, 'violet');
      }
    } else {
      if (!activeDrag.moved && finalStage === activeDrag.origSpan.end) {
        nextByte = removeDksSpan(baseByte, activeDrag.origSpan.start, activeDrag.origSpan.end);
        triggerNodeRipple(row, activeDrag.origSpan.end, 'violet');
      } else {
        nextByte = resizeDksSpan(
          baseByte,
          activeDrag.origSpan.start,
          activeDrag.origSpan.end,
          activeDrag.origSpan.start,
          finalStage
        );
        triggerNodeRipple(row, finalStage, 'violet');
      }
    }

    void commitRowByte(row, nextByte);
  };

  const shallowPct = Math.max(0, Math.min(100, (shownShallowUnits / maxTravelUnits) * 100));
  const deepPct = Math.max(0, Math.min(100, (deepUnits / maxTravelUnits) * 100));
  const livePct = Math.max(0, Math.min(100, (travelClampedUnits / maxTravelUnits) * 100));

  const formatDeltaMm = (units: number) => `${formatUnitsMm(units, false, unitsPerMm)} mm`;

  const liveStageBadge =
    fullReleasePulse
      ? { label: '↑↑ Stage 4 · Full Release', cls: 'border-violet-400/70 bg-violet-500/20 text-violet-200' }
      : travelClampedUnits <= restThresholdUnits
        ? { label: 'Rest', cls: 'border-zinc-800 bg-zinc-950 text-zinc-500' }
        : liveFwState === 1
          ? { label: '↓ Stage 1 · Light', cls: 'border-sky-400/60 bg-sky-500/15 text-sky-200' }
          : liveFwState === 2
            ? { label: '↓↓ Stage 2 · Bottom', cls: 'border-violet-400/70 bg-violet-500/20 text-violet-200' }
            : liveFwState === 3
              ? { label: '↑ Stage 3 · Partial', cls: 'border-fuchsia-400/60 bg-fuchsia-500/15 text-fuchsia-200' }
              : { label: '↑↑ Stage 4 · Released', cls: 'border-zinc-700 bg-zinc-900 text-zinc-300' };

  const disabledCardClass = !hasSelection || disabledByMechanical ? 'opacity-50 grayscale-[30%] select-none' : '';

  return (
    <div
      key="dks"
      onMouseEnter={() => onHoverFeature?.('dks')}
      onMouseLeave={() => onHoverFeature?.(null)}
      className="animate-panel-in rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5"
    >
      {/* Header + Presets + Enable/Disable Toggle */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-zinc-100">
            <Layers className="h-4 w-4 text-violet-400" />
            Dynamic Keystroke (DKS)
            {primaryIdx !== undefined ? (
              <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-amber-300">
                {labelFor(primaryIdx)}
              </span>
            ) : (
              <span className="rounded bg-zinc-900 px-2 py-0.5 text-[11px] font-normal text-zinc-500">
                Select a key above
              </span>
            )}
            {isDksActive && (
              <span className="rounded-full border border-violet-400/50 bg-violet-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-violet-200">
                ACTIVE
              </span>
            )}
          </h3>
          <p className="mt-0.5 text-xs text-zinc-400">
            Bind up to 4 keys across press and release depths. Click a circle to{' '}
            <strong className="text-sky-300">Tap</strong>, or drag between circles to{' '}
            <strong className="text-violet-300">Hold &amp; Release</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Tooltip content="Light press holds this key; bottom-out adds Left Shift (Walk → Sprint)">
            <button
              type="button"
              disabled={controlsDisabled}
              onClick={() => void applyPreset('walkSprint')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/20 disabled:pointer-events-none disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" /> Walk → Sprint
            </button>
          </Tooltip>
          <Tooltip content="Tap on Light Press and tap again on Full Release">
            <button
              type="button"
              disabled={controlsDisabled}
              onClick={() => void applyPreset('doubleTap')}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-violet-400 hover:text-violet-200 disabled:pointer-events-none disabled:opacity-40"
            >
              Double Tap
            </button>
          </Tooltip>
          <Tooltip content="Quick tap Slot 1 on Light Press; hold Slot 2 while bottomed out">
            <button
              type="button"
              disabled={controlsDisabled}
              onClick={() => void applyPreset('tapHold')}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-violet-400 hover:text-violet-200 disabled:pointer-events-none disabled:opacity-40"
            >
              Tap · Deep Hold
            </button>
          </Tooltip>
          <Tooltip content="Clear all DKS actions and secondary slots on this key">
            <button
              type="button"
              disabled={controlsDisabled}
              onClick={() => void applyPreset('clear')}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-400 transition hover:border-red-400/60 hover:text-red-300 disabled:pointer-events-none disabled:opacity-40"
            >
              <Eraser className="h-3.5 w-3.5" /> Clear
            </button>
          </Tooltip>
          <Tooltip
            content={
              isDksActive
                ? 'Disable DKS on selected key and restore normal actuation'
                : 'Enable DKS mode on selected key (disables Rapid Trigger on this key)'
            }
          >
            <button
              type="button"
              disabled={controlsDisabled}
              onClick={() => void toggleDksMode()}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition disabled:pointer-events-none disabled:opacity-40 ${
                isDksActive
                  ? 'bg-violet-400 text-zinc-950 shadow-[0_0_12px_rgba(167,139,250,0.4)] hover:bg-violet-300'
                  : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-violet-400 hover:text-violet-200'
              }`}
            >
              {isDksActive ? 'DKS Active — Disable' : 'Enable DKS'}
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Warning if flash previously stored an invalid Stage 1 >= Stage 2 value */}
      {shallowOutOfRange && primaryCfg && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
          <span>
            This key&apos;s stored DKS Shallow Point ({formatUnitsMm(primaryCfg.dksActuationUnits, false, unitsPerMm)} mm) is at or below
            bottom-out ({formatUnitsMm(deepUnits, false, unitsPerMm)} mm), which prevents Stage 1 from triggering cleanly.
          </span>
          <button
            type="button"
            disabled={controlsDisabled}
            onClick={() =>
              void onUpdateKeys(selectedList, {
                dksActuationUnits: Math.min(defaultShallowUnits, maxShallowUnits),
              })
            }
            className="shrink-0 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-zinc-950 hover:bg-amber-300"
          >
            Fix to 1.00 mm
          </button>
        </div>
      )}

      <div className={`space-y-4 ${disabledCardClass}`}>
        {/* 1. Visual Travel Depth Bar + Shallow Actuation Slider */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-zinc-200">
                Stage 1 Shallow Actuation
              </span>
              <span className="font-mono text-sm font-bold tabular-nums text-sky-300">
                {formatUnitsMm(shownShallowUnits, true, unitsPerMm)}{' '}
                <span className="text-[11px] font-normal text-zinc-500">mm</span>
              </span>
              <span className="text-zinc-700">·</span>
              <Tooltip
                content={
                  supportsFalsetouchGuard
                    ? 'Firmware fixes Stage 2 (Bottom-Out) at maxTravel − 0.30 mm (or shallower if Bottom Deadzone exceeds 0.30 mm with Falsetouch Guard OFF)'
                    : 'Firmware fixes Stage 2 (Bottom-Out) at maxTravel − 0.30 mm (or shallower if Bottom Deadzone exceeds 0.30 mm)'
                }
              >
                <span className="inline-flex cursor-help items-center gap-1 text-[11px] text-zinc-400">
                  Stage 2 Bottom-Out:{' '}
                  <strong className="font-mono text-violet-300">
                    {formatUnitsMm(deepUnits, false, unitsPerMm)} mm
                  </strong>
                  <Info className="h-3 w-3 text-zinc-500" />
                </span>
              </Tooltip>
            </div>

            <div className="flex items-center gap-2">
              {hasSelection && (
                <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                  Live:{' '}
                  <strong className="text-sky-300">{formatUnitsMm(travelClampedUnits, false, unitsPerMm)} mm</strong>
                </span>
              )}
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${liveStageBadge.cls}`}
              >
                {liveStageBadge.label}
              </span>
            </div>
          </div>

          {/* Horizontal Switch Travel Ruler */}
          <div className="relative mb-3 h-7 overflow-hidden rounded-lg border border-zinc-800/90 bg-[#080a0f]">
            {/* Zone tints */}
            <div
              className="pointer-events-none absolute inset-y-0 bg-sky-500/[0.08]"
              style={{ left: `${shallowPct}%`, width: `${Math.max(0, deepPct - shallowPct)}%` }}
            />
            <div
              className="pointer-events-none absolute inset-y-0 right-0 bg-violet-500/[0.14]"
              style={{ left: `${deepPct}%` }}
            />

            {/* Live travel fill */}
            {livePct > 0 && (
              <div
                className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-sky-500/35 via-sky-400/45 to-violet-400/55 transition-[width] duration-75"
                style={{ width: `${livePct}%` }}
              />
            )}

            {/* Stage 1 marker line */}
            <div
              className="pointer-events-none absolute inset-y-0 w-0.5 bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]"
              style={{ left: `${shallowPct}%` }}
            >
              <span className="absolute left-1.5 top-1 whitespace-nowrap rounded bg-zinc-950/90 px-1 py-px font-mono text-[9px] font-bold text-sky-300">
                ↓ {formatUnitsMm(shownShallowUnits, false, unitsPerMm)}
              </span>
            </div>

            {/* Stage 2 marker line */}
            <div
              className="pointer-events-none absolute inset-y-0 w-0.5 bg-violet-400 shadow-[0_0_8px_rgba(167,139,250,0.85)]"
              style={{ left: `${deepPct}%` }}
            >
              <span className="absolute right-1.5 bottom-1 whitespace-nowrap rounded bg-zinc-950/90 px-1 py-px font-mono text-[9px] font-bold text-violet-300">
                ↓↓ {formatUnitsMm(deepUnits, false, unitsPerMm)}
              </span>
            </div>

            {/* Endpoint labels */}
            <span className="pointer-events-none absolute left-1.5 bottom-1 font-mono text-[9px] text-zinc-600">
              0.0
            </span>
            <span className="pointer-events-none absolute right-1.5 top-1 font-mono text-[9px] text-zinc-600">
              {formatUnitsMm(maxTravelUnits, false, unitsPerMm)} mm
            </span>
          </div>

          <CommitSlider
            min={minShallowUnits}
            max={maxShallowUnits}
            step={1}
            stepperStep={travelStepUnits}
            shiftMultiplier={travelShiftMultiplier}
            formatDelta={formatDeltaMm}
            accent="violet"
            showSteppers
            disabled={controlsDisabled}
            value={Math.min(maxShallowUnits, primaryCfg?.dksActuationUnits ?? defaultShallowUnits)}
            onDraftChange={setDraftShallow}
            onCommit={(v) => void onUpdateKeys(selectedList, { dksActuationUnits: v })}
          />

          <div className="mt-2.5 flex flex-wrap items-center gap-1">
            {SHALLOW_PRESET_PILLS_MM.filter((mm) => mmToUnits(mm, unitsPerMm) <= maxShallowUnits).map((mm) => {
              const u = mmToUnits(mm, unitsPerMm);
              const active = hasSelection && shownShallowUnits === u;
              return (
                <button
                  key={mm}
                  type="button"
                  disabled={controlsDisabled}
                  onClick={() => void onUpdateKeys(selectedList, { dksActuationUnits: u })}
                  className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition disabled:pointer-events-none disabled:opacity-40 ${
                    active
                      ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                  }`}
                >
                  {mm.toFixed(1)} mm
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Industry-Standard 4x4 Interactive Node-and-Span Timeline Matrix */}
        <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950/75 p-4">
          <div className="min-w-[580px]">
            {/* Group Header Row (Downstroke vs Upstroke) */}
            <div className="mb-1.5 grid grid-cols-[200px_1fr] items-end gap-4">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Bound Action Keys (1–4)
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex items-center justify-center gap-1.5 rounded-t-lg border-b border-sky-500/30 pb-1 text-[10px] font-semibold uppercase tracking-wider text-sky-300/90">
                  <ArrowDown className="h-3 w-3" /> Press (Downstroke)
                </div>
                <div className="flex items-center justify-center gap-1.5 rounded-t-lg border-b border-violet-500/30 pb-1 text-[10px] font-semibold uppercase tracking-wider text-violet-300/90">
                  <ArrowUp className="h-3 w-3" /> Release (Upstroke)
                </div>
              </div>
            </div>

            {/* 4 Stage Column Headers */}
            <div className="mb-3 grid grid-cols-[200px_1fr] items-center gap-4">
              <div className="text-[11px] text-zinc-500">Click slot to assign key</div>
              <div className="grid grid-cols-4">
                {STAGE_COLUMNS.map((col) => {
                  const Icon = col.icon;
                  const depthMm =
                    col.stage === 0 || col.stage === 3
                      ? formatUnitsMm(shownShallowUnits, false, unitsPerMm)
                      : formatUnitsMm(deepUnits, false, unitsPerMm);
                  const isLiveCol =
                    (col.stage === 3 && fullReleasePulse) ||
                    (travelClampedUnits > restThresholdUnits &&
                      ((col.stage === 0 && liveFwState === 1) ||
                        (col.stage === 1 && liveFwState === 2) ||
                        (col.stage === 2 && liveFwState === 3)));

                  return (
                    <Tooltip key={col.stage} content={col.tip}>
                      <div
                        className={`mx-1 flex cursor-default flex-col items-center rounded-lg border px-1.5 py-1.5 transition-all duration-150 ${
                          isLiveCol
                            ? col.group === 'down'
                              ? 'scale-[1.03] border-sky-400/75 bg-sky-500/15 text-sky-200 shadow-[0_0_12px_-3px_rgba(56,189,248,0.55)]'
                              : 'scale-[1.03] border-violet-400/75 bg-violet-500/20 text-violet-200 shadow-[0_0_12px_-3px_rgba(167,139,250,0.55)]'
                            : 'border-zinc-800/80 bg-[#0b0e15] text-zinc-300'
                        }`}
                      >
                        <div className="flex items-center gap-1 text-[11px] font-semibold">
                          <Icon
                            className={`h-3 w-3 ${
                              col.group === 'down' ? 'text-sky-400' : 'text-violet-400'
                            }`}
                          />
                          {col.short}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] tabular-nums text-zinc-500">
                          {depthMm} mm
                        </div>
                      </div>
                    </Tooltip>
                  );
                })}
              </div>
            </div>

            {/* 4 Action Rows */}
            <div className="space-y-2">
              {([0, 1, 2, 3] as const).map((slot) => {
                const code = getSlotCode(slot);
                const meta = getKeycodeVisual(code, osLayoutMap);
                const KeyIcon = meta.icon;
                const rowByte = getEffectiveRowByte(slot);
                const model = decodeDksByte(rowByte);
                const hasActions = model.taps.length > 0 || model.spans.length > 0;
                const missingBinding = hasActions && code === 0;
                const isHoldingNow =
                  hasSelection &&
                  travelClampedUnits > restThresholdUnits &&
                  isDksRowHoldingInState(primaryCfg?.dksActions[slot] ?? 0, liveFwState);
                const isRowTapPulsing = ((tapPulseNodes >>> (slot * 4)) & 0x0f) !== 0;
                const rowFiring = isHoldingNow || isRowTapPulsing;

                return (
                  <div
                    key={slot}
                    className={`grid grid-cols-[200px_1fr] items-center gap-4 rounded-xl border px-2.5 py-1.5 transition ${
                      rowFiring
                        ? 'border-violet-400/60 bg-violet-500/[0.10]'
                        : 'border-zinc-800/70 bg-[#0b0e14]/90'
                    }`}
                  >
                    {/* Left: Mini-Keycap Slot Selector */}
                    <div className="flex items-center gap-1.5">
                      <span className="w-4 shrink-0 font-mono text-[10px] font-semibold text-zinc-500">
                        {slot + 1}
                      </span>
                      <button
                        type="button"
                        disabled={controlsDisabled}
                        onClick={() => onOpenPicker(slot, `DKS Action ${slot + 1} Key`)}
                        className={`group flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs font-semibold transition disabled:pointer-events-none disabled:opacity-40 ${
                          rowFiring
                            ? 'border-violet-300 bg-violet-500/25 text-violet-100 shadow-[0_0_12px_rgba(167,139,250,0.45)]'
                            : missingBinding
                              ? 'border-dashed border-amber-400/80 bg-amber-500/10 text-amber-200 hover:border-amber-300'
                              : code === 0
                                ? 'border-dashed border-zinc-700/90 bg-zinc-950/70 text-zinc-400 hover:border-violet-400/70 hover:text-zinc-200'
                                : 'border-zinc-700/90 bg-gradient-to-b from-[#1a1e28] to-[#11141c] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] hover:border-violet-400/80'
                        }`}
                      >
                        {KeyIcon ? (
                          <KeyIcon className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                        ) : (
                          <Keyboard className="h-3.5 w-3.5 shrink-0 opacity-55" />
                        )}
                        <span className="truncate">
                          {code === 0 ? (missingBinding ? 'Assign Key!' : 'Pick Key…') : meta.fullName}
                        </span>
                      </button>

                      {slot > 0 && code !== 0 && (
                        <Tooltip content="Clear this slot binding and its row actions">
                          <button
                            type="button"
                            disabled={controlsDisabled}
                            onClick={async () => {
                              await onWriteActionSlot(selectedList, slot, 0);
                              if ((primaryCfg?.dksActions[slot] ?? 0) !== 0) {
                                await commitRowByte(slot, 0);
                              }
                            }}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-500 transition hover:border-red-400/60 hover:text-red-300 disabled:pointer-events-none disabled:opacity-35"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      )}
                    </div>

                    {/* Right: Interactive 4-Node Drag-to-Span Timeline Track */}
                    <div
                      ref={(el) => {
                        trackRefs.current[slot] = el;
                      }}
                      onPointerMove={(e) => handleTrackPointerMove(slot, e)}
                      onPointerUp={(e) => handleTrackPointerUp(slot, e)}
                      onPointerCancel={() => setDrag(null)}
                      className={`relative grid h-11 select-none grid-cols-4 items-center touch-none ${
                        drag?.row === slot ? 'cursor-grabbing' : ''
                      }`}
                    >
                      {/* Horizontal rail connecting all 4 node centers */}
                      <div className="pointer-events-none absolute left-[12.5%] right-[12.5%] top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-zinc-800/90" />

                      {/* Subtle center divider between Downstroke (1-2) and Upstroke (3-4) */}
                      <div className="pointer-events-none absolute left-1/2 top-1.5 bottom-1.5 w-px -translate-x-1/2 bg-zinc-800/80" />

                      {/* Active Hold Span Bars */}
                      {model.spans.map((span, spanIdx) => {
                        const leftPct = span.start * 25 + 12.5;
                        const widthPct = (span.end - span.start) * 25;
                        const isDraggingThis = drag?.row === slot;

                        return (
                          <div
                            key={spanIdx}
                            style={{
                              left: `calc(${leftPct}% - 13px)`,
                              width: `calc(${widthPct}% + 26px)`,
                            }}
                            className={`animate-dks-span-in absolute inset-y-0 my-auto z-10 flex h-7 items-center justify-between rounded-full border transition-[left,width,background-color,border-color,box-shadow,transform] duration-150 ease-out ${
                              rowFiring
                                ? 'scale-[1.02] border-violet-300 bg-gradient-to-r from-violet-500/70 via-violet-500/50 to-violet-400/35 shadow-[0_0_18px_rgba(167,139,250,0.6)]'
                                : isDraggingThis
                                  ? 'border-violet-300/90 bg-gradient-to-r from-violet-500/55 via-violet-500/38 to-violet-400/25 shadow-[0_0_14px_rgba(167,139,250,0.4)]'
                                  : 'border-violet-400/80 bg-gradient-to-r from-violet-500/40 via-violet-500/28 to-violet-400/18 hover:border-violet-300 hover:shadow-[0_0_12px_-2px_rgba(167,139,250,0.45)]'
                            }`}
                          >
                            {/* Left Hold-Start Handle */}
                            <Tooltip content="Drag to move Hold start · Click to remove">
                              <button
                                type="button"
                                disabled={controlsDisabled}
                                onPointerDown={(e) => {
                                  if (controlsDisabled || e.button !== 0) return;
                                  e.stopPropagation();
                                  trackRefs.current[slot]?.setPointerCapture(e.pointerId);
                                  setDrag({
                                    kind: 'resize-start',
                                    row: slot,
                                    origSpan: span,
                                    current: span.start,
                                    moved: false,
                                  });
                                }}
                                className={`group/handle flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                                  isDraggingThis ? 'cursor-grabbing' : 'cursor-grab active:cursor-grabbing'
                                }`}
                              >
                                <span className="h-3.5 w-3.5 rounded-full bg-violet-300 shadow-[0_0_8px_rgba(196,181,253,0.9)] transition-transform duration-150 group-hover/handle:scale-125 group-active/handle:scale-95" />
                              </button>
                            </Tooltip>

                            {/* Clickable Hold Span Body (removes span) */}
                            <Tooltip content="Hold span — Click to remove, or drag either circle to resize">
                              <button
                                type="button"
                                disabled={controlsDisabled}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (controlsDisabled || !primaryCfg) return;
                                  triggerNodeRipple(slot, span.start, 'violet');
                                  const nextByte = removeDksSpan(
                                    primaryCfg.dksActions[slot] ?? 0,
                                    span.start,
                                    span.end
                                  );
                                  void commitRowByte(slot, nextByte);
                                }}
                                className="group/body flex h-full min-w-0 flex-1 items-center justify-center gap-1 px-1 font-mono text-[10px] font-bold tracking-wide text-violet-100/95 transition-colors hover:text-white"
                              >
                                <span className="truncate">HOLD</span>
                                <ArrowRight className="h-3 w-3 shrink-0 text-violet-200/90 transition-transform duration-150 group-hover/body:translate-x-0.5" />
                              </button>
                            </Tooltip>

                            {/* Right Release-End Handle */}
                            <Tooltip content="Drag to move Release point · Click to remove">
                              <button
                                type="button"
                                disabled={controlsDisabled}
                                onPointerDown={(e) => {
                                  if (controlsDisabled || e.button !== 0) return;
                                  e.stopPropagation();
                                  trackRefs.current[slot]?.setPointerCapture(e.pointerId);
                                  setDrag({
                                    kind: 'resize-end',
                                    row: slot,
                                    origSpan: span,
                                    current: span.end,
                                    moved: false,
                                  });
                                }}
                                className={`group/handle flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                                  isDraggingThis ? 'cursor-grabbing' : 'cursor-grab active:cursor-grabbing'
                                }`}
                              >
                                <span className="h-3.5 w-3.5 rounded-full border-2 border-violet-200 bg-[#0d1017] transition-transform duration-150 group-hover/handle:scale-125 group-active/handle:scale-95" />
                              </button>
                            </Tooltip>
                          </div>
                        );
                      })}

                      {/* 4 Interactive Stage Nodes */}
                      {([0, 1, 2, 3] as const).map((stage) => {
                        const isTap = model.taps.includes(stage);
                        const isNodeTapPulsing = (tapPulseNodes & (1 << (slot * 4 + stage))) !== 0;
                        const isDragTarget = drag?.row === slot && drag.current === stage;
                        const showClickRipple =
                          clickRipple !== null &&
                          clickRipple.row === slot &&
                          clickRipple.stage === stage;
                        const coveredBySpan = model.spans.some(
                          (sp) => stage >= sp.start && stage <= sp.end
                        );

                        return (
                          <div key={stage} className="relative flex items-center justify-center">
                            {(isNodeTapPulsing || showClickRipple) && (
                              <span
                                key={
                                  showClickRipple
                                    ? `rip-${clickRipple.id}`
                                    : `live-${slot}-${stage}-${liveFwState}`
                                }
                                className={`animate-dks-ripple pointer-events-none absolute z-0 h-7 w-7 rounded-full border-2 ${
                                  showClickRipple && clickRipple.tone === 'violet'
                                    ? 'border-violet-400/80'
                                    : 'border-sky-400/85'
                                }`}
                              />
                            )}
                            {!coveredBySpan && (
                              <Tooltip
                                content={
                                  isTap
                                    ? 'Tap — Click to remove, or drag to another circle to make a Hold span'
                                    : 'Click to add Tap · Drag to another circle to Hold & Release'
                                }
                              >
                                <button
                                  type="button"
                                  disabled={controlsDisabled}
                                  onPointerDown={(e) => {
                                    if (controlsDisabled || e.button !== 0) return;
                                    e.stopPropagation();
                                    trackRefs.current[slot]?.setPointerCapture(e.pointerId);
                                    setDrag({
                                      kind: 'create',
                                      row: slot,
                                      anchor: stage,
                                      current: stage,
                                      moved: false,
                                    });
                                  }}
                                  className={`group relative z-20 flex h-7 w-7 items-center justify-center rounded-full border transition-all duration-150 disabled:pointer-events-none disabled:opacity-40 ${
                                    isTap
                                      ? isNodeTapPulsing
                                        ? 'scale-115 border-sky-200 bg-sky-400 text-zinc-950 shadow-[0_0_16px_rgba(56,189,248,0.95)]'
                                        : 'border-sky-400 bg-sky-500/25 text-sky-200 shadow-[0_0_10px_rgba(56,189,248,0.45)] hover:scale-110 hover:bg-sky-500/35 active:scale-95'
                                      : isDragTarget
                                        ? 'scale-110 border-violet-400/80 bg-violet-500/20 text-violet-200'
                                        : 'border-zinc-700/90 bg-[#0b0e14] text-zinc-600 hover:scale-110 hover:border-sky-400/70 hover:bg-zinc-900 hover:text-sky-300 active:scale-95'
                                  }`}
                                >
                                  {isTap ? (
                                    <span className="animate-dks-node-in h-2.5 w-2.5 rounded-full bg-sky-300 shadow-[0_0_6px_rgba(125,211,252,0.95)]" />
                                  ) : (
                                    <Plus className="h-3.5 w-3.5 opacity-60 transition-all duration-150 group-hover:rotate-90 group-hover:opacity-100" />
                                  )}
                                </button>
                              </Tooltip>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Compact Legend Footer */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5 text-[11px] text-zinc-500">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-sky-400 bg-sky-500/25">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-300" />
                  </span>
                  <span>
                    <strong className="text-sky-300">Tap</strong> — Click a circle
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex h-4 items-center gap-1 rounded-full border border-violet-400/80 bg-violet-500/30 px-1.5">
                    <span className="h-2 w-2 rounded-full bg-violet-300" />
                    <span className="h-0.5 w-3 bg-violet-300/80" />
                    <span className="h-2 w-2 rounded-full border border-violet-200 bg-[#0d1017]" />
                  </span>
                  <span>
                    <strong className="text-violet-300">Hold → Release</strong> — Drag across circles
                  </span>
                </span>
              </div>
              <span className="font-mono text-[10px] text-zinc-600">
                {primaryCfg && isDksActive
                  ? `HW: [${primaryCfg.dksActions
                      .map((b) => `0x${(b & 0xff).toString(16).toUpperCase().padStart(2, '0')}`)
                      .join(' ')}]`
                  : 'Press the key with Live Key Test ON to preview triggers'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
