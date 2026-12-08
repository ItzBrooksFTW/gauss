import React, { useEffect, useId, useRef, useState } from 'react';
import { formatUnitsMm, mmToUnits, unitsToMm } from '../data/ukIsoLayout';

interface SwitchVisualizerProps {
  keyId?: number | string;
  keyLabel: string;
  actuationUnits: number;
  releaseUnits: number;
  rtEnabled: boolean;
  rtPressUnits: number;
  rtReleaseUnits: number;
  topDeadzoneUnits: number;
  bottomDeadzoneUnits: number;
  liveTravelUnits: number;
  /** Real hardware key state from OS keydown/keyup; undefined when unavailable (simulator/unfocused/non-OS key) */
  hardwareActuated?: boolean;
  /** Falsetouch Guard (+0xE3): clamps actuation >= 0.30 mm and RT/bottom deadzone >= RT Stabilizer floor */
  antiJitter?: boolean;
  /** RT Stabilizer Filter level (+0xE5): floor = 0.10 + 0.05 * level mm */
  stabilizerLevel?: number;
  maxTravelMm?: number;
  unitsPerMm?: number;
  supportsTopDeadzone?: boolean;
  supportsFalsetouchGuard?: boolean;
  supportsRtStabilizer?: boolean;
  autoDetected?: boolean;
  waitingForKey?: boolean;
  disabled?: boolean;
  /** True when the visualized key is set to Mechanical Switch mode (0x07) */
  isMechanical?: boolean;
}

interface TriggerState {
  active: boolean;
  rtArmed: boolean;
  passedRel: boolean;
  waitReset: boolean;
  peakMm: number;
  valleyMm: number;
}

/**
 * Wide, Gauss-styled Hall-effect MX switch cross-section:
 * - Dark anodized charcoal/zinc housing with smoked-glass LED diffuser & translucent right arch
 * - Wide stepped titanium-graphite stem (lights amber on trigger) cradling a brushed-chrome
 *   cylindrical Neodymium magnet descending cleanly into the recessed central well
 * - Sectioned brushed-steel coil spring inside the left & right spring channels
 * - Flat base seated directly onto the PCB with an SOT-23 Hall sensor IC & live flux lines
 */
