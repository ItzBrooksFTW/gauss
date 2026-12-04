import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RgbColor } from '../protocol/types';
import { StudioNumberInput } from './StudioNumberInput';

const HUE_MAX = 330;

interface HsvColor {
  h: number; // 0..360
  s: number; // 0..100
  v: number; // 0..100
}

const STUDIO_SWATCHES: { name: string; color: RgbColor }[] = [
  { name: 'Amber', color: { r: 245, g: 158, b: 11 } },
  { name: 'Crimson', color: { r: 239, g: 68, b: 68 } },
  { name: 'Orange', color: { r: 249, g: 115, b: 22 } },
  { name: 'Gold', color: { r: 234, g: 179, b: 8 } },
  { name: 'Emerald', color: { r: 16, g: 185, b: 129 } },
  { name: 'Cyan', color: { r: 0, g: 255, b: 255 } },
  { name: 'Sky', color: { r: 56, g: 189, b: 248 } },
  { name: 'Cobalt', color: { r: 59, g: 130, b: 246 } },
  { name: 'Violet', color: { r: 168, g: 85, b: 247 } },
  { name: 'Pink', color: { r: 236, g: 72, b: 153 } },
  { name: 'White', color: { r: 255, g: 255, b: 255 } },
  { name: 'Off', color: { r: 0, g: 0, b: 0 } },
];

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(c: RgbColor): string {
  return (
    '#' +
    [c.r, c.g, c.b]
      .map((n) => clampByte(n).toString(16).padStart(2, '0'))
      .join('')
  );
}

function parseHex(raw: string): RgbColor | null {
  const clean = raw.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHsv(c: RgbColor): HsvColor {
  const r = clampByte(c.r) / 255;
  const g = clampByte(c.g) / 255;
  const b = clampByte(c.b) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h, s, v };
}

function hsvToRgb(hsv: HsvColor): RgbColor {
  const h = ((hsv.h % 360) + 360) % 360;
  const s = Math.max(0, Math.min(100, hsv.s)) / 100;
  const v = Math.max(0, Math.min(100, hsv.v)) / 100;

  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h < 60) {
    r1 = c;
    g1 = x;
  } else if (h < 120) {
    r1 = x;
    g1 = c;
  } else if (h < 180) {
    g1 = c;
    b1 = x;
  } else if (h < 240) {
    g1 = x;
    b1 = c;
  } else if (h < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return {
    r: clampByte((r1 + m) * 255),
    g: clampByte((g1 + m) * 255),
    b: clampByte((b1 + m) * 255),
  };
}

function sameRgb(a: RgbColor, b: RgbColor): boolean {
  return clampByte(a.r) === clampByte(b.r) && clampByte(a.g) === clampByte(b.g) && clampByte(a.b) === clampByte(b.b);
}

export interface StudioColorPickerProps {
  value: RgbColor;
  onChange?: (color: RgbColor) => void;
  onCommit?: (color: RgbColor) => void;
  onOpen?: () => void;
  disabled?: boolean;
  active?: boolean;
  label?: string;
  ariaLabel?: string;
  className?: string;
}

