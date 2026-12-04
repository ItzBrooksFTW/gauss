import { useEffect, useState } from 'react';

/**
 * Keeps a modal/drawer/popover mounted briefly during its exit animation
 * before unmounting. Immediately unmounts if `reduce-motion` is enabled.
 */
export function useAnimatedPresence(open: boolean, exitDurationMs = 150) {
  const [mounted, setMounted] = useState(open);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setExiting(false);
      return;
    }

    if (!mounted) return;

    const reduceMotion =
      typeof document !== 'undefined' &&
      (document.documentElement.classList.contains('reduce-motion') ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    if (reduceMotion) {
      setMounted(false);
      setExiting(false);
      return;
    }

    setExiting(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setExiting(false);
    }, exitDurationMs);

    return () => window.clearTimeout(timer);
  }, [open, mounted, exitDurationMs]);

  return { mounted, exiting };
}
