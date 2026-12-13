import React, { useEffect, useState } from 'react';
import { AppWindow, Disc3, Download, Gamepad2, Loader2, Power } from 'lucide-react';
import { GaussMark } from './AboutPanel';
import { SlidingPill } from './SlidingPill';
import { Tooltip } from './Tooltip';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';
import {
  getDesktopUpdateState,
  getTrayState,
  installDesktopUpdate,
  listenDesktopUpdateProgress,
  listenTrayStateUpdated,
  quitDesktopApp,
  trayHideMenu,
  trayOpenMain,
  traySelectProfile,
  trayToggleGamepad,
  trayToggleKnobFilter,
  type AppUpdateSnapshot,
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
  hasKnob: true,
  maxProfiles: 4,
  updateAvailableVersion: null,
  profileNames: ['', '', '', ''],
};

export const TrayMenu: React.FC = () => {
  const [snap, setSnap] = useState<TraySnapshot>(DEFAULT_SNAP);
  const [updateProg, setUpdateProg] = useState<AppUpdateSnapshot | null>(null);
  const profilePill = useSlidingIndicator(snap.connected ? snap.profile : null);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let unlistenUpd: (() => void) | null = null;
    void getTrayState().then((s) => {
      if (s) setSnap(s);
    });
    void getDesktopUpdateState().then((u) => {
      if (u && u.phase !== 'idle') setUpdateProg(u);
    });
    void listenTrayStateUpdated((s) => {
      setSnap(s);
    }).then((fn) => {
      unlisten = fn;
    });
    void listenDesktopUpdateProgress((u) => {
      setUpdateProg(u);
    }).then((fn) => {
      unlistenUpd = fn;
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void trayHideMenu();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unlisten?.();
      unlistenUpd?.();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const updateVer = snap.updateAvailableVersion || updateProg?.latestVersion || null;
  const isUpdating =
    updateProg?.phase === 'checking' ||
    updateProg?.phase === 'downloading' ||
    updateProg?.phase === 'verifying' ||
    updateProg?.phase === 'installing' ||
    updateProg?.phase === 'restarting';
  const updateError = updateProg?.phase === 'error' ? updateProg.error : null;
  const showUpdateRow = Boolean(snap.updateAvailableVersion) || isUpdating || Boolean(updateError);

  const handleInstallUpdate = () => {
    if (isUpdating) return;
    void installDesktopUpdate().catch((err) => {
      setUpdateProg({
        phase: 'error',
        currentVersion: '',
        latestVersion: updateVer,
        releaseUrl: null,
        downloadedBytes: 0,
        totalBytes: 0,
        percent: 0,
        message: null,
        error: err instanceof Error ? err.message : String(err),
        checkedAtMs: Date.now(),
      });
    });
  };

  const pollSuffix = snap.pollingLabel ? ` · ${snap.pollingLabel}` : '';
  const statusText = snap.connected
    ? snap.isSimulator
      ? `Demo${pollSuffix}`
      : snap.firmware
        ? `${snap.firmware}${pollSuffix}`
        : `Connected${pollSuffix}`
    : 'Not Connected';
  const profileCount = Math.max(1, Math.min(4, snap.maxProfiles ?? 4));
  const profileIndices = [0, 1, 2, 3].slice(0, profileCount);

  return (
    <div
      className="flex h-screen w-screen select-none items-center justify-center p-2"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="animate-menu-in-up flex h-full w-full flex-col justify-between overflow-hidden rounded-2xl border border-zinc-800/95 bg-[#0b0e15]/[0.98] p-3.5 text-zinc-100 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.06)]">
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
          <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            <span>Onboard Profile</span>
            {!snap.connected ? (
              <span className="normal-case text-zinc-600">Offline</span>
            ) : snap.profileNames?.[snap.profile]?.trim() ? (
              <span className="truncate font-medium normal-case tracking-normal text-amber-300/90">
                {snap.profileNames[snap.profile].trim()}
              </span>
            ) : null}
          </div>
          <div
            ref={profilePill.containerRef}
            className={`relative grid gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1 ${
              snap.connected ? '' : 'opacity-45'
            }`}
            style={{ gridTemplateColumns: `repeat(${profileCount}, minmax(0, 1fr))` }}
          >
            <SlidingPill
              rect={profilePill.rect}
              className="rounded-lg bg-amber-500 shadow shadow-amber-500/25"
            />
            {profileIndices.map((p) => {
              const active = snap.connected && snap.profile === p;
              const nick = snap.profileNames?.[p]?.trim();
              return (
                <Tooltip
                  key={p}
                  content={nick ? `P${p + 1} · ${nick}` : `Onboard Profile ${p + 1}`}
                >
                  <button
                    type="button"
                    data-sliding-active={active ? 'true' : undefined}
                    disabled={!snap.connected}
                    onClick={() => void traySelectProfile(p)}
                    className={`relative z-10 w-full rounded-lg py-1.5 font-mono text-[11px] font-bold transition-colors duration-150 active:scale-95 ${
                      active
                        ? 'text-zinc-950'
                        : 'text-zinc-400 hover:bg-zinc-900/70 hover:text-zinc-200'
                    }`}
                  >
                    P{p + 1}
                  </button>
                </Tooltip>
              );
            })}
          </div>
        </div>

        {/* Quick Background Toggles */}
        <div className="space-y-2">
          {/* Rotary Knob 2:1 Filter Toggle */}
          {snap.hasKnob !== false && (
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
              aria-hidden="true"
              className={`relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full border transition-all duration-200 ${
                snap.knobFilterEnabled
                  ? 'border-teal-300/80 bg-teal-400 shadow-[0_0_10px_rgba(45,212,191,0.35)]'
                  : 'border-zinc-700 bg-zinc-900'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 rounded-full shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  snap.knobFilterEnabled ? 'translate-x-3.5 bg-zinc-950' : 'translate-x-0.5 bg-zinc-400'
                }`}
              />
            </span>
          </button>
          )}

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
              aria-hidden="true"
              className={`relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full border transition-all duration-200 ${
                snap.gamepadEnabled
                  ? 'border-emerald-300/80 bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.35)]'
                  : 'border-zinc-700 bg-zinc-900'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 rounded-full shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  snap.gamepadEnabled ? 'translate-x-3.5 bg-zinc-950' : 'translate-x-0.5 bg-zinc-400'
                }`}
              />
            </span>
          </button>
        </div>

        {/* In-App Update Action Card */}
        {showUpdateRow && (
          <button
            type="button"
            disabled={isUpdating}
            onClick={handleInstallUpdate}
            className={`animate-panel-in relative mt-2 flex w-full flex-col gap-1.5 overflow-hidden rounded-xl border px-3 py-2 text-left transition active:scale-[0.99] disabled:cursor-default ${
              updateError
                ? 'border-red-500/45 bg-red-500/12 hover:border-red-400/70'
                : 'border-amber-500/45 bg-amber-500/12 hover:border-amber-400/80 hover:bg-amber-500/18'
            }`}
          >
            <div className="flex w-full items-center gap-2.5">
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                  updateError
                    ? 'border-red-500/45 bg-red-500/20 text-red-300'
                    : 'border-amber-500/45 bg-amber-500/20 text-amber-300'
                }`}
              >
                {isUpdating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div
                  className={`truncate text-xs font-semibold ${
                    updateError ? 'text-red-200' : 'text-amber-100'
                  }`}
                >
                  {updateProg?.phase === 'downloading'
                    ? `Updating to v${updateVer ?? ''}… ${updateProg.percent}%`
                    : updateProg?.phase === 'verifying'
                      ? `Verifying v${updateVer ?? ''}…`
                      : updateProg?.phase === 'installing'
                        ? `Installing v${updateVer ?? ''}…`
                        : updateProg?.phase === 'restarting'
                          ? `Restarting into v${updateVer ?? ''}…`
                          : updateError
                            ? 'Update Failed · Click to retry'
                            : `Update Available · v${updateVer ?? ''}`}
                </div>
                <div
                  className={`truncate font-mono text-[10px] ${
                    updateError ? 'text-red-300/85' : 'text-amber-300/80'
                  }`}
                >
                  {updateError
                    ? updateError
                    : isUpdating
                      ? updateProg?.message || 'Downloading gauss.exe'
                      : 'Click to download & restart'}
                </div>
              </div>
            </div>
            {isUpdating && (
              <div className="h-1 w-full overflow-hidden rounded-full bg-amber-500/20">
                <div
                  className="h-full rounded-full bg-amber-400 transition-all duration-150"
                  style={{
                    width: `${
                      updateProg?.phase === 'downloading'
                        ? Math.max(6, updateProg.percent)
                        : 100
                    }%`,
                  }}
                />
              </div>
            )}
          </button>
        )}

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