export const StudioColorPicker: React.FC<StudioColorPickerProps> = ({
  value,
  onChange,
  onCommit,
  onOpen,
  disabled = false,
  active = false,
  label,
  ariaLabel = 'Pick color',
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [openedUp, setOpenedUp] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties>({});

  const [hsv, setHsv] = useState<HsvColor>(() => rgbToHsv(value));
  const [draftRgb, setDraftRgb] = useState<RgbColor>(value);
  const [hexDraft, setHexDraft] = useState<string>(() => rgbToHex(value));

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const svPadRef = useRef<HTMLDivElement | null>(null);
  const hueBarRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);
  const latestRgbRef = useRef<RgbColor>(value);
  const prevPropRgbRef = useRef<RgbColor>(value);
  const commitTimerRef = useRef<number | null>(null);
  const pendingCommitRef = useRef<RgbColor | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  const cancelPendingCommit = useCallback(() => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    pendingCommitRef.current = null;
  }, []);

  const flushPendingCommit = useCallback(() => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    const pending = pendingCommitRef.current;
    if (pending) {
      pendingCommitRef.current = null;
      onCommitRef.current?.(pending);
    }
  }, []);

  useEffect(() => () => flushPendingCommit(), [flushPendingCommit]);

  // Sync only when the external prop's actual RGB values change (not on parent re-renders or drag end while an async write is in flight)
  useEffect(() => {
    const nextProp: RgbColor = { r: value.r, g: value.g, b: value.b };
    if (sameRgb(nextProp, prevPropRgbRef.current)) return;
    prevPropRgbRef.current = nextProp;
    if (isDraggingRef.current) return;
    if (!sameRgb(nextProp, latestRgbRef.current)) {
      latestRgbRef.current = nextProp;
      setDraftRgb(nextProp);
      setHsv(rgbToHsv(nextProp));
      setHexDraft(rgbToHex(nextProp));
    }
  }, [value.r, value.g, value.b]);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popW = 264;
    const estimatedH = 312;
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUp = spaceBelow < estimatedH && spaceAbove > spaceBelow;
    setOpenedUp(openUp);

    const clampedLeft = Math.max(10, Math.min(rect.left, window.innerWidth - popW - 10));
    setPopoverStyle({
      position: 'fixed',
      left: clampedLeft,
      width: popW,
      zIndex: 100,
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + 6 }
        : { top: rect.bottom + 6 }),
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = window.requestAnimationFrame(() => updatePosition());
    return () => window.cancelAnimationFrame(raf);
  }, [open, updatePosition, flushPendingCommit]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      flushPendingCommit();
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        flushPendingCommit();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, updatePosition, flushPendingCommit]);

  const applyHsv = useCallback(
    (nextHsv: HsvColor, commit: boolean) => {
      const nextRgb = hsvToRgb(nextHsv);
      latestRgbRef.current = nextRgb;
      setHsv(nextHsv);
      setDraftRgb(nextRgb);
      setHexDraft(rgbToHex(nextRgb));
      onChange?.(nextRgb);
      if (commit) {
        cancelPendingCommit();
        onCommit?.(nextRgb);
      }
    },
    [onChange, onCommit, cancelPendingCommit]
  );

  const applyRgb = useCallback(
    (nextRgb: RgbColor, commit: boolean | 'debounced') => {
      const clamped: RgbColor = {
        r: clampByte(nextRgb.r),
        g: clampByte(nextRgb.g),
        b: clampByte(nextRgb.b),
      };
      latestRgbRef.current = clamped;
      setDraftRgb(clamped);
      setHsv(rgbToHsv(clamped));
      setHexDraft(rgbToHex(clamped));
      onChange?.(clamped);
      if (commit === true) {
        cancelPendingCommit();
        onCommit?.(clamped);
      } else if (commit === 'debounced' && onCommit) {
        if (commitTimerRef.current !== null) {
          window.clearTimeout(commitTimerRef.current);
        }
        pendingCommitRef.current = clamped;
        commitTimerRef.current = window.setTimeout(() => {
          commitTimerRef.current = null;
          const pending = pendingCommitRef.current;
          pendingCommitRef.current = null;
          if (pending) onCommitRef.current?.(pending);
        }, 140);
      }
    },
    [onChange, onCommit, cancelPendingCommit]
  );

  const updateSvFromPointer = (clientX: number, clientY: number, commit: boolean) => {
    const pad = svPadRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const s = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const v = Math.max(0, Math.min(100, (1 - (clientY - rect.top) / rect.height) * 100));
    applyHsv({ h: hsv.h, s, v }, commit);
  };

  const updateHueFromPointer = (clientX: number, commit: boolean) => {
    const bar = hueBarRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    const h = Math.max(0, Math.min(HUE_MAX, ((clientX - rect.left) / rect.width) * HUE_MAX));
    applyHsv({ h, s: hsv.s, v: hsv.v }, commit);
  };

  const handleSvPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    isDraggingRef.current = true;
    updateSvFromPointer(e.clientX, e.clientY, false);
  };

  const handleSvPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    updateSvFromPointer(e.clientX, e.clientY, false);
  };

  const handleSvPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    isDraggingRef.current = false;
    updateSvFromPointer(e.clientX, e.clientY, true);
  };

  const handleHuePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    isDraggingRef.current = true;
    updateHueFromPointer(e.clientX, false);
  };

  const handleHuePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    updateHueFromPointer(e.clientX, false);
  };

  const handleHuePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    isDraggingRef.current = false;
    updateHueFromPointer(e.clientX, true);
  };

  const handleHexChange = (raw: string) => {
    setHexDraft(raw);
    const parsed = parseHex(raw);
    if (parsed) {
      latestRgbRef.current = parsed;
      setDraftRgb(parsed);
      setHsv(rgbToHsv(parsed));
      onChange?.(parsed);
    }
  };

  const commitHexInput = () => {
    const parsed = parseHex(hexDraft);
    if (parsed) {
      applyRgb(parsed, true);
    } else {
      setHexDraft(rgbToHex(draftRgb));
    }
  };

  const handleChannelChange = (channel: keyof RgbColor, next: number) => {
    applyRgb({ ...latestRgbRef.current, [channel]: clampByte(next) }, 'debounced');
  };

  const displayRgb = draftRgb;
  const displayHex = rgbToHex(displayRgb);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={ariaLabel}
        onClick={() => {
          if (disabled) return;
          if (open) {
            flushPendingCommit();
          } else {
            onOpen?.();
          }
          setOpen((o) => !o);
        }}
        className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs transition outline-none disabled:pointer-events-none disabled:opacity-45 ${
          open
            ? 'border-amber-400/80 bg-[#111521] text-zinc-100 ring-2 ring-amber-500/20'
            : active
              ? 'border-amber-400 bg-zinc-800 text-zinc-100'
              : 'border-zinc-700/80 bg-gradient-to-b from-[#151924] to-[#0d1018] text-zinc-300 hover:border-zinc-500/80 hover:from-[#191e2b] hover:text-zinc-100'
        } ${className}`}
      >
        <span
          className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/25 shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]"
          style={{ backgroundColor: displayHex }}
        />
        {label && <span className="font-medium">{label}</span>}
        <span className="font-mono text-[10.5px] opacity-85">{displayHex}</span>
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={ariaLabel}
            style={popoverStyle}
            className={`rounded-xl border border-zinc-700/80 bg-[#0c1018]/96 p-3 shadow-[0_18px_42px_-8px_rgba(0,0,0,0.88)] backdrop-blur-xl ${
              openedUp ? 'animate-menu-in-up' : 'animate-menu-in'
            }`}
          >
            {/* 2D Saturation / Value Pad */}
            <div
              ref={svPadRef}
              onPointerDown={handleSvPointerDown}
              onPointerMove={handleSvPointerMove}
              onPointerUp={handleSvPointerUp}
              onPointerCancel={handleSvPointerUp}
              className="relative h-36 w-full cursor-crosshair touch-none select-none overflow-hidden rounded-lg border border-white/10 shadow-inner"
              style={{ backgroundColor: `hsl(${hsv.h}, 100%, 50%)` }}
            >
              <div
                className="absolute inset-0"
                style={{ background: 'linear-gradient(to right, #ffffff, transparent)' }}
              />
              <div
                className="absolute inset-0"
                style={{ background: 'linear-gradient(to bottom, transparent, #000000)' }}
              />
              <div
                className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.8),0_2px_6px_rgba(0,0,0,0.65)]"
                style={{
                  left: `${hsv.s}%`,
                  top: `${100 - hsv.v}%`,
                  backgroundColor: displayHex,
                }}
              />
            </div>

            {/* Hue Slider */}
            <div className="mt-3">
              <div
                ref={hueBarRef}
                onPointerDown={handleHuePointerDown}
                onPointerMove={handleHuePointerMove}
                onPointerUp={handleHuePointerUp}
                onPointerCancel={handleHuePointerUp}
                className="relative h-3 w-full cursor-ew-resize touch-none select-none rounded-full border border-white/10"
                style={{
                  background:
                    'linear-gradient(to right, #ff0000 0%, #ffff00 18.18%, #00ff00 36.36%, #00ffff 54.55%, #0000ff 72.73%, #ff00ff 90.91%, #ff0080 100%)',
                }}
              >
                <div
                  className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                  style={{
                    left: `${(Math.min(HUE_MAX, hsv.h >= 345 ? 0 : hsv.h) / HUE_MAX) * 100}%`,
                    backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
                  }}
                />
              </div>
            </div>

            {/* Preview + Hex + RGB Inputs */}
            <div className="mt-3 flex items-center gap-2">
              <div
                className="h-8 w-8 shrink-0 rounded-lg border border-white/15 shadow-inner"
                style={{ backgroundColor: displayHex }}
                title={displayHex}
              />
              <div className="min-w-0 flex-1">
                <label className="block text-[9.5px] font-semibold uppercase tracking-wider text-zinc-500">
                  Hex
                </label>
                <input
                  type="text"
                  value={hexDraft}
                  maxLength={7}
                  spellCheck={false}
                  onChange={(e) => handleHexChange(e.target.value)}
                  onBlur={commitHexInput}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitHexInput();
                    }
                  }}
                  className="w-full rounded-md border border-zinc-800 bg-zinc-950/90 px-2 py-0.5 font-mono text-xs text-zinc-100 outline-none transition focus:border-amber-400/80"
                />
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-3 gap-1.5">
              {(['r', 'g', 'b'] as const).map((ch) => (
                <div key={ch}>
                  <label className="mb-0.5 block text-[9.5px] font-semibold uppercase tracking-wider text-zinc-500">
                    {ch}
                  </label>
                  <StudioNumberInput
                    value={draftRgb[ch]}
                    min={0}
                    max={255}
                    step={1}
                    accent="amber"
                    compact
                    ariaLabel={`${ch.toUpperCase()} channel`}
                    className="w-full"
                    onChange={(next) => handleChannelChange(ch, next)}
                  />
                </div>
              ))}
            </div>

            {/* Quick Studio Swatches */}
            <div className="mt-3 border-t border-zinc-800/80 pt-2.5">
              <div className="grid grid-cols-6 gap-1.5">
                {STUDIO_SWATCHES.map((s) => {
                  const sHex = rgbToHex(s.color);
                  const isCurrent = sameRgb(displayRgb, s.color);
                  return (
                    <button
                      key={s.name}
                      type="button"
                      title={s.name}
                      aria-label={s.name}
                      onClick={() => applyRgb(s.color, true)}
                      className={`h-5 w-full rounded-md border transition hover:scale-105 ${
                        isCurrent
                          ? 'border-amber-400 ring-2 ring-amber-400/35'
                          : 'border-white/15 hover:border-white/40'
                      }`}
                      style={{ backgroundColor: sHex }}
                    />
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
