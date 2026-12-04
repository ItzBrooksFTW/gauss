import React from 'react';

export type StudioSwitchAccent = 'amber' | 'sky' | 'emerald' | 'violet' | 'teal' | 'indigo' | 'red';

interface StudioSwitchProps {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  accent?: StudioSwitchAccent;
  size?: 'sm' | 'md';
  label?: string;
  showText?: boolean;
  onText?: string;
  offText?: string;
  className?: string;
}

const ACCENT_TRACK: Record<StudioSwitchAccent, string> = {
  amber: 'bg-amber-400 border-amber-300/80 shadow-[0_0_12px_rgba(245,158,11,0.35)]',
  sky: 'bg-sky-400 border-sky-300/80 shadow-[0_0_12px_rgba(56,189,248,0.4)]',
  emerald: 'bg-emerald-400 border-emerald-300/80 shadow-[0_0_12px_rgba(52,211,153,0.35)]',
  violet: 'bg-violet-400 border-violet-300/80 shadow-[0_0_12px_rgba(167,139,250,0.35)]',
  teal: 'bg-teal-400 border-teal-300/80 shadow-[0_0_12px_rgba(45,212,191,0.35)]',
  indigo: 'bg-indigo-400 border-indigo-300/80 shadow-[0_0_12px_rgba(129,140,248,0.35)]',
  red: 'bg-red-500 border-red-400/80 shadow-[0_0_12px_rgba(239,68,68,0.35)]',
};

const ACCENT_TEXT: Record<StudioSwitchAccent, string> = {
  amber: 'text-amber-300',
  sky: 'text-sky-300',
  emerald: 'text-emerald-300',
  violet: 'text-violet-300',
  teal: 'text-teal-300',
  indigo: 'text-indigo-300',
  red: 'text-red-300',
};

export const StudioSwitch: React.FC<StudioSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  accent = 'amber',
  size = 'md',
  label,
  showText = false,
  onText = 'ON',
  offText = 'OFF',
  className = '',
}) => {
  const isSm = size === 'sm';
  const trackCls = isSm ? 'h-4.5 w-8' : 'h-5.5 w-10';
  const thumbCls = isSm ? 'h-3 w-3' : 'h-4 w-4';
  const thumbTranslate = checked
    ? isSm
      ? 'translate-x-3.5'
      : 'translate-x-[18px]'
    : 'translate-x-0.5';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`group inline-flex shrink-0 items-center gap-2 rounded-full transition active:scale-95 disabled:pointer-events-none disabled:opacity-40 ${className}`}
    >
      {showText && (
        <span className="inline-grid text-right font-mono text-[10.5px] font-bold tracking-wide">
          <span className="invisible col-start-1 row-start-1" aria-hidden="true">
            {onText}
          </span>
          <span className="invisible col-start-1 row-start-1" aria-hidden="true">
            {offText}
          </span>
          <span
            className={`col-start-1 row-start-1 transition-colors duration-150 ${
              checked ? ACCENT_TEXT[accent] : 'text-zinc-500 group-hover:text-zinc-300'
            }`}
          >
            {checked ? onText : offText}
          </span>
        </span>
      )}
      <span
        className={`relative inline-flex items-center rounded-full border transition-all duration-200 ${trackCls} ${
          checked
            ? ACCENT_TRACK[accent]
            : 'border-zinc-700 bg-zinc-900 group-hover:border-zinc-500 group-hover:bg-zinc-800/90'
        }`}
      >
        <span
          className={`inline-block rounded-full shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${thumbCls} ${thumbTranslate} ${
            checked ? 'bg-zinc-950' : 'bg-zinc-400 group-hover:bg-zinc-200'
          }`}
        />
      </span>
    </button>
  );
};
