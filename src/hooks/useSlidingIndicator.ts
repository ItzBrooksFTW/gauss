import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface SlidingIndicatorRect {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  ready: boolean;
}

/**
 * Measures the element matching `[data-sliding-active="true"]` inside `containerRef`
 * and returns GPU-composited coordinates (`x`, `y`, `width`, `height`) relative to the
 * container's padding box.
 *
 * - Works with 1D bars, 2D grids, vertical rails, wrapping flex rows, and nested Tooltip wrappers.
 * - Suppresses CSS transition on first paint (`ready: false` -> `true` on next frame) so pills
 *   never jump from (0, 0) on mount.
 * - Uses ResizeObserver (event-driven, zero idle CPU).
 */
export function useSlidingIndicator(
  activeKey: string | number | boolean | null | undefined,
  deps: readonly unknown[] = []
) {
  const [containerEl, setContainerEl] = useState<HTMLElement | null>(null);
  const containerElRef = useRef<HTMLElement | null>(null);
  const hasMeasuredRef = useRef(false);
  const [rect, setRect] = useState<SlidingIndicatorRect>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    visible: false,
    ready: false,
  });

  const containerRef = useCallback((node: HTMLElement | null) => {
    containerElRef.current = node;
    setContainerEl(node);
    if (!node) {
      hasMeasuredRef.current = false;
      setRect((prev) =>
        prev.visible || prev.ready ? { ...prev, visible: false, ready: false } : prev
      );
    }
  }, []);

  const measure = useCallback(() => {
    const container = containerElRef.current;
    if (!container) return;

    const activeEl = container.querySelector<HTMLElement>('[data-sliding-active="true"]');
    if (!activeEl) {
      setRect((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const cRect = container.getBoundingClientRect();
    const eRect = activeEl.getBoundingClientRect();
    if (cRect.width === 0 || cRect.height === 0) return;

    const scaleX = container.offsetWidth > 0 ? cRect.width / container.offsetWidth : 1;
    const scaleY = container.offsetHeight > 0 ? cRect.height / container.offsetHeight : 1;

    const x = (eRect.left - cRect.left) / scaleX - container.clientLeft + container.scrollLeft;
    const y = (eRect.top - cRect.top) / scaleY - container.clientTop + container.scrollTop;
    const width = eRect.width / scaleX;
    const height = eRect.height / scaleY;

    const wasReady = hasMeasuredRef.current;
    hasMeasuredRef.current = true;

    setRect((prev) => {
      if (
        prev.visible &&
        prev.ready === wasReady &&
        Math.abs(prev.x - x) < 0.25 &&
        Math.abs(prev.y - y) < 0.25 &&
        Math.abs(prev.width - width) < 0.25 &&
        Math.abs(prev.height - height) < 0.25
      ) {
        return prev;
      }
      return { x, y, width, height, visible: true, ready: wasReady };
    });

    if (!wasReady) {
      requestAnimationFrame(() => {
        setRect((prev) =>
          !containerElRef.current || prev.ready ? prev : { ...prev, ready: true }
        );
      });
    }
  }, []);

  useLayoutEffect(() => {
    measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerEl, activeKey, measure, ...deps]);

  useEffect(() => {
    if (!containerEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(containerEl);
    return () => ro.disconnect();
  }, [containerEl, measure]);

  return { containerRef, rect, measure };
}
