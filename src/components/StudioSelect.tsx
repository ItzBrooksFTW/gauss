import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface StudioSelectOption<T extends string | number> {
  value: T;
  label: string;
  /** Short badge shown inline on both trigger and menu item (e.g. "3.55 mm", "ISO") */
  hint?: string;
  /** Longer helper subtitle shown only inside the open dropdown menu */
  description?: string;
  disabled?: boolean;
}

interface StudioSelectProps<T extends string | number> {
  value: T;
  options: readonly StudioSelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function StudioSelect<T extends string | number>({
  value,
  options,
  onChange,
  disabled = false,
  compact = false,
  className = '',
  ariaLabel,
}: StudioSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [openedUp, setOpenedUp] = useState(false);
  const [activeIdx, setActiveIdx] = useState<number>(-1);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : options[0];

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const hasDescriptions = options.some((o) => Boolean(o.description));
    const rowHeight = hasDescriptions ? 50 : compact ? 32 : 36;
    const estimatedHeight = Math.min(288, options.length * rowHeight + 12);
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    setOpenedUp(openUp);

    const measuredWidth = menuRef.current?.offsetWidth ?? 0;
    const minW = Math.max(rect.width, compact ? 140 : hasDescriptions ? 260 : 210);
    const maxW = Math.min(360, window.innerWidth - 20);
    const effectiveW = Math.min(maxW, Math.max(minW, measuredWidth));
    const clampedLeft = Math.min(rect.left, window.innerWidth - effectiveW - 10);

    setMenuStyle({
      position: 'fixed',
      left: Math.max(10, clampedLeft),
      minWidth: Math.min(minW, maxW),
      maxWidth: maxW,
      zIndex: 100,
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + 6 }
        : { top: rect.bottom + 6 }),
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const initialIdx =
      selectedIndex >= 0 && !options[selectedIndex]?.disabled
        ? selectedIndex
        : options.findIndex((o) => !o.disabled);
    setActiveIdx(initialIdx);
    const raf = window.requestAnimationFrame(() => updatePosition());
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleReposition = () => updatePosition();

    const findNextEnabled = (start: number, step: 1 | -1) => {
      if (options.length === 0) return -1;
      for (let offset = 1; offset <= options.length; offset++) {
        const idx = (start + step * offset + options.length) % options.length;
        if (!options[idx]?.disabled) return idx;
      }
      return start;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => findNextEnabled(i < 0 ? -1 : i, 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => findNextEnabled(i < 0 ? 0 : i, -1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        const first = options.findIndex((o) => !o.disabled);
        if (first >= 0) setActiveIdx(first);
      } else if (e.key === 'End') {
        e.preventDefault();
        for (let i = options.length - 1; i >= 0; i--) {
          if (!options[i]?.disabled) {
            setActiveIdx(i);
            break;
          }
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const opt = options[activeIdx];
        if (opt && !opt.disabled) {
          onChange(opt.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, activeIdx, options, onChange]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || e.defaultPrevented) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      setOpen(true);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        onKeyDown={handleTriggerKeyDown}
        className={`group inline-flex items-center justify-between gap-2 text-left transition outline-none disabled:pointer-events-none disabled:opacity-45 ${
          compact
            ? 'min-w-[84px] rounded-lg border px-2.5 py-1 text-xs'
            : 'w-full rounded-xl border px-3 py-2 text-xs'
        } ${
          open
            ? 'border-amber-400/75 bg-[#111521] text-zinc-100 ring-2 ring-amber-500/20'
            : 'border-zinc-700/80 bg-gradient-to-b from-[#151924] to-[#0d1018] text-zinc-100 hover:border-zinc-500/80 hover:from-[#191e2b]'
        } ${className}`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate font-medium">{selected?.label ?? '—'}</span>
          {selected?.hint && !compact && (
            <span className="shrink-0 rounded bg-zinc-800/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              {selected.hint}
            </span>
          )}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-amber-400' : 'text-zinc-500 group-hover:text-zinc-300'
          }`}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={menuStyle}
            className={`max-h-72 overflow-y-auto rounded-xl border border-zinc-700/80 bg-[#0c1018]/96 p-1 shadow-[0_18px_42px_-8px_rgba(0,0,0,0.88)] backdrop-blur-xl ${
              openedUp ? 'animate-menu-in-up' : 'animate-menu-in'
            }`}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isDisabled = Boolean(opt.disabled);
              const isActive = !isDisabled && idx === activeIdx;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="option"
                  disabled={isDisabled}
                  aria-disabled={isDisabled || undefined}
                  aria-selected={isSelected}
                  onMouseEnter={() => {
                    if (!isDisabled) setActiveIdx(idx);
                  }}
                  onClick={() => {
                    if (isDisabled) return;
                    onChange(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className={`flex w-full items-start justify-between gap-2.5 rounded-lg px-2.5 text-left text-xs transition ${
                    compact ? 'py-1.5' : 'py-2'
                  } ${
                    isDisabled
                      ? 'cursor-default text-zinc-600 opacity-45'
                      : isSelected
                        ? 'bg-amber-500/15 font-semibold text-amber-200'
                        : isActive
                          ? 'bg-zinc-800/85 text-zinc-100'
                          : 'text-zinc-300 hover:bg-zinc-800/70 hover:text-zinc-100'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="leading-snug">{opt.label}</div>
                    {opt.description && (
                      <div
                        className={`mt-0.5 text-[10.5px] font-normal leading-snug ${
                          isSelected ? 'text-amber-200/75' : 'text-zinc-400'
                        }`}
                      >
                        {opt.description}
                      </div>
                    )}
                  </div>
                  <span className="mt-0.5 flex shrink-0 items-center gap-1.5">
                    {opt.hint && (
                      <span
                        className={`whitespace-nowrap font-mono text-[10px] ${
                          isSelected ? 'text-amber-300/80' : 'text-zinc-500'
                        }`}
                      >
                        {opt.hint}
                      </span>
                    )}
                    {isSelected && <Check className="h-3.5 w-3.5 text-amber-400" />}
                  </span>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
