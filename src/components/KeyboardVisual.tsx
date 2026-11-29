import React, { useEffect, useRef, useState } from 'react';
import { Globe, Paintbrush } from 'lucide-react';
import {
  AKKO_CODE_TO_DOM,
  ALPHA_INDICES,
  FPS_CLUSTER_INDICES,
  KEY_BY_IDX,
  KNOB_ACTIONS,
  MODIFIER_INDICES,
  WASD_INDICES,
  getBoardKeys,
  unitsToMm,
  type PhysicalLayout,
} from '../data/ukIsoLayout';
import type { KeyHallConfig, KeymapLayerId, RgbColor, RgbSettings } from '../protocol/types';
import {
  FN_CATEGORY_STYLES,
  ModeBadgeIcons,
  getKeycodeCategory,
  getKeycodeVisual,
} from './KeyVisuals';

export type StudioTab =
  | 'performance'
  | 'advanced'
  | 'keymap'
  | 'macros'
  | 'gamepad'
  | 'lighting'
  | 'diagnostics'
  | 'settings'
  | 'appSettings'
  | 'about';

interface KeyboardVisualProps {
  activeTab: StudioTab;
  activeLayer?: KeymapLayerId;
  keys: Record<number, KeyHallConfig>;
  keymap: Record<number, number>;
  actionSlots?: Record<0 | 1 | 2 | 3, Record<number, number>>;
  gamepadBadges?: Record<number, { short: string; analog: boolean }>;
  rgb: RgbSettings;
  perKeyRgb: Record<number, RgbColor>;
  paintBrushActive: boolean;
  onPaintKey?: (keyIdx: number) => void;
  onPaintStrokeEnd?: () => void;
  selectedKeys: Set<number>;
  onSelectKeys: (next: Set<number>) => void;
  liveTravel: Record<number, number>;
  liveAdc: Record<number, number>;
  osLayoutMap: Map<string, string>;
  osShiftedMap?: Map<string, string>;
  osLayoutLabel: string;
  physicalLayout: PhysicalLayout;
}

