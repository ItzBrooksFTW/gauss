import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Compass, Radio, Sparkles } from 'lucide-react';
import { KEY_BY_IDX, UK_ISO_KEYS, formatUnitsMm, getSwitchMaxTravelMm, isMechanicalSwitch, mmToUnits, unitsToMm, type BoardLayoutDef } from '../data/ukIsoLayout';
import type { DeviceSettings, KeyHallConfig, KeyboardSnapshot } from '../protocol/types';
import { CalibrationWizardModal } from './CalibrationWizardModal';
import { KeyboardHealthAuditor } from './KeyboardHealthAuditor';
import { PerformanceDebugTools } from './PerformanceDebugTools';
import { Tooltip } from './Tooltip';

interface DiagnosticsPanelProps {
  snapshot: KeyboardSnapshot;
  isSimulator: boolean;
  demoInteractiveInput?: boolean;
  selectedKeyIdx?: number;
  lastTravelEvent: { keyIdx: number; seq: number; ts: number } | null;
  liveTravel: Record<number, number>;
  liveTravelRef?: React.MutableRefObject<Record<number, number>>;
  subscribeTravelSample?: (
    cb: (ev: { keyIdx: number; travelUnits: number; ts: number }) => void
  ) => () => void;
  liveAdc: Record<number, number>;
  osLayoutMap: Map<string, string>;
  boardLayout?: BoardLayoutDef;
  streamEnabled: boolean;
  adcPolling: boolean;
  busy: boolean;
  onToggleStream: () => void;
  onToggleAdcPolling: () => void;
  onTopCal: (active: boolean) => Promise<void>;
  onBottomCal: (active: boolean) => Promise<void>;
  onReadAdcSnapshot: () => Promise<Record<number, number>>;
  onReadTravelSnapshot: () => Promise<Record<number, number>>;
  onCalibratingChange: (active: boolean) => void;
  onUpdateSettings: (next: DeviceSettings) => Promise<void>;
  onUpdatePollingRate: (code: number) => Promise<void>;
}

