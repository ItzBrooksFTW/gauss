import React, { useEffect, useRef, useState } from 'react';
import { Activity, Compass, Radio, Sparkles } from 'lucide-react';
import { KEY_BY_IDX, formatUnitsMm, getSwitchMaxTravelMm, mmToUnits, unitsToMm, type PhysicalLayout } from '../data/ukIsoLayout';
import type { DeviceSettings, KeyHallConfig, KeyboardSnapshot } from '../protocol/types';
import { CalibrationWizardModal } from './CalibrationWizardModal';
import { KeyboardHealthAuditor } from './KeyboardHealthAuditor';
import { PerformanceDebugTools } from './PerformanceDebugTools';
import { Tooltip } from './Tooltip';

interface DiagnosticsPanelProps {
  snapshot: KeyboardSnapshot;
  isSimulator: boolean;
  selectedKeyIdx?: number;
  lastTravelEvent: { keyIdx: number; seq: number; ts: number } | null;
  liveTravel: Record<number, number>;
  liveAdc: Record<number, number>;
  osLayoutMap: Map<string, string>;
  physicalLayout: PhysicalLayout;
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

const HISTORY_LEN = 70;

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  snapshot,
  isSimulator,
  selectedKeyIdx,
  lastTravelEvent,
  liveTravel,
  liveAdc,
  osLayoutMap,
  physicalLayout,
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
  const [autoFollow, setAutoFollow] = useState(true);
  const [inspectIdx, setInspectIdx] = useState<number>(selectedKeyIdx ?? 14);
  const [wave, setWave] = useState<number[]>(() => new Array(HISTORY_LEN).fill(0));
  const [adcStats, setAdcStats] = useState<{ min: number; max: number } | null>(null);

  // Follow clicks on the keyboard showcase
  useEffect(() => {
    if (selectedKeyIdx !== undefined) {
      setInspectIdx(selectedKeyIdx);
    }
  }, [selectedKeyIdx]);

  // Auto-follow whichever physical key is currently being pressed during travel streaming
  useEffect(() => {
    if (autoFollow && lastTravelEvent !== null) {
      setInspectIdx(lastTravelEvent.keyIdx);
    }
  }, [autoFollow, lastTravelEvent]);

  const keyDef = KEY_BY_IDX.get(inspectIdx);
  const keyCfg: KeyHallConfig | undefined = snapshot.keys[inspectIdx];
  const travel = liveTravel[inspectIdx] ?? 0;
  const adc = liveAdc[inspectIdx];
  const travelRef = useRef(travel);
  travelRef.current = travel;

  // Reset stats on key change (seed last sample with current travel so stroke starts immediately)
  useEffect(() => {
    const initial = new Array(HISTORY_LEN).fill(0);
    initial[HISTORY_LEN - 1] = travelRef.current;
    setWave(initial);
    setAdcStats(null);
  }, [inspectIdx]);

  // Track ADC min/max jitter while polling
  useEffect(() => {
    if (adc === undefined || adc === 0) return;
    setAdcStats((prev) =>
      prev ? { min: Math.min(prev.min, adc), max: Math.max(prev.max, adc) } : { min: adc, max: adc }
    );
  }, [adc]);