const UNIT_PX = 68;
const GAP_PX = 5;

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArcSector(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  startDeg: number,
  endDeg: number
): string {
  const o1 = polar(cx, cy, rOut, startDeg);
  const o2 = polar(cx, cy, rOut, endDeg);
  const i2 = polar(cx, cy, rIn, endDeg);
  const i1 = polar(cx, cy, rIn, startDeg);
  return [
    `M ${o1.x.toFixed(2)} ${o1.y.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 0 1 ${o2.x.toFixed(2)} ${o2.y.toFixed(2)}`,
    `L ${i2.x.toFixed(2)} ${i2.y.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 0 0 ${i1.x.toFixed(2)} ${i1.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function buildIsoEnterPath(w: number, h: number, cutX: number, cutY: number): string {
  // Inset by 1.5px on all 6 sides so even a 2.2px selected stroke stays 100% inside the hit clipPath
  const i = 1.5;
  const r = 7;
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

function describeArcPath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  sweepFlag: 0 | 1
): string {
  const p1 = polar(cx, cy, r, startDeg);
  const p2 = polar(cx, cy, r, endDeg);
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 0 ${sweepFlag} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
}

function describeMinimalArrowTip(
  cx: number,
  cy: number,
  r: number,
  endDeg: number,
  sweepFlag: 0 | 1
): string {
  const dir = sweepFlag === 1 ? 1 : -1;
  const tip = polar(cx, cy, r, endDeg);
  const wingOut = polar(cx, cy, r + 2.4, endDeg - dir * 7.5);
  const wingIn = polar(cx, cy, r - 2.4, endDeg - dir * 7.5);
  return `M ${wingOut.x.toFixed(2)} ${wingOut.y.toFixed(2)} L ${tip.x.toFixed(2)} ${tip.y.toFixed(2)} L ${wingIn.x.toFixed(2)} ${wingIn.y.toFixed(2)}`;
}

export const KeyboardVisual: React.FC<KeyboardVisualProps> = ({
  activeTab,
  activeLayer = 'base',
  keys,
  keymap,
  actionSlots,
  gamepadBadges,
  rgb,
  perKeyRgb,
  paintBrushActive,
  onPaintKey,
  onPaintStrokeEnd,
  selectedKeys,
  onSelectKeys,
  liveTravel,
  liveAdc,
  osLayoutMap,
  osShiftedMap,
  osLayoutLabel,
  physicalLayout,
}) => {
  const boardKeys = getBoardKeys(physicalLayout);
  const trayHostRef = useRef<HTMLDivElement | null>(null);
  const [boardScale, setBoardScale] = useState(1);
  const [hoveredKeyIdx, setHoveredKeyIdx] = useState<number | null>(null);
  const [hoveredKnobPart, setHoveredKnobPart] = useState<90 | 91 | 92 | null>(null);
  const dragModeRef = useRef<'add' | 'remove' | 'paint' | null>(null);
  const selectedRef = useRef(selectedKeys);
  selectedRef.current = selectedKeys;
  const paintEndRef = useRef(onPaintStrokeEnd);
  paintEndRef.current = onPaintStrokeEnd;

  const isMultiSelectTab =
    activeTab === 'performance' || activeTab === 'advanced' || activeTab === 'lighting';
  const isPaintingNow = activeTab === 'lighting' && rgb.mode === 13 && paintBrushActive;

  useEffect(() => {
    const stopDrag = () => {
      if (dragModeRef.current === 'paint') {
        paintEndRef.current?.();
      }
      dragModeRef.current = null;
    };
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    return () => {
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
    };
  }, []);

  const handleKeyPointerDown = (keyIdx: number, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();

    if (isPaintingNow && onPaintKey) {
      dragModeRef.current = 'paint';
      onPaintKey(keyIdx);
      return;
    }

    if (!isMultiSelectTab && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      if (selectedRef.current.size === 1 && selectedRef.current.has(keyIdx)) {
        onSelectKeys(new Set());
      } else {
        onSelectKeys(new Set([keyIdx]));
      }
      return;
    }

    const next = new Set(selectedRef.current);
    if (next.has(keyIdx)) {
      next.delete(keyIdx);
      dragModeRef.current = 'remove';
    } else {
      next.add(keyIdx);
      dragModeRef.current = 'add';
    }
    onSelectKeys(next);
  };

  const handleKeyPointerEnter = (keyIdx: number) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    if (mode === 'paint' && onPaintKey) {
      onPaintKey(keyIdx);
      return;
    }
    if (!isMultiSelectTab) return;
    const next = new Set(selectedRef.current);
    if (mode === 'add' && !next.has(keyIdx)) {
      next.add(keyIdx);
      onSelectKeys(next);
    } else if (mode === 'remove' && next.has(keyIdx)) {
      next.delete(keyIdx);
      onSelectKeys(next);
    }
  };

  const selectPreset = (indices: number[]) => onSelectKeys(new Set(indices));

  const boardW = 16.3 * UNIT_PX;
  const boardH = 6.25 * UNIT_PX;
  const trayW = boardW + 28;
  const trayH = boardH + 28;

  useEffect(() => {
    const el = trayHostRef.current;
    if (!el) return;
    const updateScale = () => {
      const w = el.clientWidth;
      if (w > 0) {
        const widthScale = w / trayW;
        // Gently cap height relative to viewport so the keyboard + Performance panel fit without scrolling
        const maxTrayH = Math.max(255, Math.min(trayH, window.innerHeight * 0.425));
        const heightScale = maxTrayH / trayH;
        setBoardScale(Math.min(1, Math.max(0.45, Math.min(widthScale, heightScale))));
      }
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    window.addEventListener('resize', updateScale);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateScale);
    };
  }, [trayW, trayH]);

  const globalRgbColor =
    rgb.mode === 0
      ? null
      : rgb.colorPreset === 8
        ? `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`
        : ['#ef4444', '#22c55e', '#3b82f6', '#eab308', '#a855f7', '#06b6d4', '#f4f4f5', '#f59e0b'][
            rgb.colorPreset
          ] ?? '#f59e0b';

  const getPhysicalLabel = (k: (typeof boardKeys)[number]): string => {
    if (k.domCode && osLayoutMap.has(k.domCode)) {
      const ch = osLayoutMap.get(k.domCode);
      if (ch && ch.trim().length > 0) {
        return ch.length === 1 ? ch.toUpperCase() : ch;
      }
    }
    return k.label;
  };

  const getKeyDisplayVisual = (k: (typeof boardKeys)[number]) => {
    if (activeTab === 'keymap' || activeTab === 'macros') {
      const cfg = keys[k.keyIdx];
      // Mod-Tap (mode 3) stores Hold in Slot 0 (base keymap) and Tap in Slot 1;
      // display the normal Tap key on the keycap face and Hold key along the bottom.
      if (activeLayer === 'base' && cfg?.mode === 3) {
        const tapCode = actionSlots?.[1]?.[k.keyIdx];
        if (tapCode) return getKeycodeVisual(tapCode, osLayoutMap);
      }
      const mappedCode = keymap[k.keyIdx] ?? (activeLayer === 'base' ? k.defaultCode : 0);
      return getKeycodeVisual(mappedCode, osLayoutMap);
    }
    const phys = getPhysicalLabel(k);
    return { short: phys, fullName: phys };
  };

  return (
    <div className="chassis-frame rounded-2xl border border-zinc-800/90 p-3 select-none">
      {/* Top Quick Selection & Legend Strip */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="mr-1 font-semibold text-zinc-400">
            Selected: <span className="font-mono text-amber-400">{selectedKeys.size}</span>
          </span>
          {(
            [
              { label: 'All', ids: boardKeys.map((k) => k.keyIdx) },
              { label: 'WASD', ids: WASD_INDICES },
              { label: 'FPS', ids: FPS_CLUSTER_INDICES },
              { label: 'Alphas', ids: ALPHA_INDICES },
              { label: 'Mods', ids: MODIFIER_INDICES },
            ] as const
          ).map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => selectPreset([...p.ids])}
              className="rounded-md border border-zinc-700/70 bg-zinc-900/90 px-2 py-1 font-medium text-zinc-300 transition hover:border-amber-500/60 hover:text-amber-200"
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => selectPreset([])}
            className="rounded-md border border-zinc-800 bg-zinc-950/90 px-2 py-1 text-zinc-500 transition hover:border-zinc-600 hover:text-zinc-200"
          >
            Clear
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
          {isPaintingNow && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
              <Paintbrush className="h-3 w-3" /> Brush Active — Drag Keys to Paint
            </span>
          )}
          <span
            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950/80 px-2 py-0.5 text-[10px] font-medium text-zinc-300"
            title="Live keycap legends detected from your OS keyboard layout via navigator.keyboard"
          >
            <Globe className="h-3 w-3 text-sky-400" /> {osLayoutLabel}
          </span>
          {(activeTab === 'keymap' || activeTab === 'macros') && activeLayer !== 'base' ? (
            <>
              {(Object.values(FN_CATEGORY_STYLES) as (typeof FN_CATEGORY_STYLES)[keyof typeof FN_CATEGORY_STYLES][]).map(
                (cat) => (
                  <span key={cat.id} className="inline-flex items-center gap-1">
                    <span className={`h-2 w-2 rounded-full ${cat.dotClass}`} /> {cat.label}
                  </span>
                )
              )}
            </>
          ) : activeTab === 'macros' ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-teal-400" /> Macro Assigned
            </span>
          ) : activeTab === 'gamepad' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-teal-400" /> Analog Axis / Trigger
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-sky-400" /> Digital Button
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1">
                <ModeBadgeIcons.RT className="h-3 w-3 text-sky-400" /> RT
              </span>
              <span className="inline-flex items-center gap-1">
                <ModeBadgeIcons.SOCD className="h-3 w-3 text-emerald-400" /> SOCD
              </span>
              <span className="inline-flex items-center gap-1">
                <ModeBadgeIcons.DKS className="h-3 w-3 text-violet-400" /> DKS
              </span>
              <span className="inline-flex items-center gap-1">
                <ModeBadgeIcons.MT className="h-3 w-3 text-fuchsia-400" /> MT
              </span>
              <span className="inline-flex items-center gap-1">
                <ModeBadgeIcons.TGL className="h-3 w-3 text-indigo-400" /> TGL
              </span>
            </>
          )}
        </div>
      </div>

      {/* Sculpted Keywell Tray (auto-scales proportionally to fit window width with zero horizontal scroll) */}
      <div ref={trayHostRef} className="w-full overflow-visible">
        <div
          className="relative mx-auto"
          style={{
            width: Math.round(trayW * boardScale),
            height: Math.round(trayH * boardScale),
          }}
        >
          <div
            className="keywell-tray relative rounded-xl border border-zinc-800/80 p-3.5"
            style={{
              width: trayW,
              height: trayH,
              transform: boardScale < 0.999 ? `scale(${boardScale})` : undefined,
              transformOrigin: 'top left',
            }}
            onPointerLeave={() => {
              setHoveredKeyIdx(null);
              setHoveredKnobPart(null);
            }}
          >
          <div className="relative" style={{ width: boardW, height: boardH }}>
            {/* Minimalist Matte Anodized Rotary Knob — flush 1u grid footprint (↺ k90 / ⏺ k92 / ↻ k91) */}
            {(() => {
              const knobInteractive = activeTab === 'keymap' || activeTab === 'macros';
              const isFnTab = (activeTab === 'keymap' || activeTab === 'macros') && activeLayer !== 'base';
              const selCcw = selectedKeys.has(90);
              const selPress = selectedKeys.has(92);
              const selCw = selectedKeys.has(91);

              const ccwCode = keymap[90] ?? (activeLayer === 'base' ? 0x00ea0003 : 0);
              const pressCode = keymap[92] ?? (activeLayer === 'base' ? 0x00e20003 : 0);
              const cwCode = keymap[91] ?? (activeLayer === 'base' ? 0x00e90003 : 0);

              const ccwIsMacro = ((ccwCode >>> 0) & 0xff) === 0x09;
              const pressIsMacro = ((pressCode >>> 0) & 0xff) === 0x09;
              const cwIsMacro = ((cwCode >>> 0) & 0xff) === 0x09;
              const pressMeta = getKeycodeVisual(pressCode, osLayoutMap);
              const PressIcon = pressMeta.icon;

              const toggleKnobPart = (idx: 90 | 91 | 92) => {
                if (!knobInteractive) return;
                if (selectedRef.current.size === 1 && selectedRef.current.has(idx)) {
                  onSelectKeys(new Set());
                } else {
                  onSelectKeys(new Set([idx]));
                }
              };

              // Constant centered SVG coordinate space so all transitions expand/contract from exact center
              const cellSize = UNIT_PX - GAP_PX; // 63
              const svgSize = 74;
              const cx = svgSize / 2; // 37
              const cy = svgSize / 2; // 37
              const baseDialR = 27.5;
              const dialScale = knobInteractive ? 0.89 : 1; // 55px standard <-> ~49px interactive
              const offset = (svgSize - cellSize) / 2; // 5.5

              // Subtle left CCW & right CW hit sectors + delicate outer indicator arcs
              const arcR = 31.8;
              const leftHit = describeArcSector(cx, cy, 26, cx, 134, 226);
              const rightHit = describeArcSector(cx, cy, 26, cx, -46, 46);
              const leftArc = describeArcPath(cx, cy, arcR, 212, 148, 0);
              const rightArc = describeArcPath(cx, cy, arcR, -32, 32, 1);
              const leftTip = describeMinimalArrowTip(cx, cy, arcR, 148, 0);
              const rightTip = describeMinimalArrowTip(cx, cy, arcR, 32, 1);

              // Subtle top-rim dial notch rotates gently toward hovered/selected turn direction
              const notchDeg =
                hoveredKnobPart === 90 || selCcw
                  ? -22
                  : hoveredKnobPart === 91 || selCw
                    ? 22
                    : 0;

              const arcStroke = (
                selected: boolean,
                hovered: boolean,
                assigned: boolean,
                isMacro: boolean
              ) => {
                if (selected) return { color: '#f59e0b', width: 2.1, bg: 'rgba(245, 158, 11, 0.14)' };
                if (hovered && knobInteractive) {
                  return { color: '#fbbf24', width: 1.9, bg: 'rgba(245, 158, 11, 0.08)' };
                }
                if (isMacro && knobInteractive) {
                  return { color: '#2dd4bf', width: 1.8, bg: 'rgba(45, 212, 191, 0.08)' };
                }
                if (isFnTab && assigned) {
                  return { color: '#38bdf8', width: 1.7, bg: 'rgba(56, 189, 248, 0.08)' };
                }
                return { color: 'rgba(161, 161, 170, 0.42)', width: 1.4, bg: 'transparent' };
              };

              const leftStyle = arcStroke(selCcw, hoveredKnobPart === 90, ccwCode !== 0, ccwIsMacro);
              const rightStyle = arcStroke(selCw, hoveredKnobPart === 91, cwCode !== 0, cwIsMacro);

              const dialStroke = selPress
                ? '#f59e0b'
                : hoveredKnobPart === 92 && knobInteractive
                  ? 'rgba(245, 158, 11, 0.78)'
                  : pressIsMacro && knobInteractive
                    ? 'rgba(45, 212, 191, 0.75)'
                    : isFnTab && pressCode !== 0
                      ? 'rgba(56, 189, 248, 0.65)'
                      : 'rgba(63, 63, 70, 0.85)';

              const dialFillId = selPress
                ? 'knobDialSel'
                : pressIsMacro && knobInteractive
                  ? 'knobDialMacro'
                  : 'knobDialBase';

              return (
                <div
                  style={{
                    left: 15.1 * UNIT_PX - offset,
                    top: -offset,
                    width: svgSize,
                    height: svgSize,
                  }}
                  className="absolute"
                >
                  <svg
                    viewBox={`0 0 ${svgSize} ${svgSize}`}
                    width={svgSize}
                    height={svgSize}
                    className="overflow-visible"
                  >
                    <defs>
                      <linearGradient id="knobDialBase" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#1b1f28" />
                        <stop offset="100%" stopColor="#101218" />
                      </linearGradient>
                      <linearGradient id="knobDialSel" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#352512" />
                        <stop offset="100%" stopColor="#1b130a" />
                      </linearGradient>
                      <linearGradient id="knobDialMacro" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#122928" />
                        <stop offset="100%" stopColor="#0b1919" />
                      </linearGradient>
                    </defs>

                    {/* Subtle CNC recessed circular pocket — smoothly expands/contracts from exact center */}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={35}
                      fill="rgba(5, 7, 11, 0.75)"
                      stroke="rgba(255, 255, 255, 0.045)"
                      strokeWidth="1"
                      style={{
                        transform: knobInteractive ? 'scale(1)' : 'scale(0.885)',
                        transformOrigin: `${cx}px ${cy}px`,
                        transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                      }}
                    />

                    {/* Minimalist CCW & CW turn zones — smoothly bloom outward from center in Remap / Macros */}
                    <g
                      style={{
                        opacity: knobInteractive ? 1 : 0,
                        transform: knobInteractive ? 'scale(1)' : 'scale(0.84)',
                        transformOrigin: `${cx}px ${cy}px`,
                        pointerEvents: knobInteractive ? 'auto' : 'none',
                        transition:
                          'opacity 170ms ease, transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                      }}
                    >
                      {/* Left CCW Turn (k90) */}
                      <g
                        role="button"
                        aria-label="Knob Turn Left (CCW)"
                        className="cursor-pointer"
                        onPointerEnter={() => {
                          setHoveredKeyIdx(null);
                          setHoveredKnobPart(90);
                        }}
                        onPointerLeave={() => setHoveredKnobPart(null)}
                        onClick={() => toggleKnobPart(90)}
                      >
                        <path
                          d={leftHit}
                          fill={leftStyle.bg}
                          className="transition-colors duration-150"
                        />
                        <path
                          d={leftArc}
                          fill="none"
                          stroke={leftStyle.color}
                          strokeWidth={leftStyle.width}
                          strokeLinecap="round"
                          className="transition-all duration-150"
                        />
                        <path
                          d={leftTip}
                          fill="none"
                          stroke={leftStyle.color}
                          strokeWidth={leftStyle.width}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="transition-all duration-150"
                        />
                      </g>

                      {/* Right CW Turn (k91) */}
                      <g
                        role="button"
                        aria-label="Knob Turn Right (CW)"
                        className="cursor-pointer"
                        onPointerEnter={() => {
                          setHoveredKeyIdx(null);
                          setHoveredKnobPart(91);
                        }}
                        onPointerLeave={() => setHoveredKnobPart(null)}
                        onClick={() => toggleKnobPart(91)}
                      >
                        <path
                          d={rightHit}
                          fill={rightStyle.bg}
                          className="transition-colors duration-150"
                        />
                        <path
                          d={rightArc}
                          fill="none"
                          stroke={rightStyle.color}
                          strokeWidth={rightStyle.width}
                          strokeLinecap="round"
                          className="transition-all duration-150"
                        />
                        <path
                          d={rightTip}
                          fill="none"
                          stroke={rightStyle.color}
                          strokeWidth={rightStyle.width}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="transition-all duration-150"
                        />
                      </g>
                    </g>

                    {/* Center Matte Obsidian Rotary Dial (k92 Press) — scales smoothly from exact center */}
                    <g
                      role="button"
                      aria-label="Knob Press (Click)"
                      className={knobInteractive ? 'cursor-pointer' : 'cursor-default'}
                      style={{
                        transform: `scale(${dialScale})`,
                        transformOrigin: `${cx}px ${cy}px`,
                        transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                      }}
                      onPointerEnter={() => {
                        setHoveredKeyIdx(null);
                        setHoveredKnobPart(92);
                      }}
                      onPointerLeave={() => setHoveredKnobPart(null)}
                      onClick={() => toggleKnobPart(92)}
                    >
                      {/* Soft drop shadow for keycap elevation parity */}
                      <circle cx={cx} cy={cy + 2} r={baseDialR} fill="rgba(0, 0, 0, 0.52)" />
                      {/* Outer matte dial body */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={baseDialR}
                        fill={`url(#${dialFillId})`}
                        stroke={dialStroke}
                        strokeWidth={selPress ? 1.7 : 1.15}
                        className="transition-colors duration-150"
                      />
                      {/* Delicate inner chamfer ring */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={baseDialR - 4.2}
                        fill="none"
                        stroke={
                          selPress
                            ? 'rgba(251, 191, 36, 0.22)'
                            : 'rgba(255, 255, 255, 0.055)'
                        }
                        strokeWidth="1"
                      />
                      {/* Minimal machined position notch at 12 o'clock */}
                      <g
                        style={{
                          transform: `rotate(${notchDeg}deg)`,
                          transformOrigin: `${cx}px ${cy}px`,
                          transition: 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
                        }}
                      >
                        <rect
                          x={cx - 1.1}
                          y={cy - baseDialR + 3.2}
                          width="2.2"
                          height="4.4"
                          rx="1.1"
                          fill={
                            selPress || selCcw || selCw || hoveredKnobPart !== null
                              ? '#f59e0b'
                              : 'rgba(228, 228, 231, 0.45)'
                          }
                        />
                      </g>
                    </g>
                  </svg>

                  {/* Minimal Center Icon / Label — dead-centered on dial */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    {knobInteractive && pressIsMacro ? (
                      <span
                        className={`font-mono text-[10px] font-bold ${
                          selPress ? 'text-amber-300' : 'text-teal-300'
                        }`}
                      >
                        {pressMeta.short}
                      </span>
                    ) : knobInteractive && PressIcon ? (
                      <PressIcon
                        className={`h-4 w-4 transition-colors ${
                          selPress
                            ? 'text-amber-300'
                            : isFnTab && pressCode !== 0
                              ? 'text-sky-300'
                              : 'text-zinc-300'
                        }`}
                      />
                    ) : knobInteractive && pressCode === 0 ? (
                      <span className="font-mono text-[10px] text-zinc-600">—</span>
                    ) : (
                      <span className="h-2 w-2 rounded-full bg-zinc-700/90 ring-1 ring-white/5" />
                    )}
                  </div>
                </div>
              );
            })()}

            {boardKeys.map((k) => {
              const cfg = keys[k.keyIdx];
              const isSelected = selectedKeys.has(k.keyIdx);
              const travel = liveTravel[k.keyIdx] ?? 0;
              const travelPct = Math.min(100, Math.round((travel / 700) * 100));
              const isPressed = cfg ? travel >= cfg.actuationUnits : travel > 60;
              const adc = liveAdc[k.keyIdx];

              const left = k.x * UNIT_PX;
              const top = k.y * UNIT_PX;
              const width = k.w * UNIT_PX - GAP_PX;
              const height = k.h * UNIT_PX - GAP_PX;

              const displayVisual = getKeyDisplayVisual(k);
              const DisplayIcon = displayVisual.icon;
              const isAdvanced = cfg && (cfg.mode === 2 || cfg.mode === 3 || cfg.mode === 4 || cfg.mode === 5);
              const isBindingTab = activeTab === 'keymap' || activeTab === 'macros';
              const isFnTab = isBindingTab && activeLayer !== 'base';
              const boundCodeHere = keymap[k.keyIdx] ?? (activeLayer === 'base' ? k.defaultCode : 0);
              const isMacroBound = isBindingTab && ((boundCodeHere >>> 0) & 0xff) === 0x09;
              const fnCode = isFnTab ? keymap[k.keyIdx] ?? 0 : 0;
              const fnCat = isFnTab ? getKeycodeCategory(fnCode) : 'none';
              const fnStyle = fnCat !== 'none' ? FN_CATEGORY_STYLES[fnCat] : null;
              const fnAssigned = fnStyle !== null;
              const activeKeyStyle = isFnTab ? fnStyle : isMacroBound ? FN_CATEGORY_STYLES.macro : null;

              // Secondary / shifted glyph (e.g. £ on 3, " on 2, @ on ', ~ on #), strictly following active OS layout
              const secondaryGlyph = (() => {
                if (isFnTab || DisplayIcon) return undefined;
                if (isBindingTab) {
                  const mappedCode = keymap[k.keyIdx] ?? k.defaultCode;
                  const mappedDom = AKKO_CODE_TO_DOM.get(mappedCode);
                  if (!mappedDom) return undefined;
                  return osShiftedMap?.get(mappedDom);
                }
                if (k.domCode && osShiftedMap) {
                  return osShiftedMap.get(k.domCode);
                }
                return k.subLabel;
              })();

              // Per-key RGB color when Lighting tab is open (respects brightness 0..4!)
              const pk = perKeyRgb[k.keyIdx];
              const pkLit = pk && (pk.r > 0 || pk.g > 0 || pk.b > 0);
              const brScale = rgb.brightness / 4;
              const scaleColor = (r: number, g: number, b: number) =>
                `rgb(${Math.round(r * brScale)}, ${Math.round(g * brScale)}, ${Math.round(b * brScale)})`;
              const keyGlowColor =
                activeTab === 'lighting' && rgb.brightness > 0
                  ? rgb.mode === 13
                    ? pkLit
                      ? scaleColor(pk.r, pk.g, pk.b)
                      : null
                    : globalRgbColor
                  : null;

              const gpBadge = activeTab === 'gamepad' ? gamepadBadges?.[k.keyIdx] : undefined;

              let bottomReadout = '';
              if (activeTab === 'gamepad') {
                bottomReadout = gpBadge ? gpBadge.short : '';
              } else if (activeTab === 'diagnostics') {
                bottomReadout =
                  travel > 0
                    ? `${unitsToMm(travel).toFixed(2)}`
                    : adc !== undefined
                      ? `${adc}`
                      : '—';
              } else if (activeTab === 'advanced' && cfg?.mode === 7 && cfg.socdPartnerIdx !== 0xff) {
                const partner = KEY_BY_IDX.get(cfg.socdPartnerIdx);
                const pLbl = partner ? getPhysicalLabel(partner) : `k${cfg.socdPartnerIdx}`;
                bottomReadout = pLbl;
              } else if (activeTab === 'advanced' && isAdvanced) {
                if (cfg.mode === 3) {
                  const holdCode = actionSlots?.[0]?.[k.keyIdx] ?? 0;
                  bottomReadout = holdCode ? getKeycodeVisual(holdCode, osLayoutMap).short : 'MT';
                } else {
                  bottomReadout = cfg.mode === 2 ? 'DKS' : 'TGL';
                }
              } else if (activeTab === 'keymap' || activeTab === 'macros') {
                bottomReadout = isFnTab || isMacroBound ? getPhysicalLabel(k) : '';
              } else if (activeTab === 'lighting') {
                bottomReadout =
                  rgb.mode === 13 && pkLit
                    ? `#${[pk.r, pk.g, pk.b].map((n) => n.toString(16).padStart(2, '0')).join('')}`
                    : '';
              } else if (cfg) {
                bottomReadout = `${unitsToMm(cfg.actuationUnits).toFixed(2)}`;
              }

              const stateClasses = isSelected
                ? 'keycap-selected border-amber-400/90 bg-gradient-to-b from-amber-500/20 to-amber-950/35'
                : gpBadge
                  ? gpBadge.analog
                    ? 'keycap-surface border-teal-400/65 bg-gradient-to-b from-teal-950/55 to-[#0d1519] hover:border-teal-300'
                    : 'keycap-surface border-sky-400/60 bg-gradient-to-b from-sky-950/55 to-[#0d141c] hover:border-sky-300'
                  : isFnTab
                  ? fnStyle
                    ? fnStyle.capClasses
                    : 'keycap-surface border-zinc-800/60 bg-gradient-to-b from-[#12141a] to-[#0d0f14] opacity-55 hover:opacity-100 hover:border-zinc-600'
                  : activeKeyStyle
                    ? activeKeyStyle.capClasses
                    : isPressed
                      ? 'keycap-surface border-sky-400 bg-gradient-to-b from-sky-500/25 to-sky-950/50 translate-y-[1px]'
                      : cfg?.mode === 7
                        ? 'keycap-surface border-emerald-500/45 bg-gradient-to-b from-[#171c26] to-[#11151d] hover:border-emerald-400/80'
                        : isAdvanced
                          ? 'keycap-surface border-violet-500/45 bg-gradient-to-b from-[#171a26] to-[#11131d] hover:border-violet-400/80'
                          : cfg?.rtEnabled
                            ? 'keycap-surface border-sky-500/40 bg-gradient-to-b from-[#161b25] to-[#10141c] hover:border-sky-400/80'
                            : 'keycap-surface border-zinc-800/90 bg-gradient-to-b from-[#181b22] to-[#111319] hover:border-zinc-600';

              const isoCutX = Math.round(0.25 * UNIT_PX);
              const isoCutY = UNIT_PX - GAP_PX;
              const isoPath = k.isIsoEnter
                ? buildIsoEnterPath(width, height, isoCutX, isoCutY)
                : '';

              const isoStroke = isSelected
                ? 'rgba(251, 191, 36, 0.95)'
                : keyGlowColor
                  ? keyGlowColor
                  : hoveredKeyIdx === k.keyIdx
                    ? '#52525b'
                    : isFnTab
                      ? fnStyle
                        ? fnStyle.isoStroke
                        : 'rgba(39, 39, 42, 0.6)'
                      : activeKeyStyle
                        ? activeKeyStyle.isoStroke
                        : isPressed
                          ? '#38bdf8'
                          : cfg?.mode === 7
                            ? 'rgba(16, 185, 129, 0.45)'
                            : isAdvanced
                              ? 'rgba(139, 92, 246, 0.45)'
                              : cfg?.rtEnabled
                                ? 'rgba(14, 165, 233, 0.4)'
                                : 'rgba(39, 39, 42, 0.9)';

              const isoFillTop = isSelected
                ? 'rgba(245, 158, 11, 0.2)'
                : isFnTab
                  ? fnStyle
                    ? fnStyle.isoFillTop
                    : '#12141a'
                  : activeKeyStyle
                    ? activeKeyStyle.isoFillTop
                    : isPressed
                      ? 'rgba(14, 165, 233, 0.25)'
                      : '#181b22';

              const isoFillBot = isSelected
                ? 'rgba(69, 26, 3, 0.35)'
                : isFnTab
                  ? fnStyle
                    ? fnStyle.isoFillBot
                    : '#0d0f14'
                  : activeKeyStyle
                    ? activeKeyStyle.isoFillBot
                    : isPressed
                      ? 'rgba(12, 74, 110, 0.5)'
                      : '#111319';

              return (
                <button
                  key={k.keyIdx}
                  type="button"
                  onPointerDown={(e) => handleKeyPointerDown(k.keyIdx, e)}
                  onPointerEnter={() => {
                    setHoveredKnobPart(null);
                    setHoveredKeyIdx(k.keyIdx);
                    handleKeyPointerEnter(k.keyIdx);
                  }}
                  style={{
                    left,
                    top,
                    width,
                    height,
                    clipPath: k.isIsoEnter
                      ? `polygon(0px 0px, ${width}px 0px, ${width}px ${height}px, ${isoCutX}px ${height}px, ${isoCutX}px ${isoCutY}px, 0px ${isoCutY}px)`
                      : undefined,
                    boxShadow:
                      !k.isIsoEnter && keyGlowColor
                        ? isSelected
                          ? `inset 0 -4px 0 0 ${keyGlowColor}, 0 0 0 1.5px rgba(245,158,11,0.95), 0 0 14px -2px ${keyGlowColor}`
                          : `inset 0 -4px 0 0 ${keyGlowColor}, inset 0 0 12px -4px ${keyGlowColor}, 0 0 10px -4px ${keyGlowColor}`
                        : undefined,
                    borderColor: !k.isIsoEnter && keyGlowColor && !isSelected ? keyGlowColor : undefined,
                  }}
                  className={`group absolute flex ${
                    isPaintingNow ? 'cursor-crosshair' : 'cursor-pointer'
                  } flex-col justify-between overflow-hidden px-1.5 py-1.5 text-left transition-[background-color,border-color,transform,opacity] duration-100 active:translate-y-[1.5px] active:scale-[0.985] ${
                    k.isIsoEnter
                      ? `bg-transparent border-0 ${isFnTab && !fnAssigned && !isSelected ? 'opacity-60 hover:opacity-100' : ''}`
                      : `rounded-[8px] border ${stateClasses}`
                  }`}
                >
                  {/* Custom full-contour SVG shell & outline for ISO Enter (traces all 6 sides including L-cutout) */}
                  {k.isIsoEnter && (
                    <svg
                      viewBox={`0 0 ${width} ${height}`}
                      width={width}
                      height={height}
                      className="pointer-events-none absolute inset-0"
                    >
                      <defs>
                        <linearGradient id="isoEnterGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={isoFillTop} />
                          <stop offset="100%" stopColor={isoFillBot} />
                        </linearGradient>
                      </defs>
                      <path
                        d={isoPath}
                        fill="url(#isoEnterGrad)"
                        stroke={isoStroke}
                        strokeWidth={isSelected ? 1.8 : 1}
                        strokeLinejoin="round"
                      />
                      <line
                        x1="8"
                        y1="2.8"
                        x2={width - 8}
                        y2="2.8"
                        stroke="rgba(255,255,255,0.08)"
                        strokeWidth="1"
                      />
                      {keyGlowColor && (
                        <line
                          x1={isoCutX + 7}
                          y1={height - 4}
                          x2={width - 7}
                          y2={height - 4}
                          stroke={keyGlowColor}
                          strokeWidth="3.5"
                          strokeLinecap="round"
                        />
                      )}
                    </svg>
                  )}
                  {/* Live analog travel fill */}
                  {travelPct > 0 && (
                    <div
                      className="pointer-events-none absolute inset-x-0 bottom-0 border-t border-sky-300/50 bg-gradient-to-t from-sky-400/40 to-sky-300/15 transition-all duration-75"
                      style={{ height: `${travelPct}%` }}
                    />
                  )}

                  {/* Top Row: Compact Icon/Legend + Wooting-style Mode Micro-Icons */}
                  <div className="relative z-10 flex w-full items-start justify-between gap-0.5">
                    <span
                      className={`inline-flex min-w-0 items-baseline gap-1 font-semibold leading-[1.32] tracking-tight ${
                        displayVisual.short.length > 2 && !DisplayIcon ? 'text-[11.5px]' : 'text-[13.5px]'
                      } ${
                        isSelected
                          ? 'text-amber-200'
                          : activeKeyStyle
                            ? activeKeyStyle.textClass
                            : 'text-zinc-100'
                      }`}
                    >
                      {DisplayIcon && (
                        <DisplayIcon
                          className={`h-4 w-4 shrink-0 self-center ${
                            isSelected
                              ? 'text-amber-300'
                              : activeKeyStyle
                                ? activeKeyStyle.iconClass
                                : 'text-sky-300'
                          }`}
                        />
                      )}
                      {displayVisual.short && (
                        <span
                          className={`min-w-0 truncate leading-[1.32] ${DisplayIcon ? 'text-[11px]' : ''}`}
                        >
                          {displayVisual.short}
                        </span>
                      )}
                      {secondaryGlyph && (
                        <span className="shrink-0 text-[11px] font-medium leading-[1.32] text-zinc-500">
                          {secondaryGlyph}
                        </span>
                      )}
                    </span>

                    {!isFnTab && (
                      <div className="flex shrink-0 items-center gap-0.5">
                        {cfg?.rtEnabled && (
                          <ModeBadgeIcons.RT className="h-3 w-3 text-sky-400 drop-shadow-[0_0_4px_rgba(56,189,248,0.8)]" />
                        )}
                        {cfg?.mode === 7 && (
                          <ModeBadgeIcons.SOCD className="h-3 w-3 text-emerald-400 drop-shadow-[0_0_4px_rgba(52,211,153,0.8)]" />
                        )}
                        {cfg?.mode === 2 && (
                          <ModeBadgeIcons.DKS className="h-3 w-3 text-violet-400 drop-shadow-[0_0_4px_rgba(167,139,250,0.8)]" />
                        )}
                        {cfg?.mode === 3 && (
                          <ModeBadgeIcons.MT className="h-3 w-3 text-fuchsia-400 drop-shadow-[0_0_4px_rgba(232,121,249,0.8)]" />
                        )}
                        {(cfg?.mode === 4 || cfg?.mode === 5) && (
                          <ModeBadgeIcons.TGL className="h-3 w-3 text-indigo-400 drop-shadow-[0_0_4px_rgba(129,140,248,0.8)]" />
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bottom Row: Side-by-side Actuation & RT (guaranteed ~12px clear gap on 63px keycaps) */}
                  <div
                    style={{ paddingLeft: k.isIsoEnter ? '24%' : undefined }}
                    className="relative z-10 flex w-full items-end justify-between gap-0.5"
                  >
                    <span
                      className={`inline-flex items-center gap-0.5 font-mono text-[8.5px] tabular-nums tracking-tighter leading-[1.3] ${
                        activeTab === 'performance' ? 'shrink-0' : 'truncate'
                      } ${
                        activeTab === 'gamepad' && gpBadge
                          ? gpBadge.analog
                            ? 'font-bold text-teal-300'
                            : 'font-bold text-sky-300'
                          : activeTab === 'diagnostics' && travel > 20
                          ? 'font-semibold text-sky-300'
                          : cfg?.mode === 7 && activeTab === 'advanced'
                            ? 'font-semibold text-emerald-300'
                            : cfg?.mode === 3 && activeTab === 'advanced'
                              ? 'font-semibold text-fuchsia-300'
                              : isAdvanced && activeTab === 'advanced'
                                ? 'font-semibold text-violet-300'
                                : isFnTab
                                  ? 'text-zinc-500'
                                  : 'text-zinc-400'
                      }`}
                    >
                      {activeTab === 'advanced' && cfg?.mode === 7 && cfg.socdPartnerIdx !== 0xff && (
                        <ModeBadgeIcons.SOCD className="h-2.5 w-2.5 shrink-0 text-emerald-400" />
                      )}
                      {bottomReadout}
                    </span>
                    {cfg?.rtEnabled && activeTab === 'performance' && (
                      <span className="shrink-0 font-mono text-[8.5px] font-semibold tabular-nums tracking-tighter leading-none text-sky-400">
                        {unitsToMm(cfg.rtPressUnits).toFixed(2)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

            {/* Rotary Knob Hover Popup (highlights whichever of ↺ / ⏺ / ↻ is hovered) */}
            {hoveredKnobPart !== null && (
              <div
                style={{
                  right: 0,
                  top: UNIT_PX + 6,
                }}
                className="animate-tooltip-in pointer-events-none absolute z-40 w-60 rounded-xl border border-zinc-700/90 bg-[#0b0e15]/96 p-3 text-[11px] shadow-2xl shadow-black/80 backdrop-blur-md"
              >
                <div className="mb-2 flex items-center justify-between border-b border-zinc-800/90 pb-1.5">
                  <span className="font-semibold text-amber-300">Rotary Encoder Knob</span>
                </div>
                <div className="space-y-1 text-[10px]">
                  {KNOB_ACTIONS.map((ka) => {
                    const code =
                      keymap[ka.keyIdx] ?? (activeLayer === 'base' ? ka.defaultCode : 0);
                    const meta = getKeycodeVisual(code, osLayoutMap);
                    const Icon = meta.icon;
                    const isFocused = hoveredKnobPart === ka.keyIdx;
                    return (
                      <div
                        key={ka.keyIdx}
                        className={`flex items-center justify-between gap-2 rounded-md px-1.5 py-1 ${
                          isFocused ? 'bg-amber-500/15 ring-1 ring-amber-400/40' : ''
                        }`}
                      >
                        <span className={isFocused ? 'font-semibold text-amber-200' : 'text-zinc-400'}>
                          {ka.shortLabel}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            code === 0
                              ? 'text-zinc-500'
                              : isFocused
                                ? 'text-amber-200'
                                : 'text-sky-200'
                          }`}
                        >
                          {Icon && (
                            <Icon
                              className={`h-3 w-3 ${isFocused ? 'text-amber-300' : 'text-sky-400'}`}
                            />
                          )}
                          {meta.fullName}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-2 border-t border-zinc-800/80 pt-1.5 text-[10px] text-zinc-500">
                  {activeTab === 'keymap' || activeTab === 'macros'
                    ? 'Click ↺, center dial, or ↻ to select & assign'
                    : 'Switch to Remap & Layers or Macros to customize'}
                </div>
              </div>
            )}

            {/* Premium Floating Key Hover Popup (Wootility-style inspection card) */}
            {hoveredKeyIdx !== null && (() => {
              const hk = boardKeys.find((x) => x.keyIdx === hoveredKeyIdx);
              if (!hk) return null;
              const hcfg = keys[hk.keyIdx];
              const physLbl = getPhysicalLabel(hk);
              const boundCode = keymap[hk.keyIdx] ?? (activeLayer === 'base' ? hk.defaultCode : 0);
              const boundMeta = getKeycodeVisual(boundCode, osLayoutMap);
              const BoundIcon = boundMeta.icon;
              const hTravel = liveTravel[hk.keyIdx] ?? 0;
              const hAdc = liveAdc[hk.keyIdx];
              const hRgb = perKeyRgb[hk.keyIdx];
              const partnerKey =
                hcfg?.mode === 7 && hcfg.socdPartnerIdx !== 0xff
                  ? KEY_BY_IDX.get(hcfg.socdPartnerIdx)
                  : undefined;

              const centerX = (hk.x + hk.w / 2) * UNIT_PX;
              const clampedX = Math.max(115, Math.min(boardW - 115, centerX));
              const flipBelow = hk.y < 3.0;
              const popupTop = flipBelow
                ? (hk.y + hk.h) * UNIT_PX + 8
                : hk.y * UNIT_PX - 10;

              const layerTitle =
                activeLayer === 'base'
                  ? 'Base Layer'
                  : activeLayer === 'fn1'
                    ? 'Fn Layer 1'
                    : 'Fn Layer 2';

              return (
                <div
                  style={{
                    left: clampedX,
                    top: popupTop,
                    transform: flipBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
                  }}
                  className="animate-tooltip-in pointer-events-none absolute z-40 w-56 rounded-xl border border-zinc-700/90 bg-[#0b0e15]/96 p-3 text-[11px] shadow-2xl shadow-black/80 backdrop-blur-md"
                >
                  {/* Header: Physical Key */}
                  <div className="mb-2 flex items-center justify-between gap-2 border-b border-zinc-800/90 pb-1.5">
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-zinc-100">
                      {physLbl}
                    </span>
                    <span className="text-[10px] text-zinc-500">{layerTitle}</span>
                  </div>

                  {/* Assigned Action (Full Untruncated Name + Icon + Category Badge) */}
                  {(() => {
                    const isBaseModTap = activeLayer === 'base' && hcfg?.mode === 3;
                    if (isBaseModTap) {
                      const tapCode = actionSlots?.[1]?.[hk.keyIdx] ?? 0;
                      const tapMeta = getKeycodeVisual(tapCode, osLayoutMap);
                      return (
                        <div className="mb-2 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] text-zinc-500">Mod-Tap (Base)</span>
                            <span className="rounded border border-fuchsia-500/40 bg-fuchsia-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-fuchsia-300">
                              MT
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-zinc-400">Tap</span>
                            <span className="font-semibold text-sky-200">{tapMeta.fullName}</span>
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-zinc-400">Hold</span>
                            <span className="font-semibold text-fuchsia-200">{boundMeta.fullName}</span>
                          </div>
                        </div>
                      );
                    }
                    const bCat = getKeycodeCategory(boundCode);
                    const bStyle = bCat !== 'none' ? FN_CATEGORY_STYLES[bCat] : null;
                    return (
                      <div className="mb-2 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-zinc-500">{layerTitle}</span>
                          {bStyle && activeLayer !== 'base' && (
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${bStyle.badgeClass}`}
                            >
                              {bStyle.label}
                            </span>
                          )}
                        </div>
                        <div
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            boundCode === 0
                              ? 'text-zinc-500'
                              : bStyle && activeLayer !== 'base'
                                ? bStyle.textClass
                                : 'text-sky-200'
                          }`}
                        >
                          {BoundIcon && (
                            <BoundIcon
                              className={`h-3.5 w-3.5 ${
                                bStyle && activeLayer !== 'base' ? bStyle.iconClass : 'text-sky-400'
                              }`}
                            />
                          )}
                          {boundMeta.fullName}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Hall Actuation & Active Features */}
                  {hcfg && (
                    <div className="space-y-1 border-t border-zinc-800/80 pt-1.5 text-[10px]">
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-500">Actuation</span>
                        <span className="font-mono font-semibold text-amber-300">
                          {unitsToMm(hcfg.actuationUnits).toFixed(2)} mm
                        </span>
                      </div>
                      {hcfg.rtEnabled && (
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 text-sky-300">
                            <ModeBadgeIcons.RT className="h-2.5 w-2.5 text-sky-400" /> Rapid Trigger
                          </span>
                          <span className="font-mono font-semibold text-sky-300">
                            ↓{unitsToMm(hcfg.rtPressUnits).toFixed(2)} ↑
                            {unitsToMm(hcfg.rtReleaseUnits).toFixed(2)}
                          </span>
                        </div>
                      )}
                      {hcfg.mode === 7 && (
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 text-emerald-300">
                            <ModeBadgeIcons.SOCD className="h-2.5 w-2.5 text-emerald-400" /> SOCD Snap
                          </span>
                          <span className="font-mono font-semibold text-emerald-300">
                            ↔ {partnerKey ? getPhysicalLabel(partnerKey) : 'Unpaired'}
                          </span>
                        </div>
                      )}
                      {hcfg.mode === 2 && (
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 text-violet-300">
                            <ModeBadgeIcons.DKS className="h-2.5 w-2.5 text-violet-400" /> DKS Stage 2
                          </span>
                          <span className="font-mono font-semibold text-violet-300">
                            {unitsToMm(hcfg.dksPoint2Units).toFixed(2)} mm
                          </span>
                        </div>
                      )}
                      {hcfg.mode === 3 && (
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 text-fuchsia-300">
                            <ModeBadgeIcons.MT className="h-2.5 w-2.5 text-fuchsia-400" /> Mod-Tap Hold
                          </span>
                          <span className="font-mono font-semibold text-fuchsia-300">
                            {hcfg.modTapDelay * 5} ms
                          </span>
                        </div>
                      )}
                      {(hcfg.mode === 4 || hcfg.mode === 5) && (
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 text-indigo-300">
                            <ModeBadgeIcons.TGL className="h-2.5 w-2.5 text-indigo-400" /> Toggle Key
                          </span>
                          <span className="font-mono font-semibold text-indigo-300">Enabled</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Context-specific Footer (Per-Key RGB or Live ADC/Travel) */}
                  {activeTab === 'lighting' && hRgb && (
                    <div className="mt-1.5 flex items-center justify-between border-t border-zinc-800/80 pt-1.5 text-[10px]">
                      <span className="text-zinc-500">Per-Key RGB</span>
                      <span className="inline-flex items-center gap-1.5 font-mono text-zinc-200">
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-white/25"
                          style={{ backgroundColor: `rgb(${hRgb.r},${hRgb.g},${hRgb.b})` }}
                        />
                        #{[hRgb.r, hRgb.g, hRgb.b].map((n) => n.toString(16).padStart(2, '0')).join('')}
                      </span>
                    </div>
                  )}
                  {(hTravel > 0 || hAdc !== undefined) && (
                    <div className="mt-1.5 flex items-center justify-between border-t border-zinc-800/80 pt-1.5 font-mono text-[10px]">
                      <span className="text-zinc-500">Live Sensor</span>
                      <span className="text-sky-300">
                        {unitsToMm(hTravel).toFixed(2)}mm
                        {hAdc !== undefined ? ` · ADC ${hAdc}` : ''}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
};