const SCOPE_WINDOW_MS = 2600;

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  snapshot,
  isSimulator,
  demoInteractiveInput = false,
  selectedKeyIdx,
  lastTravelEvent,
  liveTravel,
  liveTravelRef,
  subscribeTravelSample,
  liveAdc,
  osLayoutMap,
  boardLayout,
  streamEnabled,
  adcPolling,
  busy,
  onToggleStream,
  onToggleAdcPolling,
  onTopCal,
  onBottomCal,
  onReadAdcSnapshot,
  onReadTravelSnapshot,
  onCalibratingChange,
  onUpdateSettings,
  onUpdatePollingRate,
}) => {
  const [wizardOpen, setWizardOpen] = useState(false);

  useEffect(() => {
    onCalibratingChange(wizardOpen);
    return () => onCalibratingChange(false);
  }, [wizardOpen, onCalibratingChange]);
  const defaultKeyIdx = useMemo(
    () =>
      selectedKeyIdx ??
      boardLayout?.keys.find((k) => k.domCode === 'KeyW')?.keyIdx ??
      boardLayout?.keys[0]?.keyIdx ??
      14,
    [selectedKeyIdx, boardLayout]
  );

  const [autoFollow, setAutoFollow] = useState(true);
  const [inspectIdx, setInspectIdx] = useState<number>(defaultKeyIdx);
  const [adcStats, setAdcStats] = useState<{ min: number; max: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const samplesRef = useRef<{ t: number; u: number }[]>([]);
  const preRollRef = useRef<Map<number, { t: number; u: number }[]>>(new Map());
  const drawFrameRef = useRef<((now: number, sampleLive: boolean) => void) | null>(null);

  // Follow clicks on the keyboard showcase (or valid fallback when switching boards)
  useEffect(() => {
    if (selectedKeyIdx !== undefined) {
      setInspectIdx(selectedKeyIdx);
    } else if (boardLayout && !boardLayout.keyByIdx.has(inspectIdx)) {
      setInspectIdx(defaultKeyIdx);
    }
  }, [selectedKeyIdx, boardLayout, defaultKeyIdx, inspectIdx]);

  // Auto-follow whichever physical key is currently being pressed during travel streaming
  useEffect(() => {
    if (autoFollow && lastTravelEvent !== null) {
      setInspectIdx(lastTravelEvent.keyIdx);
    }
  }, [autoFollow, lastTravelEvent]);

  const keyDef = (boardLayout?.keyByIdx ?? KEY_BY_IDX).get(inspectIdx);
  const keyCfg: KeyHallConfig | undefined = snapshot.keys[inspectIdx];
  const travel = liveTravel[inspectIdx] ?? 0;
  const adc = liveAdc[inspectIdx];
  const inspectIdxRef = useRef(inspectIdx);
  inspectIdxRef.current = inspectIdx;
  const fallbackTravelRef = useRef(travel);
  fallbackTravelRef.current = travel;

  const unitsPerMm = snapshot.info.travelMultiplier ?? 200;
  const connectionType = snapshot.info.connectionType ?? 'usb';
  const isWireless = !isSimulator && (connectionType === '24g' || connectionType === 'bt');
  const supportsSwitchTypes = snapshot.info.capabilities?.supportsSwitchTypes !== false;
  const antiJitter =
    snapshot.info.capabilities?.supportsFalsetouchGuard !== false && snapshot.settings.antiJitter;
  const stabilizerLevel =
    snapshot.info.capabilities?.supportsRtStabilizer !== false
      ? (snapshot.settings.stabilizerLevel ?? 0)
      : 0;
  const stabFloorMm = 0.1 + 0.05 * Math.max(0, stabilizerLevel);
  const rawActMm = keyCfg ? unitsToMm(keyCfg.actuationUnits, unitsPerMm) : 1.6;
  const topDzMm =
    snapshot.info.capabilities?.supportsTopDeadzone !== false && keyCfg
      ? unitsToMm(keyCfg.topDeadzoneUnits, unitsPerMm)
      : 0;
  const botDzMm = keyCfg ? unitsToMm(keyCfg.bottomDeadzoneUnits, unitsPerMm) : 0;
  const maxMm = supportsSwitchTypes
    ? getSwitchMaxTravelMm(keyCfg?.switchTypeId)
    : (snapshot.info.profileMaxTravelMm ?? getSwitchMaxTravelMm());
  const maxUnits = Math.max(1, mmToUnits(maxMm, unitsPerMm));
  const configuredActMm = Math.min(maxMm, rawActMm + topDzMm);
  const effectiveActMm = antiJitter
    ? Math.min(maxMm, Math.max(0.3, configuredActMm))
    : configuredActMm;
  const effectiveBotDzMm = antiJitter ? Math.max(stabFloorMm, botDzMm) : botDzMm;
  const clampedTravel = Math.min(maxUnits, Math.max(0, travel));

  const scopeMetaRef = useRef({
    effectiveActMm,
    topDzMm,
    effectiveBotDzMm,
    maxMm,
    maxUnits,
    unitsPerMm,
  });
  scopeMetaRef.current = {
    effectiveActMm,
    topDzMm,
    effectiveBotDzMm,
    maxMm,
    maxUnits,
    unitsPerMm,
  };

  // Subscribe directly to incoming telemetry (captures 100% of sub-frame 250 Hz+ packets + 140 ms pre-roll)
  useEffect(() => {
    if (!subscribeTravelSample || !streamEnabled) return;
    return subscribeTravelSample((ev) => {
      if (document.hidden) return;
      const { maxUnits: curMaxUnits } = scopeMetaRef.current;
      const clamped = Math.min(curMaxUnits, Math.max(0, ev.travelUnits));

      // Maintain a short per-key pre-roll so Auto-Follow switches preserve the true 0 -> press rising edge
      let roll = preRollRef.current.get(ev.keyIdx);
      if (!roll) {
        roll = [];
        preRollRef.current.set(ev.keyIdx, roll);
      }
      const prevRoll = roll.length > 0 ? roll[roll.length - 1] : null;
      const rollT = prevRoll ? Math.max(prevRoll.t + 0.25, ev.ts) : ev.ts;
      roll.push({ t: rollT, u: clamped });
      const rollCutoff = rollT - 140;
      while (roll.length > 2 && roll[1].t < rollCutoff) {
        roll.shift();
      }

      if (ev.keyIdx !== inspectIdxRef.current) return;
      const samples = samplesRef.current;
      const prev = samples.length > 0 ? samples[samples.length - 1] : null;
      const sampleT = prev ? Math.max(prev.t + 0.25, ev.ts) : ev.ts;
      // Preserve crisp flat rest/bottom-out holds before a new motion starts
      if (prev && sampleT - prev.t > 28) {
        samples.push({ t: sampleT - 12, u: prev.u });
      }
      samples.push({ t: sampleT, u: clamped });
    });
  }, [subscribeTravelSample, streamEnabled]);

  // Reset waveform buffer & stats on key change (uses pre-roll so Auto-Follow has no diagonal ramp)
  useEffect(() => {
    const now = performance.now();
    const curMaxUnits = scopeMetaRef.current.maxUnits;
    const recentRoll = (preRollRef.current.get(inspectIdx) ?? []).filter(
      (s) => s.t >= now - 140
    );
    if (recentRoll.length > 0) {
      const first = recentRoll[0];
      const baseAnchorT = Math.max(now - SCOPE_WINDOW_MS + 1, first.t - 12);
      samplesRef.current = [
        { t: now - SCOPE_WINDOW_MS, u: 0 },
        { t: baseAnchorT, u: 0 },
        ...recentRoll.map((s) => ({
          t: Math.max(baseAnchorT + 0.25, s.t),
          u: Math.min(curMaxUnits, Math.max(0, s.u)),
        })),
      ];
    } else {
      const curRaw = liveTravelRef
        ? (liveTravelRef.current[inspectIdx] ?? 0)
        : fallbackTravelRef.current;
      const cur = Math.min(curMaxUnits, Math.max(0, curRaw));
      samplesRef.current =
        cur > 0
          ? [
              { t: now - SCOPE_WINDOW_MS, u: 0 },
              { t: now - 16, u: 0 },
              { t: now, u: cur },
            ]
          : [
              { t: now - SCOPE_WINDOW_MS, u: 0 },
              { t: now, u: 0 },
            ];
    }
    setAdcStats(null);
  }, [inspectIdx, liveTravelRef]);

  const supportsRawAdc = snapshot.info.capabilities?.supportsRawAdc !== false;

  // Track ADC min/max jitter while polling
  useEffect(() => {
    if (adc === undefined || (supportsRawAdc && adc === 0)) return;
    setAdcStats((prev) =>
      prev ? { min: Math.min(prev.min, adc), max: Math.max(prev.max, adc) } : { min: adc, max: adc }
    );
  }, [adc, supportsRawAdc]);

  // High-FPS DPR-scaled Canvas Oscilloscope (0 React state re-renders, pauses when stopped or hidden)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.max(1, Math.round(rect.width));
      const nextH = Math.max(1, Math.round(rect.height));
      if (canvas.width !== Math.round(nextW * dpr) || canvas.height !== Math.round(nextH * dpr)) {
        canvas.width = Math.round(nextW * dpr);
        canvas.height = Math.round(nextH * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      width = nextW;
      height = nextH;
    };

    const drawFrame = (now: number, sampleLive: boolean) => {
      if (width <= 1 || height <= 1) syncSize();
      const {
        effectiveActMm: curActMm,
        topDzMm: curTopDzMm,
        effectiveBotDzMm: curBotDzMm,
        maxMm: curMaxMm,
        maxUnits: curMaxUnits,
        unitsPerMm: curUnitsPerMm,
      } = scopeMetaRef.current;
      const samples = samplesRef.current;

      if (sampleLive) {
        // Fallback polling only if subscribeTravelSample wasn't supplied
        if (!subscribeTravelSample) {
          const idx = inspectIdxRef.current;
          const raw = liveTravelRef
            ? (liveTravelRef.current[idx] ?? 0)
            : fallbackTravelRef.current;
          const clamped = Math.min(curMaxUnits, Math.max(0, raw));
          const prevSample = samples.length > 0 ? samples[samples.length - 1] : null;
          if (!prevSample || prevSample.u !== clamped) {
            const sampleT = prevSample ? Math.max(prevSample.t + 0.25, now) : now;
            if (prevSample && sampleT - prevSample.t > 28) {
              samples.push({ t: sampleT - 12, u: prevSample.u });
            }
            samples.push({ t: sampleT, u: clamped });
          }
        }

        const cutoff = now - SCOPE_WINDOW_MS - 180;
        while (samples.length > 2 && samples[1].t < cutoff) {
          samples.shift();
        }
      }

      const padLeft = 28;
      const padRight = 10;
      const padTop = 10;
      const padBottom = 10;
      const plotW = Math.max(1, width - padLeft - padRight);
      const plotH = Math.max(1, height - padTop - padBottom);
      const yForMm = (mm: number) => padTop + (Math.min(curMaxMm, Math.max(0, mm)) / curMaxMm) * plotH;
      const yForUnits = (u: number) => padTop + (Math.min(curMaxUnits, Math.max(0, u)) / curMaxUnits) * plotH;

      ctx.clearRect(0, 0, width, height);

      // Subtle top & bottom deadzone bands (matching SwitchVisualizer)
      if (curTopDzMm > 0) {
        const topH = Math.max(1, yForMm(curTopDzMm) - padTop);
        ctx.fillStyle = 'rgba(52, 211, 153, 0.10)';
        ctx.fillRect(padLeft, padTop, plotW, topH);
      }
      if (curBotDzMm > 0) {
        const botY = yForMm(Math.max(0, curMaxMm - curBotDzMm));
        const botH = Math.max(1, padTop + plotH - botY);
        ctx.fillStyle = 'rgba(52, 211, 153, 0.10)';
        ctx.fillRect(padLeft, botY, plotW, botH);
      }

      // Horizontal mm gridlines + subtle axis labels (including max-travel bottom-out line)
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const gridTicks: { mm: number; label: string }[] = [];
      for (let mm = 0; mm <= Math.floor(curMaxMm); mm++) {
        gridTicks.push({ mm, label: `${mm}` });
      }
      if (curMaxMm - Math.floor(curMaxMm) >= 0.25) {
        gridTicks.push({ mm: curMaxMm, label: curMaxMm.toFixed(1) });
      }
      for (const tick of gridTicks) {
        const y = Math.round(yForMm(tick.mm)) + 0.5;
        ctx.strokeStyle = '#181d28';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();

        ctx.fillStyle = '#525b70';
        ctx.fillText(tick.label, padLeft - 6, y);
      }

      // Effective actuation threshold dashed line (includes Top Deadzone & Falsetouch Guard)
      const actY = yForMm(curActMm);
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.8)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, actY);
      ctx.lineTo(width - padRight, actY);
      ctx.stroke();
      ctx.restore();

      if (samples.length < 2) return;

      const latestSample = samples[samples.length - 1];
      const tEnd = sampleLive ? Math.max(now, latestSample.t) : latestSample.t;
      const tStart = tEnd - SCOPE_WINDOW_MS;
      const rawPts: { x: number; y: number }[] = [];
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const fracX = (s.t - tStart) / SCOPE_WINDOW_MS;
        const x = padLeft + fracX * plotW;
        const y = yForUnits(s.u);
        rawPts.push({ x, y });
      }
      // Extend horizontally to live edge only when holding steady (prevents staircase tails while moving)
      if (sampleLive && tEnd - latestSample.t > 24) {
        rawPts.push({ x: padLeft + plotW, y: yForUnits(latestSample.u) });
      }

      // Peak-preserving screen-space thinning: suppresses ±1 LSB sub-pixel shimmer at 250 Hz while keeping every peak & edge
      const pts: { x: number; y: number }[] = [rawPts[0]];
      for (let i = 1; i < rawPts.length - 1; i++) {
        const lastKept = pts[pts.length - 1];
        const cur = rawPts[i];
        const next = rawPts[i + 1];
        const dxScreen = cur.x - lastKept.x;
        const dyScreen = Math.abs(cur.y - lastKept.y);
        const isExtremum = (lastKept.y - cur.y) * (next.y - cur.y) >= 0 && dyScreen >= 0.5;
        if (dxScreen >= 1.5 || dyScreen >= 1.2 || isExtremum) {
          pts.push(cur);
        }
      }
      pts.push(rawPts[rawPts.length - 1]);

      // Build Fritsch-Carlson monotone cubic Hermite spline ONCE into a Path2D (reused for fill + stroke)
      const curvePath = new Path2D();
      const n = pts.length;
      curvePath.moveTo(pts[0].x, pts[0].y);
      if (n === 2) {
        curvePath.lineTo(pts[1].x, pts[1].y);
      } else {
        const dx = new Float64Array(n - 1);
        const slopes = new Float64Array(n - 1);
        for (let i = 0; i < n - 1; i++) {
          dx[i] = Math.max(1e-3, pts[i + 1].x - pts[i].x);
          slopes[i] = (pts[i + 1].y - pts[i].y) / dx[i];
        }
        const tangents = new Float64Array(n);
        tangents[0] = slopes[0];
        tangents[n - 1] = slopes[n - 2];
        for (let i = 1; i < n - 1; i++) {
          const s0 = slopes[i - 1];
          const s1 = slopes[i];
          if (s0 * s1 <= 0) {
            tangents[i] = 0;
          } else {
            const w1 = 2 * dx[i] + dx[i - 1];
            const w2 = dx[i] + 2 * dx[i - 1];
            tangents[i] = (w1 + w2) / (w1 / s0 + w2 / s1);
          }
        }
        for (let i = 0; i < n - 1; i++) {
          const h = dx[i];
          const cp1x = pts[i].x + h / 3;
          const cp1y = pts[i].y + (tangents[i] * h) / 3;
          const cp2x = pts[i + 1].x - h / 3;
          const cp2y = pts[i + 1].y - (tangents[i + 1] * h) / 3;
          curvePath.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, pts[i + 1].x, pts[i + 1].y);
        }
      }

      const lastPt = pts[n - 1];

      // Clip waveform + area fill cleanly to the plot area
      ctx.save();
      ctx.beginPath();
      ctx.rect(padLeft, padTop - 4, plotW, plotH + 8);
      ctx.clip();

      // Subtle vertical area fill under waveform
      const fillPath = new Path2D(curvePath);
      fillPath.lineTo(lastPt.x, padTop);
      fillPath.lineTo(pts[0].x, padTop);
      fillPath.closePath();
      const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.02)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0.22)');
      ctx.fillStyle = grad;
      ctx.fill(fillPath);

      // Main crisp oscilloscope trace
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke(curvePath);
      ctx.restore();

      // Leading-edge live dot (amber when actuated, sky when traveling)
      const latestUnits = latestSample.u;
      const latestActuated = latestUnits >= mmToUnits(curActMm, curUnitsPerMm);
      const dotX = Math.max(padLeft, Math.min(padLeft + plotW, lastPt.x));
      ctx.beginPath();
      ctx.arc(dotX, lastPt.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = latestActuated ? '#fbbf24' : '#7dd3fc';
      ctx.fill();
    };

    drawFrameRef.current = drawFrame;
    syncSize();
    const ro = new ResizeObserver(() => {
      syncSize();
      if (!streamEnabled) drawFrame(performance.now(), false);
    });
    ro.observe(canvas);

    if (!streamEnabled) {
      drawFrame(performance.now(), false);
      return () => {
        drawFrameRef.current = null;
        ro.disconnect();
      };
    }

    let rafId: number | null = null;
    const shouldRun = () => !document.hidden && document.hasFocus();
    const tick = () => {
      rafId = null;
      if (!shouldRun()) return;
      drawFrame(performance.now(), true);
      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const startLoop = () => {
      if (rafId === null && shouldRun()) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    const syncLoop = () => {
      if (!shouldRun()) {
        stopLoop();
      } else {
        // Rebase cleanly on tab/focus restore so stale pre-hide samples don't draw a diagonal artifact
        const now = performance.now();
        const curRaw = liveTravelRef
          ? (liveTravelRef.current[inspectIdxRef.current] ?? 0)
          : fallbackTravelRef.current;
        const cur = Math.min(scopeMetaRef.current.maxUnits, Math.max(0, curRaw));
        samplesRef.current = [
          { t: now - SCOPE_WINDOW_MS, u: cur },
          { t: now, u: cur },
        ];
        preRollRef.current.clear();
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', syncLoop);
    window.addEventListener('focus', syncLoop);
    window.addEventListener('blur', stopLoop);
    startLoop();

    return () => {
      drawFrameRef.current = null;
      document.removeEventListener('visibilitychange', syncLoop);
      window.removeEventListener('focus', syncLoop);
      window.removeEventListener('blur', stopLoop);
      ro.disconnect();
      stopLoop();
    };
  }, [streamEnabled, liveTravelRef, subscribeTravelSample]);

  // Redraw frozen oscilloscope immediately when switching keys or tuning actuation/deadzones while paused
  useEffect(() => {
    if (!streamEnabled) {
      drawFrameRef.current?.(performance.now(), false);
    }
  }, [streamEnabled, inspectIdx, effectiveActMm, topDzMm, effectiveBotDzMm, maxMm]);

  const keyLabel = (() => {
    if (keyDef) {
      if (keyDef.domCode && osLayoutMap.has(keyDef.domCode)) {
        const ch = osLayoutMap.get(keyDef.domCode);
        if (ch && ch.trim().length > 0) return ch.length === 1 ? ch.toUpperCase() : ch;
      }
      return keyDef.label;
    }
    const fallbackSlot = snapshot.slots?.find((s) => s.keyIdx === inspectIdx);
    if (fallbackSlot) return fallbackSlot.label;
    return `k${inspectIdx}`;
  })();

  const magneticKeyCount = useMemo(() => {
    const keyIds = boardLayout
      ? boardLayout.keys.map((k) => k.keyIdx)
      : snapshot.slots && snapshot.slots.length > 0
        ? snapshot.slots.map((s) => s.keyIdx)
        : UK_ISO_KEYS.map((k) => k.keyIdx);
    return keyIds.filter((id) => !isMechanicalSwitch(snapshot.keys[id]?.switchTypeId)).length;
  }, [boardLayout, snapshot.slots, snapshot.keys]);

  return (
    <div className="space-y-4">
      {/* Top Automated Performance Health Auditor */}
      <KeyboardHealthAuditor
        snapshot={snapshot}
        osLayoutMap={osLayoutMap}
        boardLayout={boardLayout}
        busy={busy}
        onReadAdcSnapshot={onReadAdcSnapshot}
        onReadTravelSnapshot={onReadTravelSnapshot}
        onScanStateChange={onCalibratingChange}
        onInspectKey={(idx) => {
          setAutoFollow(false);
          setInspectIdx(idx);
        }}
        onOpenCalibration={() => setWizardOpen(true)}
        onUpdateSettings={onUpdateSettings}
        onUpdatePollingRate={onUpdatePollingRate}
      />

      <div className="grid gap-4 lg:grid-cols-3">
      {/* Live Analog Oscilloscope (2 cols) */}
      <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5 lg:col-span-2">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-zinc-100">
              Live Travel Oscilloscope — {keyLabel}
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            <Tooltip content="Automatically track whichever physical key you press, or lock to the clicked key">
              <button
                type="button"
                onClick={() => setAutoFollow((f) => !f)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                  autoFollow
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                    : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-zinc-500'
                }`}
              >
                {autoFollow ? 'Auto-Follow: ON' : 'Locked to Key'}
              </button>
            </Tooltip>
            <Tooltip
              content={
                isWireless
                  ? `Live travel streaming is unavailable over ${connectionType === 'bt' ? 'Bluetooth' : '2.4 GHz wireless'} — connect via USB wired to stream`
                  : 'Stream live Hall-effect travel depth (mm) for the oscilloscope'
              }
            >
              <button
                disabled={busy || isWireless}
                onClick={onToggleStream}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-40 ${
                  streamEnabled
                    ? 'bg-sky-400 text-zinc-950'
                    : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-sky-400'
                }`}
              >
                <Radio className={`h-3.5 w-3.5 ${streamEnabled ? 'animate-pulse' : ''}`} />
                {streamEnabled ? 'Streaming Live' : 'Start Travel Stream'}
              </button>
            </Tooltip>
            <Tooltip
              content={
                supportsRawAdc
                  ? 'Poll raw filtered ADC sensor counts and measure baseline jitter (Δ)'
                  : 'Poll calibrated key travel snapshots (mm) over HID'
              }
            >
              <button
                disabled={busy}
                onClick={onToggleAdcPolling}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  adcPolling
                    ? 'bg-emerald-400 text-zinc-950'
                    : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-emerald-400'
                }`}
              >
                {supportsRawAdc
                  ? adcPolling
                    ? 'Polling Sensor'
                    : 'Poll Raw Sensor'
                  : adcPolling
                    ? 'Polling Travel'
                    : 'Poll Travel'}
              </button>
            </Tooltip>
          </div>
        </div>

        {/* High-FPS DPR Canvas Oscilloscope */}
        <div className="rounded-xl border border-zinc-800 bg-[#07090d] p-2">
          <canvas ref={canvasRef} className="block h-36 w-full" />
        </div>

        {/* Live Telemetry Metrics */}
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Travel Depth</div>
            <div className="mt-0.5 flex items-baseline gap-1.5 font-mono text-sm font-bold text-sky-300">
              <span>{formatUnitsMm(clampedTravel, false, unitsPerMm)} mm</span>
              {travel > maxUnits && (
                <Tooltip content={`Raw firmware telemetry: ${formatUnitsMm(travel, false, unitsPerMm)} mm (clamped to ${maxMm.toFixed(2)} mm switch travel)`}>
                  <span className="cursor-help text-[10px] font-medium text-zinc-500 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                    max
                  </span>
                </Tooltip>
              )}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              {supportsRawAdc ? 'Filtered ADC' : 'Polled Travel'}
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
              {adc !== undefined
                ? supportsRawAdc
                  ? `${adc}`
                  : `${formatUnitsMm(adc, false, unitsPerMm)} mm`
                : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              {supportsRawAdc ? 'ADC Jitter (Δ)' : 'Polled Range (Δ)'}
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold text-amber-300">
              {adcStats
                ? supportsRawAdc
                  ? `±${Math.round((adcStats.max - adcStats.min) / 2)} cts`
                  : `${formatUnitsMm(adcStats.max - adcStats.min, false, unitsPerMm)} mm`
                : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Actuation</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-zinc-200">
              {keyCfg ? formatUnitsMm(keyCfg.actuationUnits, false, unitsPerMm) : '1.60'} mm
            </div>
          </div>
        </div>
      </div>

      {/* Guided Hall Calibration Wizard Launcher */}
      <div className="flex flex-col justify-between rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div>
          <div className="mb-3 flex items-center gap-2">
            <Compass className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Hall Calibration Wizard</h3>
          </div>
          <p className="mb-4 text-xs leading-relaxed text-zinc-400">
            Guided calibration for resting top baselines and full bottom-out endpoints. Let the board warm up
            5 min if RGB is on.
          </p>

          <ol className="mb-5 space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3.5 text-[11px] text-zinc-300">
            <li className="flex items-start gap-2">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-500/20 font-mono text-[10px] font-bold text-amber-300">
                1
              </span>
              <span>Hands off — automatically samples initial top reading for all {magneticKeyCount} magnetic keys.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-500/20 font-mono text-[10px] font-bold text-sky-300">
                2
              </span>
              <span>Press each key firmly on the live keyboard map until it lights up green.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-[10px] font-bold text-emerald-300">
                3
              </span>
              <span>Save to flash — works for full board or individual swapped switches.</span>
            </li>
          </ol>
        </div>

        <Tooltip
          content={
            isWireless
              ? `Connect via USB cable to run Hall calibration (${connectionType === 'bt' ? 'Bluetooth' : '2.4 GHz wireless'} does not support calibration)`
              : 'Launch the step-by-step Hall sensor calibration wizard'
          }
          side="top"
        >
          <button
            type="button"
            disabled={busy || isWireless}
            onClick={() => setWizardOpen(true)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5" /> {isWireless ? 'Connect via USB to Calibrate' : 'Start Guided Calibration'}
          </button>
        </Tooltip>
      </div>

      <CalibrationWizardModal
        open={wizardOpen}
        isSimulator={isSimulator}
        demoInteractiveInput={demoInteractiveInput}
        osLayoutMap={osLayoutMap}
        boardLayout={boardLayout}
        requiresCalibrationWarning={snapshot.info.capabilities?.requiresCalibrationWarning ?? false}
        slots={snapshot.slots}
        keys={snapshot.keys}
        unitsPerMm={unitsPerMm}
        maxTravelMm={snapshot.info.profileMaxTravelMm}
        supportsRawAdc={supportsRawAdc}
        calibrationAdcThreshold={snapshot.info.capabilities?.calibrationAdcThreshold}
        calibrationTopDwellMs={snapshot.info.capabilities?.calibrationTopDwellMs}
        connectionType={connectionType}
        onClose={() => setWizardOpen(false)}
        onTopCal={onTopCal}
        onBottomCal={onBottomCal}
        onReadAdcSnapshot={onReadAdcSnapshot}
      />
      </div>

      <PerformanceDebugTools
        isSimulator={isSimulator}
        demoInteractiveInput={demoInteractiveInput}
        osLayoutMap={osLayoutMap}
        boardLayout={boardLayout}
        slots={snapshot.slots}
        keys={snapshot.keys}
        unitsPerMm={unitsPerMm}
        capabilities={snapshot.info.capabilities}
        streamEnabled={streamEnabled}
        lastTravelEvent={lastTravelEvent}
        rgbMode={snapshot.rgb.mode}
        busy={busy}
        supportsRawAdc={supportsRawAdc}
        onReadAdcSnapshot={onReadAdcSnapshot}
        onScanStateChange={onCalibratingChange}
        onInspectKey={(idx) => {
          setAutoFollow(false);
          setInspectIdx(idx);
        }}
      />
    </div>
  );
};
