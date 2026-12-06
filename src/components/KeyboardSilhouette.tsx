import React from 'react';
import type { BoardFormFactor, BoardPhysicalStandard } from '../protocol/rongyuan/types';

export interface KeyboardSilhouetteProps {
  formFactor: BoardFormFactor;
  physicalLayout: BoardPhysicalStandard;
  className?: string;
}

/**
 * Clean dark-studio SVG keyboard silhouette used as a fallback when no product
 * photograph is bundled for a board.
 */
export const KeyboardSilhouette: React.FC<KeyboardSilhouetteProps> = ({
  formFactor,
  physicalLayout,
  className = '',
}) => {
  const isIso = physicalLayout === 'iso';
  const hasFRow =
    formFactor === '75%' ||
    formFactor === 'TKL' ||
    formFactor === '98%' ||
    formFactor === '100%';
  const hasNavCluster = formFactor === 'TKL' || formFactor === '100%';
  const hasNumpad = formFactor === '98%' || formFactor === '100%';
  const isCompactSide = formFactor === '65%' || formFactor === '75%' || formFactor === '98%';
  const isAlice = formFactor === 'Alice';

  // Logical unit width
  const mainW = 15;
  const totalW = hasNumpad
    ? hasNavCluster
      ? 22.5
      : 19.25
    : hasNavCluster
      ? 18.25
      : isCompactSide
        ? 16
        : 15;
  const totalH = hasFRow ? 6.2 : 5;

  const pad = 0.6;
  const vbW = totalW + pad * 2;
  const vbH = totalH + pad * 2;

  const rowStartY = hasFRow ? 1.2 : 0;

  return (
    <svg
      viewBox={`0 0 ${vbW} ${vbH}`}
      className={className}
      fill="none"
      aria-hidden="true"
    >
      {/* Chassis */}
      <rect
        x={0.15}
        y={0.15}
        width={vbW - 0.3}
        height={vbH - 0.3}
        rx={0.45}
        className="fill-zinc-900/95 stroke-zinc-700/70"
        strokeWidth={0.12}
      />

      <g transform={`translate(${pad}, ${pad})`}>
        {/* Optional F-row */}
        {hasFRow && (
          <g>
            <rect x={0} y={0} width={0.92} height={0.88} rx={0.14} className="fill-amber-500/35" />
            {[1.25, 2.25, 3.25, 4.25, 5.5, 6.5, 7.5, 8.5, 9.75, 10.75, 11.75, 12.75].map((x) => (
              <rect
                key={`f-${x}`}
                x={x}
                y={0}
                width={0.92}
                height={0.88}
                rx={0.14}
                className="fill-zinc-700/70"
              />
            ))}
            {isCompactSide && (
              <circle cx={14.5} cy={0.44} r={0.38} className="fill-zinc-600/80 stroke-zinc-500/60" strokeWidth={0.08} />
            )}
          </g>
        )}

        {/* Main 5 rows */}
        {[0, 1, 2, 3].map((r) => {
          const y = rowStartY + r;
          const cols = r === 0 ? 14 : r === 1 ? 13 : r === 2 ? 12 : 12;
          return (
            <g key={`row-${r}`}>
              {Array.from({ length: cols }).map((_, c) => {
                const x =
                  c === 0
                    ? 0
                    : r === 1
                      ? 0.5 + c
                      : r === 2
                        ? 0.75 + c
                        : r === 3
                          ? (isIso ? 0.25 : 1.25) + c
                          : c;
                const w =
                  c === 0 && r > 0
                    ? r === 1
                      ? 1.42
                      : r === 2
                        ? 1.67
                        : isIso
                          ? 1.17
                          : 2.17
                    : 0.92;
                if (x + w > mainW) return null;
                return (
                  <rect
                    key={`k-${r}-${c}`}
                    x={isAlice && c > 6 ? x + 0.35 : x}
                    y={y}
                    width={w}
                    height={0.88}
                    rx={0.14}
                    className={
                      c === 0 && r === 0 && !hasFRow
                        ? 'fill-amber-500/35'
                        : 'fill-zinc-700/75'
                    }
                  />
                );
              })}
            </g>
          );
        })}

        {/* Enter / Backspace accents */}
        <rect x={13} y={rowStartY} width={1.92} height={0.88} rx={0.14} className="fill-zinc-600/80" />
        {isIso ? (
          <path
            d={`M13.75,${rowStartY + 1} h1.17 v1.88 h-0.92 v-1 h-0.25 z`}
            className="fill-amber-500/30"
          />
        ) : (
          <rect x={12.75} y={rowStartY + 2} width={2.17} height={0.88} rx={0.14} className="fill-amber-500/30" />
        )}

        {/* Spacebar row */}
        <rect x={0} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
        <rect x={1.25} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
        <rect x={2.5} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
        <rect
          x={3.75}
          y={rowStartY + 4}
          width={isAlice ? 2.7 : 6.17}
          height={0.88}
          rx={0.14}
          className="fill-zinc-600/85"
        />
        {isAlice && (
          <rect x={6.8} y={rowStartY + 4} width={2.9} height={0.88} rx={0.14} className="fill-zinc-600/85" />
        )}

        {/* Compact right column (65% / 75%) */}
        {isCompactSide && !hasNavCluster && (
          <g>
            {[0, 1, 2, 3].map((r) => (
              <rect
                key={`side-${r}`}
                x={15.05}
                y={rowStartY + r}
                width={0.92}
                height={0.88}
                rx={0.14}
                className="fill-zinc-700/65"
              />
            ))}
          </g>
        )}

        {/* TKL / Full nav cluster */}
        {hasNavCluster && (
          <g>
            {[0, 1].map((r) =>
              [0, 1, 2].map((c) => (
                <rect
                  key={`nav-${r}-${c}`}
                  x={15.3 + c}
                  y={rowStartY + r}
                  width={0.9}
                  height={0.88}
                  rx={0.14}
                  className="fill-zinc-700/65"
                />
              ))
            )}
            <rect x={16.3} y={rowStartY + 3} width={0.9} height={0.88} rx={0.14} className="fill-zinc-600/75" />
            {[0, 1, 2].map((c) => (
              <rect
                key={`arr-${c}`}
                x={15.3 + c}
                y={rowStartY + 4}
                width={0.9}
                height={0.88}
                rx={0.14}
                className="fill-zinc-600/75"
              />
            ))}
          </g>
        )}

        {/* Numpad (98% / 100%) */}
        {hasNumpad && (
          <g>
            {[0, 1, 2, 3, 4].map((r) =>
              [0, 1, 2, 3].map((c) => (
                <rect
                  key={`num-${r}-${c}`}
                  x={(hasNavCluster ? 18.6 : 15.3) + c}
                  y={rowStartY + r}
                  width={0.9}
                  height={0.88}
                  rx={0.14}
                  className="fill-zinc-700/65"
                />
              ))
            )}
          </g>
        )}
      </g>
    </svg>
  );
};