export const SwitchVisualizer: React.FC<SwitchVisualizerProps> = React.memo(({
  keyId,
  keyLabel,
  actuationUnits,
  releaseUnits,
  rtEnabled,
  rtPressUnits,
  rtReleaseUnits,
  topDeadzoneUnits,
  bottomDeadzoneUnits,
  liveTravelUnits,
  hardwareActuated,
  antiJitter = false,
  stabilizerLevel = 0,
  maxTravelMm = 3.4,
  unitsPerMm = 200,
  supportsTopDeadzone = true,
  supportsFalsetouchGuard = true,
  supportsRtStabilizer = true,
  autoDetected = false,
  waitingForKey = false,
  disabled = false,
  isMechanical = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const [testMm, setTestMm] = useState(0);

  const minStepMm = Math.max(0.001, 1 / unitsPerMm);
  const actMm = unitsToMm(actuationUnits, unitsPerMm);
  const relMm = unitsToMm(releaseUnits, unitsPerMm);
  const rtPressMm = Math.max(minStepMm, unitsToMm(rtPressUnits, unitsPerMm));
  const rtRelMm = Math.max(minStepMm, unitsToMm(rtReleaseUnits, unitsPerMm));
  const topDzMm = supportsTopDeadzone ? unitsToMm(topDeadzoneUnits, unitsPerMm) : 0;
  const botDzMm = unitsToMm(bottomDeadzoneUnits, unitsPerMm);

  const liveMm = liveTravelUnits > 0 ? unitsToMm(liveTravelUnits, unitsPerMm) : testMm;
  const clampedMm = Math.min(maxTravelMm, Math.max(0, liveMm));
  const frac = clampedMm / maxTravelMm;

  // True Hall-effect actuation + Rapid Trigger state machine
  const trigRef = useRef<TriggerState>({
    active: false,
    rtArmed: false,
    passedRel: false,
    waitReset: false,
    peakMm: 0,
    valleyMm: 0,
  });

  useEffect(() => {
    trigRef.current = {
      active: false,
      rtArmed: false,
      passedRel: false,
      waitReset: false,
      peakMm: 0,
      valleyMm: 0,
    };
    setTestMm(0);
  }, [keyId, keyLabel, rtEnabled]);

  // Exact V509 firmware thresholds (FUN_0800f2f4)
  const guardActive = supportsFalsetouchGuard && antiJitter;
  const stabFloorMm = supportsRtStabilizer ? 0.1 + 0.05 * Math.max(0, stabilizerLevel) : 0;
  const configuredPressMm = Math.min(maxTravelMm, actMm + topDzMm);
  const effectivePressMm = guardActive
    ? Math.min(maxTravelMm, Math.max(0.3, configuredPressMm))
    : configuredPressMm;
  const effectiveRtPressMm = guardActive ? Math.max(stabFloorMm, rtPressMm) : rtPressMm;
  const effectiveRtRelMm = guardActive ? Math.max(stabFloorMm, rtRelMm) : rtRelMm;
  const effectiveBotDzMm = guardActive ? Math.max(stabFloorMm, botDzMm) : botDzMm;
  const guardClampingAct = Boolean(guardActive && configuredPressMm < 0.3);
  const relMarkerMm = Math.min(maxTravelMm, relMm + topDzMm);
  const effectiveBottomMm = Math.max(effectivePressMm, maxTravelMm - effectiveBotDzMm);
  const rtTopResetMm = Math.min(effectivePressMm, topDzMm + 0.1);

  const isPreviewDragging = testMm > 0;
  const useLiveHw = hardwareActuated !== undefined && !isPreviewDragging;

  const st = trigRef.current;
  if (useLiveHw) {
    // Live hardware mode: actuation comes directly from real OS keydown/keyup sent by the keyboard.
    // Track peak/valley around real edges only to render RT RELEASED and the dynamic RT guide line.
    if (clampedMm < (rtEnabled ? rtTopResetMm : Math.max(0.01, topDzMm)) && !hardwareActuated) {
      st.rtArmed = false;
      st.passedRel = false;
      st.waitReset = false;
      st.peakMm = 0;
      st.valleyMm = 0;
    } else if (hardwareActuated && !st.active) {
      st.rtArmed = rtEnabled;
      st.peakMm = clampedMm;
      st.valleyMm = clampedMm;
    } else if (!hardwareActuated && st.active) {
      st.valleyMm = clampedMm;
    } else if (hardwareActuated) {
      if (clampedMm > st.peakMm) st.peakMm = clampedMm;
    } else if (rtEnabled && st.rtArmed) {
      if (clampedMm < st.valleyMm) st.valleyMm = clampedMm;
    }
    st.active = hardwareActuated;
  } else if (clampedMm < (rtEnabled ? rtTopResetMm : Math.max(0.01, topDzMm))) {
    st.active = false;
    st.rtArmed = false;
    st.passedRel = false;
    st.waitReset = false;
    st.peakMm = 0;
    st.valleyMm = 0;
  } else if (!rtEnabled) {
    st.rtArmed = false;
    if (relMarkerMm <= effectivePressMm) {
      st.passedRel = false;
      st.waitReset = false;
      if (!st.active && clampedMm >= effectivePressMm) {
        st.active = true;
      } else if (st.active && clampedMm < relMarkerMm) {
        st.active = false;
      }
    } else {
      if (clampedMm < effectivePressMm) {
        st.waitReset = false;
      }
      if (!st.active) {
        if (!st.waitReset && clampedMm >= effectivePressMm) {
          st.active = true;
          st.passedRel = clampedMm >= relMarkerMm;
        }
      } else {
        if (clampedMm >= relMarkerMm) {
          st.passedRel = true;
        }
        if ((st.passedRel && clampedMm < relMarkerMm) || (!st.passedRel && clampedMm < effectivePressMm)) {
          st.active = false;
          st.passedRel = false;
          st.waitReset = clampedMm >= effectivePressMm;
        }
      }
    }
  } else {
    if (!st.rtArmed) {
      if (clampedMm >= effectivePressMm) {
        st.rtArmed = true;
        st.active = true;
        st.peakMm = clampedMm;
        st.valleyMm = clampedMm;
      }
    } else if (clampedMm >= effectiveBottomMm) {
      st.active = true;
      if (clampedMm > st.peakMm) st.peakMm = clampedMm;
    } else if (st.active) {
      if (clampedMm > st.peakMm) {
        st.peakMm = clampedMm;
      }
      if (clampedMm <= st.peakMm - effectiveRtRelMm) {
        st.active = false;
        st.valleyMm = clampedMm;
      }
    } else {
      if (clampedMm < st.valleyMm) {
        st.valleyMm = clampedMm;
      }
      if (clampedMm >= st.valleyMm + effectiveRtPressMm) {
        st.active = true;
        st.peakMm = clampedMm;
      }
    }
  }

  const isActuated = useLiveHw ? hardwareActuated : st.active;
  const isRtReset = rtEnabled && st.rtArmed && !isActuated;
  const dynamicRtThresholdMm =
    rtEnabled && st.rtArmed
      ? isActuated
        ? Math.max(rtTopResetMm, st.peakMm - effectiveRtRelMm)
        : Math.min(effectiveBottomMm, st.valleyMm + effectiveRtPressMm)
      : null;

  // === Wide Gauss Hall-Effect Switch Geometry (cx = 79, width = 132 px, max travel = 25 px) ===
  const strokePx = frac * 25;

  // Brushed-steel helical spring sectioned inside left (x=52) & right (x=106) vertical channels
  const springTopY = 76 + strokePx;
  const springBotY = 156;
  const coilCount = 9;
  const springSpan = Math.max(24, springBotY - springTopY);
  const coilStep = springSpan / (coilCount - 1);
  const springYs: number[] = [];
  for (let i = 0; i < coilCount; i++) {
    springYs.push(springTopY + i * coilStep);
  }

  const magnetBotY = 131 + strokePx;
  const fluxStrength = 0.22 + frac * 0.72;
  const accentStroke = isActuated ? '#f59e0b' : '#38bdf8';
  const accentBright = isActuated ? '#fde047' : '#bae6fd';

  // Right-side precision millimeter ruler
  const rulerTop = 32;
  const rulerH = 144;
  const mmToY = (mm: number) =>
    rulerTop + (Math.min(maxTravelMm, Math.max(0, mm)) / maxTravelMm) * rulerH;

  const configuredActY = mmToY(configuredPressMm);
  const actY = mmToY(effectivePressMm);
  const relY = mmToY(relMarkerMm);
  const curY = mmToY(clampedMm);
  const dynRtY = dynamicRtThresholdMm !== null ? mmToY(dynamicRtThresholdMm) : null;
  const rtTopY = mmToY(rtTopResetMm);
  const topDzH = Math.max(0, mmToY(topDzMm) - rulerTop);
  const botDzY = mmToY(maxTravelMm - effectiveBotDzMm);
  const botDzH = Math.max(0, rulerTop + rulerH - botDzY);

  const statusText = isMechanical
    ? hardwareActuated
      ? 'TRIGGERED'
      : 'MX CONTACT'
    : isActuated
      ? 'TRIGGERED'
      : isRtReset
        ? 'RT RELEASED'
        : clampedMm > 0.02
          ? 'TRAVELING'
          : 'HALL READY';

  return (
    <div
      className={`flex flex-col justify-between rounded-2xl border border-zinc-800/80 bg-[#0b0e14] p-4 transition-opacity ${
        disabled ? 'opacity-50 grayscale-[30%]' : ''
      }`}
    >
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[11px] font-semibold text-zinc-200">Switch Travel</span>
        <span
          title={
            autoDetected
              ? 'Auto-detected live key — click a key above to tune'
              : waitingForKey
                ? 'Press any physical key to test live travel, or click a key above to tune'
                : undefined
          }
          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
            autoDetected
              ? 'border-sky-500/35 bg-sky-500/10 text-sky-300'
              : waitingForKey
                ? 'border-zinc-800 bg-zinc-950 text-zinc-400'
                : 'border-zinc-800 bg-zinc-950 text-amber-300'
          }`}
        >
          {autoDetected && <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />}
          {keyLabel}
        </span>
      </div>

      <svg viewBox="0 0 242 222" className="mx-auto h-56 w-full">
        <defs>
          {/* Matte anodized graphite POM stem (illuminates warm Gauss amber when triggered) */}
          <linearGradient id={`${uid}-stem`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={isActuated ? '#92400e' : '#232834'} />
            <stop offset="28%" stopColor={isActuated ? '#d97706' : '#3d4558'} />
            <stop offset="68%" stopColor={isActuated ? '#f59e0b' : '#313849'} />
            <stop offset="100%" stopColor={isActuated ? '#78350f' : '#1e222d'} />
          </linearGradient>

          {/* Dark anodized aluminum/nylon bottom housing matching Gauss chassis */}
          <linearGradient id={`${uid}-bot`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#232836" />
            <stop offset="55%" stopColor="#171b24" />
            <stop offset="100%" stopColor="#10131a" />
          </linearGradient>

          {/* Frosted smoked-glass LED diffuser on left */}
          <linearGradient id={`${uid}-diffuser`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e4e4e7" stopOpacity="0.34" />
            <stop offset="55%" stopColor="#a1a1aa" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#52525b" stopOpacity="0.08" />
          </linearGradient>

          {/* Smoked dark polycarbonate top arch on right */}
          <linearGradient id={`${uid}-top-glass`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#525b70" stopOpacity="0.52" />
            <stop offset="55%" stopColor="#2d3444" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#1e2430" stopOpacity="0.62" />
          </linearGradient>

          {/* Brushed-chrome cylindrical Neodymium magnet */}
          <linearGradient id={`${uid}-chrome`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#525b6e" />
            <stop offset="20%" stopColor="#cbd5e1" />
            <stop offset="40%" stopColor="#f8fafc" />
            <stop offset="60%" stopColor="#d4dce8" />
            <stop offset="82%" stopColor="#7c879c" />
            <stop offset="100%" stopColor="#3f4656" />
          </linearGradient>

          {/* Brushed steel wire cross-section dot for sectioned spring */}
          <radialGradient id={`${uid}-steel-dot`} cx="35%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#f4f4f5" />
            <stop offset="55%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#3f4656" />
          </radialGradient>

          {/* Magnetic field glow */}
          <radialGradient id={`${uid}-flux`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={accentStroke} stopOpacity={0.52 * fluxStrength} />
            <stop offset="55%" stopColor={accentStroke} stopOpacity={0.18 * fluxStrength} />
            <stop offset="100%" stopColor={accentStroke} stopOpacity="0" />
          </radialGradient>

          {/* Dark matte PCB substrate */}
          <linearGradient id={`${uid}-pcb`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#181c24" />
            <stop offset="100%" stopColor="#0d1017" />
          </linearGradient>
        </defs>

        {/* ============================================================ */}
        {/* LEFT: WIDE GAUSS-STYLED HALL-EFFECT MX SWITCH CROSS-SECTION  */}
        {/* ============================================================ */}

        {/* --- 1. Deep Recessed Interior Chamber Backplate --- */}
        <path d="M 22 104 L 136 104 L 130 160 L 28 160 Z" fill="#080a0f" />
        <rect x="46" y="68" width="66" height="38" fill="#07090e" />

        {/* --- 2. Smoked-Glass Left LED Diffuser & Right Polycarbonate Arch --- */}
        <g>
          {/* Left frosted smoked-glass LED diffuser prism */}
          <path
            d="M 41 68 L 46 68 L 46 156 L 26 156 L 26 104 L 17.5 104 L 37.5 71 C 38.6 69 39.8 68 41 68 Z"
            fill={`url(#${uid}-diffuser)`}
            stroke="rgba(228, 228, 231, 0.24)"
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
          {/* Subtle glass bevel sheen along left diffuser slope */}
          <line
            x1="39.5"
            y1="71.5"
            x2="22"
            y2="101"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          {/* Thin smoked polycarbonate top-housing divider on left of spring */}
          <rect
            x="44.5"
            y="67.5"
            width="3.5"
            height="37"
            rx="0.7"
            fill={`url(#${uid}-top-glass)`}
            stroke="#525b70"
            strokeWidth="0.75"
          />

          {/* Right smoked polycarbonate arched top housing with open hollow cutout */}
          <path
            d="M 110 67.5 L 125 67.5 C 131.5 67.5 135 71 136.5 78 L 142.5 104 L 110 104 Z M 114.5 73.5 L 114.5 95 L 129.5 95 L 129.5 79.5 C 129.5 76 127.5 73.5 123.5 73.5 Z"
            fill={`url(#${uid}-top-glass)`}
            fillRule="evenodd"
            stroke="#525b70"
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
          {/* Subtle glass tint inside right arch window */}
          <path
            d="M 114.5 73.5 L 123.5 73.5 C 127.5 73.5 129.5 76 129.5 79.5 L 129.5 95 L 114.5 95 Z"
            fill="rgba(148, 163, 184, 0.06)"
          />
        </g>

        {/* --- 3. Back Coils of Brushed-Steel Helical Spring --- */}
        <g>
          {springYs.map((y, idx) => (
            <g key={`coil-bg-${idx}`}>
              <line
                x1="49.5"
                y1={y.toFixed(1)}
                x2="57.5"
                y2={(y + 2.0).toFixed(1)}
                stroke="#363d4d"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
              <line
                x1="100.5"
                y1={(y - 1.5).toFixed(1)}
                x2="108.5"
                y2={(y + 0.5).toFixed(1)}
                stroke="#363d4d"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
            </g>
          ))}
        </g>

        {/* --- 4. Live Magnetic Flux Field Inside Central Bottom-Out Well --- */}
        <g fill="none" stroke={accentStroke} strokeLinecap="round">
          <path
            d={`M 71 ${magnetBotY.toFixed(1)} C 63 ${((magnetBotY + 161) * 0.5).toFixed(1)} 64 158 71 161`}
            strokeWidth="1.05"
            strokeOpacity={(0.26 + frac * 0.65).toFixed(2)}
            strokeDasharray="2 2"
          />
          <path
            d={`M 87 ${magnetBotY.toFixed(1)} C 95 ${((magnetBotY + 161) * 0.5).toFixed(1)} 94 158 87 161`}
            strokeWidth="1.05"
            strokeOpacity={(0.26 + frac * 0.65).toFixed(2)}
            strokeDasharray="2 2"
          />
          <line
            x1="79"
            y1={magnetBotY.toFixed(1)}
            x2="79"
            y2="161"
            strokeWidth="1.2"
            strokeOpacity={(0.32 + frac * 0.65).toFixed(2)}
            strokeDasharray="2 2"
          />
        </g>

        {/* --- 5. Moving Unified Stem + Spring Shoulders + Wide Brushed-Chrome Magnet --- */}
        <g transform={`translate(0, ${strokePx.toFixed(1)})`} style={{ willChange: 'transform' }}>
          {/* Wide unified POM stem + stepped spring-seat shoulders + magnet cradle */}
          <path
            d="M 61 31 L 63 29 L 95 29 L 97 31 L 97 62 L 104 62 L 108 66 L 108 73.5 L 101.5 73.5 L 101.5 131 L 94 131 L 94 96.5 L 64 96.5 L 64 131 L 56.5 131 L 56.5 73.5 L 50 73.5 L 50 66 L 54 62 L 61 62 L 61 47 L 59.5 47 L 59.5 36.5 L 61 36.5 Z"
            fill={`url(#${uid}-stem)`}
            stroke={isActuated ? '#fbbf24' : '#525b70'}
            strokeWidth="1"
            strokeLinejoin="round"
          />
          {/* Subtle machined top stem highlight */}
          <line x1="64" y1="30.8" x2="94" y2="30.8" stroke="rgba(255,255,255,0.22)" strokeWidth="1.1" />
          {/* Subtle MX cross rib indicators on stem top */}
          <line x1="72" y1="30" x2="72" y2="60" stroke="rgba(9,11,16,0.42)" strokeWidth="1" />
          <line x1="86" y1="30" x2="86" y2="60" stroke="rgba(9,11,16,0.42)" strokeWidth="1" />

          {/* Large Brushed-Chrome Cylindrical Neodymium Magnet dead-center in stem */}
          <rect
            x="64.5"
            y="97.5"
            width="29"
            height="33"
            rx="2.2"
            fill={`url(#${uid}-chrome)`}
            stroke={isActuated ? '#f59e0b' : '#3b4254'}
            strokeWidth="1.05"
          />
          {/* Crisp top & bottom cylindrical metallic bevels */}
          <line x1="66" y1="99.2" x2="92" y2="99.2" stroke="rgba(255,255,255,0.7)" strokeWidth="1" />
          <line x1="66" y1="129" x2="92" y2="129" stroke={isActuated ? 'rgba(245,158,11,0.7)' : 'rgba(56,189,248,0.55)'} strokeWidth="1.3" />
        </g>

        {/* --- 6. Sectioned Brushed-Steel Spring Wire Cross-Section Dots --- */}
        <g>
          {springYs.map((y, idx) => (
            <g key={`coil-dot-${idx}`}>
              <circle
                cx="52"
                cy={y.toFixed(1)}
                r="1.85"
                fill={`url(#${uid}-steel-dot)`}
                stroke="#181b23"
                strokeWidth="0.5"
              />
              <circle
                cx="106"
                cy={y.toFixed(1)}
                r="1.85"
                fill={`url(#${uid}-steel-dot)`}
                stroke="#181b23"
                strokeWidth="0.5"
              />
            </g>
          ))}
        </g>

        {/* --- 7. Bottom Housing Sectioned Walls, Partitions & Flat Base (No Bottom Pin) --- */}
        <g>
          {/* Left outer tapered wall + plate retention barb */}
          <path
            d="M 13 106.5 L 16.5 104 L 26 104 L 26 164 L 21 164 L 18 142 L 15 134.5 L 17.5 132 L 13 109.5 Z"
            fill={`url(#${uid}-bot)`}
            stroke="#3f4759"
            strokeWidth="1"
            strokeLinejoin="round"
          />
          {/* Right outer tapered wall + plate retention barb */}
          <path
            d="M 145 106.5 L 141.5 104 L 132 104 L 132 164 L 137 164 L 140 142 L 143 134.5 L 140.5 132 L 145 109.5 Z"
            fill={`url(#${uid}-bot)`}
            stroke="#3f4759"
            strokeWidth="1"
            strokeLinejoin="round"
          />
          {/* Left internal divider wall (between LED diffuser pocket and left spring channel) */}
          <rect x="43" y="104" width="4.5" height="58" fill={`url(#${uid}-bot)`} stroke="#384052" strokeWidth="0.8" />
          {/* Left magnet-well guide wall */}
          <rect x="54.7" y="104" width="1.8" height="56" fill="#232936" />
          {/* Right magnet-well guide wall */}
          <rect x="101.5" y="104" width="1.8" height="56" fill="#232936" />
          {/* Right internal divider wall (between right spring channel and right cavity) */}
          <rect x="110.5" y="104" width="4.5" height="58" fill={`url(#${uid}-bot)`} stroke="#384052" strokeWidth="0.8" />
          {/* Small inner rib inside right cavity */}
          <rect x="117" y="124" width="2.8" height="36" fill="#232936" />

          {/* Clean flat bottom housing floor sitting flush on PCB */}
          <rect
            x="21"
            y="159.5"
            width="116"
            height="5.5"
            rx="1.2"
            fill={`url(#${uid}-bot)`}
            stroke="#3f4759"
            strokeWidth="0.95"
          />
        </g>

        {/* --- 8. Continuous Matte-Dark PCB + SOT-23 Hall Effect Sensor IC --- */}
        <g>
          <rect
            x="10"
            y="166.5"
            width="138"
            height="11"
            rx="2.5"
            fill={`url(#${uid}-pcb)`}
            stroke="#2a3140"
            strokeWidth="1"
          />
          {/* Subtle PCB copper trace accent */}
          <line x1="16" y1="172" x2="54" y2="172" stroke="#272e3d" strokeWidth="1" />
          <line x1="104" y1="172" x2="142" y2="172" stroke="#272e3d" strokeWidth="1" />

          {/* Magnetic flux radial aura */}
          <ellipse
            cx="79"
            cy="167.5"
            rx={19 + frac * 15}
            ry={9 + frac * 8}
            fill={`url(#${uid}-flux)`}
          />
          {/* SMD solder pads + SOT-23 Hall Effect Sensor IC directly beneath magnet */}
          <rect x="61" y="167.5" width="5" height="3.2" rx="0.6" fill="#71717a" />
          <rect x="92" y="167.5" width="5" height="3.2" rx="0.6" fill="#71717a" />
          <rect
            x="66"
            y="165.5"
            width="26"
            height="7.5"
            rx="1.8"
            fill="#090b10"
            stroke={accentStroke}
            strokeWidth="1.25"
          />
          <circle cx="79" cy="169.2" r="1.7" fill={accentBright} />
        </g>

        {/* --- 9. Live Hall Status Pill --- */}
        <g>
          <rect
            x="33"
            y="191"
            width="92"
            height="20"
            rx="10"
            fill={isActuated ? 'rgba(245, 158, 11, 0.14)' : 'rgba(13, 16, 23, 0.95)'}
            stroke={
              isActuated
                ? 'rgba(245, 158, 11, 0.55)'
                : isRtReset
                  ? 'rgba(56, 189, 248, 0.45)'
                  : '#272c38'
            }
            strokeWidth="1"
          />
          <circle
            cx="45"
            cy="201"
            r="2.6"
            fill={isActuated ? '#fbbf24' : isRtReset ? '#38bdf8' : clampedMm > 0.02 ? '#38bdf8' : '#52525b'}
          />
          <text
            x="83"
            y="203.8"
            textAnchor="middle"
            fill={isActuated ? '#fde68a' : isRtReset ? '#7dd3fc' : '#a1a1aa'}
            fontSize="7.6"
            fontFamily="monospace"
            fontWeight="700"
          >
            {statusText}
          </text>
        </g>

        {/* ============================================================ */}
        {/* RIGHT: PRECISION MILLIMETER TRAVEL GAUGE                     */}
        {/* ============================================================ */}
        <g>
          <text x="184" y="21" textAnchor="middle" fill="#71717a" fontSize="7.5" fontFamily="monospace" fontWeight="600">
            MM
          </text>

          {/* Track shell */}
          <rect
            x="175"
            y={rulerTop}
            width="18"
            height={rulerH}
            rx="5"
            fill="#0e121a"
            stroke="#272e3e"
            strokeWidth="1"
          />

          {/* Top deadzone */}
          {topDzH > 0 && (
            <rect x="176" y={rulerTop + 1} width="16" height={topDzH} rx="3" fill="rgba(52, 211, 153, 0.28)" />
          )}

          {/* Bottom deadzone */}
          {botDzH > 0 && (
            <rect x="176" y={botDzY} width="16" height={Math.max(1, botDzH - 1)} rx="3" fill="rgba(52, 211, 153, 0.28)" />
          )}

          {/* Continuous Rapid Trigger active zone */}
          {rtEnabled && (
            <rect
              x="176"
              y={rtTopY}
              width="16"
              height={Math.max(2, botDzY - rtTopY)}
              fill="rgba(56, 189, 248, 0.16)"
            />
          )}

          {/* Live travel depth fill bar */}
          {clampedMm > 0 && (
            <rect
              x="176"
              y={rulerTop + 1}
              width="16"
              height={Math.max(2, curY - rulerTop - 1)}
              rx="3"
              fill={isActuated ? 'rgba(245, 158, 11, 0.58)' : 'rgba(56, 189, 248, 0.48)'}
            />
          )}

          {/* Fine half-mm and whole-mm ruler scale (behind active threshold markers) */}
          {(() => {
            const ticks: { mm: number; major: boolean }[] = [];
            for (let m = 0; m < maxTravelMm - 0.15; m += 0.5) {
              ticks.push({ mm: m, major: Number.isInteger(m) });
            }
            ticks.push({ mm: maxTravelMm, major: true });
            return ticks.map(({ mm: m, major: isMajor }) => {
              const y = mmToY(m);
              return (
                <g key={m}>
                  <line
                    x1="196"
                    y1={y}
                    x2={isMajor ? 202 : 199}
                    y2={y}
                    stroke={isMajor ? '#525b70' : '#2f3646'}
                    strokeWidth={isMajor ? '1.1' : '0.9'}
                  />
                  {isMajor && (
                    <text x="206" y={y + 2.7} fill="#8a94a8" fontSize="7.8" fontFamily="monospace">
                      {m.toFixed(1)}
                    </text>
                  )}
                </g>
              );
            });
          })()}

          {/* Configured actuation ghost line when Falsetouch Guard clamps it to >= 0.30 mm */}
          {guardClampingAct && (
            <line
              x1="171"
              y1={configuredActY}
              x2="197"
              y2={configuredActY}
              stroke="rgba(245, 158, 11, 0.4)"
              strokeWidth="1.2"
              strokeDasharray="2 2"
            />
          )}

          {/* Actuation point marker (amber arrow + crisp line) */}
          <line x1="169" y1={actY} x2="198" y2={actY} stroke="#f59e0b" strokeWidth="2" />
          <polygon
            points={`166,${actY - 3.2} 172,${actY} 166,${actY + 3.2}`}
            fill="#f59e0b"
          />

          {/* Separate release marker (when RT off & release != actuation; above actuation line so it's never occluded) */}
          {!rtEnabled && Math.abs(relMm - actMm) >= minStepMm * 0.5 && (
            <line x1="171" y1={relY} x2="197" y2={relY} stroke="#34d399" strokeWidth="1.6" strokeDasharray="2 2" />
          )}

          {/* Dynamic Rapid Trigger release/re-press threshold */}
          {dynRtY !== null && (
            <g>
              <line
                x1="170"
                y1={dynRtY}
                x2="197"
                y2={dynRtY}
                stroke={isActuated ? '#38bdf8' : '#fbbf24'}
                strokeWidth="1.8"
                strokeDasharray="3 2"
              />
              <circle cx="197" cy={dynRtY} r="2.3" fill={isActuated ? '#38bdf8' : '#fbbf24'} />
            </g>
          )}

          {/* Live current depth needle (topmost marker) */}
          {clampedMm > 0.01 && (
            <line
              x1="174"
              y1={curY}
              x2="194"
              y2={curY}
              stroke="#ffffff"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          )}

          {/* Live mm readout below gauge */}
          <text
            x="184"
            y="204"
            textAnchor="middle"
            fill={isActuated ? '#fbbf24' : '#7dd3fc'}
            fontSize="8.5"
            fontFamily="monospace"
            fontWeight="700"
          >
            {formatUnitsMm(mmToUnits(clampedMm, unitsPerMm), false, unitsPerMm)}mm
          </text>
        </g>
      </svg>

      {/* Interactive Test-Press Preview Slider */}
      <div className="mb-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-2.5 py-2">
        <div className="mb-1 flex items-center justify-between text-[10px]">
          <span className="text-zinc-500">
            {isMechanical
              ? 'MX Mechanical Contact'
              : useLiveHw && (liveTravelUnits > 0 || hardwareActuated)
                ? 'Live HID'
                : liveTravelUnits > 0
                  ? 'Live Key Depth'
                  : waitingForKey
                    ? 'Press any key to test'
                    : 'Preview Press'}
          </span>
          <span className={`font-mono font-semibold tabular-nums ${isMechanical ? 'text-amber-300' : 'text-sky-300'}`}>
            {isMechanical ? 'Fixed' : `${formatUnitsMm(mmToUnits(clampedMm, unitsPerMm), false, unitsPerMm)} mm`}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={maxTravelMm}
          step={minStepMm}
          disabled={disabled || waitingForKey || isMechanical}
          value={isMechanical ? 0 : clampedMm}
          onChange={(e) => setTestMm(Number(e.target.value))}
          onPointerUp={() => setTestMm(0)}
          className="studio-slider sky w-full disabled:opacity-40"
        />
      </div>

      {/* Compact Metrics Grid */}
      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/80 px-2 py-1.5">
          <div className="text-zinc-500">
            {isMechanical ? 'Switch Mode' : guardClampingAct ? 'Actuation (Guard)' : 'Actuation'}
          </div>
          <div className="font-mono font-bold tabular-nums text-amber-400">
            {isMechanical
              ? 'Mechanical'
              : guardClampingAct
                ? `${formatUnitsMm(actuationUnits, false, unitsPerMm)} → 0.30 mm`
                : `${formatUnitsMm(actuationUnits, false, unitsPerMm)} mm`}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/80 px-2 py-1.5">
          <div className="text-zinc-500">
            {isMechanical
              ? 'Hall Sensor'
              : rtEnabled
                ? 'Rapid Trigger'
                : supportsTopDeadzone
                  ? 'Deadzones'
                  : 'Bottom DZ'}
          </div>
          <div className={`font-mono font-bold tabular-nums ${isMechanical ? 'text-zinc-400' : 'text-sky-300'}`}>
            {isMechanical
              ? 'Bypassed'
              : rtEnabled
                ? `↓${formatUnitsMm(Math.max(1, rtPressUnits), false, unitsPerMm)} ↑${formatUnitsMm(Math.max(1, rtReleaseUnits), false, unitsPerMm)}`
                : supportsTopDeadzone
                  ? `${formatUnitsMm(topDeadzoneUnits, false, unitsPerMm)} / ${formatUnitsMm(bottomDeadzoneUnits, false, unitsPerMm)}`
                  : `${formatUnitsMm(bottomDeadzoneUnits, false, unitsPerMm)} mm`}
          </div>
        </div>
      </div>
    </div>
  );
});
