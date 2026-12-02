import React, { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Tooltip } from './Tooltip';

interface CommitSliderProps {
  value: number;
  min: number;
  max: number;
  step: number;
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
  disabled,
  accent = 'amber',
  showSteppers = false,
  onDraftChange,
  onCommit,
}) => {
  const [draft, setDraft] = useState(value);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) setDraft(value);
  }, [value, dragging]);

  const finish = (finalVal: number) => {
    const clamped = Math.max(min, Math.min(max, finalVal));
    setDragging(false);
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

  return (
    <div className="flex items-center gap-2">
      {showSteppers && (
        <Tooltip content="Decrease">
          <button
            type="button"
            disabled={disabled || draft <= min}
            onClick={() => nudge(-step)}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900 text-zinc-400 transition duration-150 hover:border-zinc-600 hover:text-zinc-100 active:scale-90 disabled:pointer-events-none disabled:opacity-30"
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
        onPointerDown={() => setDragging(true)}
        onChange={(e) => {
          const v = Number(e.target.value);
          setDraft(v);
          onDraftChange?.(v);
        }}
        onPointerUp={(e) => finish(Number((e.target as HTMLInputElement).value))}
        onKeyUp={(e) => finish(Number((e.target as HTMLInputElement).value))}
        onBlur={(e) => {
          if (dragging) finish(Number(e.target.value));
        }}
        style={{
          background: `linear-gradient(90deg, ${fillStart} 0%, ${fillEnd} ${pct}%, #232732 ${pct}%, #232732 100%)`,
        }}
        className={`studio-slider ${accentClass} w-full disabled:opacity-35`}
      />
      {showSteppers && (
        <Tooltip content="Increase">
          <button
            type="button"
            disabled={disabled || draft >= max}
            onClick={() => nudge(step)}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900 text-zinc-400 transition duration-150 hover:border-zinc-600 hover:text-zinc-100 active:scale-90 disabled:pointer-events-none disabled:opacity-30"
          >
            <Plus className="h-3 w-3" />
          </button>
        </Tooltip>
      )}
    </div>
  );
};
