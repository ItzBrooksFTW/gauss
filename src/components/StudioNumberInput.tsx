import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface StudioNumberInputProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  accent?: 'amber' | 'teal' | 'sky';
  compact?: boolean;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  className?: string;
  onChange: (next: number) => void;
}

export const StudioNumberInput: React.FC<StudioNumberInputProps> = ({
  value,
  min,
  max,
  step = 1,
  suffix,
  accent = 'teal',
  compact = false,
  disabled = false,
  title,
  ariaLabel,
  className = '',
  onChange,
}) => {
  const [text, setText] = useState<string>(String(value));
  const [focused, setFocused] = useState<boolean>(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  const repeatTimeoutRef = useRef<number | null>(null);
  const repeatIntervalRef = useRef<number | null>(null);

  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)));

  useEffect(() => {
    if (!focused) {
      setText(String(value));
    }
  }, [value, focused]);

  const stopHold = () => {
    if (repeatTimeoutRef.current !== null) {
      window.clearTimeout(repeatTimeoutRef.current);
      repeatTimeoutRef.current = null;
    }
    if (repeatIntervalRef.current !== null) {
      window.clearInterval(repeatIntervalRef.current);
      repeatIntervalRef.current = null;
    }
  };

  useEffect(() => stopHold, []);

  const stepBy = (delta: number) => {
    if (disabled) return;
    const next = clamp(valueRef.current + delta);
    if (next !== valueRef.current) {
      valueRef.current = next;
      setText(String(next));
      onChange(next);
    }
  };

  const startHold = (dir: 1 | -1, e: React.PointerEvent) => {
    if (e.button !== 0 || disabled) return;
    e.preventDefault();
    const delta = dir * (e.shiftKey ? step * 10 : step);
    stepBy(delta);
    stopHold();
    repeatTimeoutRef.current = window.setTimeout(() => {
      repeatIntervalRef.current = window.setInterval(() => stepBy(delta), 55);
    }, 320);
  };

  const commitText = () => {
    const trimmed = text.trim();
    const parsed = Number(trimmed);
    const next = trimmed === '' || Number.isNaN(parsed) ? valueRef.current : clamp(parsed);
    setText(String(next));
    if (next !== valueRef.current) {
      valueRef.current = next;
      onChange(next);
    }
  };

  const focusRing =
    accent === 'amber'
      ? 'focus-within:border-amber-400/75 focus-within:ring-1 focus-within:ring-amber-500/20'
      : accent === 'sky'
        ? 'focus-within:border-sky-400/75 focus-within:ring-1 focus-within:ring-sky-500/20'
        : 'focus-within:border-teal-400/75 focus-within:ring-1 focus-within:ring-teal-500/20';

  const textColor =
    accent === 'amber'
      ? 'text-amber-300'
      : accent === 'sky'
        ? 'text-sky-200'
        : 'text-zinc-100';

  const arrowHover =
    accent === 'amber'
      ? 'hover:bg-amber-500/15 hover:text-amber-300'
      : accent === 'sky'
        ? 'hover:bg-sky-500/15 hover:text-sky-300'
        : 'hover:bg-teal-500/15 hover:text-teal-300';

  return (
    <div
      title={title}
      className={`inline-flex items-stretch overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 transition ${focusRing} ${
        disabled ? 'opacity-45' : ''
      } ${className}`}
    >
      <div className="flex min-w-0 flex-1 items-center">
        <input
          type="text"
          inputMode="numeric"
          disabled={disabled}
          aria-label={ariaLabel}
          value={text}
          onFocus={(e) => {
            setFocused(true);
            e.currentTarget.select();
          }}
          onBlur={() => {
            setFocused(false);
            commitText();
          }}
          onChange={(e) => {
            const raw = e.target.value.replace(/[^\d]/g, '');
            setText(raw);
            if (raw !== '') {
              const parsed = Number(raw);
              if (!Number.isNaN(parsed)) {
                const clamped = clamp(parsed);
                if (clamped !== valueRef.current) {
                  valueRef.current = clamped;
                  onChange(clamped);
                }
              }
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              stepBy(e.shiftKey ? step * 10 : step);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              stepBy(-(e.shiftKey ? step * 10 : step));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              commitText();
              e.currentTarget.blur();
            }
          }}
          className={`no-spinner min-w-0 flex-1 bg-transparent text-right font-mono font-semibold tabular-nums outline-none ${textColor} ${
            compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-1 text-xs'
          }`}
        />
        {suffix && (
          <span
            className={`pointer-events-none select-none pr-1.5 font-mono text-zinc-500 ${
              compact ? 'text-[10px]' : 'text-[10.5px]'
            }`}
          >
            {suffix}
          </span>
        )}
      </div>

      {/* Custom Themed Up / Down Babystepper Column */}
      <div className="flex w-5 shrink-0 flex-col border-l border-zinc-800/90 bg-zinc-900/75">
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled || value >= max}
          aria-label="Increase value"
          onPointerDown={(e) => startHold(1, e)}
          onPointerUp={stopHold}
          onPointerLeave={stopHold}
          onPointerCancel={stopHold}
          className={`flex flex-1 items-center justify-center border-b border-zinc-800/80 text-zinc-400 transition disabled:opacity-25 ${arrowHover}`}
        >
          <ChevronUp className="h-2.5 w-2.5" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled || value <= min}
          aria-label="Decrease value"
          onPointerDown={(e) => startHold(-1, e)}
          onPointerUp={stopHold}
          onPointerLeave={stopHold}
          onPointerCancel={stopHold}
          className={`flex flex-1 items-center justify-center text-zinc-400 transition disabled:opacity-25 ${arrowHover}`}
        >
          <ChevronDown className="h-2.5 w-2.5" />
        </button>
      </div>
    </div>
  );
};
