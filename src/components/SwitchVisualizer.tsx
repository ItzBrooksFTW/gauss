import React, { useEffect, useRef, useState } from 'react';
import { unitsToMm } from '../data/ukIsoLayout';

interface SwitchVisualizerProps {
  keyLabel: string;
  actuationUnits: number;
  releaseUnits: number;
  rtEnabled: boolean;
  rtPressUnits: number;
  rtReleaseUnits: number;
  topDeadzoneUnits: number;
  bottomDeadzoneUnits: number;
  liveTravelUnits: number;
  maxTravelMm?: number;
}

interface TriggerState {
  active: boolean;
  rtArmed: boolean;
  peakMm: number;
  valleyMm: number;
}

/**
 * Clean, anatomically accurate magnetic Hall-effect switch cross-section:
 * keycap + MX stem + compressing coil spring + stem magnet + PCB Hall IC
 * paired with a precision vertical millimeter gauge with live Rapid Trigger simulation.
 */
export const SwitchVisualizer: React.FC<SwitchVisualizerProps> = ({
  keyLabel,
  actuationUnits,
  releaseUnits,
  rtEnabled,
  rtPressUnits,
  rtReleaseUnits,
  topDeadzoneUnits,
  bottomDeadzoneUnits,
  liveTravelUnits,
  maxTravelMm = 3.55,
}) => {
  const [testMm, setTestMm] = useState(0);

  const actMm = unitsToMm(actuationUnits);
  const relMm = unitsToMm(releaseUnits);
  const rtPressMm = Math.max(0.01, unitsToMm(rtPressUnits));
  const rtRelMm = Math.max(0.01, unitsToMm(rtReleaseUnits));
  const topDzMm = unitsToMm(topDeadzoneUnits);
  const botDzMm = unitsToMm(bottomDeadzoneUnits);

  const liveMm = liveTravelUnits > 0 ? unitsToMm(liveTravelUnits) : testMm;
  const clampedMm = Math.min(maxTravelMm, Math.max(0, liveMm));
  const frac = clampedMm / maxTravelMm;

  // True Hall-effect actuation + Rapid Trigger state machine
  const trigRef = useRef<TriggerState>({
    active: false,
    rtArmed: false,
    peakMm: 0,
    valleyMm: 0,
  });

  // Reset RT latch cleanly when switching keys or toggling RT mode
  useEffect(() => {
    trigRef.current = { active: false, rtArmed: false, peakMm: 0, valleyMm: 0 };
  }, [keyLabel, rtEnabled]);

  // Exact V509 firmware thresholds (FUN_0800f2f4):
  // - Top deadzone shifts effective actuation/release downward (act + topDz)
  // - Continuous RT disarms only when lifted above topDz + 0.10mm (20 units)
  // - Inside bottom deadzone, key stays held to avoid bottom-out bounce release
  const effectivePressMm = Math.min(maxTravelMm, actMm + topDzMm);
  const effectiveRelMm = Math.min(effectivePressMm, relMm + topDzMm);
  const effectiveBottomMm = Math.max(effectivePressMm, maxTravelMm - botDzMm);
  const rtTopResetMm = Math.min(effectivePressMm, topDzMm + 0.1);

  const st = trigRef.current;
  if (clampedMm < (rtEnabled ? rtTopResetMm : Math.max(0.01, topDzMm))) {
    st.active = false;
    st.rtArmed = false;
    st.peakMm = 0;
    st.valleyMm = 0;
  } else if (!rtEnabled) {
    st.rtArmed = false;
    if (!st.active && clampedMm >= effectivePressMm) {
      st.active = true;
    } else if (st.active && clampedMm < effectiveRelMm) {
      st.active = false;
    }
  } else {
    // Continuous Rapid Trigger: arms once initial actuation is crossed, then works
    // continuously across the full travel range (even above actuation) until topDz + 0.10mm.
    if (!st.rtArmed) {
      if (clampedMm >= effectivePressMm) {
        st.rtArmed = true;
        st.active = true;
        st.peakMm = clampedMm;
        st.valleyMm = clampedMm;
      }
    } else if (clampedMm >= effectiveBottomMm) {
      // Bottom deadzone forces active & anchors peak
      st.active = true;
      if (clampedMm > st.peakMm) st.peakMm = clampedMm;
    } else if (st.active) {
      if (clampedMm > st.peakMm) {
        st.peakMm = clampedMm;
      }
      if (clampedMm <= st.peakMm - rtRelMm) {
        st.active = false;
        st.valleyMm = clampedMm;
      }
    } else {
      if (clampedMm < st.valleyMm) {
        st.valleyMm = clampedMm;
      }
      if (clampedMm >= st.valleyMm + rtPressMm) {
        st.active = true;
        st.peakMm = clampedMm;
      }
    }
  }

  const isActuated = st.active;
  const isRtReset = rtEnabled && st.rtArmed && !st.active;
  const dynamicRtThresholdMm =
    rtEnabled && st.rtArmed
      ? st.active
        ? Math.max(rtTopResetMm, st.peakMm - rtRelMm)
        : Math.min(effectiveBottomMm, st.valleyMm + rtPressMm)
      : null;

  // Vertical travel coordinates for the right-side precision millimeter ruler
  const rulerTop = 58;
  const rulerH = 126;
  const mmToY = (mm: number) => rulerTop + (Math.min(maxTravelMm, Math.max(0, mm)) / maxTravelMm) * rulerH;

  // Mechanical switch travel in SVG px (0..44 px downward stroke)
  const strokePx = frac * 44;

  // Dynamic coil spring points (compresses cleanly between slider shoulders and bottom housing floor)
  const springTopY = 110 + strokePx;
  const springBotY = 176;
  const coils = 7;
  const springPts: string[] = [];
  for (let i = 0; i <= coils; i++) {
    const t = i / coils;
    const y = springTopY + t * (springBotY - springTopY);
    const x = i === 0 || i === coils ? 66 : i % 2 === 1 ? 52 : 80;
    springPts.push(`${x},${y.toFixed(1)}`);
  }

  const actY = mmToY(effectivePressMm);
  const relY = mmToY(effectiveRelMm);
  const curY = mmToY(clampedMm);
  const dynRtY = dynamicRtThresholdMm !== null ? mmToY(dynamicRtThresholdMm) : null;
  const rtTopY = mmToY(rtTopResetMm);
  const topDzH = Math.max(0, mmToY(topDzMm) - rulerTop);
  const botDzY = mmToY(maxTravelMm - botDzMm);
  const botDzH = Math.max(0, rulerTop + rulerH - botDzY);

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-zinc-800/80 bg-[#0b0e14] p-4">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[11px] font-semibold text-zinc-200">Switch Travel</span>
        <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
          {keyLabel}
        </span>
      </div>

      <svg viewBox="0 0 212 224" className="mx-auto h-52 w-full max-w-[216px]">
        <defs>
          <linearGradient id="capTop" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2c313f" />
            <stop offset="100%" stopColor="#181b23" />
          </linearGradient>
          <linearGradient id="housingTop" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#232836" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#141821" stopOpacity="0.95" />
          </linearGradient>
          <linearGradient id="magnetBody" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={isActuated ? '#f59e0b' : '#38bdf8'} />
            <stop offset="50%" stopColor={isActuated ? '#fde047' : '#bae6fd'} />
            <stop offset="100%" stopColor={isActuated ? '#d97706' : '#0284c7'} />
          </linearGradient>
          <radialGradient id="hallGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={isActuated ? '#f59e0b' : '#38bdf8'} stopOpacity="0.45" />
            <stop offset="100%" stopColor={isActuated ? '#f59e0b' : '#38bdf8'} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* === LEFT: ANATOMICAL HALL SWITCH CROSS-SECTION === */}

        {/* Bottom Housing (Nylon base) */}
        <path
          d="M28 118 L104 118 L99 180 L33 180 Z"
          fill="#11141c"
          stroke="#2c3140"
          strokeWidth="1.4"
        />
        {/* Inner stem guide rail cavity */}
        <rect x="44" y="118" width="44" height="60" rx="3" fill="#090b10" />

        {/* Dynamic Coil Spring */}
        <polyline
          points={springPts.join(' ')}
          fill="none"
          stroke="#52525b"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Internal Moving Assembly (drawn behind translucent top housing): Slider + Pole + Magnet */}
        <g transform={`translate(0, ${strokePx.toFixed(1)})`}>
          {/* Switch Slider Body */}
          <rect
            x="47"
            y="78"
            width="38"
            height="32"
            rx="3"
            fill="#272b36"
            stroke="#52586a"
            strokeWidth="1.1"
          />
          {/* Center pole holding magnet */}
          <rect x="58" y="110" width="16" height="12" rx="1.5" fill="#3f4556" />
          {/* Permanent Neodymium Magnet */}
          <rect
            x="57"
            y="117"
            width="18"
            height="13"
            rx="2.5"
            fill="url(#magnetBody)"
            stroke="#090b10"
            strokeWidth="0.8"
          />
        </g>

        {/* Top Switch Housing (translucent polycarbonate shell around slider) */}
        <path
          d="M36 76 L54 76 L54 118 L24 118 L28 112 Z"
          fill="url(#housingTop)"
          stroke="#3b4254"
          strokeWidth="1.2"
        />
        <path
          d="M96 76 L78 76 L78 118 L108 118 L104 112 Z"
          fill="url(#housingTop)"
          stroke="#3b4254"
          strokeWidth="1.2"
        />
        {/* Mounting plate flange */}
        <rect x="18" y="116" width="96" height="5" rx="2" fill="#272c38" stroke="#3f4656" strokeWidth="0.8" />

        {/* External Moving Assembly (drawn in front of housing): MX Stem + Sculpted Keycap */}
        <g transform={`translate(0, ${strokePx.toFixed(1)})`}>
          {/* MX Stem shaft */}
          <rect x="59" y="44" width="14" height="34" rx="1.5" fill="#71717a" />
          {/* Stem cross detail */}
          <line x1="66" y1="48" x2="66" y2="60" stroke="#27272a" strokeWidth="1.5" />

          {/* Sculpted Keycap */}
          <path
            d="M22 14 C22 10 26 8 32 8 L100 8 C106 8 110 10 110 14 L116 40 C116 43 113 46 109 46 L23 46 C19 46 16 43 16 40 Z"
            fill="url(#capTop)"
            stroke={isActuated ? '#f59e0b' : '#3f4556'}
            strokeWidth="1.3"
          />
          {/* Keycap top dish highlight */}
          <path d="M30 13 Q66 18 102 13" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1.2" />
        </g>

        {/* PCB + Hall Effect IC at bottom */}
        <rect x="14" y="180" width="104" height="9" rx="2" fill="#131a16" stroke="#26382d" strokeWidth="1" />
        {/* Magnetic field glow around Hall IC */}
        <circle cx="66" cy="184" r={10 + frac * 14} fill="url(#hallGlow)" />
        <rect
          x="55"
          y="181"
          width="22"
          height="7"
          rx="1.5"
          fill="#0c1118"
          stroke={isActuated ? '#f59e0b' : '#38bdf8'}
          strokeWidth="1.2"
        />
        <text
          x="66"
          y="201"
          textAnchor="middle"
          fill={isActuated ? '#fbbf24' : isRtReset ? '#38bdf8' : '#71717a'}
          fontSize="7.5"
          fontFamily="monospace"
          fontWeight="700"
        >
          {isActuated ? 'TRIGGERED' : isRtReset ? 'RT RELEASED' : 'HALL SENSOR'}
        </text>

        {/* === RIGHT: PRECISION MILLIMETER GAUGE === */}
        <g>
          {/* Track background */}
          <rect
            x="148"
            y={rulerTop}
            width="16"
            height={rulerH}
            rx="4"
            fill="#11141c"
            stroke="#272b36"
            strokeWidth="1"
          />

          {/* Top deadzone */}
          {topDzH > 0 && (
            <rect x="149" y={rulerTop + 1} width="14" height={topDzH} rx="2" fill="rgba(52, 211, 153, 0.3)" />
          )}
          {/* Bottom deadzone */}
          {botDzH > 0 && (
            <rect x="149" y={botDzY} width="14" height={botDzH - 1} rx="2" fill="rgba(52, 211, 153, 0.3)" />
          )}

          {/* Continuous Rapid Trigger zone (active across full travel above topDz + 0.10mm once armed) */}
          {rtEnabled && (
            <rect
              x="149"
              y={rtTopY}
              width="14"
              height={Math.max(2, botDzY - rtTopY)}
              fill="rgba(56, 189, 248, 0.2)"
            />
          )}

          {/* Live fill */}
          {clampedMm > 0 && (
            <rect
              x="149"
              y={rulerTop + 1}
              width="14"
              height={Math.max(2, curY - rulerTop - 1)}
              rx="2"
              fill={isActuated ? 'rgba(245, 158, 11, 0.55)' : 'rgba(56, 189, 248, 0.45)'}
            />
          )}

          {/* Separate release marker (when RT off) */}
          {!rtEnabled && Math.abs(relMm - actMm) >= 0.02 && (
            <line x1="144" y1={relY} x2="168" y2={relY} stroke="#a78bfa" strokeWidth="1.5" strokeDasharray="2 2" />
          )}

          {/* Actuation marker line */}
          <line x1="142" y1={actY} x2="170" y2={actY} stroke="#f59e0b" strokeWidth="2" />
          <circle cx="142" cy={actY} r="2.5" fill="#f59e0b" />

          {/* Live Dynamic Rapid Trigger threshold (release line when held, re-trigger line when released) */}
          {dynRtY !== null && (
            <g>
              <line
                x1="143"
                y1={dynRtY}
                x2="169"
                y2={dynRtY}
                stroke={isActuated ? '#38bdf8' : '#fbbf24'}
                strokeWidth="1.8"
                strokeDasharray="3 2"
              />
              <circle cx="169" cy={dynRtY} r="2.2" fill={isActuated ? '#38bdf8' : '#fbbf24'} />
            </g>
          )}

          {/* Ruler ticks */}
          {[0, 1, 2, 3, 3.5].map((m) => {
            const y = mmToY(m);
            return (
              <g key={m}>
                <line x1="168" y1={y} x2="173" y2={y} stroke="#3f4556" strokeWidth="1" />
                <text x="176" y={y + 2.5} fill="#71717a" fontSize="7.5" fontFamily="monospace">
                  {m.toFixed(1)}
                </text>
              </g>
            );
          })}

          <text x="156" y="48" textAnchor="middle" fill="#71717a" fontSize="7" fontFamily="monospace">
            MM
          </text>
        </g>
      </svg>

      {/* Interactive Test-Press Preview Slider */}
      <div className="mb-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-2.5 py-2">
        <div className="mb-1 flex items-center justify-between text-[10px]">
          <span className="text-zinc-500">
            {liveTravelUnits > 0 ? 'Live Key Depth' : 'Preview Press'}
          </span>
          <span className="font-mono font-semibold text-sky-300">{clampedMm.toFixed(2)} mm</span>
        </div>
        <input
          type="range"
          min={0}
          max={maxTravelMm}
          step={0.01}
          value={clampedMm}
          onChange={(e) => setTestMm(Number(e.target.value))}
          onPointerUp={() => setTestMm(0)}
          className="studio-slider sky w-full"
        />
      </div>

      {/* Compact Metrics Grid */}
      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/80 px-2 py-1.5">
          <div className="text-zinc-500">Actuation</div>
          <div className="font-mono font-bold text-amber-400">{actMm.toFixed(2)} mm</div>
        </div>
        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/80 px-2 py-1.5">
          <div className="text-zinc-500">{rtEnabled ? 'Rapid Trigger' : 'Deadzones'}</div>
          <div className="font-mono font-bold text-sky-300">
            {rtEnabled
              ? `↓${rtPressMm.toFixed(2)} ↑${rtRelMm.toFixed(2)}`
              : `${topDzMm.toFixed(1)} / ${botDzMm.toFixed(1)}`}
          </div>
        </div>
      </div>
    </div>
  );
};
