import React, { useMemo } from 'react';
import {
  getPreviewLayoutGeometry,
  normalizeCanonicalLayoutId,
} from '../data/keyboardLayouts';
import {
  getMod007V509Layout,
  type BoardLayoutDef,
  type PhysicalKeyDef,
} from '../data/ukIsoLayout';
import {
  buildCanonicalKeyTokens,
  formatPosKey,
  type SavedLightingLayout,
} from '../protocol/lightingGallery';
import { hexToRgbColor } from '../protocol/profileLibrary';
import type { RgbColor } from '../protocol/types';

export interface LightingMiniPreviewProps {
  /** Saved or built-in layout to render */
  layout?: Pick<SavedLightingLayout, 'layoutId' | 'colors' | 'posColors'>;
  /** Or render live perKeyRgb directly from the active boardLayout */
  perKeyRgb?: Record<number, RgbColor>;
  boardLayout?: BoardLayoutDef;
  className?: string;
}

function isoEnterMiniPath(x: number, y: number, w: number, h: number, gap: number): string {
  const x0 = x + gap;
  const y0 = y + gap;
  const x1 = x + w - gap;
  const y1 = y + h - gap;
  const cutX = x + 0.25 + gap;
  const cutY = y + 1 - gap;
  const r = 0.12;
  return [
    `M ${x0 + r} ${y0}`,
    `L ${x1 - r} ${y0}`,
    `Q ${x1} ${y0} ${x1} ${y0 + r}`,
    `L ${x1} ${y1 - r}`,
    `Q ${x1} ${y1} ${x1 - r} ${y1}`,
    `L ${cutX + r} ${y1}`,
    `Q ${cutX} ${y1} ${cutX} ${y1 - r}`,
    `L ${cutX} ${cutY}`,
    `L ${x0 + r} ${cutY}`,
    `Q ${x0} ${cutY} ${x0} ${cutY - r}`,
    `L ${x0} ${y0 + r}`,
    `Q ${x0} ${y0} ${x0 + r} ${y0}`,
    'Z',
  ].join(' ');
}

