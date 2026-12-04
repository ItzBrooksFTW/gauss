import React from 'react';
import type { SlidingIndicatorRect } from '../hooks/useSlidingIndicator';

interface SlidingPillProps {
  rect: SlidingIndicatorRect;
  className?: string;
  /** Render above (`z-20`) rather than behind (`z-0`) buttons; use for translucent border/tint pills over opaque buttons. */
  above?: boolean;
}

/**
 * Renders the GPU-composited sliding highlight pill for the active option
 * in a `position: relative` container managed by `useSlidingIndicator`.
 */
export const SlidingPill: React.FC<SlidingPillProps> = ({
  rect,
  className = '',
  above = false,
}) => {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute left-0 top-0 ${above ? 'z-20' : 'z-0'} ${
        rect.ready ? 'sliding-pill' : ''
      } ${className}`}
      style={{
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        transform: `translate3d(${rect.x}px, ${rect.y}px, 0)${rect.visible ? '' : ' scale(0.92)'}`,
        opacity: rect.visible ? 1 : 0,
      }}
    />
  );
};