  // Rolling oscilloscope waveform at ~25 FPS while stream is on and window is visible
  useEffect(() => {
    if (!streamEnabled) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setWave((prev) => [...prev.slice(1), travelRef.current]);
    }, 40);
    return () => window.clearInterval(id);
  }, [streamEnabled]);

  const keyLabel = (() => {
    if (!keyDef) return 'Key';
    if (keyDef.domCode && osLayoutMap.has(keyDef.domCode)) {
      const ch = osLayoutMap.get(keyDef.domCode);
      if (ch && ch.trim().length > 0) return ch.length === 1 ? ch.toUpperCase() : ch;
    }
    return keyDef.label;
  })();

  const actMm = keyCfg ? unitsToMm(keyCfg.actuationUnits) : 1.6;
  const maxMm = getSwitchMaxTravelMm(keyCfg?.switchTypeId);
  const maxUnits = mmToUnits(maxMm);
  const clampedTravel = Math.min(maxUnits, Math.max(0, travel));

  const polyPoints = wave
    .map((u, i) => {
      const x = (i / (HISTORY_LEN - 1)) * 320;
      const y = 8 + (Math.min(maxUnits, Math.max(0, u)) / maxUnits) * 104;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const actLineY = 8 + (Math.min(maxMm, actMm) / maxMm) * 104;

  return (
    <div className="space-y-4">
      {/* Top Automated Performance Health Auditor */}
      <KeyboardHealthAuditor
        snapshot={snapshot}
        osLayoutMap={osLayoutMap}
        physicalLayout={physicalLayout}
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
            <Tooltip content="Stream live Hall-effect travel depth (mm) for the oscilloscope">
              <button
                disabled={busy}
                onClick={onToggleStream}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  streamEnabled
                    ? 'bg-sky-400 text-zinc-950'
                    : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-sky-400'
                }`}
              >
                <Radio className={`h-3.5 w-3.5 ${streamEnabled ? 'animate-pulse' : ''}`} />
                {streamEnabled ? 'Streaming Live' : 'Start Travel Stream'}
              </button>
            </Tooltip>
            <Tooltip content="Poll raw filtered ADC sensor counts and measure baseline jitter (Δ)">
              <button
                disabled={busy}
                onClick={onToggleAdcPolling}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  adcPolling
                    ? 'bg-emerald-400 text-zinc-950'
                    : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-emerald-400'
                }`}
              >
                {adcPolling ? 'Polling Sensor' : 'Poll Raw Sensor'}
              </button>
            </Tooltip>
          </div>
        </div>

        {/* SVG Oscilloscope */}
        <div className="rounded-xl border border-zinc-800 bg-[#07090d] p-3">
          <svg viewBox="0 0 320 120" className="h-36 w-full">
            {[0, 1, 2, 3].map((mm) => {
              const y = 8 + (mm / maxMm) * 104;
              return (
                <line key={mm} x1="0" y1={y} x2="320" y2={y} stroke="#181c26" strokeWidth="1" />
              );
            })}
            {/* Actuation threshold */}
            <line
              x1="0"
              y1={actLineY}
              x2="320"
              y2={actLineY}
              stroke="#f59e0b"
              strokeWidth="1.2"
              strokeDasharray="4 3"
            />
            {/* Waveform */}
            <polyline
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2"
              strokeLinejoin="round"
              points={polyPoints}
            />
          </svg>
        </div>

        {/* Live Telemetry Metrics */}
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Travel Depth</div>
            <div className="mt-0.5 flex items-baseline gap-1.5 font-mono text-sm font-bold text-sky-300">
              <span>{formatUnitsMm(clampedTravel)} mm</span>
              {travel > maxUnits && (
                <Tooltip content={`Raw firmware telemetry: ${formatUnitsMm(travel)} mm (clamped to ${maxMm.toFixed(2)} mm switch travel)`}>
                  <span className="cursor-help text-[10px] font-medium text-zinc-500 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                    max
                  </span>
                </Tooltip>
              )}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Filtered ADC</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
              {adc !== undefined ? `${adc}` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">ADC Jitter (Δ)</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-amber-300">
              {adcStats ? `±${Math.round((adcStats.max - adcStats.min) / 2)} cts` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Actuation</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-zinc-200">
              {keyCfg ? formatUnitsMm(keyCfg.actuationUnits) : '1.60'} mm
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
              <span>Hands off — automatically samples initial top reading for all 83 keys.</span>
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

        <button
          type="button"
          disabled={busy}
          onClick={() => setWizardOpen(true)}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-40"
        >
          <Sparkles className="h-3.5 w-3.5" /> Start Guided Calibration
        </button>
      </div>

      <CalibrationWizardModal
        open={wizardOpen}
        isSimulator={isSimulator}
        osLayoutMap={osLayoutMap}
        physicalLayout={physicalLayout}
        onClose={() => setWizardOpen(false)}
        onTopCal={onTopCal}
        onBottomCal={onBottomCal}
        onReadAdcSnapshot={onReadAdcSnapshot}
      />
      </div>

      <PerformanceDebugTools
        osLayoutMap={osLayoutMap}
        streamEnabled={streamEnabled}
        lastTravelEvent={lastTravelEvent}
        rgbMode={snapshot.rgb.mode}
        busy={busy}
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