export const LightingMiniPreview: React.FC<LightingMiniPreviewProps> = React.memo(
  ({ layout, perKeyRgb, boardLayout, className = '' }) => {
    const rendered = useMemo(() => {
      const activeBoard = boardLayout ?? getMod007V509Layout();
      let keys: readonly PhysicalKeyDef[] = activeBoard.keys;
      let knob: { x: number; y: number } | undefined = activeBoard.knob
        ? { x: activeBoard.knob.x, y: activeBoard.knob.y }
        : undefined;
      let screen = activeBoard.screen;

      if (layout && !perKeyRgb) {
        const activeId = normalizeCanonicalLayoutId(activeBoard.id);
        const targetId = normalizeCanonicalLayoutId(layout.layoutId);
        if (activeId !== targetId) {
          const geom = getPreviewLayoutGeometry(targetId);
          if (geom) {
            keys = geom.keys;
            knob = geom.knob;
            screen = geom.screen;
          }
        }
      }

      const tokens = buildCanonicalKeyTokens(keys);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = 1;
      let maxY = 1;

      const items = keys.map((k) => {
        if (k.x < minX) minX = k.x;
        if (k.y < minY) minY = k.y;
        if (k.x + k.w > maxX) maxX = k.x + k.w;
        if (k.y + k.h > maxY) maxY = k.y + k.h;

        let rgb: RgbColor = { r: 0, g: 0, b: 0 };
        if (perKeyRgb) {
          rgb = perKeyRgb[k.keyIdx] ?? rgb;
        } else if (layout) {
          const token = tokens.get(k.keyIdx);
          const hex =
            (token ? layout.colors[token] : undefined) ??
            layout.posColors?.[formatPosKey(k.x, k.y)];
          const parsed = hex ? hexToRgbColor(hex) : null;
          if (parsed) rgb = parsed;
        }
        return { k, rgb };
      });

      if (knob) {
        if (knob.x + 1 > maxX) maxX = knob.x + 1;
        if (knob.y + 1 > maxY) maxY = knob.y + 1;
      }
      if (screen) {
        if (screen.x + screen.w > maxX) maxX = screen.x + screen.w;
        if (screen.y + screen.h > maxY) maxY = screen.y + screen.h;
      }

      if (!Number.isFinite(minX)) minX = 0;
      if (!Number.isFinite(minY)) minY = 0;

      const pad = 0.45;
      const vbX = minX - pad;
      const vbY = minY - pad;
      const vbW = maxX - minX + pad * 2;
      const vbH = maxY - minY + pad * 2;

      return { items, knob, screen, vbX, vbY, vbW, vbH };
    }, [layout, perKeyRgb, boardLayout]);

    const gap = 0.06;

    return (
      <svg
        viewBox={`${rendered.vbX} ${rendered.vbY} ${rendered.vbW} ${rendered.vbH}`}
        className={className}
        fill="none"
        aria-hidden="true"
      >
        {/* Chassis */}
        <rect
          x={rendered.vbX + 0.08}
          y={rendered.vbY + 0.08}
          width={rendered.vbW - 0.16}
          height={rendered.vbH - 0.16}
          rx={0.35}
          fill="#090c12"
          stroke="#272c3a"
          strokeWidth={0.08}
        />

        {/* Keys */}
        {rendered.items.map(({ k, rgb }, idx) => {
          const isLit = rgb.r + rgb.g + rgb.b > 12;
          const fill = isLit
            ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.85)`
            : '#161a24';
          const stroke = isLit
            ? `rgba(${Math.min(255, rgb.r + 45)}, ${Math.min(255, rgb.g + 45)}, ${Math.min(255, rgb.b + 45)}, 0.9)`
            : '#252b3b';

          const transform = k.angle
            ? `rotate(${k.angle} ${k.x + k.w * 0.5} ${k.y + k.h * 0.5})`
            : undefined;

          if (k.isIsoEnter) {
            return (
              <path
                key={`${k.keyIdx}-${idx}`}
                d={isoEnterMiniPath(k.x, k.y, k.w, k.h, gap)}
                fill={fill}
                stroke={stroke}
                strokeWidth={0.055}
                transform={transform}
              />
            );
          }

          return (
            <rect
              key={`${k.keyIdx}-${idx}`}
              x={k.x + gap}
              y={k.y + gap}
              width={Math.max(0.2, k.w - gap * 2)}
              height={Math.max(0.2, k.h - gap * 2)}
              rx={0.13}
              fill={fill}
              stroke={stroke}
              strokeWidth={0.055}
              transform={transform}
            />
          );
        })}

        {/* Optional Rotary Knob (only hide if it physically overlaps the onboard screen) */}
        {rendered.knob &&
          (!rendered.screen ||
            rendered.knob.x + 1 <= rendered.screen.x ||
            rendered.knob.x >= rendered.screen.x + rendered.screen.w ||
            rendered.knob.y + 1 <= rendered.screen.y ||
            rendered.knob.y >= rendered.screen.y + rendered.screen.h) && (
          <circle
            cx={rendered.knob.x + 0.5}
            cy={rendered.knob.y + 0.5}
            r={0.38}
            fill="#171b24"
            stroke="#3f4658"
            strokeWidth={0.08}
          />
        )}

        {/* Optional Onboard Screen */}
        {rendered.screen && (
          <rect
            x={rendered.screen.x + gap}
            y={rendered.screen.y + gap}
            width={Math.max(0.3, rendered.screen.w - gap * 2)}
            height={Math.max(0.3, rendered.screen.h - gap * 2)}
            rx={0.14}
            fill="#0e1726"
            stroke="#38bdf8"
            strokeOpacity={0.5}
            strokeWidth={0.07}
          />
        )}
      </svg>
    );
  }
);

LightingMiniPreview.displayName = 'LightingMiniPreview';
