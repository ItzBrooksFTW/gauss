import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Lock, Monitor, Paintbrush } from 'lucide-react';
import {
  AKKO_CODE_TO_DOM,
  formatUnitsMm,
  getMod007V509Layout,
  getSwitchMaxTravelMm,
  getSwitchShortLabel,
  isMechanicalSwitch,
  mmToUnits,
  type BoardLayoutDef,
} from '../data/ukIsoLayout';
import type { KeyHallConfig, KeymapLayerId, RgbColor, RgbSettings } from '../protocol/types';
import {
  REACTIVE_RGB_MODES,
  V509RgbEngine,
  buildRgbTopology,
  isAnimatedRgbMode,
} from '../utils/rgbAnimator';
import {
  FN_CATEGORY_STYLES,
  ModeBadgeIcons,
  getKeycodeCategory,
  getKeycodeVisual,
  isHardlockedKeycode,
} from './KeyVisuals';
import { Tooltip } from './Tooltip';

export type StudioTab =
  | 'performance'
  | 'advanced'
  | 'screen'
  | 'keymap'
  | 'macros'
  | 'gamepad'
  | 'lighting'
  | 'diagnostics'
  | 'profiles'
  | 'settings'
  | 'appSettings'
  | 'about';

export type KeyboardHighlightFeature =
  | 'actuation'
  | 'rt'
  | 'switch'
  | 'socd'
  | 'dks'
  | 'modtap'
  | 'toggle'
  | null;

