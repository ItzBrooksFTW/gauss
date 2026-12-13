import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  Timer,
} from 'lucide-react';
import { UK_ISO_KEYS, isMechanicalSwitch, type BoardLayoutDef } from '../data/ukIsoLayout';
import type { RongyuanMatrixSlot } from '../protocol/rongyuan/types';
import type { DeviceCapabilities, KeyHallConfig } from '../protocol/types';

interface PerformanceDebugToolsProps {
  isSimulator?: boolean;
  demoInteractiveInput?: boolean;
  osLayoutMap: Map<string, string>;
  boardLayout?: BoardLayoutDef;
  slots?: RongyuanMatrixSlot[];
  keys?: Record<number, KeyHallConfig>;
  unitsPerMm?: number;
  capabilities?: DeviceCapabilities;
  streamEnabled: boolean;
  lastTravelEvent: { keyIdx: number; seq: number; ts: number } | null;
  rgbMode: number;
  busy: boolean;
  supportsRawAdc?: boolean;
  onReadAdcSnapshot: () => Promise<Record<number, number>>;
  onScanStateChange: (active: boolean) => void;
  onInspectKey: (keyIdx: number) => void;
}

interface KeyTimingEvent {
  id: number;
  code: string;
  label: string;
  holdMs: number | null;
  retriggerMs: number | null;
  strafeNote?: { kind: 'snap' | 'overlap' | 'gap'; ms: number; pair: string };
  chatter: boolean;
  microDrop: boolean;
}

interface NoiseScanResult {
  samples: number;
  rgbWasOff: boolean;
  avgJitter: number;
  maxJitter: number;
  topNoisy: { keyIdx: number; label: string; mean: number; delta: number }[];
}

const STRAFE_PAIRS: Record<string, string> = {
  KeyA: 'KeyD',
  KeyD: 'KeyA',
  KeyW: 'KeyS',
  KeyS: 'KeyW',
  ArrowLeft: 'ArrowRight',
  ArrowRight: 'ArrowLeft',
};

const CHATTER_THRESHOLD_MS = 30;
const MICRO_DROP_HOLD_MS = 12;

