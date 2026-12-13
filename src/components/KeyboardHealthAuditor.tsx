import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Info,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Wrench,
} from 'lucide-react';
import {
  KEY_BY_IDX,
  MECHANICAL_SWITCH_ID,
  POLLING_RATES,
  SWITCH_TYPES,
  UK_ISO_KEYS,
  isMechanicalSwitch,
  mmToUnits,
  normalizeSwitchTypeId,
  unitsToMm,
  type BoardLayoutDef,
} from '../data/ukIsoLayout';
import type { DeviceSettings, KeyboardSnapshot } from '../protocol/types';

type Severity = 'critical' | 'warn' | 'info' | 'pass';

interface HealthFinding {
  id: string;
  severity: Severity;
  category: 'Config' | 'Sensor' | 'Calibration' | 'USB';
  title: string;
  detail: string;
  keyIndices?: number[];
  actionLabel?: string;
  onAction?: () => void;
}

interface DeepScanSummary {
  timestamp: number;
  samples: number;
  rawAdcAudited: boolean;
  medianAdc: number;
  avgJitterCts: number;
  maxJitterCts: number;
  maxDriftMm: number;
  usbAvgMs: number;
  usbMaxMs: number;
  driftingKeys: { keyIdx: number; label: string; driftMm: number; actMm: number }[];
  deadSensors: { keyIdx: number; label: string; adc: number }[];
  outlierSensors: { keyIdx: number; label: string; adc: number; diff: number }[];
  noisyKeys: { keyIdx: number; label: string; delta: number; estMm: number; rtTight: boolean }[];
}

interface KeyboardHealthAuditorProps {
  snapshot: KeyboardSnapshot;
  osLayoutMap: Map<string, string>;
  boardLayout?: BoardLayoutDef;
  busy: boolean;
  onReadAdcSnapshot: () => Promise<Record<number, number>>;
  onReadTravelSnapshot: () => Promise<Record<number, number>>;
  onScanStateChange: (active: boolean) => void;
  onInspectKey: (keyIdx: number) => void;
  onOpenCalibration: () => void;
  onUpdateSettings: (next: DeviceSettings) => Promise<void>;
  onUpdatePollingRate: (code: number) => Promise<void>;
}

/** Approximate Hall ADC counts per 1.0 mm on MOD007S V3 HE (~250 counts/mm across ~3.55 mm stroke) */
const APPROX_COUNTS_PER_MM = 250;

