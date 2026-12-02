import React, {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

interface TooltipProps {
  /** Tooltip content. If falsy/empty, children are rendered as-is with no tooltip. */
  content: React.ReactNode;
  children: React.ReactNode;
  side?: TooltipSide;
  /** Hover delay in milliseconds (default: 240ms). */
  delayMs?: number;
  /** Optional className for the wrapper span (used for custom components or disabled controls). */
  className?: string;
  /** Disable tooltip display without removing the wrapper. */
  disabled?: boolean;
}

interface Coords {
  top: number;
  left: number;
  actualSide: TooltipSide;
}

const GAP = 8;
const VIEWPORT_PAD = 8;

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  side = 'top',
  delayMs = 240,
  className,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<Coords | null>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
    setCoords(null);
  }, [clearTimer]);

  const scheduleShow = useCallback(() => {
    if (disabled || !content) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setOpen(true);
    }, delayMs);
  }, [clearTimer, content, delayMs, disabled]);

  const showImmediate = useCallback(() => {
    if (disabled || !content) return;
    clearTimer();
    setOpen(true);
  }, [clearTimer, content, disabled]);

  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  // Dismiss on scroll or window blur so tooltips never stick
  useEffect(() => {
    if (!open) return;
    const onScrollOrBlur = () => hide();
    window.addEventListener('scroll', onScrollOrBlur, true);
    window.addEventListener('blur', onScrollOrBlur);
    return () => {
      window.removeEventListener('scroll', onScrollOrBlur, true);
      window.removeEventListener('blur', onScrollOrBlur);
    };
  }, [open, hide]);

  useLayoutEffect(() => {
    if (!open || !anchorRef.current || !tipRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    const tip = tipRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let actualSide = side;
    if (side === 'top' && rect.top - tip.height - GAP < VIEWPORT_PAD) {
      if (rect.bottom + tip.height + GAP <= vh - VIEWPORT_PAD) {
        actualSide = 'bottom';
      }
    } else if (side === 'bottom' && rect.bottom + tip.height + GAP > vh - VIEWPORT_PAD) {
      if (rect.top - tip.height - GAP >= VIEWPORT_PAD) {
        actualSide = 'top';
      }
    } else if (side === 'left' && rect.left - tip.width - GAP < VIEWPORT_PAD) {
      if (rect.right + tip.width + GAP <= vw - VIEWPORT_PAD) {
        actualSide = 'right';
      }
    } else if (side === 'right' && rect.right + tip.width + GAP > vw - VIEWPORT_PAD) {
      if (rect.left - tip.width - GAP >= VIEWPORT_PAD) {
        actualSide = 'left';
      }
    }

    let top = 0;
    let left = 0;
    if (actualSide === 'top') {
      top = rect.top - tip.height - GAP;
      left = rect.left + rect.width / 2 - tip.width / 2;
    } else if (actualSide === 'bottom') {
      top = rect.bottom + GAP;
      left = rect.left + rect.width / 2 - tip.width / 2;
    } else if (actualSide === 'left') {
      top = rect.top + rect.height / 2 - tip.height / 2;
      left = rect.left - tip.width - GAP;
    } else {
      top = rect.top + rect.height / 2 - tip.height / 2;
      left = rect.right + GAP;
    }

    left = Math.max(VIEWPORT_PAD, Math.min(vw - tip.width - VIEWPORT_PAD, left));
    top = Math.max(VIEWPORT_PAD, Math.min(vh - tip.height - VIEWPORT_PAD, top));

    setCoords({ top, left, actualSide });
  }, [open, side, content]);

  if (!content || disabled) {
    return <>{children}</>;
  }

  const portal =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            style={
              coords
                ? { top: `${coords.top}px`, left: `${coords.left}px` }
                : { top: '-9999px', left: '-9999px', visibility: 'hidden' }
            }
            className="animate-tooltip-in pointer-events-none fixed z-[9999] max-w-[260px] rounded-xl border border-zinc-700/90 bg-[#0b0e15]/96 px-2.5 py-1.5 text-[11px] font-medium leading-snug text-zinc-200 shadow-2xl shadow-black/80 backdrop-blur-md"
          >
            {content}
          </div>,
          document.body
        )
      : null;

  // Clone native DOM elements directly when enabled & no explicit wrapper className is passed
  if (isValidElement(children) && typeof children.type === 'string' && !className) {
    const childProps = children.props as Record<string, unknown>;
    const isChildDisabled = Boolean(childProps.disabled);
    if (!isChildDisabled) {
      const merged = cloneElement(children as React.ReactElement<Record<string, unknown>>, {
        ref: (node: HTMLElement | null) => {
          anchorRef.current = node;
          const origRef = (children as unknown as { ref?: React.Ref<HTMLElement> }).ref;
          if (typeof origRef === 'function') origRef(node);
          else if (origRef && typeof origRef === 'object') {
            (origRef as React.MutableRefObject<HTMLElement | null>).current = node;
          }
        },
        onMouseEnter: (e: React.MouseEvent) => {
          scheduleShow();
          (childProps.onMouseEnter as ((ev: React.MouseEvent) => void) | undefined)?.(e);
        },
        onMouseLeave: (e: React.MouseEvent) => {
          hide();
          (childProps.onMouseLeave as ((ev: React.MouseEvent) => void) | undefined)?.(e);
        },
        onPointerDown: (e: React.PointerEvent) => {
          hide();
          (childProps.onPointerDown as ((ev: React.PointerEvent) => void) | undefined)?.(e);
        },
        onFocus: (e: React.FocusEvent) => {
          showImmediate();
          (childProps.onFocus as ((ev: React.FocusEvent) => void) | undefined)?.(e);
        },
        onBlur: (e: React.FocusEvent) => {
          hide();
          (childProps.onBlur as ((ev: React.FocusEvent) => void) | undefined)?.(e);
        },
      });
      return (
        <>
          {merged}
          {portal}
        </>
      );
    }
  }

  return (
    <>
      <span
        ref={(node) => {
          anchorRef.current = node;
        }}
        onMouseEnter={scheduleShow}
        onMouseLeave={hide}
        onPointerDown={hide}
        onFocus={showImmediate}
        onBlur={hide}
        className={className ?? 'inline-flex'}
      >
        {children}
      </span>
      {portal}
    </>
  );
};
