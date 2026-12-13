import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, CheckCircle2, Compass, Hand, Loader2, Sparkles, Usb, X } from 'lucide-react';
import { UK_ISO_KEYS, isMechanicalSwitch, type BoardLayoutDef } from '../data/ukIsoLayout';
import type { RongyuanMatrixSlot } from '../protocol/rongyuan/types';
import type { ConnectionType, KeyHallConfig } from '../protocol/types';
import { Tooltip } from './Tooltip';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';

interface CalibrationWizardModalProps {
  open: boolean;
  isSimulator: boolean;
  demoInteractiveInput?: boolean;
  osLayoutMap: Map<string, string>;
  boardLayout?: BoardLayoutDef;
  requiresCalibrationWarning?: boolean;
  slots?: RongyuanMatrixSlot[];
  keys?: Record<number, KeyHallConfig>;
  unitsPerMm?: number;
  maxTravelMm?: number;
  supportsRawAdc?: boolean;
  calibrationAdcThreshold?: number;
  calibrationTopDwellMs?: number;
  connectionType?: ConnectionType;
  onClose: () => void;
  onTopCal: (active: boolean) => Promise<void>;
  onBottomCal: (active: boolean) => Promise<void>;
  onReadAdcSnapshot: () => Promise<Record<number, number>>;
}

type WizardStep = 'intro' | 'top' | 'bottom' | 'saving' | 'done';

/** Fallback raw Hall ADC delta threshold when a board does not declare calibrationAdcThreshold */
const DEFAULT_RAW_ADC_THRESHOLD = 300;
/** Median resting reading above which an unmarked sensor snapshot is treated as raw ADC counts */
const RAW_BASELINE_DETECT_THRESHOLD = 200;
const UNIT_PX = 50;
const GAP_PX = 4;

function buildIsoEnterPath(w: number, h: number, cutX: number, cutY: number): string {
  const i = 1.5;
  const r = 6;
  return [
    `M ${i + r} ${i}`,
    `L ${w - i - r} ${i}`,
    `A ${r} ${r} 0 0 1 ${w - i} ${i + r}`,
    `L ${w - i} ${h - i - r}`,
    `A ${r} ${r} 0 0 1 ${w - i - r} ${h - i}`,
    `L ${cutX + i + r} ${h - i}`,
    `A ${r} ${r} 0 0 1 ${cutX + i} ${h - i - r}`,
    `L ${cutX + i} ${cutY - i}`,
    `L ${i + r} ${cutY - i}`,
    `A ${r} ${r} 0 0 1 ${i} ${cutY - i - r}`,
    `L ${i} ${i + r}`,
    `A ${r} ${r} 0 0 1 ${i + r} ${i}`,
    'Z',
  ].join(' ');
}