export const PerformanceDebugTools: React.FC<PerformanceDebugToolsProps> = ({
  isSimulator = false,
  demoInteractiveInput = false,
  osLayoutMap,
  boardLayout,
  slots,
  keys,
  capabilities,
  streamEnabled,
  lastTravelEvent,
  rgbMode,
  busy,
  supportsRawAdc: supportsRawAdcProp = true,
  onReadAdcSnapshot,
  onScanStateChange,
  onInspectKey,
}) => {
  const supportsRawAdc = capabilities?.supportsRawAdc ?? supportsRawAdcProp;
  const scanKeys = useMemo(() => {
    const base = boardLayout
      ? boardLayout.keys.map((k) => ({ keyIdx: k.keyIdx, label: k.label, domCode: k.domCode }))
      : slots && slots.length > 0
        ? slots.map((s) => ({ keyIdx: s.keyIdx, label: s.label, domCode: undefined as string | undefined }))
        : UK_ISO_KEYS.map((k) => ({ keyIdx: k.keyIdx, label: k.label, domCode: k.domCode }));
    return base.filter((k) => !isMechanicalSwitch(keys?.[k.keyIdx]?.switchTypeId));
  }, [boardLayout, slots, keys]);
  const magneticKeyCount = scanKeys.length;
  const [capturing, setCapturing] = useState(true);
  const [events, setEvents] = useState<KeyTimingEvent[]>([]);
  const [totalStrokes, setTotalStrokes] = useState(0);
  const [chatterCount, setChatterCount] = useState(0);
  const [microDropCount, setMicroDropCount] = useState(0);
  const [fastestRetrigger, setFastestRetrigger] = useState<number | null>(null);
  const [shortestHold, setShortestHold] = useState<number | null>(null);
  const [lastStrafe, setLastStrafe] = useState<KeyTimingEvent['strafeNote'] | null>(null);
  const [intervals, setIntervals] = useState<number[]>([]);

  // Telemetry report cadence tracking
  const [hidRateHz, setHidRateHz] = useState<number | null>(null);
  const hidTsWindowRef = useRef<number[]>([]);

  // Noise floor scanner
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanResult, setScanResult] = useState<NoiseScanResult | null>(null);
  const [prevScanAvg, setPrevScanAvg] = useState<number | null>(null);

  const downTimesRef = useRef<Map<string, number>>(new Map());
  const upTimesRef = useRef<Map<string, number>>(new Map());
  const lastEventTsRef = useRef<number | null>(null);
  const seqRef = useRef(1);

  const codeToLabel = useMemo(() => {
    const map = new Map<string, string>();
    const source = boardLayout?.keys ?? UK_ISO_KEYS;
    for (const k of source) {
      if (!k.domCode) continue;
      const osCh = osLayoutMap.get(k.domCode);
      const lbl =
        osCh && osCh.trim().length > 0 ? (osCh.length === 1 ? osCh.toUpperCase() : osCh) : k.label;
      map.set(k.domCode, lbl);
    }
    return map;
  }, [osLayoutMap, boardLayout]);

  // Measure live WebHID travel telemetry report cadence when travel stream is active
  useEffect(() => {
    if (!streamEnabled || !lastTravelEvent) return;
    const now = lastTravelEvent.ts;
    const win = hidTsWindowRef.current;
    win.push(now);
    const cutoff = now - 1000;
    while (win.length > 0 && win[0] < cutoff) win.shift();
    if (win.length >= 4) {
      const span = win[win.length - 1] - win[0];
      if (span > 20) {
        setHidRateHz(Math.round(((win.length - 1) / span) * 1000));
      }
    }
  }, [streamEnabled, lastTravelEvent]);

  useEffect(() => {
    if (!streamEnabled) {
      hidTsWindowRef.current = [];
      setHidRateHz(null);
    }
  }, [streamEnabled]);

  // In Demo Mode (Simulated), synthesize realistic sample strokes instead of reading the user's real keyboard
  const demoSimulatedOnly = isSimulator && !demoInteractiveInput;
  useEffect(() => {
    if (!demoSimulatedOnly || !capturing) return;
    const sampleSequence: Array<{
      code: string;
      label: string;
      holdMs: number;
      retriggerMs: number;
      strafeNote?: KeyTimingEvent['strafeNote'];
    }> = [
      { code: 'KeyA', label: 'A', holdMs: 118, retriggerMs: 84 },
      { code: 'KeyD', label: 'D', holdMs: 112, retriggerMs: 76, strafeNote: { kind: 'snap', ms: 2, pair: 'A→D' } },
      { code: 'KeyW', label: 'W', holdMs: 164, retriggerMs: 92 },
      { code: 'KeyA', label: 'A', holdMs: 96, retriggerMs: 68, strafeNote: { kind: 'gap', ms: 14, pair: 'D→A' } },
      { code: 'KeyD', label: 'D', holdMs: 105, retriggerMs: 62, strafeNote: { kind: 'snap', ms: 1, pair: 'A→D' } },
      { code: 'KeyS', label: 'S', holdMs: 130, retriggerMs: 88, strafeNote: { kind: 'overlap', ms: 9, pair: 'W↔S' } },
    ];
    let step = 0;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const s = sampleSequence[step % sampleSequence.length];
      step += 1;
      const jitter = ((step * 7) % 5) - 2;
      const holdMs = Math.max(40, s.holdMs + jitter);
      const retriggerMs = Math.max(38, s.retriggerMs + jitter);
      setIntervals((prev) => [...prev.slice(-29), holdMs + retriggerMs]);
      setTotalStrokes((n) => n + 1);
      setFastestRetrigger((prev) => (prev === null ? retriggerMs : Math.min(prev, retriggerMs)));
      setShortestHold((prev) => (prev === null ? holdMs : Math.min(prev, holdMs)));
      if (s.strafeNote) setLastStrafe(s.strafeNote);
      const id = seqRef.current++;
      setEvents((prev) => [
        {
          id,
          code: s.code,
          label: s.label,
          holdMs,
          retriggerMs,
          strafeNote: s.strafeNote,
          chatter: false,
          microDrop: false,
        },
        ...prev.slice(0, 11),
      ]);
    }, 850);
    return () => window.clearInterval(timer);
  }, [demoSimulatedOnly, capturing]);

  // Capture high-resolution keyboard down/up timings (real hardware, or Demo Mode only when user opted in)
  useEffect(() => {
    if (!capturing || demoSimulatedOnly) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const now = e.timeStamp || performance.now();
      const code = e.code;
      const label = codeToLabel.get(code) ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);

      if (lastEventTsRef.current !== null) {
        const dt = now - lastEventTsRef.current;
        if (dt > 0 && dt < 2000) {
          setIntervals((prev) => [...prev.slice(-29), dt]);
        }
      }
      lastEventTsRef.current = now;

      const lastUp = upTimesRef.current.get(code);
      const retriggerMs = lastUp !== undefined ? now - lastUp : null;
      const isChatter = retriggerMs !== null && retriggerMs < CHATTER_THRESHOLD_MS;

      // Counter-strafe / SOCD analysis against opposite movement key
      let strafeNote: KeyTimingEvent['strafeNote'];
      const opp = STRAFE_PAIRS[code];
      if (opp) {
        const oppLabel = codeToLabel.get(opp) ?? opp.replace('Key', '');
        const oppDown = downTimesRef.current.get(opp);
        const oppUp = upTimesRef.current.get(opp);
        if (oppDown !== undefined) {
          // Opposite key is still held down -> overlap!
          const overlapMs = Math.max(0, now - oppDown);
          strafeNote = { kind: 'overlap', ms: overlapMs, pair: `${oppLabel}↔${label}` };
        } else if (oppUp !== undefined && now - oppUp < 250) {
          const gapMs = Math.max(0, now - oppUp);
          strafeNote = {
            kind: gapMs <= 4 ? 'snap' : 'gap',
            ms: gapMs,
            pair: `${oppLabel}→${label}`,
          };
        }
      }

      downTimesRef.current.set(code, now);
      setTotalStrokes((n) => n + 1);
      if (isChatter) setChatterCount((n) => n + 1);
      if (retriggerMs !== null && retriggerMs > 0 && retriggerMs < 2000) {
        setFastestRetrigger((prev) => (prev === null ? retriggerMs : Math.min(prev, retriggerMs)));
      }
      if (strafeNote) setLastStrafe(strafeNote);

      const id = seqRef.current++;
      setEvents((prev) => [
        {
          id,
          code,
          label,
          holdMs: null,
          retriggerMs: retriggerMs !== null && retriggerMs < 2000 ? retriggerMs : null,
          strafeNote,
          chatter: isChatter,
          microDrop: false,
        },
        ...prev.slice(0, 11),
      ]);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const now = e.timeStamp || performance.now();
      const code = e.code;
      const downAt = downTimesRef.current.get(code);
      downTimesRef.current.delete(code);
      upTimesRef.current.set(code, now);

      if (downAt !== undefined) {
        const holdMs = Math.max(0, now - downAt);
        const isMicroDrop = holdMs > 0 && holdMs < MICRO_DROP_HOLD_MS;
        if (isMicroDrop) setMicroDropCount((n) => n + 1);
        if (holdMs > 0 && holdMs < 5000) {
          setShortestHold((prev) => (prev === null ? holdMs : Math.min(prev, holdMs)));
        }
        setEvents((prev) => {
          const idx = prev.findIndex((ev) => ev.code === code && ev.holdMs === null);
          if (idx === -1) return prev;
          const next = [...prev];
          next[idx] = { ...next[idx], holdMs, microDrop: isMicroDrop };
          return next;
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [capturing, demoSimulatedOnly, codeToLabel]);

  const handleResetTiming = () => {
    setEvents([]);
    setTotalStrokes(0);
    setChatterCount(0);
    setMicroDropCount(0);
    setFastestRetrigger(null);
    setShortestHold(null);
    setLastStrafe(null);
    setIntervals([]);
    downTimesRef.current.clear();
    upTimesRef.current.clear();
    lastEventTsRef.current = null;
  };

  const handleRunNoiseScan = async () => {
    if (scanning || busy) return;
    setScanning(true);
    setScanProgress(0);
    onScanStateChange(true);
    try {
      const SAMPLE_COUNT = 24;
      const stats = new Map<number, { min: number; max: number; sum: number; count: number }>();

      for (let s = 0; s < SAMPLE_COUNT; s++) {
        const snap = await onReadAdcSnapshot();
        for (const k of scanKeys) {
          const val = snap[k.keyIdx];
          if (!val) continue;
          const st = stats.get(k.keyIdx);
          if (!st) {
            stats.set(k.keyIdx, { min: val, max: val, sum: val, count: 1 });
          } else {
            if (val < st.min) st.min = val;
            if (val > st.max) st.max = val;
            st.sum += val;
            st.count += 1;
          }
        }
        setScanProgress(Math.round(((s + 1) / SAMPLE_COUNT) * 100));
        await new Promise((r) => window.setTimeout(r, 8));
      }

      const rows: { keyIdx: number; label: string; mean: number; delta: number }[] = [];
      let sumJitter = 0;
      let maxJitter = 0;
      for (const k of scanKeys) {
        const st = stats.get(k.keyIdx);
        if (!st || st.count === 0) continue;
        const delta = st.max - st.min;
        const mean = Math.round(st.sum / st.count);
        const label = (k.domCode && codeToLabel.get(k.domCode)) || k.label;
        rows.push({ keyIdx: k.keyIdx, label, mean, delta });
        sumJitter += delta;
        if (delta > maxJitter) maxJitter = delta;
      }

      rows.sort((a, b) => b.delta - a.delta);
      const avgJitter = rows.length > 0 ? sumJitter / rows.length : 0;
      if (scanResult) setPrevScanAvg(scanResult.avgJitter);

      setScanResult({
        samples: SAMPLE_COUNT,
        rgbWasOff: rgbMode === 0,
        avgJitter,
        maxJitter,
        topNoisy: rows.slice(0, 6),
      });
    } finally {
      onScanStateChange(false);
      setScanning(false);
    }
  };

  const medianInterval = useMemo(() => {
    if (intervals.length === 0) return null;
    const sorted = [...intervals].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }, [intervals]);

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {/* Card 1: Input Timing, Counter-Strafe & Chatter Analyzer (2 cols) */}
      <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5 lg:col-span-2">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Timer className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-zinc-100">
              Input Timing, Counter-Strafe &amp; Chatter Monitor
            </h3>
            {isSimulator && (
              <span
                className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  demoInteractiveInput
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                }`}
              >
                {demoInteractiveInput ? 'Demo · My Keyboard' : 'Demo · Simulated'}
              </span>
            )}
            {hidRateHz !== null && (
              <span className="rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                Stream: {hidRateHz} Hz
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCapturing((c) => !c)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                capturing
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-zinc-500'
              }`}
            >
              {capturing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              {capturing ? 'Recording' : 'Paused'}
            </button>
            <button
              type="button"
              onClick={handleResetTiming}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-amber-400"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          </div>
        </div>

        {/* KPI Row */}
        <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Fastest Re-Trigger</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-sky-300">
              {fastestRetrigger !== null ? `${fastestRetrigger.toFixed(1)} ms` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Shortest Hold</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-zinc-200">
              {shortestHold !== null ? `${shortestHold.toFixed(1)} ms` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Counter-Strafe</div>
            <div
              className={`mt-0.5 font-mono text-sm font-bold ${
                !lastStrafe
                  ? 'text-zinc-400'
                  : lastStrafe.kind === 'snap'
                    ? 'text-emerald-300'
                    : lastStrafe.kind === 'overlap'
                      ? 'text-amber-300'
                      : 'text-sky-300'
              }`}
            >
              {!lastStrafe
                ? '—'
                : lastStrafe.kind === 'snap'
                  ? `Snap ${lastStrafe.ms.toFixed(0)}ms`
                  : lastStrafe.kind === 'overlap'
                    ? `Overlap ${lastStrafe.ms.toFixed(0)}ms`
                    : `Gap ${lastStrafe.ms.toFixed(0)}ms`}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              Chatter / Drops
            </div>
            <div
              className={`mt-0.5 flex items-center gap-1.5 font-mono text-sm font-bold ${
                chatterCount === 0 && microDropCount === 0 ? 'text-emerald-300' : 'text-red-400'
              }`}
            >
              {chatterCount === 0 && microDropCount === 0 ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              {chatterCount + microDropCount}
              <span className="text-[10px] font-normal text-zinc-500">/ {totalStrokes}</span>
            </div>
          </div>
        </div>

        {/* Live Anomaly Warning Banner if Chatter or Micro-Drops Detected */}
        {(chatterCount > 0 || microDropCount > 0) && (
          <div className="animate-menu-in mb-3 flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>
              <strong>Potential switch anomaly detected:</strong>{' '}
              {chatterCount > 0 && `${chatterCount} rapid re-trigger${chatterCount === 1 ? '' : 's'} (<${CHATTER_THRESHOLD_MS}ms)`}
              {chatterCount > 0 && microDropCount > 0 && ' and '}
              {microDropCount > 0 && `${microDropCount} micro-drop hold${microDropCount === 1 ? '' : 's'} (<${MICRO_DROP_HOLD_MS}ms)`}
              . If unintentional, try raising Rapid Trigger sensitivity by +0.05 mm, adding 0.05 mm deadzone, or re-calibrating.
            </span>
          </div>
        )}

        {/* Inter-Event Cadence Strip */}
        <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-[#07090d] px-3 py-2">
          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            <Gauge className="h-3.5 w-3.5 text-sky-400" />
            <span>Keystroke Cadence</span>
            {medianInterval !== null && (
              <span className="font-mono text-[10px] text-zinc-300">
                Median: {medianInterval.toFixed(1)} ms
              </span>
            )}
          </div>
          <div className="flex h-6 items-end gap-1">
            {intervals.length === 0 ? (
              <span className="text-[10px] text-zinc-600">Type or strafe A / D to measure live timing…</span>
            ) : (
              intervals.slice(-24).map((dt, idx) => {
                const h = Math.max(15, Math.min(100, Math.round((1 - Math.min(dt, 250) / 250) * 100)));
                const color =
                  dt < CHATTER_THRESHOLD_MS
                    ? 'bg-amber-400'
                    : dt < 90
                      ? 'bg-emerald-400'
                      : 'bg-sky-400/75';
                return (
                  <div
                    key={idx}
                    title={`${dt.toFixed(1)} ms`}
                    className={`w-1.5 rounded-t-sm ${color}`}
                    style={{ height: `${h}%` }}
                  />
                );
              })
            )}
          </div>
        </div>

        {/* Live Keystroke Event Table */}
        <div className="max-h-44 overflow-y-auto rounded-xl border border-zinc-800/80 bg-zinc-950/60">
          {events.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-500">
              Press keys on your keyboard to inspect hold durations, Rapid Trigger re-trigger speed, A/D
              counter-strafe overlap, and switch chatter.
            </div>
          ) : (
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 border-b border-zinc-800 bg-[#0b0e15] text-[10px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-3 py-1.5">Key</th>
                  <th className="px-3 py-1.5">Hold</th>
                  <th className="px-3 py-1.5">Re-Trigger</th>
                  <th className="px-3 py-1.5">Counter-Strafe</th>
                  <th className="px-3 py-1.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 font-mono">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-zinc-900/50">
                    <td className="px-3 py-1.5 font-sans font-semibold text-zinc-100">{ev.label}</td>
                    <td className="px-3 py-1.5 text-zinc-300">
                      {ev.holdMs !== null ? `${ev.holdMs.toFixed(1)} ms` : 'held…'}
                    </td>
                    <td className="px-3 py-1.5 text-sky-300">
                      {ev.retriggerMs !== null ? `${ev.retriggerMs.toFixed(1)} ms` : '—'}
                    </td>
                    <td className="px-3 py-1.5">
                      {ev.strafeNote ? (
                        <span
                          className={
                            ev.strafeNote.kind === 'snap'
                              ? 'text-emerald-300'
                              : ev.strafeNote.kind === 'overlap'
                                ? 'text-amber-300'
                                : 'text-sky-300'
                          }
                        >
                          {ev.strafeNote.pair} · {ev.strafeNote.kind === 'overlap' ? '+' : ''}
                          {ev.strafeNote.ms.toFixed(0)}ms
                        </span>
                      ) : (
                        <span className="text-zinc-600">—</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      {ev.chatter ? (
                        <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-300">
                          Chatter?
                        </span>
                      ) : ev.microDrop ? (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          Micro-Drop?
                        </span>
                      ) : (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          Clean
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Card 2: Full-Board Hall Sensor Noise Floor Scanner (1 col) */}
      <div className="flex flex-col justify-between rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ScanLine className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-zinc-100">Sensor Noise Scanner</h3>
            </div>
            <span
              className={`rounded-md border px-2 py-0.5 text-[10px] font-medium ${
                rgbMode === 0
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                  : 'border-zinc-700 bg-zinc-900 text-zinc-400'
              }`}
            >
              RGB {rgbMode === 0 ? 'OFF' : 'ON'}
            </span>
          </div>
          <p className="mb-3 text-xs leading-relaxed text-zinc-400">
            {supportsRawAdc
              ? `Hands off — samples all ${magneticKeyCount} Hall sensors 24× to measure magnetic jitter and spot noisy switches or RGB EMI.`
              : 'This keyboard firmware exposes calibrated travel (mm) rather than raw Hall ADC counts, so raw ADC count noise scanning is not available.'}
          </p>

          {scanning && (
            <div className="mb-3 space-y-1.5 rounded-xl border border-emerald-500/30 bg-zinc-950/70 p-3">
              <div className="flex justify-between text-[11px] text-emerald-300">
                <span>Scanning {magneticKeyCount} sensors…</span>
                <span className="font-mono font-bold">{scanProgress}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-emerald-400 transition-all duration-100"
                  style={{ width: `${scanProgress}%` }}
                />
              </div>
            </div>
          )}

          {scanResult && !scanning && (
            <div className="mb-3 space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">Board Avg Δ</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
                    ±{(scanResult.avgJitter / 2).toFixed(1)} cts
                  </div>
                  {prevScanAvg !== null && (
                    <div
                      className={`font-mono text-[9.5px] ${
                        scanResult.avgJitter <= prevScanAvg ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {scanResult.avgJitter <= prevScanAvg ? '↓ ' : '↑ '}
                      {Math.abs((scanResult.avgJitter - prevScanAvg) / 2).toFixed(1)} vs prev
                    </div>
                  )}
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">Worst Key Δ</div>
                  <div
                    className={`mt-0.5 font-mono text-sm font-bold ${
                      scanResult.maxJitter <= 8
                        ? 'text-emerald-300'
                        : scanResult.maxJitter <= 18
                          ? 'text-amber-300'
                          : 'text-red-400'
                    }`}
                  >
                    ±{(scanResult.maxJitter / 2).toFixed(1)} cts
                  </div>
                  <div className="font-mono text-[9.5px] text-zinc-500">
                    RGB {scanResult.rgbWasOff ? 'OFF' : 'ON'}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500">
                  <span>Highest Jitter Keys</span>
                  <span>Click to inspect</span>
                </div>
                <div className="space-y-1">
                  {scanResult.topNoisy.map((row) => {
                    const barPct = Math.min(100, Math.round((row.delta / Math.max(12, scanResult.maxJitter)) * 100));
                    const tone =
                      row.delta <= 8 ? 'bg-emerald-400' : row.delta <= 18 ? 'bg-amber-400' : 'bg-red-400';
                    return (
                      <button
                        key={row.keyIdx}
                        type="button"
                        onClick={() => onInspectKey(row.keyIdx)}
                        className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[11px] transition hover:bg-zinc-900"
                      >
                        <span className="w-10 truncate font-semibold text-zinc-200">{row.label}</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
                          <div className={`h-full rounded-full ${tone}`} style={{ width: `${barPct}%` }} />
                        </div>
                        <span className="w-14 text-right font-mono text-[10px] text-zinc-400">
                          ±{(row.delta / 2).toFixed(1)} cts
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={busy || scanning || !supportsRawAdc}
          onClick={handleRunNoiseScan}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-40"
        >
          <ScanLine className="h-3.5 w-3.5" />
          {!supportsRawAdc
            ? 'Raw ADC Unavailable on Firmware'
            : scanning
              ? 'Scanning Sensors…'
              : scanResult
                ? 'Re-Run Noise Scan'
                : `Run ${magneticKeyCount}-Key Noise Scan`}
        </button>
      </div>
    </div>
  );
};
