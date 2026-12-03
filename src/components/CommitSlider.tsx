import React, { useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Tooltip } from './Tooltip';

interface CommitSliderProps {
  value: number;
  min: number;
  max: number;
  step: number;
  /** Optional step size for normal -/+ button clicks (defaults to `step`). */
  stepperStep?: number;
  /** Optional multiplier when Shift-clicking -/+ buttons. */
  shiftMultiplier?: number;
  /** Optional formatter for stepper tooltip deltas (e.g. "0.005 mm"). */
  formatDelta?: (delta: number) => string;
  disabled?: boolean;
  accent?: 'amber' | 'sky' | 'emerald' | 'violet';
  showSteppers?: boolean;
  onDraftChange?: (v: number) => void;
  onCommit: (v: number) => void;
}

export const CommitSlider: React.FC<CommitSliderProps> = ({
  value,
  min,
  max,
  step,
  stepperStep,
  shiftMultiplier,
  formatDelta,
  disabled,
  accent = 'amber',
  showSteppers = false,
  onDraftChange,
  onCommit,
}) => {
  const [draft, setDraft] = useState(value);
  const [pressedBtn, setPressedBtn] = useState<'dec' | 'inc' | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    if (!draggingRef.current) setDraft(value);
  }, [value]);

  useEffect(() => {
    if (disabled) setPressedBtn(null);
  }, [disabled]);

  useEffect(() => {
    if (pressedBtn === null) return;
    const clear = () => setPressedBtn(null);
    window.addEventListener('pointerup', clear);
    window.addEventListener('pointercancel', clear);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('pointerup', clear);
      window.removeEventListener('pointercancel', clear);
      window.removeEventListener('blur', clear);
    };
  }, [pressedBtn]);

  const finish = (finalVal: number) => {
    const clamped = Math.max(min, Math.min(max, finalVal));
    draggingRef.current = false;
    setDraft(clamped);
    onDraftChange?.(clamped);
    if (clamped !== value) onCommit(clamped);
  };

  const nudge = (delta: number) => {
    if (disabled) return;
    const next = Math.max(min, Math.min(max, draft + delta));
    setDraft(next);
    onDraftChange?.(next);
    if (next !== value) onCommit(next);
  };

  const accentClass = accent === 'amber' ? '' : accent;
  const pct = max > min ? Math.max(0, Math.min(100, ((draft - min) / (max - min)) * 100)) : 0;
  const fillColors: Record<typeof accent, [string, string]> = {
    amber: ['rgba(245, 158, 11, 0.55)', 'rgba(251, 191, 36, 0.95)'],
    sky: ['rgba(14, 165, 233, 0.5)', 'rgba(56, 189, 248, 0.95)'],
    emerald: ['rgba(16, 185, 129, 0.5)', 'rgba(52, 211, 153, 0.95)'],
    violet: ['rgba(139, 92, 246, 0.5)', 'rgba(167, 139, 250, 0.95)'],
  };
  const [fillStart, fillEnd] = fillColors[accent];

  const clickStep = stepperStep ?? step;
  const coarseMultiplier = shiftMultiplier ?? ((max - min) / clickStep >= 20 ? 10 : 1);
  const decTip = formatDelta
    ? coarseMultiplier > 1
      ? `Decrease ${formatDelta(clickStep)} (Shift: ${formatDelta(clickStep * coarseMultiplier)})`
      : `Decrease ${formatDelta(clickStep)}`
    : coarseMultiplier > 1
      ? `Decrease (Shift ×${coarseMultiplier})`
      : 'Decrease';
  const incTip = formatDelta
    ? coarseMultiplier > 1
      ? `Increase ${formatDelta(clickStep)} (Shift: ${formatDelta(clickStep * coarseMultiplier)})`
      : `Increase ${formatDelta(clickStep)}`
    : coarseMultiplier > 1
      ? `Increase (Shift ×${coarseMultiplier})`
      : 'Increase';

  return (
    <div className="flex items-center gap-2">
      {showSteppers && (
        <Tooltip content={decTip} className="inline-flex shrink-0">
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled || draft <= min}
            onMouseDown={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              if (e.button === 0 && !(disabled || draft <= min)) setPressedBtn('dec');
            }}
            onPointerUp={() => setPressedBtn(null)}
            onPointerLeave={() => setPressedBtn(null)}
            onPointerCancel={() => setPressedBtn(null)}
            onClick={(e) => {
              setPressedBtn(null);
              nudge(-clickStep * (e.shiftKey ? coarseMultiplier : 1));
            }}
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-zinc-700/80 bg-zinc-900 text-zinc-400 outline-none transition duration-150 enabled:hover:border-zinc-500 enabled:hover:text-zinc-100 disabled:opacity-30 ${
              pressedBtn === 'dec' && !(disabled || draft <= min) ? 'scale-90' : 'scale-100'
            }`}
          >
            <Minus className="h-3 w-3" />
          </button>
        </Tooltip>
      )}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={draft}
        onPointerDown={() => {
          draggingRef.current = true;
        }}
        onChange={(e) => {
          const v = Number(e.target.value);
          setDraft(v);
          onDraftChange?.(v);
        }}
        onPointerUp={(e) => finish(Number((e.target as HTMLInputElement).value))}
        onKeyUp={(e) => finish(Number((e.target as HTMLInputElement).value))}
        onBlur={(e) => {
          if (draggingRef.current) finish(Number(e.target.value));
        }}
        style={{
          background: `linear-gradient(90deg, ${fillStart} 0%, ${fillEnd} ${pct}%, #232732 ${pct}%, #232732 100%)`,
        }}
        className={`studio-slider ${accentClass} w-full disabled:opacity-35`}
      />
      {showSteppers && (
        <Tooltip content={incTip} className="inline-flex shrink-0">
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled || draft >= max}
            onMouseDown={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              if (e.button === 0 && !(disabled || draft >= max)) setPressedBtn('inc');
            }}
            onPointerUp={() => setPressedBtn(null)}
            onPointerLeave={() => setPressedBtn(null)}
            onPointerCancel={() => setPressedBtn(null)}
            onClick={(e) => {
              setPressedBtn(null);
              nudge(clickStep * (e.shiftKey ? coarseMultiplier : 1));
            }}
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-zinc-700/80 bg-zinc-900 text-zinc-400 outline-none transition duration-150 enabled:hover:border-zinc-500 enabled:hover:text-zinc-100 disabled:opacity-30 ${
              pressedBtn === 'inc' && !(disabled || draft >= max) ? 'scale-90' : 'scale-100'
            }`}
          >
            <Plus className="h-3 w-3" />
          </button>
        </Tooltip>
      )}
    </div>
  );
};