export const CalibrationWizardModal: React.FC<CalibrationWizardModalProps> = ({
  open,
  isSimulator,
  demoInteractiveInput = false,
  osLayoutMap,
  boardLayout,
  requiresCalibrationWarning = false,
  slots,
  keys,
  unitsPerMm = 200,
  maxTravelMm = 3.5,
  supportsRawAdc = true,
  calibrationAdcThreshold,
  calibrationTopDwellMs,
  connectionType = 'usb',
  onClose,
  onTopCal,
  onBottomCal,
  onReadAdcSnapshot,
}) => {
  const boardKeys = boardLayout?.keys ?? UK_ISO_KEYS;
  const boardKeysRef = useRef(boardKeys);
  boardKeysRef.current = boardKeys;
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const isMatrixFallback = !boardLayout && Boolean(slots && slots.length > 0);
  const isWireless = !isSimulator && (connectionType === '24g' || connectionType === 'bt');
  const topDwellMs = calibrationTopDwellMs ?? (requiresCalibrationWarning ? 2000 : 300);
  const pollIntervalMs = 16;
  const [step, setStep] = useState<WizardStep>('intro');
  const [warningConfirmed, setWarningConfirmed] = useState(false);
  const [topProgress, setTopProgress] = useState(0);
  const [topAdc, setTopAdc] = useState<Record<number, number>>({});
  const [liveAdc, setLiveAdc] = useState<Record<number, number>>({});
  const [peakDelta, setPeakDelta] = useState<Record<number, number>>({});
  const [detectedRawBaseline, setDetectedRawBaseline] = useState(false);
  const [calibratedKeys, setCalibratedKeys] = useState<Set<number>>(new Set());
  const [lastActiveKey, setLastActiveKey] = useState<{ idx: number; delta: number } | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const effectiveRawAdc = supportsRawAdc || detectedRawBaseline;
  const adcThreshold = calibrationAdcThreshold ?? DEFAULT_RAW_ADC_THRESHOLD;
  const travelThreshold = Math.max(10, Math.round(Math.min(2.0, maxTravelMm * 0.55) * unitsPerMm));
  const activeThreshold = effectiveRawAdc ? adcThreshold : travelThreshold;
  const pressingThreshold = effectiveRawAdc
    ? Math.max(30, Math.round(adcThreshold * 0.2))
    : Math.max(2, Math.round(travelThreshold * 0.08));

  const topAdcRef = useRef<Record<number, number>>({});
  topAdcRef.current = topAdc;
  const effectiveRawAdcRef = useRef(effectiveRawAdc);
  effectiveRawAdcRef.current = effectiveRawAdc;
  const readAdcRef = useRef(onReadAdcSnapshot);
  readAdcRef.current = onReadAdcSnapshot;

  // Reset wizard whenever reopened
  useEffect(() => {
    if (open) {
      setStep('intro');
      setWarningConfirmed(false);
      setTopProgress(0);
      setTopAdc({});
      setLiveAdc({});
      setPeakDelta({});
      setDetectedRawBaseline(false);
      setCalibratedKeys(new Set());
      setLastActiveKey(null);
      setErrMsg(null);
    }
  }, [open]);

  const computeLiveDelta = useCallback(
    (cur: number | undefined, base: number | undefined, rawMode: boolean): number => {
      const c = cur ?? 0;
      const b = base ?? 0;
      if (rawMode) {
        if (!c || !b) return 0;
        return Math.abs(b - c);
      }
      return Math.max(0, c - b);
    },
    []
  );

  const recordAdcSample = useCallback((sample: Record<number, number>) => {
    setLiveAdc(sample);
    const activeSlots = slotsRef.current;
    const rawMode = effectiveRawAdcRef.current;
    const baseline = topAdcRef.current;
    const keyList =
      boardKeysRef.current.length > 0 && !isMatrixFallback
        ? boardKeysRef.current.map((k) => k.keyIdx)
        : (activeSlots && activeSlots.length > 0
            ? activeSlots.map((s) => s.keyIdx)
            : boardKeysRef.current.map((k) => k.keyIdx));

    setPeakDelta((prev) => {
      let changed = false;
      const next = { ...prev };
      let bestDelta = 0;
      let bestIdx: number | null = null;
      const newlyCal: number[] = [];

      for (const keyIdx of keyList) {
        if (isMechanicalSwitch(keysRef.current?.[keyIdx]?.switchTypeId)) continue;
        const curDelta = computeLiveDelta(sample[keyIdx], baseline[keyIdx], rawMode);
        const prevPeak = next[keyIdx] ?? 0;
        if (curDelta > prevPeak) {
          next[keyIdx] = curDelta;
          changed = true;
        }
        const effectivePeak = Math.max(prevPeak, curDelta);
        if (curDelta >= pressingThreshold && curDelta > bestDelta) {
          bestDelta = curDelta;
          bestIdx = keyIdx;
        }
        if (effectivePeak >= activeThreshold) {
          newlyCal.push(keyIdx);
        }
      }

      if (bestIdx !== null) {
        setLastActiveKey({ idx: bestIdx, delta: bestDelta });
      }
      if (newlyCal.length > 0) {
        setCalibratedKeys((prevSet) => {
          if (newlyCal.every((i) => prevSet.has(i))) return prevSet;
          const updated = new Set(prevSet);
          for (const i of newlyCal) updated.add(i);
          return updated;
        });
      }
      return changed ? next : prev;
    });
  }, [activeThreshold, pressingThreshold, computeLiveDelta, isMatrixFallback]);

  // Sequential non-overlapping ADC polling loop during Step 2 (~30-40 FPS, zero USB queue pile-up)
  useEffect(() => {
    if (!open || step !== 'bottom') return;
    let cancelled = false;
    const loop = async () => {
      while (!cancelled) {
        try {
          const sample = await readAdcRef.current();
          if (cancelled) break;
          recordAdcSample(sample);
        } catch {
          // ignore transient poll hiccups
        }
        if (cancelled) break;
        await new Promise((r) => window.setTimeout(r, pollIntervalMs));
      }
    };
    void loop();
    return () => {
      cancelled = true;
    };
  }, [open, step, recordAdcSample, pollIntervalMs]);

  // Demo Mode helper: only read physical keyboard presses when user opted into Interactive Demo input
  useEffect(() => {
    if (!open || step !== 'bottom' || !isSimulator || !demoInteractiveInput) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const match = boardKeysRef.current.find((k) => k.domCode === e.code);
      if (!match) return;
      if (isMechanicalSwitch(keysRef.current?.[match.keyIdx]?.switchTypeId)) return;
      e.preventDefault();
      const simDelta = Math.round(activeThreshold * 1.25);
      setPeakDelta((prev) => ({ ...prev, [match.keyIdx]: simDelta }));
      setCalibratedKeys((prev) => {
        const next = new Set(prev);
        next.add(match.keyIdx);
        return next;
      });
      setLastActiveKey({ idx: match.keyIdx, delta: simDelta });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, step, isSimulator, demoInteractiveInput, activeThreshold]);

  const handleStartWizard = async () => {
    if (isWireless) return;
    setErrMsg(null);
    setStep('top');
    setTopProgress(15);
    try {
      // Step 1: Capture resting top baseline via CMD 0x1C (28)
      await onTopCal(true);
      setTopProgress(45);
      await new Promise((r) => setTimeout(r, topDwellMs));
      setTopProgress(75);
      await onTopCal(false);
      await new Promise((r) => setTimeout(r, 120));
      const baseSnap = await readAdcRef.current();
      // Auto-detect whether this firmware reports non-zero raw sensor baselines on calibration poll
      const activeIds = (isMatrixFallback
        ? (slotsRef.current ?? []).map((s) => s.keyIdx)
        : boardKeysRef.current.map((k) => k.keyIdx)
      ).filter((id) => !isMechanicalSwitch(keysRef.current?.[id]?.switchTypeId));
      const restingVals = activeIds
        .map((id) => baseSnap[id] ?? 0)
        .filter((v) => v > 0)
        .sort((a, b) => a - b);
      const medianBase =
        restingVals.length > 0 ? restingVals[Math.floor(restingVals.length / 2)] : 0;
      const autoRaw = !supportsRawAdc && medianBase > RAW_BASELINE_DETECT_THRESHOLD;
      setDetectedRawBaseline(autoRaw);
      effectiveRawAdcRef.current = supportsRawAdc || autoRaw;
      setTopAdc(baseSnap);
      setPeakDelta({});
      setLiveAdc(baseSnap);
      setTopProgress(100);
      await new Promise((r) => setTimeout(r, 120));

      // Step 2: Enter bottom-out calibration via CMD 0x1E
      await onBottomCal(true);
      setStep('bottom');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
      setStep('intro');
    }
  };

  const handleFinishBottom = async () => {
    setStep('saving');
    setErrMsg(null);
    try {
      await onBottomCal(false);
      setStep('done');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
      setStep('bottom');
    }
  };

  const handleCancel = async () => {
    const prevStep = step;
    onClose();
    try {
      if (prevStep === 'top') await onTopCal(false);
      if (prevStep === 'bottom') await onBottomCal(false);
    } catch {
      // ignore abort error
    }
  };

  const handleSimClickKey = (keyIdx: number) => {
    if (!isSimulator || step !== 'bottom') return;
    if (isMechanicalSwitch(keys?.[keyIdx]?.switchTypeId)) return;
    const simDelta = Math.round(activeThreshold * 1.25);
    setPeakDelta((prev) => ({ ...prev, [keyIdx]: simDelta }));
    setCalibratedKeys((prev) => {
      const next = new Set(prev);
      next.add(keyIdx);
      return next;
    });
    setLastActiveKey({ idx: keyIdx, delta: simDelta });
  };

  const { mounted, exiting } = useAnimatedPresence(open, 140);

  if (!mounted) return null;

  const getKeyLabel = (k: (typeof boardKeys)[number]): string => {
    if (k.domCode && osLayoutMap.has(k.domCode)) {
      const ch = osLayoutMap.get(k.domCode);
      if (ch && ch.trim().length > 0) return ch.length === 1 ? ch.toUpperCase() : ch;
    }
    return k.label;
  };

  const mechanicalCount = isMatrixFallback
    ? slots!.filter((s) => isMechanicalSwitch(keys?.[s.keyIdx]?.switchTypeId)).length
    : boardKeys.filter((k) => isMechanicalSwitch(keys?.[k.keyIdx]?.switchTypeId)).length;
  const totalKeys = Math.max(
    0,
    (isMatrixFallback ? slots!.length : boardKeys.length) - mechanicalCount
  );
  const doneCount = calibratedKeys.size;
  const pct = totalKeys > 0 ? Math.round((doneCount / totalKeys) * 100) : 0;
  const maxBoardX = boardKeys.reduce((m, k) => Math.max(m, k.x + k.w), 16.1);
  const maxBoardY = boardKeys.reduce((m, k) => Math.max(m, k.y + k.h), 6.25);
  const boardW = maxBoardX * UNIT_PX;
  const boardH = maxBoardY * UNIT_PX;

  return createPortal(
    <div
      className={`${
        exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
      } fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm`}
    >
      <div
        className={`${
          exiting ? 'animate-modal-out' : 'animate-modal-in'
        } w-full max-w-[920px] rounded-2xl border border-zinc-700/80 bg-[#0b0e15] p-6 shadow-2xl shadow-black/80`}
      >
        {/* Header */}
        <div className="mb-4 flex items-center justify-between border-b border-zinc-800 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/10">
              <Compass className="h-4.5 w-4.5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-zinc-100">Guided Hall Sensor Calibration</h2>
              <p className="text-[11px] text-zinc-400">
                1. Measure resting top → 2. Press keys to bottom-out → 3. Save to keyboard
              </p>
            </div>
          </div>
          <Tooltip content="Close Calibration Wizard">
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100 active:scale-95"
            >
              <X className="h-4 w-4" />
            </button>
          </Tooltip>
        </div>

        {/* Step Indicator Pills */}
        <div className="mb-4 grid grid-cols-3 gap-2 text-[11px]">
          {[
            { id: 'top', num: '1', title: 'Resting Top Baseline' },
            { id: 'bottom', num: '2', title: 'Press Bottom-Out' },
            { id: 'done', num: '3', title: 'Saved to Flash' },
          ].map((s, idx) => {
            const active =
              (s.id === 'top' && step === 'top') ||
              (s.id === 'bottom' && (step === 'bottom' || step === 'saving')) ||
              (s.id === 'done' && step === 'done');
            const passed =
              (idx === 0 && (step === 'bottom' || step === 'saving' || step === 'done')) ||
              (idx === 1 && step === 'done');
            return (
              <div
                key={s.id}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 font-medium transition-colors duration-200 ${
                  passed
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : active
                      ? 'border-amber-400/60 bg-amber-500/10 text-amber-200'
                      : 'border-zinc-800/80 bg-zinc-950/60 text-zinc-500'
                }`}
              >
                <span className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-zinc-900 font-mono text-[10px] font-bold">
                  {passed ? <Check className="h-3 w-3 text-emerald-400" /> : s.num}
                </span>
                {s.title}
              </div>
            );
          })}
        </div>

        {errMsg && (
          <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
            <strong>Calibration Error:</strong> {errMsg}
          </div>
        )}

        {/* STEP 0: Intro */}
        {step === 'intro' && (
          <div className="animate-step-in space-y-4 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/35 bg-amber-500/10">
              <Hand className="h-6 w-6 text-amber-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-100">Take Your Hands Off the Keyboard</h3>
              <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-zinc-400">
                When you start, the wizard will automatically sample every switch&apos;s resting top reading first,
                then display the full keyboard so you can firmly bottom-out each key until it turns green. You can
                calibrate all {totalKeys} keys or just newly swapped switches.
              </p>
            </div>
            {isWireless && (
              <div className="mx-auto max-w-lg rounded-xl border border-amber-500/45 bg-amber-500/10 p-3.5 text-left text-xs text-amber-200">
                <div className="mb-1.5 flex items-center gap-2 font-semibold text-amber-300">
                  <Usb className="h-4 w-4 shrink-0" />
                  USB-Wired Connection Required
                </div>
                <p className="text-[11px] leading-relaxed text-amber-200/85">
                  Hall-effect calibration writes directly to onboard flash and requires high-rate live sensor polling.
                  Connect your keyboard via USB cable before starting calibration ({connectionType === 'bt' ? 'Bluetooth' : '2.4 GHz wireless'} is not supported).
                </p>
              </div>
            )}
            {!isWireless && requiresCalibrationWarning && (
              <div className="mx-auto max-w-lg rounded-xl border border-amber-500/45 bg-amber-500/10 p-3.5 text-left text-xs text-amber-200">
                <div className="mb-2 flex items-center gap-2 font-semibold text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Rongyuan Hall-Effect Calibration Warning (CMD 28 / 30)
                </div>
                <p className="mb-2.5 text-[11px] leading-relaxed text-amber-200/85">
                  Calibrating overwrites onboard Hall sensor endpoints in keyboard flash. Keep your hands completely off
                  all switches during Step 1 ({(topDwellMs / 1000).toFixed(1)} s top capture) and press keys cleanly to bottom-out during Step 2.
                </p>
                <label className="flex cursor-pointer items-start gap-2 text-[11px] font-medium text-amber-100">
                  <input
                    type="checkbox"
                    checked={warningConfirmed}
                    onChange={(e) => setWarningConfirmed(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 accent-amber-400"
                  />
                  <span>I understand this overwrites onboard Hall endpoints and my hands are off the keyboard.</span>
                </label>
              </div>
            )}
            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleCancel}
                className="rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100 active:scale-95"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isWireless || (requiresCalibrationWarning && !warningConfirmed)}
                onClick={handleStartWizard}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" /> Start Calibration
              </button>
            </div>
          </div>
        )}

        {/* STEP 1: Capturing Resting Top Baseline */}
        {step === 'top' && (
          <div className="space-y-4 rounded-2xl border border-amber-500/30 bg-zinc-950/80 p-8 text-center">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-amber-400" />
            <div>
              <h3 className="text-base font-bold text-amber-200">Sampling Initial Top Resting Positions…</h3>
              <p className="mt-1 text-xs text-zinc-400">
                Keep all keys untouched while resting Hall sensor baselines are recorded.
              </p>
            </div>
            <div className="mx-auto h-2 w-72 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-amber-400 transition-all duration-300"
                style={{ width: `${topProgress}%` }}
              />
            </div>
          </div>
        )}

        {/* STEP 2 & SAVING: Visual Keyboard Bottom-Out Press */}
        {(step === 'bottom' || step === 'saving') && (
          <div className="space-y-3">
            {/* Progress Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5 text-xs">
              <div>
                <span className="font-semibold text-zinc-100">
                  Press each key firmly to bottom-out
                </span>
                <span className="ml-2 text-[11px] text-zinc-400">
                  {isSimulator
                    ? demoInteractiveInput
                      ? '(Demo Interactive: press keys on your keyboard or click keycaps below)'
                      : '(Demo Sandbox: click keycaps below to simulate bottom-out, or enable Demo: My Keyboard)'
                    : '(Green = full bottom-out recorded)'}
                </span>
              </div>
              <div className="flex items-center gap-2.5 font-mono text-xs">
                {lastActiveKey && (
                  <span className="text-[11px] text-sky-300">
                    {effectiveRawAdc
                      ? `Δ${lastActiveKey.delta} cts`
                      : `${(lastActiveKey.delta / unitsPerMm).toFixed(2)} mm`}
                  </span>
                )}
                <span className="font-bold text-emerald-400">
                  {doneCount} / {totalKeys} ({pct}%)
                </span>
              </div>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-150"
                style={{ width: `${pct}%` }}
              />
            </div>

            {/* Full Visual Calibration View (Physical Board Layout or Matrix Fallback Grid) */}
            {isMatrixFallback ? (
              <div className="max-h-72 overflow-y-auto rounded-xl border border-zinc-800/90 bg-[#07090e] p-3">
                <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-9 md:grid-cols-12">
                  {slots!.map((s) => {
                    const isMech = isMechanicalSwitch(keys?.[s.keyIdx]?.switchTypeId);
                    const isCalibrated = !isMech && calibratedKeys.has(s.keyIdx);
                    const liveDrop = isMech
                      ? 0
                      : computeLiveDelta(liveAdc[s.keyIdx], topAdc[s.keyIdx], effectiveRawAdc);
                    const isPressing = !isMech && !isCalibrated && liveDrop >= pressingThreshold;
                    return (
                      <button
                        key={s.keyIdx}
                        type="button"
                        disabled={isMech}
                        onClick={() => handleSimClickKey(s.keyIdx)}
                        className={`flex h-10 flex-col justify-between rounded-md border px-1.5 py-1 text-left transition ${
                          isMech
                            ? 'cursor-default border-amber-500/25 bg-amber-500/[0.06] text-amber-300/70 opacity-65'
                            : isCalibrated
                              ? 'border-emerald-400/80 bg-emerald-500/20 text-emerald-100'
                              : isPressing
                                ? 'border-sky-400 bg-sky-500/25 text-sky-100'
                                : 'border-zinc-800 bg-zinc-900/90 text-zinc-400 hover:border-zinc-600'
                        }`}
                      >
                        <span className="truncate text-[9.5px] font-bold leading-tight">{s.label}</span>
                        <span className="font-mono text-[8px] opacity-70">{isMech ? 'MX' : `k${s.keyIdx}`}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
            <div className="overflow-x-auto rounded-xl border border-zinc-800/90 bg-[#07090e] p-3">
              <div className="relative mx-auto" style={{ width: boardW, height: boardH }}>
                {boardKeys.map((k) => {
                  const isMech = isMechanicalSwitch(keys?.[k.keyIdx]?.switchTypeId);
                  const base = topAdc[k.keyIdx] ?? 0;
                  const liveDrop = isMech
                    ? 0
                    : computeLiveDelta(liveAdc[k.keyIdx], base, effectiveRawAdc);
                  const peakDrop = isMech ? 0 : Math.max(peakDelta[k.keyIdx] ?? 0, liveDrop);
                  const isCalibrated = !isMech && calibratedKeys.has(k.keyIdx);
                  const isPressing = !isMech && !isCalibrated && liveDrop >= pressingThreshold;
                  const fillPct = isMech ? 0 : Math.min(100, Math.round((peakDrop / activeThreshold) * 100));

                  const w = k.w * UNIT_PX - GAP_PX;
                  const h = k.h * UNIT_PX - GAP_PX;
                  const isoCutX = Math.round(0.25 * UNIT_PX);
                  const isoCutY = UNIT_PX - GAP_PX;

                  return (
                    <button
                      key={k.keyIdx}
                      type="button"
                      onClick={() => handleSimClickKey(k.keyIdx)}
                      style={{
                        left: k.x * UNIT_PX,
                        top: k.y * UNIT_PX,
                        width: w,
                        height: h,
                        clipPath: k.isIsoEnter
                          ? `polygon(0px 0px, ${w}px 0px, ${w}px ${h}px, ${isoCutX}px ${h}px, ${isoCutX}px ${isoCutY}px, 0px ${isoCutY}px)`
                          : undefined,
                      }}
                      className={`absolute flex flex-col justify-between overflow-hidden px-1 py-0.5 text-left transition-all duration-75 ${
                        k.isIsoEnter
                          ? `border-0 bg-transparent ${
                              isCalibrated
                                ? 'text-emerald-100'
                                : isPressing
                                  ? 'text-sky-100'
                                  : 'text-zinc-400'
                            }`
                          : `rounded-md border ${
                              isCalibrated
                                ? 'border-emerald-400/80 bg-emerald-500/20 text-emerald-100 shadow-[0_0_10px_-3px_rgba(52,211,153,0.7)]'
                                : isPressing
                                  ? 'border-sky-400 bg-sky-500/25 text-sky-100'
                                  : 'border-zinc-800 bg-zinc-900/90 text-zinc-400'
                            }`
                      } ${isSimulator ? 'cursor-pointer hover:border-sky-400/70' : 'cursor-default'}`}
                    >
                      {k.isIsoEnter && (
                        <svg
                          viewBox={`0 0 ${w} ${h}`}
                          width={w}
                          height={h}
                          className="pointer-events-none absolute inset-0"
                        >
                          <path
                            d={buildIsoEnterPath(w, h, isoCutX, isoCutY)}
                            fill={
                              isCalibrated
                                ? 'rgba(16, 185, 129, 0.2)'
                                : isPressing
                                  ? 'rgba(14, 165, 233, 0.25)'
                                  : 'rgba(24, 24, 27, 0.9)'
                            }
                            stroke={
                              isCalibrated
                                ? 'rgba(52, 211, 153, 0.8)'
                                : isPressing
                                  ? '#38bdf8'
                                  : '#27272a'
                            }
                            strokeWidth="1"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                      {!isCalibrated && fillPct > 0 && (
                        <div
                          className="pointer-events-none absolute inset-x-0 bottom-0 bg-sky-400/25"
                          style={{ height: `${fillPct}%` }}
                        />
                      )}
                      <div className="relative z-10 flex w-full items-center justify-between">
                        <span className="truncate text-[9.5px] font-semibold leading-[1.35]">
                          {getKeyLabel(k)}
                        </span>
                        {isMech ? (
                          <span className="rounded bg-amber-500/20 px-1 font-mono text-[7.5px] font-bold text-amber-300">
                            MX
                          </span>
                        ) : (
                          isCalibrated && <Check className="h-2.5 w-2.5 shrink-0 text-emerald-300" />
                        )}
                      </div>
                      <span
                        style={{ paddingLeft: k.isIsoEnter ? '22%' : undefined }}
                        className="relative z-10 font-mono text-[7.5px] leading-none opacity-80"
                      >
                        {isMech
                          ? 'Fixed'
                          : peakDrop > 0
                            ? effectiveRawAdc
                              ? `Δ${peakDrop}`
                              : `${(peakDrop / unitsPerMm).toFixed(1)}mm`
                            : effectiveRawAdc && base
                              ? `${base}`
                              : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            )}

            {/* Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-zinc-500">
                Unpressed keys keep their previous bottom calibration automatically.
              </span>
              <div className="flex items-center gap-2">
                {isSimulator && doneCount < totalKeys && (
                  <button
                    type="button"
                    onClick={() => {
                      const allIds = (isMatrixFallback
                        ? slots!.map((s) => s.keyIdx)
                        : boardKeys.map((k) => k.keyIdx)
                      ).filter((id) => !isMechanicalSwitch(keys?.[id]?.switchTypeId));
                      const all = new Set(allIds);
                      const simDelta = Math.round(activeThreshold * 1.25);
                      const nextPeaks: Record<number, number> = {};
                      for (const id of allIds) {
                        nextPeaks[id] = simDelta;
                      }
                      setPeakDelta(nextPeaks);
                      setCalibratedKeys(all);
                    }}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:border-sky-400"
                  >
                    Simulate All {totalKeys}
                  </button>
                )}
                <button
                  type="button"
                  disabled={step === 'saving'}
                  onClick={handleCancel}
                  className="rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300 hover:border-zinc-500"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={step === 'saving'}
                  onClick={handleFinishBottom}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {step === 'saving' ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving to Flash…
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      {doneCount === totalKeys
                        ? 'Save Full Calibration'
                        : doneCount > 0
                          ? `Save ${doneCount} Key${doneCount > 1 ? 's' : ''}`
                          : 'Finish & Save'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: Done */}
        {step === 'done' && (
          <div className="space-y-4 rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.06] p-7 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
            <div>
              <h3 className="text-base font-bold text-zinc-100">Calibration Saved to Keyboard Flash</h3>
              <p className="mt-1 text-xs text-zinc-400">
                Top resting baseline updated for all {totalKeys} magnetic switches; bottom-out endpoints saved for{' '}
                <strong className="text-emerald-300">
                  {doneCount} / {totalKeys}
                </strong>{' '}
                pressed switches.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-emerald-500 px-6 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};