export const KeyboardHealthAuditor: React.FC<KeyboardHealthAuditorProps> = ({
  snapshot,
  osLayoutMap,
  boardLayout,
  busy,
  onReadAdcSnapshot,
  onReadTravelSnapshot,
  onScanStateChange,
  onInspectKey,
  onOpenCalibration,
  onUpdateSettings,
  onUpdatePollingRate,
}) => {
  const boardKeys = useMemo(() => {
    if (boardLayout) return boardLayout.keys;
    if (snapshot.slots && snapshot.slots.length > 0) {
      return snapshot.slots.map((s) => ({
        keyIdx: s.keyIdx,
        label: s.label,
        domCode: undefined as string | undefined,
      }));
    }
    return UK_ISO_KEYS;
  }, [boardLayout, snapshot.slots]);
  const magneticKeys = useMemo(
    () => boardKeys.filter((k) => !isMechanicalSwitch(snapshot.keys[k.keyIdx]?.switchTypeId)),
    [boardKeys, snapshot.keys]
  );
  const layoutKeyByIdx = boardLayout?.keyByIdx ?? KEY_BY_IDX;
  const connectionType = snapshot.info.connectionType ?? 'usb';
  const isWireless = connectionType === '24g' || connectionType === 'bt';
  const chunkDivisor = snapshot.info.protocolType === 'akko-v509' ? 3 : 4;
  const unitsPerMm = snapshot.info.travelMultiplier ?? 200;
  const [scanning, setScanning] = useState(false);
  const [scanStage, setScanStage] = useState('');
  const [scanProgress, setScanProgress] = useState(0);
  const [deepScan, setDeepScan] = useState<DeepScanSummary | null>(null);
  const [copied, setCopied] = useState(false);

  const labelFor = (idx: number): string => {
    const def = layoutKeyByIdx.get(idx);
    if (!def) return `Key ${idx}`;
    if (def.domCode && osLayoutMap.has(def.domCode)) {
      const ch = osLayoutMap.get(def.domCode);
      if (ch && ch.trim().length > 0) return ch.length === 1 ? ch.toUpperCase() : ch;
    }
    return def.label;
  };

  // Run 1-click hands-off deep hardware audit (20x ADC + 4x Calibrated Travel + USB RTT)
  const handleRunFullAudit = async () => {
    if (scanning || busy) return;
    setScanning(true);
    setScanProgress(0);
    setScanStage('Probing Hall sensors & USB latency…');
    onScanStateChange(true);
    try {
      const supportsRawAdc = snapshot.info.capabilities?.supportsRawAdc !== false;
      const ADC_SAMPLES = supportsRawAdc ? 20 : 0;
      const TRAVEL_SAMPLES = supportsRawAdc ? 4 : 8;
      const totalSteps = ADC_SAMPLES + TRAVEL_SAMPLES;

      const adcStats = new Map<number, { min: number; max: number; sum: number; count: number }>();
      const rttSamples: number[] = [];

      for (let s = 0; s < ADC_SAMPLES; s++) {
        const t0 = performance.now();
        const snap = await onReadAdcSnapshot();
        rttSamples.push((performance.now() - t0) / chunkDivisor);
        for (const k of magneticKeys) {
          const val = snap[k.keyIdx];
          if (val === undefined) continue;
          const st = adcStats.get(k.keyIdx);
          if (!st) {
            adcStats.set(k.keyIdx, { min: val, max: val, sum: val, count: 1 });
          } else {
            if (val < st.min) st.min = val;
            if (val > st.max) st.max = val;
            st.sum += val;
            st.count += 1;
          }
        }
        setScanProgress(Math.round(((s + 1) / totalSteps) * 100));
        await new Promise((r) => window.setTimeout(r, isWireless ? 14 : 6));
      }

      setScanStage('Checking resting calibration drift…');
      const travelMax = new Map<number, number>();
      for (let s = 0; s < TRAVEL_SAMPLES; s++) {
        const t0 = performance.now();
        const snap = await onReadTravelSnapshot();
        rttSamples.push((performance.now() - t0) / chunkDivisor);
        for (const k of magneticKeys) {
          const u = snap[k.keyIdx] ?? 0;
          const prev = travelMax.get(k.keyIdx) ?? 0;
          if (u > prev) travelMax.set(k.keyIdx, u);
        }
        setScanProgress(Math.round(((ADC_SAMPLES + s + 1) / totalSteps) * 100));
        await new Promise((r) => window.setTimeout(r, isWireless ? 16 : 8));
      }

      // Compute board median resting ADC across non-zero magnetic keys
      const means: number[] = [];
      for (const k of magneticKeys) {
        const st = adcStats.get(k.keyIdx);
        if (st && st.count > 0) {
          const m = Math.round(st.sum / st.count);
          if (m > 0) means.push(m);
        }
      }
      means.sort((a, b) => a - b);
      const medianAdc = means.length > 0 ? means[Math.floor(means.length / 2)] : 2800;

      const deadSensors: DeepScanSummary['deadSensors'] = [];
      const outlierSensors: DeepScanSummary['outlierSensors'] = [];
      const noisyKeys: DeepScanSummary['noisyKeys'] = [];
      const driftingKeys: DeepScanSummary['driftingKeys'] = [];

      let sumJitter = 0;
      let jitterCount = 0;
      let maxJitterCts = 0;
      let maxDriftMm = 0;

      for (const k of magneticKeys) {
        const lbl = labelFor(k.keyIdx);
        const cfg = snapshot.keys[k.keyIdx];
        const st = adcStats.get(k.keyIdx);
        if (st && st.count > 0) {
          const mean = Math.round(st.sum / st.count);
          const delta = st.max - st.min;
          sumJitter += delta;
          jitterCount += 1;
          if (delta > maxJitterCts) maxJitterCts = delta;

          if (mean < 600 || mean > 3950) {
            deadSensors.push({ keyIdx: k.keyIdx, label: lbl, adc: mean });
          } else if (Math.abs(mean - medianAdc) > 450) {
            outlierSensors.push({
              keyIdx: k.keyIdx,
              label: lbl,
              adc: mean,
              diff: mean - medianAdc,
            });
          }

          const unitsPerMm = snapshot.info.travelMultiplier ?? 200;
          const estMm = delta / APPROX_COUNTS_PER_MM;
          const rtMinMm = cfg?.rtEnabled
            ? Math.min(
                unitsToMm(cfg.rtPressUnits, unitsPerMm),
                unitsToMm(cfg.rtReleaseUnits, unitsPerMm)
              )
            : Infinity;
          const rtTight = cfg?.rtEnabled ? estMm >= rtMinMm * 0.35 : false;
          if (delta >= 12 || rtTight) {
            noisyKeys.push({ keyIdx: k.keyIdx, label: lbl, delta, estMm, rtTight });
          }
        }

        const unitsPerMm = snapshot.info.travelMultiplier ?? 200;
        const driftUnits = travelMax.get(k.keyIdx) ?? 0;
        const driftMm = unitsToMm(driftUnits, unitsPerMm);
        if (driftMm > maxDriftMm) maxDriftMm = driftMm;
        if (driftMm >= 0.035) {
          // >= 0.035 mm resting travel while untouched
          driftingKeys.push({
            keyIdx: k.keyIdx,
            label: lbl,
            driftMm,
            actMm: cfg ? unitsToMm(cfg.actuationUnits, unitsPerMm) : 1.6,
          });
        }
      }

      driftingKeys.sort((a, b) => b.driftMm - a.driftMm);
      noisyKeys.sort((a, b) => b.delta - a.delta);
      outlierSensors.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

      const usbAvgMs =
        rttSamples.length > 0
          ? rttSamples.reduce((a, b) => a + b, 0) / rttSamples.length
          : 0;
      const usbMaxMs = rttSamples.length > 0 ? Math.max(...rttSamples) : 0;

      setDeepScan({
        timestamp: Date.now(),
        samples: supportsRawAdc ? ADC_SAMPLES : TRAVEL_SAMPLES,
        rawAdcAudited: supportsRawAdc,
        medianAdc,
        avgJitterCts: jitterCount > 0 ? sumJitter / jitterCount : 0,
        maxJitterCts,
        maxDriftMm,
        usbAvgMs,
        usbMaxMs,
        driftingKeys,
        deadSensors,
        outlierSensors,
        noisyKeys,
      });
    } finally {
      onScanStateChange(false);
      setScanning(false);
      setScanStage('');
    }
  };

  // Evaluate live configuration findings + deep scan findings
  const { issues, passed } = useMemo(() => {
    const outIssues: HealthFinding[] = [];
    const outPassed: HealthFinding[] = [];
    const s = snapshot.settings;
    const caps = snapshot.info.capabilities;
    const canPollRate = caps?.supportsPollingRate !== false;
    const canFalsetouch = caps?.supportsFalsetouchGuard !== false;
    const canRtStab = caps?.supportsRtStabilizer !== false;
    const canSwitchTypes = caps?.supportsSwitchTypes !== false;
    const canTopDz = caps?.supportsTopDeadzone !== false;

    // 1. Polling Rate Check (USB wired only)
    if (canPollRate && !isWireless) {
      const pollDef = POLLING_RATES.find((p) => p.code === s.pollingRateCode);
      if (s.pollingRateCode !== 0) {
        outIssues.push({
          id: 'poll-rate',
          severity: 'warn',
          category: 'Config',
          title: `Polling rate is ${pollDef?.label ?? 'reduced'} (not 8000 Hz)`,
          detail: `Current USB report interval is ${pollDef?.ms ?? 'elevated'}. Switching to 8000 Hz cuts input latency to 0.125 ms.`,
          actionLabel: 'Set 8000 Hz',
          onAction: () => void onUpdatePollingRate(0),
        });
      } else {
        outPassed.push({
          id: 'poll-rate-ok',
          severity: 'pass',
          category: 'Config',
          title: '8000 Hz USB Polling Active',
          detail: '0.125 ms report interval enabled.',
        });
      }
    } else if (isWireless) {
      outPassed.push({
        id: 'wireless-link',
        severity: 'pass',
        category: 'Config',
        title: connectionType === 'bt' ? 'Bluetooth Wireless Link' : '2.4 GHz Wireless Link',
        detail: 'Wireless polling rate is managed by the radio link; USB polling rate check skipped.',
      });
    }

    // 2. Falsetouch Guard Check
    if (canFalsetouch) {
      const guardThreshUnits = mmToUnits(0.3, unitsPerMm);
      const keysUnder030 = magneticKeys
        .filter((k) => (snapshot.keys[k.keyIdx]?.actuationUnits ?? guardThreshUnits) < guardThreshUnits)
        .map((k) => k.keyIdx);
      if (s.antiJitter) {
        outIssues.push({
          id: 'anti-jitter',
          severity: keysUnder030.length > 0 ? 'warn' : 'info',
          category: 'Config',
          title:
            keysUnder030.length > 0
              ? `Falsetouch Guard is overriding ${keysUnder030.length} hair-trigger key${keysUnder030.length === 1 ? '' : 's'}`
              : 'Falsetouch Guard is ON',
          detail:
            keysUnder030.length > 0
              ? `Keys set below 0.30 mm are silently clamped to 0.30 mm while Falsetouch Guard is enabled.`
              : 'Clamps minimum actuation to 0.30 mm and RT / bottom deadzone to the RT Stabilizer floor. Disable to use 0.10–0.25 mm actuation.',
          keyIndices: keysUnder030.slice(0, 8),
          actionLabel: 'Turn OFF',
          onAction: () => void onUpdateSettings({ ...s, antiJitter: false }),
        });
      } else {
        outPassed.push({
          id: 'anti-jitter-ok',
          severity: 'pass',
          category: 'Config',
          title: 'Falsetouch Guard OFF',
          detail: 'Full 0.10 mm actuation range unlocked.',
        });
      }
    }

    // 3. RT Stabilizer Filter (Live Travel-Delta Floor)
    if (canRtStab) {
      if (s.stabilizerLevel > 0) {
        const floorMm = 0.1 + 0.05 * s.stabilizerLevel;
        const floorUnits = mmToUnits(floorMm, unitsPerMm);
        const stabPct = s.stabilizerLevel <= 4 ? `${s.stabilizerLevel * 25}%` : `Lv ${s.stabilizerLevel}`;
        const clipped = magneticKeys
          .filter((k) => {
            const cfg = snapshot.keys[k.keyIdx];
            return cfg && (cfg.actuationUnits < floorUnits || (cfg.rtEnabled && cfg.rtPressUnits < floorUnits));
          })
          .map((k) => k.keyIdx);
        outIssues.push({
          id: 'stab-level',
          severity: 'warn',
          category: 'Config',
          title: `RT Stabilizer Filter set to ${stabPct} (${floorMm.toFixed(2)} mm floor)`,
          detail:
            clipped.length > 0
              ? `${clipped.length} key(s) have actuation or Rapid Trigger set finer than the ${floorMm.toFixed(2)} mm travel-delta floor.`
              : `Adds +${(0.05 * s.stabilizerLevel).toFixed(2)} mm hysteresis floor across all switches.`,
          keyIndices: clipped.slice(0, 8),
          actionLabel: 'Turn OFF',
          onAction: () => void onUpdateSettings({ ...s, stabilizerLevel: 0 }),
        });
      } else {
        outPassed.push({
          id: 'stab-ok',
          severity: 'pass',
          category: 'Config',
          title: 'RT Stabilizer Filter OFF (0.10 mm floor)',
          detail: "At the finest 0.10 mm live travel-delta floor.",
        });
      }
    }

    // 4. Switch Profile Consistency Check
    if (canSwitchTypes) {
      const swCounts = new Map<number, number[]>();
      const mechKeys: number[] = [];
      for (const k of boardKeys) {
        const cfg = snapshot.keys[k.keyIdx];
        if (!cfg) continue;
        const norm = normalizeSwitchTypeId(cfg.switchTypeId);
        if (isMechanicalSwitch(norm)) {
          mechKeys.push(k.keyIdx);
          continue;
        }
        const list = swCounts.get(norm) ?? [];
        list.push(k.keyIdx);
        swCounts.set(norm, list);
      }
      if (swCounts.size > 1) {
        const sorted = Array.from(swCounts.entries()).sort((a, b) => b[1].length - a[1].length);
        const summary = sorted
          .map(([id, list]) => {
            const sw = SWITCH_TYPES.find((x) => x.id === id);
            return `${list.length}× ${sw?.name ?? `Profile ${id}`}`;
          })
          .concat(mechKeys.length > 0 ? [`${mechKeys.length}× Mechanical Switch`] : [])
          .join(', ');
        const minority = sorted.slice(1).flatMap(([, list]) => list);
        outIssues.push({
          id: 'mixed-switches',
          severity: 'info',
          category: 'Config',
          title: 'Mixed magnetic switch profiles across keys',
          detail: `Detected ${summary}. Make sure this matches your physical magnetic switches so travel depth stays accurate.`,
          keyIndices: minority.slice(0, 8),
        });
      } else if (mechKeys.length > 0) {
        const magEntry = Array.from(swCounts.entries())[0];
        const magName = magEntry
          ? (SWITCH_TYPES.find((x) => x.id === magEntry[0])?.name ?? `Profile ${magEntry[0]}`)
          : null;
        outPassed.push({
          id: 'switch-consistent',
          severity: 'pass',
          category: 'Config',
          title: magName ? 'Hybrid Magnetic + Mechanical Layout' : 'Mechanical Switch Mode Active',
          detail: magName
            ? `${mechKeys.length}× Mechanical Switch (0x0${MECHANICAL_SWITCH_ID.toString(16)}) + ${magEntry[1].length}× ${magName}.`
            : `All ${mechKeys.length} keys are configured for Mechanical Switch (MX contact) mode.`,
        });
      } else {
        outPassed.push({
          id: 'switch-consistent',
          severity: 'pass',
          category: 'Config',
          title: 'Uniform Switch Profile',
          detail: 'All keys share the same switch calibration curve.',
        });
      }
    }

    // 5. Orphaned / Asymmetric SOCD Pair Check
    const brokenSocd: number[] = [];
    for (const k of boardKeys) {
      const cfg = snapshot.keys[k.keyIdx];
      if (!cfg || cfg.mode !== 7) continue;
      const partner = cfg.socdPartnerIdx !== 0xff ? snapshot.keys[cfg.socdPartnerIdx] : undefined;
      if (!partner || partner.mode !== 7 || partner.socdPartnerIdx !== k.keyIdx) {
        brokenSocd.push(k.keyIdx);
      }
    }
    if (brokenSocd.length > 0) {
      outIssues.push({
        id: 'broken-socd',
        severity: 'critical',
        category: 'Config',
        title: `Incomplete SOCD pairing on ${brokenSocd.length} key${brokenSocd.length === 1 ? '' : 's'}`,
        detail: 'An SOCD key is missing its matching reciprocal partner. Re-pair or unpair it in Advanced Keys.',
        keyIndices: brokenSocd,
      });
    }

    // 6. Hair-trigger + Zero Top Deadzone + High RGB Thermal Drift Advisory
    if (canTopDz) {
      const ultraActUnits = mmToUnits(0.15, unitsPerMm);
      const ultraRtUnits = mmToUnits(0.1, unitsPerMm);
      const ultraZeroDz = magneticKeys
        .filter((k) => {
          const cfg = snapshot.keys[k.keyIdx];
          if (!cfg) return false;
          const ultraLow = cfg.actuationUnits <= ultraActUnits || (cfg.rtEnabled && cfg.rtPressUnits <= ultraRtUnits);
          return ultraLow && cfg.topDeadzoneUnits === 0;
        })
        .map((k) => k.keyIdx);
      const highRgb = snapshot.rgb.mode !== 0 && snapshot.rgb.brightness >= 3 && !s.ledPowerOff;
      if (ultraZeroDz.length > 0 && highRgb) {
        outIssues.push({
          id: 'thermal-drift-risk',
          severity: 'info',
          category: 'Config',
          title: `Ultra-sensitive keys with 0.00 mm top deadzone & bright RGB`,
          detail: `${ultraZeroDz.length} key(s) use ≤ 0.15 mm actuation or ≤ 0.10 mm RT with zero top deadzone while RGB brightness is high. If you notice ghost triggers after warm-up, re-calibrate warm or add 0.05–0.10 mm top deadzone.`,
          keyIndices: ultraZeroDz.slice(0, 8),
        });
      }
    }

    // 7. Deep Hardware Scan Checks (Sensor, Drift, Noise, USB)
    if (deepScan) {
      // 7a. Dead / Rail-saturated sensors
      // 7a. Dead / unseated Hall sensors (only when firmware exposes raw ADC counts)
      if (deepScan.rawAdcAudited) {
        if (deepScan.deadSensors.length > 0) {
          outIssues.push({
            id: 'dead-sensors',
            severity: 'critical',
            category: 'Sensor',
            title: `${deepScan.deadSensors.length} Hall sensor${deepScan.deadSensors.length === 1 ? '' : 's'} out of valid range`,
            detail: `Extremely low/high raw readings (${deepScan.deadSensors
              .slice(0, 4)
              .map((d) => `${d.label}: ${d.adc}`)
              .join(', ')}). Check for an unseated switch, missing magnet, or damaged sensor.`,
            keyIndices: deepScan.deadSensors.map((d) => d.keyIdx),
          });
        }

        // 7b. Outlier resting ADC (swapped polarity / wrong switch)
        if (deepScan.outlierSensors.length > 0) {
          outIssues.push({
            id: 'outlier-sensors',
            severity: 'warn',
            category: 'Sensor',
            title: `${deepScan.outlierSensors.length} switch${deepScan.outlierSensors.length === 1 ? '' : 'es'} with abnormal magnetic baseline`,
            detail: `Board median is ${deepScan.medianAdc} cts, but ${deepScan.outlierSensors
              .slice(0, 4)
              .map((o) => `${o.label} (${o.diff > 0 ? '+' : ''}${o.diff})`)
              .join(', ')} deviate significantly. Check switch seating, pole orientation, or run calibration.`,
            keyIndices: deepScan.outlierSensors.map((o) => o.keyIdx),
            ...(isWireless
              ? {}
              : {
                  actionLabel: 'Calibrate',
                  onAction: onOpenCalibration,
                }),
          });
        }

        if (deepScan.deadSensors.length === 0 && deepScan.outlierSensors.length === 0) {
          outPassed.push({
            id: 'sensors-baseline-ok',
            severity: 'pass',
            category: 'Sensor',
            title: `All ${magneticKeys.length} Hall Sensors Normal`,
            detail: `Uniform magnetic baseline around ${deepScan.medianAdc} cts.`,
          });
        }
      } else {
        outPassed.push({
          id: 'sensors-calibrated-mode',
          severity: 'pass',
          category: 'Sensor',
          title: 'Calibrated Travel Sensor Mode',
          detail:
            'This firmware reports calibrated travel (mm) rather than raw ADC counts — resting drift and link latency were audited instead.',
        });
      }

      // 7c. Resting Travel Drift / Phantom Pre-Travel
      if (deepScan.driftingKeys.length > 0) {
        const worst = deepScan.driftingKeys[0];
        const nearAct = deepScan.driftingKeys.some((d) => d.driftMm >= d.actMm * 0.5 || d.driftMm >= 0.1);
        outIssues.push({
          id: 'resting-drift',
          severity: nearAct ? 'critical' : 'warn',
          category: 'Calibration',
          title: `Resting travel drift on ${deepScan.driftingKeys.length} key${deepScan.driftingKeys.length === 1 ? '' : 's'} (up to ${worst.driftMm.toFixed(2)} mm)`,
          detail: `Untouched keys should read 0.00 mm. Detected ${deepScan.driftingKeys
            .slice(0, 4)
            .map((d) => `${d.label} (${d.driftMm.toFixed(2)} mm)`)
            .join(', ')}. Run Guided Calibration to re-zero the top baseline.`,
          keyIndices: deepScan.driftingKeys.slice(0, 8).map((d) => d.keyIdx),
          ...(isWireless
            ? {}
            : {
                actionLabel: 'Calibrate Now',
                onAction: onOpenCalibration,
              }),
        });
      } else {
        outPassed.push({
          id: 'drift-ok',
          severity: 'pass',
          category: 'Calibration',
          title: 'Zero Resting Drift',
          detail: 'All untouched keys sit cleanly at 0.00 mm.',
        });
      }

      // 7d. Sensor Magnetic Noise vs Rapid Trigger Margin (only when raw ADC counts are available)
      if (deepScan.rawAdcAudited) {
        const severeNoise = deepScan.noisyKeys.filter((n) => n.delta >= 22 || n.rtTight);
        if (severeNoise.length > 0) {
          outIssues.push({
            id: 'sensor-noise-high',
            severity: deepScan.maxJitterCts >= 22 ? 'critical' : 'warn',
            category: 'Sensor',
            title: `Elevated magnetic noise on ${severeNoise.length} key${severeNoise.length === 1 ? '' : 's'} (peak ±${(deepScan.maxJitterCts / 2).toFixed(1)} cts)`,
            detail: `${severeNoise
              .slice(0, 4)
              .map((n) => `${n.label} (±${(n.delta / 2).toFixed(1)} cts ≈ ${n.estMm.toFixed(2)} mm)`)
              .join(', ')}. Noise near your Rapid Trigger sensitivity can cause phantom clicks — try lowering RGB brightness or slightly increasing RT.`,
            keyIndices: severeNoise.slice(0, 8).map((n) => n.keyIdx),
          });
        } else if (deepScan.noisyKeys.length > 0) {
          outIssues.push({
            id: 'sensor-noise-mild',
            severity: 'info',
            category: 'Sensor',
            title: `Mild sensor jitter on ${deepScan.noisyKeys.length} key${deepScan.noisyKeys.length === 1 ? '' : 's'}`,
            detail: `Peak jitter ±${(deepScan.maxJitterCts / 2).toFixed(1)} cts (board avg ±${(deepScan.avgJitterCts / 2).toFixed(1)} cts) — safe for current settings.`,
            keyIndices: deepScan.noisyKeys.slice(0, 6).map((n) => n.keyIdx),
          });
        } else {
          outPassed.push({
            id: 'noise-ok',
            severity: 'pass',
            category: 'Sensor',
            title: `Clean Sensor Floor (±${(deepScan.avgJitterCts / 2).toFixed(1)} cts avg)`,
            detail: `Peak jitter ±${(deepScan.maxJitterCts / 2).toFixed(1)} cts — plenty of margin for Rapid Trigger.`,
          });
        }
      }

      // 7e. Config HID Transport Health (per-packet RTT)
      const rttMaxLimit = isWireless ? 120 : 50;
      const rttAvgLimit = isWireless ? 45 : 20;
      const linkLabel = isWireless
        ? connectionType === 'bt'
          ? 'Bluetooth'
          : '2.4 GHz'
        : 'USB';
      if (deepScan.usbMaxMs > rttMaxLimit || deepScan.usbAvgMs > rttAvgLimit) {
        outIssues.push({
          id: 'usb-latency',
          severity: 'warn',
          category: 'USB',
          title: `Slow ${linkLabel} Config HID responses (avg ${deepScan.usbAvgMs.toFixed(1)} ms/pkt · peak ${deepScan.usbMaxMs.toFixed(1)} ms/pkt)`,
          detail: isWireless
            ? 'Config HID round-trips over the wireless link are elevated. Move closer to the receiver or switch to USB wired for fastest configuration writes.'
            : 'Feature report round-trips on the USB control pipe are unusually slow or retrying. Verify official vendor keyboard software (such as Akko Cloud Driver) is closed and try a rear motherboard port.',
        });
      } else {
        outPassed.push({
          id: 'usb-ok',
          severity: 'pass',
          category: 'USB',
          title: `Stable ${linkLabel} Config Link (${deepScan.usbAvgMs.toFixed(1)} ms/pkt avg)`,
          detail: isWireless
            ? `Peak wireless config HID round-trip ${deepScan.usbMaxMs.toFixed(1)} ms/pkt.`
            : `Peak EP0 control round-trip ${deepScan.usbMaxMs.toFixed(1)} ms/pkt (includes firmware settle delay; separate from keystroke polling).`,
        });
      }
    }

    // Sort issues: critical -> warn -> info
    const rank: Record<Severity, number> = { critical: 0, warn: 1, info: 2, pass: 3 };
    outIssues.sort((a, b) => rank[a.severity] - rank[b.severity]);
    return { issues: outIssues, passed: outPassed };
  }, [snapshot, boardKeys, deepScan, osLayoutMap, onOpenCalibration, onUpdatePollingRate, onUpdateSettings]);

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warnCount = issues.filter((i) => i.severity === 'warn').length;

  const overallState: 'critical' | 'warn' | 'good' =
    criticalCount > 0 ? 'critical' : warnCount > 0 ? 'warn' : 'good';

  const handleCopyReport = async () => {
    const caps = snapshot.info.capabilities;
    const pollDef = POLLING_RATES.find((p) => p.code === snapshot.settings.pollingRateCode);
    const stabSummary =
      snapshot.settings.stabilizerLevel === 0
        ? 'OFF (0.10 mm)'
        : snapshot.settings.stabilizerLevel <= 4
          ? `${snapshot.settings.stabilizerLevel * 25}% (${(0.1 + 0.05 * snapshot.settings.stabilizerLevel).toFixed(2)} mm)`
          : `Lv ${snapshot.settings.stabilizerLevel} (${(0.1 + 0.05 * snapshot.settings.stabilizerLevel).toFixed(2)} mm)`;
    const metaParts = [
      `Board: ${snapshot.info.productName} (ID ${snapshot.info.deviceId})`,
      `Link: ${connectionType.toUpperCase()}`,
      `Firmware: ${snapshot.info.firmwareVersion}`,
      `Profile: P${snapshot.settings.profile + 1}`,
    ];
    if (caps?.supportsPollingRate !== false && !isWireless) {
      metaParts.push(`Polling: ${pollDef?.label ?? '?'}`);
    }
    const tuningParts: string[] = [];
    if (caps?.supportsFalsetouchGuard !== false) {
      tuningParts.push(`Falsetouch Guard: ${snapshot.settings.antiJitter ? 'ON' : 'OFF'}`);
    }
    if (caps?.supportsRtStabilizer !== false) {
      tuningParts.push(`RT Stabilizer: ${stabSummary}`);
    }
    tuningParts.push(`RGB Mode: ${snapshot.rgb.mode} (Br ${snapshot.rgb.brightness})`);
    const lines = [
      `Gauss — Performance Diagnostic Report`,
      metaParts.join(' | '),
      tuningParts.join(' | '),
      deepScan
        ? deepScan.rawAdcAudited
          ? `Deep Scan (${deepScan.samples} samples): Median ADC ${deepScan.medianAdc} cts | Avg Jitter ±${(deepScan.avgJitterCts / 2).toFixed(1)} cts | Max Jitter ±${(deepScan.maxJitterCts / 2).toFixed(1)} cts | Max Resting Drift ${deepScan.maxDriftMm.toFixed(2)} mm | Config HID RTT ${deepScan.usbAvgMs.toFixed(1)} ms/pkt avg / ${deepScan.usbMaxMs.toFixed(1)} ms/pkt peak`
          : `Deep Scan (${deepScan.samples} travel samples): Max Resting Drift ${deepScan.maxDriftMm.toFixed(2)} mm | Config HID RTT ${deepScan.usbAvgMs.toFixed(1)} ms/pkt avg / ${deepScan.usbMaxMs.toFixed(1)} ms/pkt peak`
        : `Deep Hardware Scan: Not run yet`,
      '',
      `Findings (${issues.length}):`,
      ...(issues.length === 0
        ? ['  - No issues detected']
        : issues.map((i) => `  - [${i.severity.toUpperCase()}][${i.category}] ${i.title}: ${i.detail}`)),
      '',
      `Passed (${passed.length}):`,
      ...passed.map((p) => `  - [OK][${p.category}] ${p.title}`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className={`rounded-2xl border p-5 transition-colors ${
        overallState === 'critical'
          ? 'border-red-500/45 bg-gradient-to-b from-red-500/[0.06] to-[#0d1017]'
          : overallState === 'warn'
            ? 'border-amber-500/40 bg-gradient-to-b from-amber-500/[0.05] to-[#0d1017]'
            : 'border-emerald-500/35 bg-gradient-to-b from-emerald-500/[0.05] to-[#0d1017]'
      }`}
    >
      {/* Header Verdict & Scan CTA */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              overallState === 'critical'
                ? 'border-red-500/45 bg-red-500/15 text-red-400'
                : overallState === 'warn'
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-400'
                  : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-400'
            }`}
          >
            {overallState === 'critical' ? (
              <AlertOctagon className="h-5 w-5" />
            ) : overallState === 'warn' ? (
              <ShieldAlert className="h-5 w-5" />
            ) : (
              <ShieldCheck className="h-5 w-5" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-zinc-100">
                Performance Health Check
              </h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  overallState === 'critical'
                    ? 'bg-red-500/20 text-red-300'
                    : overallState === 'warn'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-emerald-500/20 text-emerald-300'
                }`}
              >
                {criticalCount > 0
                  ? `${criticalCount} Issue${criticalCount === 1 ? '' : 's'} Found`
                  : warnCount > 0
                    ? `${warnCount} Warning${warnCount === 1 ? '' : 's'}`
                    : deepScan
                      ? 'All Hardware & Config Checks Passed'
                      : 'Config Healthy'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              {deepScan
                ? `Audited ${magneticKeys.length} magnetic sensors, resting drift, ${deepScan.rawAdcAudited ? 'noise floor, ' : ''}${isWireless ? 'wireless' : 'USB'} latency & firmware settings.`
                : `Live firmware & key-config audit is active. Run a hands-off Deep Scan to check all ${magneticKeys.length} Hall sensors, resting drift, and ${isWireless ? 'wireless' : 'USB'} latency.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyReport}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/80 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
          >
            {copied ? (
              <>
                <ClipboardCheck className="h-3.5 w-3.5 text-emerald-400" /> Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" /> Copy Report
              </>
            )}
          </button>
          <button
            type="button"
            disabled={busy || scanning}
            onClick={() => void handleRunFullAudit()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 active:scale-[0.98] disabled:opacity-40"
          >
            <Stethoscope className="h-3.5 w-3.5" />
            {scanning ? 'Running Health Check…' : deepScan ? 'Re-Run Full Health Check' : 'Run Full Health Check'}
          </button>
        </div>
      </div>

      {/* Progress Bar while Deep Scan is Running */}
      {scanning && (
        <div className="animate-menu-in mb-4 rounded-xl border border-amber-500/35 bg-zinc-950/80 p-3">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="font-medium text-amber-200">
              Hands off keyboard — {scanStage}
            </span>
            <span className="font-mono font-bold text-amber-300">{scanProgress}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-amber-400 transition-all duration-100"
              style={{ width: `${scanProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* Deep Scan Quick Telemetry Strip */}
      {deepScan && !scanning && (
        <div className="animate-panel-in mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/75 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Max Resting Drift</div>
            <div
              className={`mt-0.5 font-mono text-sm font-bold ${
                deepScan.maxDriftMm < 0.04
                  ? 'text-emerald-300'
                  : deepScan.maxDriftMm < 0.1
                    ? 'text-amber-300'
                    : 'text-red-400'
              }`}
            >
              {deepScan.maxDriftMm.toFixed(2)} mm
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/75 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Sensor Noise (Avg / Max)</div>
            <div
              className={`mt-0.5 font-mono text-sm font-bold ${
                deepScan.maxJitterCts <= 10
                  ? 'text-emerald-300'
                  : deepScan.maxJitterCts <= 20
                    ? 'text-amber-300'
                    : 'text-red-400'
              }`}
            >
              ±{(deepScan.avgJitterCts / 2).toFixed(1)} / ±{(deepScan.maxJitterCts / 2).toFixed(1)} cts
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/75 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Baseline Median</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-zinc-200">
              {deepScan.medianAdc} cts
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/75 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Config HID RTT / Pkt</div>
            <div
              className={`mt-0.5 font-mono text-sm font-bold ${
                deepScan.usbMaxMs <= 50 && deepScan.usbAvgMs <= 20 ? 'text-sky-300' : 'text-amber-300'
              }`}
            >
              {deepScan.usbAvgMs.toFixed(1)} / {deepScan.usbMaxMs.toFixed(1)} ms
            </div>
          </div>
        </div>
      )}

      {/* Actionable Issues & Advisories */}
      {issues.length > 0 && (
        <div className="mb-3 space-y-2">
          {issues.map((item) => {
            const tone =
              item.severity === 'critical'
                ? 'border-red-500/40 bg-red-500/[0.08]'
                : item.severity === 'warn'
                  ? 'border-amber-500/35 bg-amber-500/[0.07]'
                  : 'border-sky-500/30 bg-sky-500/[0.06]';
            const iconColor =
              item.severity === 'critical'
                ? 'text-red-400'
                : item.severity === 'warn'
                  ? 'text-amber-400'
                  : 'text-sky-400';
            return (
              <div
                key={item.id}
                className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${tone}`}
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  {item.severity === 'critical' ? (
                    <AlertOctagon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
                  ) : item.severity === 'warn' ? (
                    <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
                  ) : (
                    <Info className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-zinc-100">{item.title}</span>
                      <span className="rounded bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-zinc-400">
                        {item.category}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-300/90">
                      {item.detail}
                    </p>
                    {item.keyIndices && item.keyIndices.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        <span className="text-[10px] text-zinc-500">Inspect key:</span>
                        {item.keyIndices.map((kIdx) => (
                          <button
                            key={kIdx}
                            type="button"
                            onClick={() => onInspectKey(kIdx)}
                            className="rounded-md border border-zinc-700/80 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-200 transition hover:border-amber-400 hover:text-amber-200"
                          >
                            {labelFor(kIdx)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {item.actionLabel && item.onAction && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={item.onAction}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-bold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-40"
                  >
                    <Wrench className="h-3 w-3" /> {item.actionLabel}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Passed Checks Pill Strip */}
      <div className="flex flex-wrap items-center gap-1.5">
        {passed.map((p) => (
          <span
            key={p.id}
            title={p.detail}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.07] px-2.5 py-1 text-[11px] font-medium text-emerald-300/95"
          >
            <Check className="h-3 w-3 text-emerald-400" />
            {p.title}
          </span>
        ))}
        {!deepScan && (
          <span className="inline-flex items-center gap-1 rounded-lg border border-dashed border-zinc-700 bg-zinc-950/60 px-2.5 py-1 text-[11px] text-zinc-500">
            <CheckCircle2 className="h-3 w-3 text-zinc-600" />
            Hardware sensor &amp; drift checks pending scan
          </span>
        )}
      </div>
    </div>
  );
};
