import React, { useEffect, useState } from 'react';
import { AppWindow, Disc3, Gamepad2, Power } from 'lucide-react';
import { GaussMark } from './AboutPanel';
import { Tooltip } from './Tooltip';
import {
  getTrayState,
  listenTrayStateUpdated,
  quitDesktopApp,
  trayHideMenu,
  trayOpenMain,
  traySelectProfile,
  trayToggleGamepad,
  trayToggleKnobFilter,
  type TraySnapshot,
} from '../protocol/desktopHid';

const DEFAULT_SNAP: TraySnapshot = {
  connected: false,
  isSimulator: false,
  firmware: '',
  profile: 0,
  pollingLabel: '8K',
  knobFilterEnabled: false,
  knobActionsLabel: 'Vol - / Vol +',
  gamepadEnabled: false,
  gamepadPresetLabel: 'Analog Movement',
};

export const TrayMenu: React.FC = () => {
  const [snap, setSnap] = useState<TraySnapshot>(DEFAULT_SNAP);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void getTrayState().then((s) => {
      if (s) setSnap(s);
    });
    void listenTrayStateUpdated((s) => {
      setSnap(s);
    }).then((fn) => {
      unlisten = fn;
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void trayHideMenu();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unlisten?.();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const statusText = snap.connected
    ? snap.isSimulator
      ? `Demo · ${snap.pollingLabel}`
      : `${snap.firmware || 'V509'} · ${snap.pollingLabel}`
    : 'Not Connected';

  return (
    <div
      className="flex h-screen w-screen select-none items-center justify-center p-2"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="flex h-full w-full flex-col justify-between overflow-hidden rounded-2xl border border-zinc-800/95 bg-[#0b0e15]/[0.98] p-3.5 text-zinc-100 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.06)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15">
              <GaussMark className="h-4 w-4 text-amber-400" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-bold leading-tight tracking-tight text-zinc-100">
                Gauss
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px]">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    snap.connected
                      ? snap.isSimulator
                        ? 'bg-sky-400'
                        : 'bg-emerald-400'
                      : 'bg-zinc-600'
                  }`}
                />
                <span
                  className={`truncate ${
                    snap.connected
                      ? snap.isSimulator
                        ? 'text-sky-300'
                        : 'text-emerald-400'
                      : 'text-zinc-500'
                  }`}
                >
                  {statusText}
                </span>
              </div>
            </div>
          </div>

          {snap.connected && (
            <span className="shrink-0 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
              P{snap.profile + 1}
            </span>
          )}
        </div>

        {/* Onboard Profile Switcher */}
        <div className="py-2.5">
          <div className="mb-1.5 flex items-center justify-between px-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            <span>Onboard Profile</span>
            {!snap.connected && <span className="normal-case text-zinc-600">Offline</span>}
          </div>
          <div
            className={`grid grid-cols-4 gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1 ${
              snap.connected ? '' : 'opacity-45'
            }`}
          >
            {[0, 1, 2, 3].map((p) => {
              const active = snap.connected && snap.profile === p;
              return (
                <button
                  key={p}
                  type="button"
                  disabled={!snap.connected}
                  onClick={() => void traySelectProfile(p)}
                  className={`rounded-lg py-1.5 font-mono text-[11px] font-bold transition duration-150 active:scale-95 ${
                    active
                      ? 'bg-amber-500 text-zinc-950 shadow shadow-amber-500/25'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  P{p + 1}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick Background Toggles */}
        <div className="space-y-2">
          {/* Rotary Knob 2:1 Filter Toggle */}
          <button
            type="button"
            onClick={() => void trayToggleKnobFilter()}
            className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/85 px-3 py-2 text-left transition hover:border-teal-500/40 active:scale-[0.99]"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition ${
                  snap.knobFilterEnabled
                    ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-500'
                }`}
              >
                <Disc3 className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-zinc-100">Knob 2:1 Filter</div>
                <div className="truncate font-mono text-[10px] text-zinc-400">
                  {snap.knobActionsLabel || 'Vol - / Vol +'}
                </div>
              </div>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                snap.knobFilterEnabled
                  ? 'bg-teal-400 text-zinc-950 shadow shadow-teal-500/20'
                  : 'border border-zinc-700 bg-zinc-900 text-zinc-400'
              }`}
            >
              {snap.knobFilterEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

          {/* Analog Gamepad Mode Toggle */}
          <button
            type="button"
            disabled={!snap.connected || snap.isSimulator}
            onClick={() => void trayToggleGamepad()}
            className={`flex w-full items-center justify-between gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/85 px-3 py-2 text-left transition hover:border-emerald-500/40 active:scale-[0.99] disabled:opacity-45`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition ${
                  snap.gamepadEnabled
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-500'
                }`}
              >
                <Gamepad2 className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-zinc-100">Gamepad Mode</div>
                <div className="truncate font-mono text-[10px] text-zinc-400">
                  {snap.gamepadPresetLabel || 'Xbox 360 Analog'}
                </div>
              </div>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                snap.gamepadEnabled
                  ? 'bg-emerald-400 text-zinc-950 shadow shadow-emerald-500/20'
                  : 'border border-zinc-700 bg-zinc-900 text-zinc-400'
              }`}
            >
              {snap.gamepadEnabled ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>

        {/* Footer Actions */}
        <div className="mt-2.5 flex items-center gap-2 border-t border-zinc-800/80 pt-2.5">
          <button
            type="button"
            onClick={() => void trayOpenMain()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-700/90 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-100 transition hover:border-amber-400/70 hover:bg-amber-500/10 hover:text-amber-200 active:scale-[0.98]"
          >
            <AppWindow className="h-3.5 w-3.5 text-amber-400" />
            Open Gauss
          </button>
          <Tooltip content="Quit Gauss completely">
            <button
              type="button"
              onClick={() => void quitDesktopApp()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-semibold text-zinc-400 transition hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-300 active:scale-[0.98]"
            >
              <Power className="h-3.5 w-3.5" />
              Quit
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
};
