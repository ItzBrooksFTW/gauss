import React from 'react';
import type { BoardFormFactor, BoardPhysicalStandard } from '../protocol/rongyuan/types';

export interface KeyboardSilhouetteProps {
  formFactor: BoardFormFactor;
  physicalLayout: BoardPhysicalStandard;
  hasKnob?: boolean;
  hasScreen?: boolean;
  className?: string;
}

/**
 * Clean dark-studio generic SVG keyboard silhouette rendered for all board
 * catalog and recognized device cards.
 */
export const KeyboardSilhouette: React.FC<KeyboardSilhouetteProps> = ({
  formFactor,
  physicalLayout,
  hasKnob = false,
  hasScreen = false,
  className = '',
}) => {
  const isIso = physicalLayout === 'iso';
  const isJis = physicalLayout === 'jis';
  const isTallEnter = isIso || isJis;
  const isAlice = formFactor === 'Alice';
  const hasFRow =
    formFactor === '75%' ||
    formFactor === 'TKL' ||
    formFactor === '98%' ||
    formFactor === '100%';
  const hasNavCluster = formFactor === 'TKL' || formFactor === '100%';
  const hasNumpad = formFactor === '98%' || formFactor === '100%';
  const isCompactSide = formFactor === '65%' || formFactor === '75%';
  const isCompactArrows = formFactor === '65%' || formFactor === '75%' || formFactor === '98%';

  // Logical unit width & height
  const totalW = isAlice
    ? 17.6
    : hasNumpad
      ? hasNavCluster
        ? 22.6
        : 20.25
      : hasNavCluster
        ? 18.3
        : isCompactSide
          ? 16.0
          : 15.0;
  const totalH = hasFRow ? 6.2 : 5.0;

  const pad = 0.6;
  const vbW = totalW + pad * 2;
  const vbH = totalH + pad * 2;
  const rowStartY = hasFRow ? 1.2 : 0;

  const numX = hasNavCluster ? 18.65 : 16.25;

  const renderMiniScreen = (x: number, y: number, w: number, h = 0.88) => (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={0.14}
        className="fill-zinc-950 stroke-sky-400/60"
        strokeWidth={0.08}
      />
      <rect
        x={x + 0.14}
        y={y + 0.16}
        width={Math.max(0.25, w - 0.28)}
        height={Math.max(0.22, h - 0.32)}
        rx={0.07}
        className="fill-sky-400/25"
      />
    </g>
  );

  const renderKnob = (cx: number, cy: number) => (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={0.4}
        className="fill-zinc-700/85 stroke-amber-400/65"
        strokeWidth={0.08}
      />
      <circle cx={cx} cy={cy} r={0.18} className="fill-zinc-900/90" />
    </g>
  );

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
        {isAlice ? (
          /* Dedicated 65% Alice Split Silhouette */
          <g>
            {/* Left nav column */}
            {[0, 1, 2, 3].map((r) => (
              <rect
                key={`al-nav-${r}`}
                x={0}
                y={r}
                width={0.9}
                height={0.88}
                rx={0.14}
                className="fill-zinc-700/65"
              />
            ))}

            {/* Left half (Esc/1-6, Tab/Q-T, Caps/A-G, LShift/Z-B) */}
            {(
              [
                { x: 1.2, y: 0, w: 0.9, accent: true },
                ...Array.from({ length: 6 }, (_, i) => ({ x: 2.2 + i, y: 0.04 * (i + 1), w: 0.9 })),
                { x: 1.2, y: 1, w: 1.4 },
                ...Array.from({ length: 5 }, (_, i) => ({ x: 2.7 + i, y: 1 + 0.04 * (i + 1), w: 0.9 })),
                { x: 1.2, y: 2, w: 1.65 },
                ...Array.from({ length: 5 }, (_, i) => ({ x: 2.95 + i, y: 2 + 0.04 * (i + 1), w: 0.9 })),
                { x: 1.2, y: 3, w: 2.15 },
                ...Array.from({ length: 5 }, (_, i) => ({ x: 3.45 + i, y: 3 + 0.04 * (i + 1), w: 0.9 })),
              ] as { x: number; y: number; w: number; accent?: boolean }[]
            ).map((k, idx) => (
              <rect
                key={`al-l-${idx}`}
                x={k.x}
                y={k.y}
                width={k.w}
                height={0.86}
                rx={0.14}
                className={k.accent ? 'fill-amber-500/35' : 'fill-zinc-700/75'}
              />
            ))}

            {/* Right half (7-Bksp, Y-\, H-Enter, B-RShift) */}
            {(
              [
                ...Array.from({ length: 6 }, (_, i) => ({ x: 8.6 + i, y: 0.24 - 0.04 * i, w: 0.9 })),
                { x: 14.6, y: 0, w: 1.9, mod: true },
                ...Array.from({ length: 7 }, (_, i) => ({ x: 8.3 + i, y: 1.24 - 0.04 * i, w: 0.9 })),
                { x: 15.3, y: 0.96, w: 1.2 },
                ...Array.from({ length: 6 }, (_, i) => ({ x: 8.55 + i, y: 2.24 - 0.04 * i, w: 0.9 })),
                { x: 14.55, y: 1.98, w: 1.95, enter: true },
                ...Array.from({ length: 6 }, (_, i) => ({ x: 8.8 + i, y: 3.24 - 0.04 * i, w: 0.9 })),
                { x: 14.8, y: 3.0, w: 1.15, mod: true },
              ] as { x: number; y: number; w: number; mod?: boolean; enter?: boolean }[]
            ).map((k, idx) => (
              <rect
                key={`al-r-${idx}`}
                x={k.x}
                y={k.y}
                width={k.w}
                height={0.86}
                rx={0.14}
                className={
                  k.enter
                    ? 'fill-amber-500/30'
                    : k.mod
                      ? 'fill-zinc-600/80'
                      : 'fill-zinc-700/75'
                }
              />
            ))}

            {/* Bottom row: Left mods + dual spacebars + right mod + arrows */}
            <rect x={1.2} y={4.05} width={1.4} height={0.86} rx={0.14} className="fill-zinc-700/75" />
            <rect x={2.7} y={4.1} width={1.15} height={0.86} rx={0.14} className="fill-zinc-700/75" />
            <rect x={3.95} y={4.12} width={1.15} height={0.86} rx={0.14} className="fill-zinc-700/75" />
            <rect x={5.2} y={4.14} width={2.3} height={0.86} rx={0.14} className="fill-zinc-600/85" />
            <rect x={8.6} y={4.14} width={2.7} height={0.86} rx={0.14} className="fill-zinc-600/85" />
            <rect x={11.4} y={4.1} width={1.2} height={0.86} rx={0.14} className="fill-zinc-700/75" />

            {/* Arrow cluster */}
            <rect x={15.65} y={3.02} width={0.9} height={0.86} rx={0.14} className="fill-zinc-600/75" />
            <rect x={14.65} y={4.05} width={0.9} height={0.86} rx={0.14} className="fill-zinc-600/75" />
            <rect x={15.65} y={4.05} width={0.9} height={0.86} rx={0.14} className="fill-zinc-600/75" />
            <rect x={16.65} y={4.05} width={0.9} height={0.86} rx={0.14} className="fill-zinc-600/75" />
          </g>
        ) : (
          /* Standard Form Factors (60% / 65% / 75% / TKL / 98% / 100%) */
          <g>
            {/* Optional F-row */}
            {hasFRow && (
              <g>
                <rect x={0} y={0} width={0.92} height={0.88} rx={0.14} className="fill-amber-500/35" />
                {(hasNavCluster
                  ? [2.0, 3.0, 4.0, 5.0, 6.5, 7.5, 8.5, 9.5, 11.0, 12.0, 13.0, 14.0]
                  : [1.25, 2.25, 3.25, 4.25, 5.5, 6.5, 7.5, 8.5, 9.75, 10.75, 11.75, 12.75]
                ).map((x) => (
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

                {/* 75% top-right slot: conditional screen / knob / Del+Ins */}
                {formFactor === '75%' && (
                  <>
                    {hasScreen && hasKnob ? (
                      <>
                        {renderMiniScreen(13.9, 0, 1.0)}
                        {renderKnob(15.51, 0.44)}
                      </>
                    ) : hasScreen ? (
                      renderMiniScreen(13.95, 0, 2.02)
                    ) : hasKnob ? (
                      <>
                        <rect x={13.9} y={0} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/70" />
                        {renderKnob(15.51, 0.44)}
                      </>
                    ) : (
                      <>
                        <rect x={13.9} y={0} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/70" />
                        <rect x={15.05} y={0} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/70" />
                      </>
                    )}
                  </>
                )}

                {/* 98% top-right Del + nav/screen/knob above numpad */}
                {formFactor === '98%' && (
                  <>
                    <rect x={14.0} y={0} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/70" />
                    {hasScreen && hasKnob ? (
                      <>
                        <rect x={numX} y={0} width={0.9} height={0.88} rx={0.14} className="fill-zinc-700/65" />
                        <rect x={numX + 1} y={0} width={0.9} height={0.88} rx={0.14} className="fill-zinc-700/65" />
                        {renderMiniScreen(numX + 2, 0, 0.92)}
                        {renderKnob(numX + 3.46, 0.44)}
                      </>
                    ) : hasScreen ? (
                      <>
                        <rect x={numX} y={0} width={0.9} height={0.88} rx={0.14} className="fill-zinc-700/65" />
                        <rect x={numX + 1} y={0} width={0.9} height={0.88} rx={0.14} className="fill-zinc-700/65" />
                        {renderMiniScreen(numX + 2, 0, 1.9)}
                      </>
                    ) : hasKnob ? (
                      <>
                        {[0, 1, 2].map((c) => (
                          <rect
                            key={`98-top-${c}`}
                            x={numX + c}
                            y={0}
                            width={0.9}
                            height={0.88}
                            rx={0.14}
                            className="fill-zinc-700/65"
                          />
                        ))}
                        {renderKnob(numX + 3.46, 0.44)}
                      </>
                    ) : (
                      [0, 1, 2, 3].map((c) => (
                        <rect
                          key={`98-top-${c}`}
                          x={numX + c}
                          y={0}
                          width={0.9}
                          height={0.88}
                          rx={0.14}
                          className="fill-zinc-700/65"
                        />
                      ))
                    )}
                  </>
                )}

                {/* TKL / 100% PrtSc / ScrLk / Pause */}
                {hasNavCluster &&
                  [0, 1, 2].map((c) => (
                    <rect
                      key={`f-nav-${c}`}
                      x={15.3 + c}
                      y={0}
                      width={0.9}
                      height={0.88}
                      rx={0.14}
                      className="fill-zinc-700/65"
                    />
                  ))}

                {/* 100% Media keys above numpad */}
                {formFactor === '100%' &&
                  [0, 1, 2, 3].map((c) => (
                    <rect
                      key={`f-num-${c}`}
                      x={numX + c}
                      y={0}
                      width={0.9}
                      height={0.88}
                      rx={0.14}
                      className="fill-zinc-700/65"
                    />
                  ))}
              </g>
            )}

            {/* Row 0: Number Row */}
            {Array.from({ length: 13 }).map((_, c) => (
              <rect
                key={`r0-${c}`}
                x={c}
                y={rowStartY}
                width={0.92}
                height={0.88}
                rx={0.14}
                className={c === 0 && !hasFRow ? 'fill-amber-500/35' : 'fill-zinc-700/75'}
              />
            ))}
            {isJis ? (
              <>
                <rect x={13} y={rowStartY} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                <rect x={14} y={rowStartY} width={0.92} height={0.88} rx={0.14} className="fill-zinc-600/80" />
              </>
            ) : (
              <rect x={13} y={rowStartY} width={1.92} height={0.88} rx={0.14} className="fill-zinc-600/80" />
            )}

            {/* Row 1: QWERTY Row */}
            <rect x={0} y={rowStartY + 1} width={1.42} height={0.88} rx={0.14} className="fill-zinc-700/75" />
            {Array.from({ length: 12 }).map((_, c) => (
              <rect
                key={`r1-${c}`}
                x={1.5 + c}
                y={rowStartY + 1}
                width={0.92}
                height={0.88}
                rx={0.14}
                className="fill-zinc-700/75"
              />
            ))}
            {!isTallEnter && (
              <rect x={13.5} y={rowStartY + 1} width={1.42} height={0.88} rx={0.14} className="fill-zinc-700/75" />
            )}

            {/* Row 2: Home Row */}
            <rect x={0} y={rowStartY + 2} width={1.67} height={0.88} rx={0.14} className="fill-zinc-700/75" />
            {Array.from({ length: isTallEnter ? 12 : 11 }).map((_, c) => (
              <rect
                key={`r2-${c}`}
                x={1.75 + c}
                y={rowStartY + 2}
                width={0.92}
                height={0.88}
                rx={0.14}
                className="fill-zinc-700/75"
              />
            ))}
            {isTallEnter ? (
              <path
                d={`M13.5,${rowStartY + 1} h1.42 v1.88 h-1.17 v-1 h-0.25 z`}
                className="fill-amber-500/30"
              />
            ) : (
              <rect x={12.75} y={rowStartY + 2} width={2.17} height={0.88} rx={0.14} className="fill-amber-500/30" />
            )}

            {/* Row 3: Shift Row */}
            {isIso ? (
              <>
                <rect x={0} y={rowStartY + 3} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                <rect x={1.25} y={rowStartY + 3} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/75" />
              </>
            ) : (
              <rect x={0} y={rowStartY + 3} width={2.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
            )}
            {Array.from({ length: 10 }).map((_, c) => (
              <rect
                key={`r3-${c}`}
                x={2.25 + c}
                y={rowStartY + 3}
                width={0.92}
                height={0.88}
                rx={0.14}
                className="fill-zinc-700/75"
              />
            ))}
            {isCompactArrows ? (
              <>
                <rect x={12.25} y={rowStartY + 3} width={1.67} height={0.88} rx={0.14} className="fill-zinc-600/80" />
                <rect x={14.0} y={rowStartY + 3} width={0.92} height={0.88} rx={0.14} className="fill-zinc-600/75" />
              </>
            ) : isJis ? (
              <>
                <rect x={12.25} y={rowStartY + 3} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                <rect x={13.25} y={rowStartY + 3} width={1.67} height={0.88} rx={0.14} className="fill-zinc-600/80" />
              </>
            ) : (
              <rect x={12.25} y={rowStartY + 3} width={2.67} height={0.88} rx={0.14} className="fill-zinc-600/80" />
            )}

            {/* Row 4: Bottom / Spacebar Row */}
            <rect x={0} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
            <rect x={1.25} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
            <rect x={2.5} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />

            {isJis ? (
              <>
                <rect x={3.75} y={rowStartY + 4} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                <rect x={4.75} y={rowStartY + 4} width={3.17} height={0.88} rx={0.14} className="fill-zinc-600/85" />
                <rect x={8.0} y={rowStartY + 4} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                <rect x={9.0} y={rowStartY + 4} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                <rect x={10.0} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                <rect x={11.25} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                <rect x={12.5} y={rowStartY + 4} width={2.42} height={0.88} rx={0.14} className="fill-zinc-700/75" />
              </>
            ) : isCompactArrows ? (
              <>
                <rect x={3.75} y={rowStartY + 4} width={6.17} height={0.88} rx={0.14} className="fill-zinc-600/85" />
                {formFactor === '98%' ? (
                  <>
                    <rect x={10.0} y={rowStartY + 4} width={1.42} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                    <rect x={11.5} y={rowStartY + 4} width={1.42} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                  </>
                ) : (
                  <>
                    <rect x={10.0} y={rowStartY + 4} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                    <rect x={11.0} y={rowStartY + 4} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                    <rect x={12.0} y={rowStartY + 4} width={0.92} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                  </>
                )}
                {/* Compact arrows (← ↓ →) */}
                <rect x={13.0} y={rowStartY + 4} width={0.92} height={0.88} rx={0.14} className="fill-zinc-600/75" />
                <rect x={14.0} y={rowStartY + 4} width={0.92} height={0.88} rx={0.14} className="fill-zinc-600/75" />
                <rect x={15.05} y={rowStartY + 4} width={0.92} height={0.88} rx={0.14} className="fill-zinc-600/75" />
              </>
            ) : (
              <>
                <rect x={3.75} y={rowStartY + 4} width={6.17} height={0.88} rx={0.14} className="fill-zinc-600/85" />
                <rect x={10.0} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                <rect x={11.25} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                <rect x={12.5} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
                <rect x={13.75} y={rowStartY + 4} width={1.17} height={0.88} rx={0.14} className="fill-zinc-700/75" />
              </>
            )}

            {/* Compact right nav column (65% & 75% ONLY — never 98%) */}
            {isCompactSide && (
              <g>
                {formFactor === '65%' && hasScreen ? (
                  <>
                    {renderMiniScreen(15.05, rowStartY, 0.92, 0.88)}
                    {[1, 2, 3].map((r) => (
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
                  </>
                ) : (
                  [0, 1, 2, 3].map((r) => (
                    <rect
                      key={`side-${r}`}
                      x={15.05}
                      y={rowStartY + r}
                      width={0.92}
                      height={0.88}
                      rx={0.14}
                      className="fill-zinc-700/65"
                    />
                  ))
                )}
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
                      x={numX + c}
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
        )}
      </g>
    </svg>
  );
};