interface KeyboardVisualProps {
  activeTab: StudioTab;
  activeLayer?: KeymapLayerId;
  advSubTab?: 'socd' | 'dks' | 'modtap' | 'toggle';
  keys: Record<number, KeyHallConfig>;
  keymap: Record<number, number>;
  actionSlots?: Record<0 | 1 | 2 | 3, Record<number, number>>;
  gamepadBadges?: Record<number, { short: string; analog: boolean }>;
  rgb: RgbSettings;
  ledPowerOff?: boolean;
  perKeyRgb: Record<number, RgbColor>;
  paintBrushActive: boolean;
  onPaintKey?: (keyIdx: number, clear?: boolean) => void;
  onPaintStrokeEnd?: () => void;
  pickingIndicatorKey?: boolean;
  onPickIndicatorKey?: (keyIdx: number) => void;
  indicatorKeyIndices?: number[];
  selectedKeys: Set<number>;
  onSelectKeys: (next: Set<number>) => void;
  maxSelect?: number;
  hoveredFeature?: KeyboardHighlightFeature;
  liveTravel: Record<number, number>;
  liveAdc: Record<number, number>;
  /** Real hardware actuation state per keyIdx from live OS keydown/keyup events */
  hardwareActuatedKeys?: Record<number, boolean>;
  /** Falsetouch Guard (antiJitter) flag for analog fallback accuracy */
  antiJitter?: boolean;
  osLayoutMap: Map<string, string>;
  osShiftedMap?: Map<string, string>;
  osLayoutLabel: string;
  boardLayout?: BoardLayoutDef;
  unitsPerMm?: number;
  profileMaxTravelMm?: number;
  reduceMotion?: boolean;
  supportsSideLed?: boolean;
  sideRgb?: RgbSettings;
  rgbCommonColor?: Record<number, number>;
  onClickScreen?: () => void;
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
  advSubTab,
  keys,
  keymap,
  actionSlots,
  gamepadBadges,
  rgb,
  ledPowerOff = false,
  perKeyRgb,
  paintBrushActive,
  onPaintKey,
  onPaintStrokeEnd,
  pickingIndicatorKey = false,
  onPickIndicatorKey,
  indicatorKeyIndices,
  selectedKeys,
  onSelectKeys,
  maxSelect,
  hoveredFeature = null,
  liveTravel,
  liveAdc,
  hardwareActuatedKeys,
  antiJitter = false,
  osLayoutMap,
  osShiftedMap,
  osLayoutLabel,
  boardLayout,
  unitsPerMm = 200,
  profileMaxTravelMm,
  reduceMotion = false,
  supportsSideLed = false,
  sideRgb,
  rgbCommonColor,
  onClickScreen,
}) => {
  const activeLayout = useMemo(
    () => boardLayout ?? getMod007V509Layout(),
    [boardLayout]
  );
  const boardKeys = activeLayout.keys;
  const rgbTopology = useMemo(() => buildRgbTopology(activeLayout), [activeLayout]);
  const keyRgbMetas = rgbTopology.metas;
  const rgbMetaByIdx = useMemo(
    () => new Map(keyRgbMetas.map((m) => [m.keyIdx, m])),
    [keyRgbMetas]
  );
  const keyIdxByDomCode = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const k of boardKeys) {
      if (k.domCode) {
        const list = map.get(k.domCode);
        if (list) list.push(k.keyIdx);
        else map.set(k.domCode, [k.keyIdx]);
      }
    }
    return map;
  }, [boardKeys]);
  const trayHostRef = useRef<HTMLDivElement | null>(null);
  const underglowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const keyDomRefs = useRef<
    Map<
      number,
      {
        btn: HTMLButtonElement | null;
        bar: HTMLDivElement | null;
        wash: HTMLDivElement | null;
      }
    >
  >(new Map());
  const isoSvgRefs = useRef<{
    washBot: SVGStopElement | null;
    washMid: SVGStopElement | null;
    bezel: SVGRectElement | null;
    stroke: SVGPathElement | null;
  }>({ washBot: null, washMid: null, bezel: null, stroke: null });
  const rgbBufRef = useRef<Uint8Array>(new Uint8Array(boardKeys.length * 3));
  if (rgbBufRef.current.length !== boardKeys.length * 3) {
    rgbBufRef.current = new Uint8Array(boardKeys.length * 3);
  }
  const rgbEngineRef = useRef<V509RgbEngine>(new V509RgbEngine());
  rgbEngineRef.current.setTopology(rgbTopology);
  rgbEngineRef.current.setPalette(rgbCommonColor);
  const lastUserReactiveSecRef = useRef(-10);
  const lastAutoDemoSecRef = useRef(-10);
  const autoDemoCursorRef = useRef(0);
  const prevTravelRef = useRef<Record<number, number>>({});
  const rgbRef = useRef(rgb);
  rgbRef.current = rgb;
  const perKeyRgbRef = useRef(perKeyRgb);
  perKeyRgbRef.current = perKeyRgb;

  const [boardScale, setBoardScale] = useState(1);
  const [hoveredKeyIdx, setHoveredKeyIdx] = useState<number | null>(null);
  const [hoveredKnobPart, setHoveredKnobPart] = useState<number | null>(null);
  const dragModeRef = useRef<'add' | 'remove' | 'paint' | 'erase' | null>(null);
  const selectedRef = useRef(selectedKeys);
  selectedRef.current = selectedKeys;
  const paintEndRef = useRef(onPaintStrokeEnd);
  paintEndRef.current = onPaintStrokeEnd;

  const isRgbActive = activeTab === 'lighting' && !ledPowerOff && rgb.mode !== 0 && rgb.brightness > 0;
  const shouldAnimateRgb = isRgbActive && isAnimatedRgbMode(rgb.mode) && !reduceMotion;
  const isReactiveRgbMode = isRgbActive && REACTIVE_RGB_MODES.has(rgb.mode);

  const spawnReactivePulse = useCallback(
    (keyIdx: number, isUser: boolean) => {
      const meta = rgbMetaByIdx.get(keyIdx);
      if (!meta) return;
      rgbEngineRef.current.syncConfig(rgbRef.current);
      rgbEngineRef.current.triggerTap(meta.gridRow, meta.gridCol, rgbRef.current);
      if (isUser) {
        lastUserReactiveSecRef.current = performance.now() / 1000;
      }
    },
    [rgbMetaByIdx]
  );

  const triggerReactiveKeyEdge = useCallback(
    (keyIdx: number, pressed: boolean) => {
      const meta = rgbMetaByIdx.get(keyIdx);
      if (!meta) return;
      rgbEngineRef.current.syncConfig(rgbRef.current);
      rgbEngineRef.current.triggerKey(meta.gridRow, meta.gridCol, pressed, rgbRef.current);
      if (pressed) {
        lastUserReactiveSecRef.current = performance.now() / 1000;
      }
    },
    [rgbMetaByIdx]
  );

  const isMultiSelectTab =
    (activeTab === 'performance' || activeTab === 'advanced' || activeTab === 'lighting') &&
    maxSelect !== 1;
  const isPaintingNow =
    !ledPowerOff && activeTab === 'lighting' && rgb.mode === 13 && paintBrushActive;

  useEffect(() => {
    const stopDrag = () => {
      if (dragModeRef.current === 'paint' || dragModeRef.current === 'erase') {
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
    if (isPaintingNow && onPaintKey && e.button === 2) {
      e.preventDefault();
      dragModeRef.current = 'erase';
      onPaintKey(keyIdx, true);
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();

    if (isReactiveRgbMode && !isPaintingNow) {
      spawnReactivePulse(keyIdx, true);
    }

    if (pickingIndicatorKey && onPickIndicatorKey) {
      onPickIndicatorKey(keyIdx);
      return;
    }

    if (isPaintingNow && onPaintKey) {
      dragModeRef.current = 'paint';
      onPaintKey(keyIdx);
      return;
    }

    if (maxSelect === 1 || (!isMultiSelectTab && !e.ctrlKey && !e.metaKey && !e.shiftKey)) {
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
      if (maxSelect !== undefined && next.size >= maxSelect) {
        return;
      }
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
    if (mode === 'erase' && onPaintKey) {
      onPaintKey(keyIdx, true);
      return;
    }
    if (!isMultiSelectTab) return;
    const next = new Set(selectedRef.current);
    if (mode === 'add' && !next.has(keyIdx)) {
      if (maxSelect !== undefined && next.size >= maxSelect) return;
      next.add(keyIdx);
      onSelectKeys(next);
    } else if (mode === 'remove' && next.has(keyIdx)) {
      next.delete(keyIdx);
      onSelectKeys(next);
    }
  };

  const selectPreset = (indices: number[]) =>
    onSelectKeys(new Set(maxSelect !== undefined ? indices.slice(0, maxSelect) : indices));

  const { boardW, boardH } = useMemo(() => {
    let maxX = 0;
    let maxY = 0;
    for (const k of boardKeys) {
      if (k.x + k.w > maxX) maxX = k.x + k.w;
      if (k.y + k.h > maxY) maxY = k.y + k.h;
    }
    if (activeLayout.knob) {
      maxX = Math.max(maxX, activeLayout.knob.x + 1);
      maxY = Math.max(maxY, activeLayout.knob.y + 1);
    }
    if (activeLayout.screen) {
      maxX = Math.max(maxX, activeLayout.screen.x + activeLayout.screen.w);
      maxY = Math.max(maxY, activeLayout.screen.y + activeLayout.screen.h);
    }
    return {
      boardW: Math.ceil((maxX + 0.15) * UNIT_PX),
      boardH: Math.ceil((maxY + 0.1) * UNIT_PX),
    };
  }, [boardKeys, activeLayout]);
  const trayW = boardW + 28;
  const trayH = boardH + 28;
  const underglowScale = 6;
  const underglowW = Math.ceil(boardW / underglowScale);
  const underglowH = Math.ceil(boardH / underglowScale);

  const applyRgbFrameToDom = useCallback(
    (buf: Uint8Array) => {
      const sel = selectedRef.current;
      const canvas = underglowCanvasRef.current;
      const ctx = canvas ? canvas.getContext('2d') : null;
      if (ctx) {
        ctx.clearRect(0, 0, underglowW, underglowH);
      }

      for (let i = 0; i < boardKeys.length; i++) {
        const k = boardKeys[i];
        const i3 = i * 3;
        const r = buf[i3];
        const g = buf[i3 + 1];
        const b = buf[i3 + 2];
        const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const lit = maxC > 0;
        const colorStr = lit ? `rgb(${r},${g},${b})` : '';
        // Smoothly blend keycap border from resting zinc-700 (63,63,70) toward LED color so
        // dark wave troughs never snap between black and grey (zero border flicker).
        let borderStr = '';
        if (lit) {
          const t = maxC / 255;
          const brR = Math.round(63 + (r - 63) * t);
          const brG = Math.round(63 + (g - 63) * t);
          const brB = Math.round(70 + (b - 70) * t);
          borderStr = `rgb(${brR},${brG},${brB})`;
        }

        if (ctx && lit) {
          ctx.fillStyle = colorStr;
          if (k.isIsoEnter) {
            // Draw L-shaped underglow so it doesn't bleed into the bottom-left cutout
            ctx.fillRect(
              (k.x * UNIT_PX - 2) / underglowScale,
              (k.y * UNIT_PX - 2) / underglowScale,
              (k.w * UNIT_PX - GAP_PX + 4) / underglowScale,
              (UNIT_PX - GAP_PX + 4) / underglowScale
            );
            ctx.fillRect(
              ((k.x + 0.25) * UNIT_PX - 2) / underglowScale,
              ((k.y + 1) * UNIT_PX - 2) / underglowScale,
              ((k.w - 0.25) * UNIT_PX - GAP_PX + 4) / underglowScale,
              (UNIT_PX - GAP_PX + 4) / underglowScale
            );
          } else {
            ctx.fillRect(
              (k.x * UNIT_PX - 2) / underglowScale,
              (k.y * UNIT_PX - 2) / underglowScale,
              (k.w * UNIT_PX - GAP_PX + 4) / underglowScale,
              (k.h * UNIT_PX - GAP_PX + 4) / underglowScale
            );
          }
        }

        if (k.isIsoEnter) {
          const iso = isoSvgRefs.current;
          if (iso.washBot) {
            iso.washBot.style.stopColor = lit ? colorStr : 'transparent';
            iso.washBot.style.stopOpacity = lit ? '0.30' : '0';
          }
          if (iso.washMid) {
            iso.washMid.style.stopColor = lit ? colorStr : 'transparent';
            iso.washMid.style.stopOpacity = lit ? '0.08' : '0';
          }
          if (iso.bezel) {
            iso.bezel.style.fill = lit ? colorStr : 'transparent';
            iso.bezel.style.opacity = lit ? '1' : '0';
          }
          if (iso.stroke) {
            iso.stroke.style.stroke = !sel.has(k.keyIdx) && lit ? borderStr : '';
          }
          continue;
        }

        const refs = keyDomRefs.current.get(k.keyIdx);
        if (!refs) continue;
        if (refs.bar) {
          refs.bar.style.backgroundColor = lit ? colorStr : 'transparent';
        }
        if (refs.wash) {
          refs.wash.style.background = lit
            ? `linear-gradient(to top, rgba(${r},${g},${b},0.30) 0%, rgba(${r},${g},${b},0.08) 58%, transparent 100%)`
            : 'none';
        }
        if (refs.btn) {
          refs.btn.style.borderColor = !sel.has(k.keyIdx) && lit ? borderStr : '';
        }
      }
    },
    [boardKeys, underglowW, underglowH]
  );

  // Trigger reactive RGB pulses from live hardware Hall travel rising & falling edges
  useEffect(() => {
    const prev = prevTravelRef.current;
    if (isReactiveRgbMode) {
      const allKeys = new Set<number>([
        ...Object.keys(liveTravel).map(Number),
        ...Object.keys(prev).map(Number),
      ]);
      const pressThresh = mmToUnits(0.4, unitsPerMm);
      const releaseThresh = mmToUnits(0.3, unitsPerMm);
      for (const keyIdx of allKeys) {
        const travelVal = liveTravel[keyIdx] ?? 0;
        const prevVal = prev[keyIdx] ?? 0;
        if (travelVal >= pressThresh && prevVal < pressThresh) {
          triggerReactiveKeyEdge(keyIdx, true);
        } else if (travelVal < releaseThresh && prevVal >= pressThresh) {
          triggerReactiveKeyEdge(keyIdx, false);
        }
      }
    }
    prevTravelRef.current = liveTravel;
  }, [liveTravel, isReactiveRgbMode, triggerReactiveKeyEdge, unitsPerMm]);

  // Trigger reactive RGB pulses from physical keyboard typing while on the Lighting tab
  useEffect(() => {
    if (!isReactiveRgbMode) return;
    const isEditable = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      );
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || isEditable(e.target)) return;
      const indices = keyIdxByDomCode.get(e.code);
      if (indices) {
        for (const keyIdx of indices) {
          triggerReactiveKeyEdge(keyIdx, true);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      const indices = keyIdxByDomCode.get(e.code);
      if (indices) {
        for (const keyIdx of indices) {
          triggerReactiveKeyEdge(keyIdx, false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [isReactiveRgbMode, keyIdxByDomCode, triggerReactiveKeyEdge]);

  // Clear stale DOM key refs when switching keyboard layouts
  useEffect(() => {
    const valid = new Set(boardKeys.map((k) => k.keyIdx));
    for (const keyIdx of keyDomRefs.current.keys()) {
      if (!valid.has(keyIdx)) {
        keyDomRefs.current.delete(keyIdx);
      }
    }
  }, [boardKeys]);

  // Immediately show a center preview pulse when switching into a reactive mode
  useEffect(() => {
    if (!isReactiveRgbMode) return;
    rgbEngineRef.current.setTopology(rgbTopology);
    rgbEngineRef.current.syncConfig(rgbRef.current);
    const nowSec = performance.now() / 1000;
    lastAutoDemoSecRef.current = nowSec;
    const centerKey = rgbMetaByIdx.has(rgbTopology.centerKeyIdx)
      ? rgbTopology.centerKeyIdx
      : boardKeys[Math.floor(boardKeys.length / 2)]?.keyIdx;
    if (centerKey !== undefined) {
      spawnReactivePulse(centerKey, false);
    }
  }, [isReactiveRgbMode, rgb.mode, rgbTopology, rgbMetaByIdx, boardKeys, spawnReactivePulse]);

  // Main RGB animation & static-frame effect (strictly 0% CPU when hidden, static, or off Lighting tab)
  useEffect(() => {
    if (rgbBufRef.current.length !== boardKeys.length * 3) {
      rgbBufRef.current = new Uint8Array(boardKeys.length * 3);
    }

    if (!isRgbActive) {
      // Clear any leftover inline border/stroke colors when leaving Lighting tab or turning RGB off
      for (const refs of keyDomRefs.current.values()) {
        if (refs.btn) refs.btn.style.borderColor = '';
      }
      if (isoSvgRefs.current.stroke) {
        isoSvgRefs.current.stroke.style.stroke = '';
      }
      return;
    }

    const demoKeys = rgbTopology.demoKeyIndices;
    const engine = rgbEngineRef.current;
    engine.setTopology(rgbTopology);

    if (!shouldAnimateRgb) {
      engine.syncConfig(rgbRef.current);
      engine.writeFrame(rgbBufRef.current, keyRgbMetas, rgbRef.current, perKeyRgbRef.current);
      applyRgbFrameToDom(rgbBufRef.current);
      return;
    }

    let rafId: number | null = null;
    let lastTs = performance.now();

    const tick = (ts: number) => {
      if (document.hidden) {
        rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;
      const curRgb = rgbRef.current;
      const nowSec = ts / 1000;

      // Gentle auto-demo pulse when user hasn't typed/clicked recently in reactive modes
      const speedDelay = Math.max(1, Math.min(5, Math.round(curRgb.speed) + 1));
      if (
        REACTIVE_RGB_MODES.has(curRgb.mode) &&
        demoKeys.length > 0 &&
        nowSec - lastUserReactiveSecRef.current > 3.2 &&
        nowSec - lastAutoDemoSecRef.current > 1.15 + speedDelay * 0.25
      ) {
        lastAutoDemoSecRef.current = nowSec;
        const candidate = demoKeys[autoDemoCursorRef.current % demoKeys.length];
        autoDemoCursorRef.current += 1;
        spawnReactivePulse(candidate, false);
      }

      engine.advance(dt, curRgb);
      engine.writeFrame(rgbBufRef.current, keyRgbMetas, curRgb, perKeyRgbRef.current);
      applyRgbFrameToDom(rgbBufRef.current);
      rafId = window.requestAnimationFrame(tick);
    };

    const shouldRun = () => !document.hidden && document.hasFocus();

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const startLoop = () => {
      if (rafId === null && shouldRun()) {
        lastTs = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const syncLoop = () => {
      if (shouldRun()) {
        startLoop();
      } else {
        stopLoop();
      }
    };

    // Render one initial frame even if unfocused, then animate only while focused & visible
    // (zero WebView2/DWM GPU overhead if Gauss is left open on a second monitor while gaming).
    engine.writeFrame(rgbBufRef.current, keyRgbMetas, rgbRef.current, perKeyRgbRef.current);
    applyRgbFrameToDom(rgbBufRef.current);
    startLoop();
    document.addEventListener('visibilitychange', syncLoop);
    window.addEventListener('focus', syncLoop);
    window.addEventListener('blur', stopLoop);
    return () => {
      document.removeEventListener('visibilitychange', syncLoop);
      window.removeEventListener('focus', syncLoop);
      window.removeEventListener('blur', stopLoop);
      stopLoop();
    };
  }, [
    isRgbActive,
    shouldAnimateRgb,
    boardKeys,
    rgbTopology,
    keyRgbMetas,
    applyRgbFrameToDom,
    spawnReactivePulse,
  ]);

  // Re-evaluate static RGB frames (Static Color, Per-Key Custom, or Reduce Motion) on state changes
  useEffect(() => {
    if (!isRgbActive || shouldAnimateRgb) return;
    if (rgbBufRef.current.length !== boardKeys.length * 3) {
      rgbBufRef.current = new Uint8Array(boardKeys.length * 3);
    }
    const engine = rgbEngineRef.current;
    engine.syncConfig(rgb);
    engine.writeFrame(rgbBufRef.current, keyRgbMetas, rgb, perKeyRgb);
    applyRgbFrameToDom(rgbBufRef.current);
  }, [
    isRgbActive,
    shouldAnimateRgb,
    boardKeys,
    keyRgbMetas,
    rgb,
    perKeyRgb,
    selectedKeys,
    hoveredKeyIdx,
    applyRgbFrameToDom,
  ]);

  useEffect(() => {
    const el = trayHostRef.current;
    if (!el) return;
    const updateScale = () => {
      const w = el.clientWidth;
      if (w > 0) {
        const widthScale = w / trayW;
        // Gently cap height relative to viewport so the keyboard + options below fit comfortably
        const maxTrayH = Math.max(225, Math.min(trayH * 0.92, window.innerHeight * 0.355));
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

  const perfFocus =
    activeTab === 'performance' &&
    (hoveredFeature === 'actuation' || hoveredFeature === 'rt' || hoveredFeature === 'switch')
      ? hoveredFeature
      : null;
  const advFocus =
    activeTab === 'advanced'
      ? hoveredFeature === 'socd' ||
        hoveredFeature === 'dks' ||
        hoveredFeature === 'modtap' ||
        hoveredFeature === 'toggle'
        ? hoveredFeature
        : (advSubTab ?? 'socd')
      : null;
  const hasAnyModTap = useMemo(
    () => Object.values(keys).some((c) => c.mode === 3),
    [keys]
  );

  const getPhysicalLabel = (k: (typeof boardKeys)[number]): string => {
    if (k.domCode && osLayoutMap.has(k.domCode)) {
      const ch = osLayoutMap.get(k.domCode);
      if (ch && ch.trim().length > 0) {
        return ch.length === 1 ? ch.toUpperCase() : ch;
      }
    }
    return k.label;
  };

  const getKeyDisplayVisual = (k: (typeof boardKeys)[number], showModTapPair: boolean) => {
    if (showModTapPair) {
      const tapCode = actionSlots?.[1]?.[k.keyIdx] ?? 0;
      return getKeycodeVisual(tapCode, osLayoutMap);
    }
    if (activeTab === 'keymap' || activeTab === 'macros') {
      const mappedCode = keymap[k.keyIdx] ?? (activeLayer === 'base' ? k.defaultCode : 0);
      return getKeycodeVisual(mappedCode, osLayoutMap);
    }
    const phys = getPhysicalLabel(k);
    return { short: phys, fullName: phys };
  };

  return (
    <div className="chassis-frame rounded-2xl border border-zinc-800/90 p-2.5 select-none">
      {/* Top Quick Selection & Legend Strip */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="mr-1 font-semibold text-zinc-400">
            Selected: <span className="font-mono text-amber-400">{selectedKeys.size}</span>
            {maxSelect !== undefined && <span className="text-zinc-500"> / {maxSelect}</span>}
          </span>
          {maxSelect === undefined &&
            (
              [
                { label: 'All', ids: boardKeys.map((k) => k.keyIdx), tip: `Select all ${boardKeys.length} keys for batch editing` },
                { label: 'WASD', ids: activeLayout.wasdIndices, tip: 'Select W, A, S, D movement keys' },
                { label: 'FPS', ids: activeLayout.fpsIndices, tip: 'Select common FPS cluster (WASD, Q, E, R, F, Shift, Ctrl, Space)' },
                { label: 'Alphas', ids: activeLayout.alphaIndices, tip: 'Select all letter keys' },
                { label: 'Mods', ids: activeLayout.modifierIndices, tip: 'Select Shift, Ctrl, Alt, Win & Caps Lock' },
              ] as const
            ).map((p) => (
              <Tooltip key={p.label} content={p.tip}>
                <button
                  type="button"
                  onClick={() => selectPreset([...p.ids])}
                  className="rounded-md border border-zinc-700/70 bg-zinc-900/90 px-2 py-1 font-medium text-zinc-300 transition hover:border-amber-500/60 hover:text-amber-200"
                >
                  {p.label}
                </button>
              </Tooltip>
            ))}
          <Tooltip content="Clear key selection">
            <button
              type="button"
              onClick={() => selectPreset([])}
              className="rounded-md border border-zinc-800 bg-zinc-950/90 px-2 py-1 text-zinc-500 transition hover:border-zinc-600 hover:text-zinc-200"
            >
              Clear
            </button>
          </Tooltip>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
          {isPaintingNow && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
              <Paintbrush className="h-3 w-3" /> Brush Active — Drag to Paint · Right-Click to Clear
            </span>
          )}
          <Tooltip content="Live keycap legends detected from your OS keyboard layout via navigator.keyboard">
            <span className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950/80 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
              <Globe className="h-3 w-3 text-sky-400" /> {osLayoutLabel}
            </span>
          </Tooltip>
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
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-teal-400" /> Macro Assigned
              </span>
              {hasAnyModTap && (
                <Tooltip content="Mod-Tap (top: Tap key · bottom: Hold key)">
                  <span className="inline-flex items-center gap-1">
                    <ModeBadgeIcons.MT className="h-3 w-3 text-fuchsia-400" /> MT
                  </span>
                </Tooltip>
              )}
            </>
          ) : activeTab === 'keymap' && hasAnyModTap ? (
            <Tooltip content="Mod-Tap (top: Tap key · bottom: Hold key)">
              <span className="inline-flex items-center gap-1">
                <ModeBadgeIcons.MT className="h-3 w-3 text-fuchsia-400" /> MT
              </span>
            </Tooltip>
          ) : activeTab === 'gamepad' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-teal-400" /> Analog Axis / Trigger
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-sky-400" /> Digital Button
              </span>
            </>
          ) : activeTab === 'performance' || activeTab === 'advanced' ? (
            <>
              {activeTab === 'performance' && (
                <Tooltip content="Rapid Trigger enabled on key">
                  <span className="inline-flex items-center gap-1">
                    <ModeBadgeIcons.RT className="h-3 w-3 text-sky-400" /> RT
                  </span>
                </Tooltip>
              )}
              <Tooltip content="SOCD (last-input priority pair)">
                <span className="inline-flex items-center gap-1">
                  <ModeBadgeIcons.SOCD className="h-3 w-3 text-emerald-400" /> SOCD
                </span>
              </Tooltip>
              <Tooltip content="Dynamic Keystroke (up to 4 actions by depth)">
                <span className="inline-flex items-center gap-1">
                  <ModeBadgeIcons.DKS className="h-3 w-3 text-violet-400" /> DKS
                </span>
              </Tooltip>
              <Tooltip content="Mod-Tap (quick tap vs. hold key)">
                <span className="inline-flex items-center gap-1">
                  <ModeBadgeIcons.MT className="h-3 w-3 text-fuchsia-400" /> MT
                </span>
              </Tooltip>
              <Tooltip content="Toggle Key (latch key held on press)">
                <span className="inline-flex items-center gap-1">
                  <ModeBadgeIcons.TGL className="h-3 w-3 text-indigo-400" /> TGL
                </span>
              </Tooltip>
            </>
          ) : null}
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
            onContextMenu={(e) => {
              if (isPaintingNow) e.preventDefault();
            }}
            onPointerLeave={() => {
              setHoveredKeyIdx(null);
              setHoveredKnobPart(null);
            }}
          >
          {/* Left & Right Side LED Diffuser Strips (boards with sideLightLayout) */}
          {supportsSideLed && (() => {
            const sideOn = !ledPowerOff && sideRgb && sideRgb.mode !== 0 && sideRgb.brightness > 0;
            const sideAlpha = sideOn ? 0.3 + (sideRgb.brightness / 4) * 0.7 : 0;
            const isRainbow = sideOn && (sideRgb.colorPreset === 7 || sideRgb.mode === 3 || sideRgb.mode === 4 || sideRgb.mode === 5);
            const solidColor = sideOn ? `rgb(${sideRgb.r}, ${sideRgb.g}, ${sideRgb.b})` : undefined;
            const stripStyle: React.CSSProperties = sideOn
              ? {
                  background: isRainbow
                    ? 'linear-gradient(180deg, #ff3b5c 0%, #f59e0b 25%, #22c55e 50%, #38bdf8 75%, #a855f7 100%)'
                    : solidColor,
                  opacity: sideAlpha,
                  boxShadow: isRainbow
                    ? '0 0 10px 1px rgba(56, 189, 248, 0.45)'
                    : `0 0 10px 1px rgba(${sideRgb.r}, ${sideRgb.g}, ${sideRgb.b}, ${(sideAlpha * 0.65).toFixed(2)})`,
                }
              : {
                  background: 'rgba(63, 63, 70, 0.45)',
                  opacity: 0.6,
                };
            return (
              <>
                <div
                  aria-hidden="true"
                  title="Left Side LED Strip"
                  className="pointer-events-none absolute left-[4px] top-[18%] bottom-[18%] w-[4px] rounded-full transition-opacity duration-200"
                  style={stripStyle}
                />
                <div
                  aria-hidden="true"
                  title="Right Side LED Strip"
                  className="pointer-events-none absolute right-[4px] top-[18%] bottom-[18%] w-[4px] rounded-full transition-opacity duration-200"
                  style={stripStyle}
                />
              </>
            );
          })()}
          <div className="relative" style={{ width: boardW, height: boardH }}>
            {/* Soft plate RGB underglow layer (single low-res canvas, zero CSS box-shadow repaints) */}
            {isRgbActive && (
              <canvas
                ref={underglowCanvasRef}
                width={underglowW}
                height={underglowH}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  width: boardW,
                  height: boardH,
                  filter: 'blur(11px)',
                  opacity: 0.45,
                }}
              />
            )}
            {/* Minimalist Matte Anodized Rotary Knob — flush 1u grid footprint */}
            {activeLayout.knob && (() => {
              const knobDef = activeLayout.knob;
              const ccwAct = knobDef.actions.find((a) => a.id === 'ccw');
              const pressAct = knobDef.actions.find((a) => a.id === 'press');
              const cwAct = knobDef.actions.find((a) => a.id === 'cw');
              const ccwIdx = ccwAct?.keyIdx ?? -1;
              const pressIdx = pressAct?.keyIdx ?? -2;
              const cwIdx = cwAct?.keyIdx ?? -3;

              const knobInteractive = activeTab === 'keymap' || activeTab === 'macros';
              const isFnTab = (activeTab === 'keymap' || activeTab === 'macros') && activeLayer !== 'base';
              const selCcw = ccwAct ? selectedKeys.has(ccwIdx) : false;
              const selPress = pressAct ? selectedKeys.has(pressIdx) : false;
              const selCw = cwAct ? selectedKeys.has(cwIdx) : false;

              const ccwCode = ccwAct ? (keymap[ccwIdx] ?? (activeLayer === 'base' ? ccwAct.defaultCode : 0)) : 0;
              const pressCode = pressAct ? (keymap[pressIdx] ?? (activeLayer === 'base' ? pressAct.defaultCode : 0)) : 0;
              const cwCode = cwAct ? (keymap[cwIdx] ?? (activeLayer === 'base' ? cwAct.defaultCode : 0)) : 0;

              const ccwIsMacro = ((ccwCode >>> 0) & 0xff) === 0x09;
              const pressIsMacro = ((pressCode >>> 0) & 0xff) === 0x09;
              const cwIsMacro = ((cwCode >>> 0) & 0xff) === 0x09;
              const pressMeta = getKeycodeVisual(pressCode, osLayoutMap);
              const PressIcon = pressMeta.icon;

              const toggleKnobPart = (idx: number) => {
                if (!knobInteractive || idx < 0) return;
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
                hoveredKnobPart === ccwIdx || selCcw
                  ? -22
                  : hoveredKnobPart === cwIdx || selCw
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

              const leftStyle = arcStroke(selCcw, hoveredKnobPart === ccwIdx, ccwCode !== 0, ccwIsMacro);
              const rightStyle = arcStroke(selCw, hoveredKnobPart === cwIdx, cwCode !== 0, cwIsMacro);

              const dialStroke = selPress
                ? '#f59e0b'
                : hoveredKnobPart === pressIdx && knobInteractive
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
                    left: knobDef.x * UNIT_PX - offset,
                    top: knobDef.y * UNIT_PX - offset,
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
                          setHoveredKnobPart(ccwIdx);
                        }}
                        onPointerLeave={() => setHoveredKnobPart(null)}
                        onClick={() => toggleKnobPart(ccwIdx)}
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
                          setHoveredKnobPart(cwIdx);
                        }}
                        onPointerLeave={() => setHoveredKnobPart(null)}
                        onClick={() => toggleKnobPart(cwIdx)}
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
                        setHoveredKnobPart(pressIdx);
                      }}
                      onPointerLeave={() => setHoveredKnobPart(null)}
                      onClick={() => toggleKnobPart(pressIdx)}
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

            {/* Onboard TFT / OLED Screen Widget */}
            {activeLayout.screen && (() => {
              const scr = activeLayout.screen;
              const scrLeft = scr.x * UNIT_PX;
              const scrTop = scr.y * UNIT_PX;
              const scrWidth = scr.w * UNIT_PX - GAP_PX;
              const scrHeight = scr.h * UNIT_PX - GAP_PX;
              const isScreenTab = activeTab === 'screen';
              const shortLabel = (scr.label ?? 'TFT').replace(/^TFT\s*/i, '');
              return (
                <Tooltip
                  content={
                    onClickScreen
                      ? `Onboard Screen (${scr.label ?? 'TFT'}) — click to open Screen tab`
                      : `Onboard Screen (${scr.label ?? 'TFT'})`
                  }
                >
                  <button
                    type="button"
                    onClick={() => onClickScreen?.()}
                    disabled={!onClickScreen}
                    style={{
                      left: `${scrLeft}px`,
                      top: `${scrTop}px`,
                      width: `${scrWidth}px`,
                      height: `${scrHeight}px`,
                    }}
                    className={`group absolute flex flex-col items-center justify-center gap-0.5 overflow-hidden rounded-[8px] border bg-gradient-to-b from-[#0b1320] to-[#060910] p-1.5 shadow-inner transition ${
                      isScreenTab
                        ? 'border-sky-400/85 ring-1 ring-sky-400/50 shadow-[0_0_12px_rgba(56,189,248,0.28)]'
                        : onClickScreen
                          ? 'border-zinc-700/90 hover:border-sky-400/70 hover:from-[#0f1b2e] active:scale-[0.97]'
                          : 'border-zinc-800/90'
                    }`}
                  >
                    <div className="pointer-events-none absolute inset-[3px] rounded-[5px] border border-sky-400/20 bg-gradient-to-br from-sky-500/12 via-transparent to-indigo-500/10" />
                    <Monitor
                      className={`relative z-10 h-3.5 w-3.5 transition-colors ${
                        isScreenTab
                          ? 'text-sky-300'
                          : 'text-sky-400/80 group-hover:text-sky-300'
                      }`}
                    />
                    <span className="relative z-10 max-w-full truncate font-mono text-[8.5px] font-semibold tracking-tight text-sky-200/85">
                      {shortLabel}
                    </span>
                  </button>
                </Tooltip>
              );
            })()}

            {boardKeys.map((k) => {
              const cfg = keys[k.keyIdx];
              const isSelected = selectedKeys.has(k.keyIdx);
              const travel = liveTravel[k.keyIdx] ?? 0;
              const maxMm = profileMaxTravelMm ?? getSwitchMaxTravelMm(cfg?.switchTypeId);
              const maxUnits = Math.max(1, mmToUnits(maxMm, unitsPerMm));
              const clampedTravel = Math.min(maxUnits, Math.max(0, travel));
              const travelFrac = Math.min(1, clampedTravel / maxUnits);
              const hwActuated = hardwareActuatedKeys?.[k.keyIdx];
              const fallbackFloorUnits = mmToUnits(antiJitter ? 0.3 : 0.1, unitsPerMm);
              const fallbackActUnits = cfg
                ? Math.max(fallbackFloorUnits, cfg.actuationUnits + cfg.topDeadzoneUnits)
                : mmToUnits(0.3, unitsPerMm);
              const isPressed = hwActuated !== undefined ? hwActuated : travel >= fallbackActUnits;
              const adc = liveAdc[k.keyIdx];

              const left = k.x * UNIT_PX;
              const top = k.y * UNIT_PX;
              const width = k.w * UNIT_PX - GAP_PX;
              const height = k.h * UNIT_PX - GAP_PX;

              const isAdvanced = cfg && (cfg.mode === 2 || cfg.mode === 3 || cfg.mode === 4 || cfg.mode === 5);
              const isBindingTab = activeTab === 'keymap' || activeTab === 'macros';
              const isFnTab = isBindingTab && activeLayer !== 'base';
              const isBaseModTap =
                cfg?.mode === 3 &&
                ((isBindingTab && activeLayer === 'base') || advFocus === 'modtap');
              const displayVisual = getKeyDisplayVisual(k, isBaseModTap);
              const DisplayIcon = displayVisual.icon;
              const boundCodeHere = keymap[k.keyIdx] ?? (activeLayer === 'base' ? k.defaultCode : 0);
              const modTapTapCode = isBaseModTap ? (actionSlots?.[1]?.[k.keyIdx] ?? 0) : 0;
              const modTapHoldCode = isBaseModTap
                ? (actionSlots?.[0]?.[k.keyIdx] ?? keymap[k.keyIdx] ?? k.defaultCode)
                : 0;
              const modTapHoldVisual = isBaseModTap
                ? getKeycodeVisual(modTapHoldCode, osLayoutMap)
                : null;
              const ModTapHoldIcon = modTapHoldVisual?.icon;
              const isHardlocked = isBindingTab && isHardlockedKeycode(boundCodeHere);
              const isMacroBound =
                isBindingTab &&
                (((boundCodeHere >>> 0) & 0xff) === 0x09 ||
                  (isBaseModTap && ((modTapTapCode >>> 0) & 0xff) === 0x09));
              const fnCode = isFnTab ? keymap[k.keyIdx] ?? 0 : 0;
              const fnCat = isFnTab ? getKeycodeCategory(fnCode) : 'none';
              const fnStyle = fnCat !== 'none' ? FN_CATEGORY_STYLES[fnCat] : null;
              const fnAssigned = fnStyle !== null;
              const activeKeyStyle = isFnTab ? fnStyle : isMacroBound ? FN_CATEGORY_STYLES.macro : null;

              // Secondary / shifted glyph (e.g. £ on 3, " on 2, @ on ', ~ on #), strictly following active OS layout
              const secondaryGlyph = (() => {
                if (isFnTab || DisplayIcon) return undefined;
                if (isBaseModTap) {
                  const tapDom = AKKO_CODE_TO_DOM.get(modTapTapCode);
                  if (!tapDom) return undefined;
                  return osShiftedMap?.get(tapDom);
                }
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

              // Per-key RGB metadata (for hex readout on Per-Key Custom mode)
              const pk = perKeyRgb[k.keyIdx];
              const pkLit = pk && (pk.r > 0 || pk.g > 0 || pk.b > 0);

              const gpBadge = activeTab === 'gamepad' ? gamepadBadges?.[k.keyIdx] : undefined;

              const matchesAdvFocus =
                advFocus === 'socd'
                  ? cfg?.mode === 7
                  : advFocus === 'dks'
                    ? cfg?.mode === 2
                    : advFocus === 'modtap'
                      ? cfg?.mode === 3
                      : advFocus === 'toggle'
                        ? cfg?.mode === 4 || cfg?.mode === 5
                        : false;
              const isMechKey = isMechanicalSwitch(cfg?.switchTypeId);
              const isFeatureDimmed =
                (perfFocus === 'rt' && (!cfg?.rtEnabled || isMechKey)) || (advFocus !== null && !matchesAdvFocus);
              const isRtFocused = perfFocus === 'rt' && Boolean(cfg?.rtEnabled) && !isMechKey;
              const hasSeparateRt = Boolean(
                cfg && !isMechKey && cfg.rtEnabled && cfg.rtPressUnits !== cfg.rtReleaseUnits
              );
              const isActFocused = perfFocus === 'actuation' && Boolean(cfg) && !isMechKey;
              const isSwitchFocused = perfFocus === 'switch' && Boolean(cfg);
              const hasSeparateRelease = Boolean(
                cfg && !isMechKey && !cfg.rtEnabled && cfg.actuationUnits !== cfg.releaseUnits
              );
              const isAdvFocused = advFocus !== null && matchesAdvFocus;

              let bottomReadout = '';
              if (activeTab === 'gamepad') {
                bottomReadout = gpBadge ? gpBadge.short : '';
              } else if (activeTab === 'diagnostics') {
                bottomReadout =
                  clampedTravel > 0
                    ? `${formatUnitsMm(clampedTravel, false, unitsPerMm)}`
                    : adc !== undefined
                      ? `${adc}`
                      : '—';
              } else if (advFocus !== null) {
                if (matchesAdvFocus && cfg) {
                  if (cfg.mode === 7) {
                    if (cfg.socdPartnerIdx !== 0xff) {
                      const partner = activeLayout.keyByIdx.get(cfg.socdPartnerIdx);
                      bottomReadout = partner ? getPhysicalLabel(partner) : `k${cfg.socdPartnerIdx}`;
                    } else {
                      bottomReadout = 'SOCD';
                    }
                  } else if (cfg.mode === 3) {
                    bottomReadout = modTapHoldVisual?.short ?? '';
                  } else if (cfg.mode === 2) {
                    bottomReadout = `↓${formatUnitsMm(cfg.dksActuationUnits, false, unitsPerMm)}`;
                  } else {
                    bottomReadout = 'TGL';
                  }
                }
              } else if (activeTab === 'keymap' || activeTab === 'macros') {
                bottomReadout = isBaseModTap
                  ? (modTapHoldVisual?.short ?? '')
                  : isFnTab || isMacroBound
                    ? getPhysicalLabel(k)
                    : '';
              } else if (activeTab === 'lighting') {
                bottomReadout =
                  rgb.mode === 13 && pkLit
                    ? `#${[pk.r, pk.g, pk.b].map((n) => n.toString(16).padStart(2, '0')).join('')}`
                    : '';
              } else if (perfFocus === 'rt') {
                bottomReadout = '';
              } else if (cfg) {
                bottomReadout = isMechKey
                  ? 'MECH'
                  : `${formatUnitsMm(cfg.actuationUnits, false, unitsPerMm)}`;
              }

              const advHighlightCap =
                advFocus === 'socd'
                  ? 'keycap-surface border-emerald-400/80 bg-gradient-to-b from-emerald-500/20 to-[#0d1814] shadow-[0_0_12px_-3px_rgba(52,211,153,0.45)] hover:border-emerald-300'
                  : advFocus === 'dks'
                    ? 'keycap-surface border-violet-400/80 bg-gradient-to-b from-violet-500/20 to-[#13101e] shadow-[0_0_12px_-3px_rgba(167,139,250,0.45)] hover:border-violet-300'
                    : advFocus === 'modtap'
                      ? 'keycap-surface border-fuchsia-400/80 bg-gradient-to-b from-fuchsia-500/20 to-[#1a101d] shadow-[0_0_12px_-3px_rgba(232,121,249,0.45)] hover:border-fuchsia-300'
                      : 'keycap-surface border-indigo-400/80 bg-gradient-to-b from-indigo-500/20 to-[#101220] shadow-[0_0_12px_-3px_rgba(129,140,248,0.45)] hover:border-indigo-300';

              const advHighlightStroke =
                advFocus === 'socd'
                  ? 'rgba(52, 211, 153, 0.85)'
                  : advFocus === 'dks'
                    ? 'rgba(167, 139, 250, 0.85)'
                    : advFocus === 'modtap'
                      ? 'rgba(232, 121, 249, 0.85)'
                      : 'rgba(129, 140, 248, 0.85)';

              const stateClasses = isSelected
                ? 'keycap-selected border-amber-400/90 bg-gradient-to-b from-amber-500/20 to-amber-950/35'
                : isFeatureDimmed
                  ? 'keycap-surface border-zinc-800/60 bg-gradient-to-b from-[#12141a] to-[#0d0f14] opacity-40 hover:opacity-85 hover:border-zinc-600'
                  : isRtFocused
                    ? 'keycap-surface border-sky-400/80 bg-gradient-to-b from-sky-500/20 to-[#0d141c] shadow-[0_0_12px_-3px_rgba(56,189,248,0.45)] hover:border-sky-300'
                    : isAdvFocused
                      ? advHighlightCap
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
                    : isBindingTab && isBaseModTap
                      ? 'keycap-surface border-fuchsia-500/45 bg-gradient-to-b from-[#1d1522] to-[#130f18] hover:border-fuchsia-400/80'
                      : isPressed
                        ? 'keycap-surface border-sky-400 bg-gradient-to-b from-sky-500/25 to-sky-950/50 translate-y-[1px]'
                      : activeTab === 'performance' && cfg?.mode === 7
                        ? 'keycap-surface border-emerald-500/45 bg-gradient-to-b from-[#171c26] to-[#11151d] hover:border-emerald-400/80'
                        : activeTab === 'performance' && isAdvanced
                          ? 'keycap-surface border-violet-500/45 bg-gradient-to-b from-[#171a26] to-[#11131d] hover:border-violet-400/80'
                          : activeTab === 'performance' && cfg?.rtEnabled && !isMechKey
                            ? 'keycap-surface border-sky-500/40 bg-gradient-to-b from-[#161b25] to-[#10141c] hover:border-sky-400/80'
                            : 'keycap-surface border-zinc-800/90 bg-gradient-to-b from-[#181b22] to-[#111319] hover:border-zinc-600';

              const isoCutX = Math.round(0.25 * UNIT_PX);
              const isoCutY = UNIT_PX - GAP_PX;
              const isoPath = k.isIsoEnter
                ? buildIsoEnterPath(width, height, isoCutX, isoCutY)
                : '';

              const isoStroke = isSelected
                ? 'rgba(251, 191, 36, 0.95)'
                : isFeatureDimmed
                  ? 'rgba(39, 39, 42, 0.5)'
                  : isRtFocused
                    ? 'rgba(56, 189, 248, 0.85)'
                    : isAdvFocused
                      ? advHighlightStroke
                      : hoveredKeyIdx === k.keyIdx
                        ? '#52525b'
                        : isFnTab
                          ? fnStyle
                            ? fnStyle.isoStroke
                            : 'rgba(39, 39, 42, 0.6)'
                          : activeKeyStyle
                            ? activeKeyStyle.isoStroke
                            : isBindingTab && isBaseModTap
                              ? 'rgba(217, 70, 239, 0.5)'
                              : isPressed
                                ? '#38bdf8'
                              : activeTab === 'performance' && cfg?.mode === 7
                                ? 'rgba(16, 185, 129, 0.45)'
                                : activeTab === 'performance' && isAdvanced
                                  ? 'rgba(139, 92, 246, 0.45)'
                                  : activeTab === 'performance' && cfg?.rtEnabled && !isMechKey
                                    ? 'rgba(14, 165, 233, 0.4)'
                                    : 'rgba(39, 39, 42, 0.9)';

              const advHighlightFillTop =
                advFocus === 'socd'
                  ? '#0a2d26'
                  : advFocus === 'dks'
                    ? '#221a3d'
                    : advFocus === 'modtap'
                      ? '#32163c'
                      : '#1a1c3c';

              const advHighlightFillBot =
                advFocus === 'socd'
                  ? '#0d1814'
                  : advFocus === 'dks'
                    ? '#13101e'
                    : advFocus === 'modtap'
                      ? '#1a101d'
                      : '#101220';

              const isoFillTop = isSelected
                ? '#37280e'
                : isFeatureDimmed
                  ? '#12141a'
                  : isRtFocused
                    ? '#09293b'
                    : isAdvFocused
                      ? advHighlightFillTop
                      : isFnTab
                        ? fnStyle
                          ? fnStyle.isoFillTop
                          : '#12141a'
                        : activeKeyStyle
                          ? activeKeyStyle.isoFillTop
                          : isBindingTab && isBaseModTap
                            ? '#1d1522'
                            : isPressed
                              ? '#0a3147'
                              : '#181b22';

              const isoFillBot = isSelected
                ? '#1d100b'
                : isFeatureDimmed
                  ? '#0d0f14'
                  : isRtFocused
                    ? '#0d141c'
                    : isAdvFocused
                      ? advHighlightFillBot
                      : isFnTab
                        ? fnStyle
                          ? fnStyle.isoFillBot
                          : '#0d0f14'
                        : activeKeyStyle
                          ? activeKeyStyle.isoFillBot
                          : isBindingTab && isBaseModTap
                            ? '#130f18'
                            : isPressed
                              ? '#0a2a3f'
                              : '#111319';

              return (
                <button
                  key={k.keyIdx}
                  type="button"
                  ref={(el) => {
                    if (k.isIsoEnter) return;
                    const cur = keyDomRefs.current.get(k.keyIdx) ?? { btn: null, bar: null, wash: null };
                    cur.btn = el;
                    keyDomRefs.current.set(k.keyIdx, cur);
                  }}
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
                    transform: k.angle ? `rotate(${k.angle}deg)` : undefined,
                    clipPath: k.isIsoEnter
                      ? `polygon(0px 0px, ${width}px 0px, ${width}px ${height}px, ${isoCutX}px ${height}px, ${isoCutX}px ${isoCutY}px, 0px ${isoCutY}px)`
                      : undefined,
                  }}
                  className={`group absolute flex ${
                    isPaintingNow ? 'cursor-crosshair' : 'cursor-pointer'
                  } flex-col justify-between overflow-hidden px-1.5 py-1.5 text-left ${
                    indicatorKeyIndices?.includes(k.keyIdx)
                      ? 'ring-2 ring-amber-400/90 ring-offset-1 ring-offset-[#090b10]'
                      : ''
                  } ${
                    shouldAnimateRgb
                      ? 'transition-[transform,opacity] duration-100'
                      : 'transition-[background-color,border-color,transform,opacity] duration-100'
                  } active:translate-y-[1.5px] active:scale-[0.985] ${
                    k.isIsoEnter
                      ? `bg-transparent border-0 ${
                          isFeatureDimmed && !isSelected
                            ? 'opacity-40 hover:opacity-85'
                            : isFnTab && !fnAssigned && !isSelected
                              ? 'opacity-60 hover:opacity-100'
                              : ''
                        }`
                      : `rounded-[8px] border ${stateClasses}`
                  }`}
                >
                  {/* Direct-DOM animated LED overlays for rectangular keycaps (zero React re-renders per frame) */}
                  {!k.isIsoEnter && isRgbActive && (
                    <>
                      <div
                        ref={(el) => {
                          const cur = keyDomRefs.current.get(k.keyIdx) ?? { btn: null, bar: null, wash: null };
                          cur.wash = el;
                          keyDomRefs.current.set(k.keyIdx, cur);
                        }}
                        className="pointer-events-none absolute inset-0"
                      />
                      <div
                        ref={(el) => {
                          const cur = keyDomRefs.current.get(k.keyIdx) ?? { btn: null, bar: null, wash: null };
                          cur.bar = el;
                          keyDomRefs.current.set(k.keyIdx, cur);
                        }}
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-[4px]"
                      />
                    </>
                  )}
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
                        <clipPath id="isoEnterClip">
                          <path d={isoPath} />
                        </clipPath>
                        <mask id="isoDarkBezelMask">
                          <path d={isoPath} fill="white" />
                          <path d={isoPath} transform="translate(0, -3)" fill="black" />
                        </mask>
                        <mask id="isoTopHighlightMask">
                          <path d={isoPath} fill="white" />
                          <path d={isoPath} transform="translate(0, 1)" fill="black" />
                        </mask>
                        {isRgbActive && (
                          <linearGradient id="isoRgbWash" x1="0" y1="1" x2="0" y2="0">
                            <stop
                              ref={(el) => {
                                isoSvgRefs.current.washBot = el;
                              }}
                              offset="0%"
                              stopColor="transparent"
                              stopOpacity="0"
                            />
                            <stop
                              ref={(el) => {
                                isoSvgRefs.current.washMid = el;
                              }}
                              offset="58%"
                              stopColor="transparent"
                              stopOpacity="0"
                            />
                            <stop offset="100%" stopColor="transparent" stopOpacity="0" />
                          </linearGradient>
                        )}
                      </defs>
                      <path
                        d={isoPath}
                        fill="url(#isoEnterGrad)"
                      />
                      <g clipPath="url(#isoEnterClip)">
                        <path
                          d={isoPath}
                          fill={isSelected ? 'rgba(253, 224, 71, 0.28)' : 'rgba(255, 255, 255, 0.08)'}
                          mask="url(#isoTopHighlightMask)"
                        />
                        <path
                          d={isoPath}
                          fill={isSelected ? 'rgba(180, 83, 9, 0.52)' : 'rgba(0, 0, 0, 0.55)'}
                          mask="url(#isoDarkBezelMask)"
                        />
                        {isRgbActive && (
                          <>
                            <path d={isoPath} fill="url(#isoRgbWash)" />
                            <rect
                              ref={(el) => {
                                isoSvgRefs.current.bezel = el;
                              }}
                              x={isoCutX}
                              y={height - 5.5}
                              width={width - isoCutX}
                              height={5.5}
                              fill="transparent"
                            />
                          </>
                        )}
                      </g>
                      <path
                        ref={(el) => {
                          isoSvgRefs.current.stroke = el;
                        }}
                        d={isoPath}
                        fill="none"
                        stroke={isoStroke}
                        strokeWidth={isSelected ? 1.8 : 1}
                        strokeLinejoin="round"
                        style={{
                          filter: isSelected
                            ? 'drop-shadow(0 0 1.5px rgba(245, 158, 11, 0.7))'
                            : undefined,
                        }}
                      />
                    </svg>
                  )}
                  {/* Live analog travel fill (direct GPU scaleY, 0ms lag — locked 1:1 with SwitchVisualizer) */}
                  {!isMechKey && travelFrac > 0.002 && (
                    <div
                      className="pointer-events-none absolute inset-0 origin-bottom border-t border-sky-300/50 bg-gradient-to-t from-sky-400/40 to-sky-300/15"
                      style={{ transform: `scaleY(${travelFrac.toFixed(4)})` }}
                    />
                  )}

                  {/* Top Row: Compact Icon/Legend + Mode Micro-Icons */}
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

                    {isHardlocked ? (
                      <Lock
                        className="h-2.5 w-2.5 shrink-0 text-amber-400/90"
                        aria-label="Locked (unremappable)"
                      />
                    ) : isBindingTab && isBaseModTap ? (
                      <ModeBadgeIcons.MT className="h-3 w-3 shrink-0 text-fuchsia-400 drop-shadow-[0_0_4px_rgba(232,121,249,0.8)]" />
                    ) : null}

                    {(activeTab === 'performance' || activeTab === 'advanced') && (
                      <div className="flex shrink-0 items-center gap-0.5">
                        {cfg?.rtEnabled && !isMechKey && perfFocus !== 'actuation' && perfFocus !== 'switch' && advFocus === null && (
                          <ModeBadgeIcons.RT
                            className={`h-3 w-3 transition-transform duration-150 ${
                              isRtFocused
                                ? 'scale-110 text-sky-200 drop-shadow-[0_0_8px_rgba(56,189,248,1)]'
                                : 'text-sky-400 drop-shadow-[0_0_4px_rgba(56,189,248,0.8)]'
                            }`}
                          />
                        )}
                        {cfg?.mode === 7 && perfFocus === null && (advFocus === null || advFocus === 'socd') && (
                          <ModeBadgeIcons.SOCD
                            className={`h-3 w-3 transition-transform duration-150 ${
                              advFocus === 'socd'
                                ? 'scale-110 text-emerald-200 drop-shadow-[0_0_8px_rgba(52,211,153,1)]'
                                : 'text-emerald-400 drop-shadow-[0_0_4px_rgba(52,211,153,0.8)]'
                            }`}
                          />
                        )}
                        {cfg?.mode === 2 && perfFocus === null && (advFocus === null || advFocus === 'dks') && (
                          <ModeBadgeIcons.DKS
                            className={`h-3 w-3 transition-transform duration-150 ${
                              advFocus === 'dks'
                                ? 'scale-110 text-violet-200 drop-shadow-[0_0_8px_rgba(167,139,250,1)]'
                                : 'text-violet-400 drop-shadow-[0_0_4px_rgba(167,139,250,0.8)]'
                            }`}
                          />
                        )}
                        {cfg?.mode === 3 && perfFocus === null && (advFocus === null || advFocus === 'modtap') && (
                          <ModeBadgeIcons.MT
                            className={`h-3 w-3 transition-transform duration-150 ${
                              advFocus === 'modtap'
                                ? 'scale-110 text-fuchsia-200 drop-shadow-[0_0_8px_rgba(232,121,249,1)]'
                                : 'text-fuchsia-400 drop-shadow-[0_0_4px_rgba(232,121,249,0.8)]'
                            }`}
                          />
                        )}
                        {(cfg?.mode === 4 || cfg?.mode === 5) &&
                          perfFocus === null &&
                          (advFocus === null || advFocus === 'toggle') && (
                            <ModeBadgeIcons.TGL
                              className={`h-3 w-3 transition-transform duration-150 ${
                                advFocus === 'toggle'
                                  ? 'scale-110 text-indigo-200 drop-shadow-[0_0_8px_rgba(129,140,248,1)]'
                                  : 'text-indigo-400 drop-shadow-[0_0_4px_rgba(129,140,248,0.8)]'
                              }`}
                            />
                          )}
                      </div>
                    )}
                  </div>

                  {/* Bottom Row: Side-by-side Actuation & RT (smoothly glides to centered/vertical when focused) */}
                  {activeTab === 'performance' ? (
                    <div
                      style={{
                        marginLeft: k.isIsoEnter ? '24%' : undefined,
                        width: k.isIsoEnter ? '76%' : undefined,
                      }}
                      className="relative z-10 h-[14px] w-full"
                    >
                      {bottomReadout && (
                        <span
                          className={`absolute bottom-0 inline-flex shrink-0 items-center font-mono tabular-nums tracking-tighter transition-[left,bottom,translate,scale,transform,opacity,color,background-color,box-shadow] duration-200 ease-out ${
                            isSwitchFocused
                              ? 'pointer-events-none left-0 bottom-0 translate-x-0 scale-75 opacity-0 text-[8.5px] leading-[1.3]'
                              : isActFocused
                                ? hasSeparateRelease
                                  ? 'left-1/2 bottom-[13px] -translate-x-1/2 rounded bg-amber-400/20 px-1 py-px text-[8px] font-bold leading-none text-amber-200 ring-1 ring-amber-400/85 shadow-[0_0_8px_rgba(251,191,36,0.65)]'
                                  : 'left-1/2 bottom-0 -translate-x-1/2 rounded bg-amber-400/20 px-1.5 py-px text-[9px] font-bold leading-[1.3] text-amber-200 ring-1 ring-amber-400/85 shadow-[0_0_8px_rgba(251,191,36,0.65)]'
                                : `left-0 bottom-0 translate-x-0 text-[8.5px] leading-[1.3] ${
                                    isMechKey ? 'font-semibold text-amber-300' : 'text-zinc-400'
                                  }`
                          }`}
                        >
                          {bottomReadout}
                        </span>
                      )}
                      {perfFocus !== 'rt' && hasSeparateRelease && cfg && (
                        <span
                          className={`animate-badge-in absolute bottom-0 inline-flex shrink-0 items-center font-mono tabular-nums tracking-tighter transition-[right,translate,scale,transform,opacity,color,background-color,box-shadow] duration-200 ease-out ${
                            isSwitchFocused
                              ? 'pointer-events-none right-0 translate-x-0 scale-75 opacity-0 text-[8.5px] font-semibold leading-[1.3] text-emerald-400'
                              : isActFocused
                                ? 'right-1/2 translate-x-1/2 rounded bg-emerald-400/20 px-1 py-px text-[8px] font-bold leading-none text-emerald-200 ring-1 ring-emerald-400/85 shadow-[0_0_8px_rgba(52,211,153,0.65)]'
                                : 'right-0 translate-x-0 text-[8.5px] font-semibold leading-[1.3] text-emerald-400'
                          }`}
                        >
                          {formatUnitsMm(cfg.releaseUnits, false, unitsPerMm)}
                        </span>
                      )}
                      {cfg?.rtEnabled && !isMechKey && perfFocus !== 'actuation' && (
                        <>
                          <span
                            className={`absolute shrink-0 font-mono tabular-nums tracking-tighter leading-none transition-[right,bottom,translate,scale,transform,opacity,color,background-color,box-shadow] duration-200 ease-out ${
                              isSwitchFocused
                                ? 'pointer-events-none right-0 bottom-0 translate-x-0 scale-75 opacity-0 text-[8.5px] font-semibold text-sky-400'
                                : isRtFocused
                                  ? hasSeparateRt
                                    ? 'right-1/2 bottom-[13px] translate-x-1/2 rounded bg-sky-400/20 px-1 py-px text-[8px] font-bold text-sky-200 ring-1 ring-sky-400/85 shadow-[0_0_8px_rgba(56,189,248,0.75)]'
                                    : 'right-1/2 bottom-0 translate-x-1/2 rounded bg-sky-400/20 px-1.5 py-px text-[9px] font-bold text-sky-200 ring-1 ring-sky-400/85 shadow-[0_0_8px_rgba(56,189,248,0.75)]'
                                  : 'right-0 bottom-0 translate-x-0 text-[8.5px] font-semibold text-sky-400'
                            }`}
                          >
                            {formatUnitsMm(cfg.rtPressUnits, false, unitsPerMm)}
                          </span>
                          {isRtFocused && hasSeparateRt && (
                            <span className="animate-badge-in absolute right-1/2 bottom-0 translate-x-1/2 shrink-0 rounded bg-violet-400/20 px-1 py-px font-mono text-[8px] font-bold tabular-nums tracking-tighter leading-none text-violet-200 ring-1 ring-violet-400/85 shadow-[0_0_8px_rgba(167,139,250,0.75)]">
                              {formatUnitsMm(cfg.rtReleaseUnits, false, unitsPerMm)}
                            </span>
                          )}
                        </>
                      )}
                      {cfg && (
                        <div
                          className={`pointer-events-none absolute inset-x-0 bottom-0 flex justify-center transition-[opacity,scale,transform] duration-200 ease-out ${
                            isSwitchFocused ? 'scale-100 opacity-100' : 'scale-75 opacity-0'
                          }`}
                        >
                          <span
                            className={`max-w-full truncate rounded px-1 py-px font-mono text-[8px] font-bold tracking-tighter leading-none ring-1 ${
                              isMechKey
                                ? 'bg-amber-400/20 text-amber-200 ring-amber-400/85 shadow-[0_0_8px_rgba(251,191,36,0.65)]'
                                : 'bg-teal-400/20 text-teal-200 ring-teal-400/85 shadow-[0_0_8px_rgba(45,212,191,0.65)]'
                            }`}
                          >
                            {getSwitchShortLabel(cfg.switchTypeId)}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      style={{ paddingLeft: k.isIsoEnter ? '24%' : undefined }}
                      className="relative z-10 flex w-full items-end justify-between gap-0.5"
                    >
                      {(bottomReadout || ModTapHoldIcon) && (
                        <span
                          className={`inline-flex items-center gap-0.5 truncate font-mono text-[8.5px] tabular-nums tracking-tighter leading-[1.3] transition-colors duration-150 ${
                            advFocus === 'socd' && cfg?.mode === 7
                              ? 'rounded bg-emerald-400/20 px-1 py-px -mx-0.5 font-bold text-emerald-200 ring-1 ring-emerald-400/85 shadow-[0_0_8px_rgba(52,211,153,0.65)]'
                              : advFocus === 'dks' && cfg?.mode === 2
                                ? 'rounded bg-violet-400/20 px-1 py-px -mx-0.5 font-bold text-violet-200 ring-1 ring-violet-400/85 shadow-[0_0_8px_rgba(167,139,250,0.65)]'
                                : advFocus === 'modtap' && cfg?.mode === 3
                                  ? 'rounded bg-fuchsia-400/20 px-1 py-px -mx-0.5 font-bold text-fuchsia-200 ring-1 ring-fuchsia-400/85 shadow-[0_0_8px_rgba(232,121,249,0.65)]'
                                  : advFocus === 'toggle' && (cfg?.mode === 4 || cfg?.mode === 5)
                                    ? 'rounded bg-indigo-400/20 px-1 py-px -mx-0.5 font-bold text-indigo-200 ring-1 ring-indigo-400/85 shadow-[0_0_8px_rgba(129,140,248,0.65)]'
                                    : activeTab === 'gamepad' && gpBadge
                                      ? gpBadge.analog
                                        ? 'font-bold text-teal-300'
                                        : 'font-bold text-sky-300'
                                      : activeTab === 'diagnostics' && travel > mmToUnits(0.1, unitsPerMm)
                                        ? 'font-semibold text-sky-300'
                                        : cfg?.mode === 7 && activeTab === 'advanced'
                                          ? 'font-semibold text-emerald-300'
                                          : isBaseModTap
                                            ? 'font-semibold text-fuchsia-300'
                                            : isAdvanced && activeTab === 'advanced'
                                              ? 'font-semibold text-violet-300'
                                              : isFnTab
                                                ? 'text-zinc-500'
                                                : 'text-zinc-400'
                          }`}
                        >
                          {activeTab === 'advanced' &&
                            (advFocus === null || advFocus === 'socd') &&
                            cfg?.mode === 7 &&
                            cfg.socdPartnerIdx !== 0xff && (
                              <ModeBadgeIcons.SOCD className="h-2.5 w-2.5 shrink-0 text-emerald-400" />
                            )}
                          {ModTapHoldIcon && (
                            <ModTapHoldIcon className="h-2.5 w-2.5 shrink-0" />
                          )}
                          {bottomReadout}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}

            {/* Rotary Knob Hover Popup (highlights whichever of ↺ / ⏺ / ↻ is hovered) */}
            {hoveredKnobPart !== null && activeLayout.knob && (() => {
              const popupW = 240;
              const knobPxX = activeLayout.knob.x * UNIT_PX;
              const knobPxY = activeLayout.knob.y * UNIT_PX;
              const popupLeft = Math.max(0, Math.min(boardW - popupW, knobPxX + UNIT_PX - popupW));
              const showAbove = knobPxY + UNIT_PX + 120 > boardH && knobPxY > 120;
              return (
              <div
                style={{
                  left: `${popupLeft}px`,
                  top: showAbove ? undefined : `${knobPxY + UNIT_PX + 6}px`,
                  bottom: showAbove ? `${boardH - knobPxY + 6}px` : undefined,
                }}
                className="animate-tooltip-in pointer-events-none absolute z-40 w-60 rounded-xl border border-zinc-700/90 bg-[#0b0e15]/96 p-3 text-[11px] shadow-2xl shadow-black/80 backdrop-blur-md"
              >
                <div className="mb-2 flex items-center justify-between border-b border-zinc-800/90 pb-1.5">
                  <span className="font-semibold text-amber-300">Rotary Encoder Knob</span>
                </div>
                <div className="space-y-1 text-[10px]">
                  {activeLayout.knob?.actions.map((ka) => {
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
              );
            })()}

            {/* Premium Floating Key Hover Popup (Wootility-style inspection card) */}
            {hoveredKeyIdx !== null && (() => {
              const hk = boardKeys.find((x) => x.keyIdx === hoveredKeyIdx);
              if (!hk) return null;
              const hcfg = keys[hk.keyIdx];
              const physLbl = getPhysicalLabel(hk);
              const boundCode = keymap[hk.keyIdx] ?? (activeLayer === 'base' ? hk.defaultCode : 0);
              const boundMeta = getKeycodeVisual(boundCode, osLayoutMap);
              const BoundIcon = boundMeta.icon;
              const hMaxUnits = Math.max(
                1,
                mmToUnits(profileMaxTravelMm ?? getSwitchMaxTravelMm(hcfg?.switchTypeId), unitsPerMm)
              );
              const hTravel = Math.min(hMaxUnits, Math.max(0, liveTravel[hk.keyIdx] ?? 0));
              const hAdc = liveAdc[hk.keyIdx];
              const hRgb = perKeyRgb[hk.keyIdx];
              const partnerKey =
                hcfg?.mode === 7 && hcfg.socdPartnerIdx !== 0xff
                  ? activeLayout.keyByIdx.get(hcfg.socdPartnerIdx)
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
                    const isHoverBaseModTap = activeLayer === 'base' && hcfg?.mode === 3;
                    if (isHoverBaseModTap) {
                      const tapCode = actionSlots?.[1]?.[hk.keyIdx] ?? 0;
                      const holdCode = actionSlots?.[0]?.[hk.keyIdx] ?? boundCode;
                      const tapMeta = getKeycodeVisual(tapCode, osLayoutMap);
                      const holdMeta = getKeycodeVisual(holdCode, osLayoutMap);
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
                            <span className="font-semibold text-fuchsia-200">{holdMeta.fullName}</span>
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
                      {isMechanicalSwitch(hcfg.switchTypeId) ? (
                        <div className="flex items-center justify-between">
                          <span className="text-zinc-500">Switch Mode</span>
                          <span className="font-mono font-semibold text-amber-300">
                            Mechanical (MX)
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-zinc-500">Actuation</span>
                            <span className="font-mono font-semibold text-amber-300">
                              {formatUnitsMm(hcfg.actuationUnits, false, unitsPerMm)} mm
                            </span>
                          </div>
                          {hcfg.rtEnabled && (
                            <div className="flex items-center justify-between">
                              <span className="inline-flex items-center gap-1 text-sky-300">
                                <ModeBadgeIcons.RT className="h-2.5 w-2.5 text-sky-400" /> Rapid Trigger
                              </span>
                              <span className="font-mono font-semibold text-sky-300">
                                ↓{formatUnitsMm(hcfg.rtPressUnits, false, unitsPerMm)} ↑
                                {formatUnitsMm(hcfg.rtReleaseUnits, false, unitsPerMm)}
                              </span>
                            </div>
                          )}
                        </>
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
                            <ModeBadgeIcons.DKS className="h-2.5 w-2.5 text-violet-400" /> DKS Shallow
                          </span>
                          <span className="font-mono font-semibold text-violet-300">
                            ↓{formatUnitsMm(hcfg.dksActuationUnits, false, unitsPerMm)} mm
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
                        {formatUnitsMm(hTravel, false, unitsPerMm)}mm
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
