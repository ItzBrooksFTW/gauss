import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  AppWindow,
  Bug,
  CheckCircle2,
  Disc3,
  Download,
  ExternalLink,
  Gamepad2,
  Globe,
  Loader2,
  Monitor,
  PlugZap,
  Power,
  RefreshCw,
  Rocket,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { LayoutOverride } from '../hooks/useOsKeyboardLayout';
import type { PhysicalLayout } from '../data/ukIsoLayout';
import { Tooltip } from './Tooltip';
import {
  GAUSS_INSTALLER_URL,
  GAUSS_RELEASES_URL,
  gamepadInstallVigembus,
  gamepadProbeDriver,
  gamepadUninstallVigembus,
  getAutostart,
  getTrayMemoryMode,
  cancelLaunchHelper,
  getHelperPhase,
  getHelperVersion,
  getKnobFilterStats,
  isHelperConnected,
  isTauriDesktop,
  resetKnobFilterCounts,
  setAutostart,
  setTrayMemoryMode,
  subscribeHelperPhase,
  subscribeHelperStatus,
  tryLaunchHelper,
  type AppUpdateSnapshot,
  type HelperPhase,
  type TrayMemoryMode,
} from '../protocol/desktopHid';
import {
  formatBinaryCheckErrorBadge,
  formatBinaryCheckErrorDetail,
  refreshToUpdateWebApp,
  type AllUpdatesStatus,
} from '../protocol/updateChecker';
import { PlatformNoticeCard } from './PlatformNoticeCard';
import { SlidingPill } from './SlidingPill';
import { StudioNumberInput } from './StudioNumberInput';
import {
  getExperimentalBoardCount,
  getExperimentalRongyuanEnabled,
  setExperimentalRongyuanEnabled,
  subscribeExperimentalRongyuan,
} from '../protocol/rongyuan/registry';
import { StudioSelect } from './StudioSelect';
import { StudioSwitch } from './StudioSwitch';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';
import { detectHostOs } from '../utils/platformSupport';

declare const __APP_VERSION__: string;

interface AppSettingsPanelProps {
  minimizeToTray: boolean;
  onChangeMinimizeToTray: (next: boolean) => void;
  autoConnect: boolean;
  onChangeAutoConnect: (next: boolean) => void;
  knobFilterEnabled: boolean;
  knobFilterWindowMs: number;
  knobActionsLabel: string;
  hasKnob?: boolean;
  onChangeKnobFilter: (enabled: boolean, windowMs: number) => void;
  reduceMotion: boolean;
  onChangeReduceMotion: (next: boolean) => void;
  appKeyGuard: boolean;
  onChangeAppKeyGuard: (next: boolean) => void;
  osLayoutOverride: LayoutOverride;
  osLayoutLabel: string;
  boardPhysicalLayout: PhysicalLayout;
  onSetOsLayoutOverride: (o: LayoutOverride) => void;
  onHideToTray: () => void;
  onQuitDesktop: () => void;
  updateStatus: AllUpdatesStatus | null;
  checkingUpdate: boolean;
  onCheckUpdates: (force?: boolean) => Promise<void>;
  binaryUpdateProgress: AppUpdateSnapshot | null;
  onInstallDesktopUpdate: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const AppSettingsPanel: React.FC<AppSettingsPanelProps> = ({
  minimizeToTray,
  onChangeMinimizeToTray,
  autoConnect,
  onChangeAutoConnect,
  knobFilterEnabled,
  knobFilterWindowMs,
  knobActionsLabel,
  hasKnob = true,
  onChangeKnobFilter,
  reduceMotion,
  onChangeReduceMotion,
  appKeyGuard,
  onChangeAppKeyGuard,
  osLayoutOverride,
  osLayoutLabel,
  boardPhysicalLayout,
  onSetOsLayoutOverride,
  onHideToTray,
  onQuitDesktop,
  updateStatus,
  checkingUpdate,
  onCheckUpdates,
  binaryUpdateProgress,
  onInstallDesktopUpdate,
  onNotify,
}) => {
  const appVersion = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.1.0';
  const isDesktop = isTauriDesktop();
  const hostOs = isDesktop ? 'windows' : detectHostOs();
  const [helperConnected, setHelperConnected] = useState<boolean>(() => isHelperConnected());
  const [helperPhase, setHelperPhase] = useState<HelperPhase>(() => getHelperPhase());
  const [helperChecking, setHelperChecking] = useState(false);
  const closeActionPill = useSlidingIndicator(minimizeToTray);
  const [trayMemoryMode, setTrayMemoryModeState] = useState<TrayMemoryMode>('low-memory');
  const trayMemoryPill = useSlidingIndicator(trayMemoryMode);
  useEffect(() => {
    if (!isDesktop) return;
    void getTrayMemoryMode().then((mode) => setTrayMemoryModeState(mode));
  }, [isDesktop]);

  const handleChangeTrayMemoryMode = (next: TrayMemoryMode) => {
    setTrayMemoryModeState(next);
    void setTrayMemoryMode(next);
    onNotify(
      next === 'low-memory'
        ? 'Tray Memory Mode: Low Memory (~5 MB idle in tray)'
        : 'Tray Memory Mode: Instant Reopen (keeps window warm in tray)'
    );
  };
  useEffect(() => {
    if (isDesktop) return;
    const unsubStatus = subscribeHelperStatus(setHelperConnected);
    const unsubPhase = subscribeHelperPhase(setHelperPhase);
    return () => {
      unsubStatus();
      unsubPhase();
    };
  }, [isDesktop]);
  const hasNative = isDesktop || helperConnected;
  const helperTrying = !isDesktop && (helperPhase === 'checking' || helperPhase === 'launching');

  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [startMinimized, setStartMinimized] = useState(true);
  const [disabledByTaskManager, setDisabledByTaskManager] = useState(false);
  const [autostartLoading, setAutostartLoading] = useState(hasNative);
  const [autostartErr, setAutostartErr] = useState<string | null>(null);
  const [showDebugCounter, setShowDebugCounter] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gauss-knob-debug-counter') === 'true';
    } catch {
      return false;
    }
  });
  const [passedCount, setPassedCount] = useState<number>(0);
  const [filteredCount, setFilteredCount] = useState<number>(0);
  const [hookError, setHookError] = useState<string | null>(null);
  const [vigemInstalled, setVigemInstalled] = useState<boolean>(false);
  const [vigemChecking, setVigemChecking] = useState<boolean>(hasNative);
  const [vigemBusy, setVigemBusy] = useState<'install' | 'uninstall' | null>(null);
  const [vigemErr, setVigemErr] = useState<string | null>(null);

  const handleRecheckHelper = async () => {
    if (isDesktop || helperChecking) return;
    setHelperChecking(true);
    try {
      const ok = await tryLaunchHelper();
      setHelperConnected(ok);
      if (ok) {
        onNotify('Connected to Gauss Helper background service');
      }
    } finally {
      setHelperChecking(false);
    }
  };

  const refreshVigem = async () => {
    if (!hasNative) return;
    setVigemChecking(true);
    try {
      const st = await gamepadProbeDriver();
      if (st) setVigemInstalled(st.driverInstalled);
    } finally {
      setVigemChecking(false);
    }
  };

  useEffect(() => {
    void refreshVigem();
  }, [hasNative]);

  const handleInstallVigem = async () => {
    if (!hasNative || vigemBusy) return;
    setVigemErr(null);
    setVigemBusy('install');
    try {
      const st = await gamepadInstallVigembus();
      if (st) {
        setVigemInstalled(st.driverInstalled);
        if (st.driverInstalled) {
          onNotify('ViGEmBus v1.22.0 installed — Analog Gamepad Mode is ready');
        } else {
          setVigemErr('Installer closed, but ViGEmBus was not detected yet. Click Re-check.');
        }
      }
    } catch (err) {
      setVigemErr(err instanceof Error ? err.message : String(err));
    } finally {
      setVigemBusy(null);
    }
  };

  const handleUninstallVigem = async () => {
    if (!hasNative || vigemBusy) return;
    setVigemErr(null);
    setVigemBusy('uninstall');
    try {
      const st = await gamepadUninstallVigembus();
      if (st) {
        setVigemInstalled(st.driverInstalled);
        if (!st.driverInstalled) {
          onNotify('ViGEmBus driver uninstalled');
        } else {
          setVigemErr('Uninstaller closed, but ViGEmBus is still detected (a reboot may be pending).');
        }
      }
    } catch (err) {
      setVigemErr(err instanceof Error ? err.message : String(err));
    } finally {
      setVigemBusy(null);
    }
  };

  useEffect(() => {
    if (!hasNative) return;
    let active = true;
    const poll = () => {
      void getKnobFilterStats().then((st) => {
        if (active && st) {
          setPassedCount(st.passedCount);
          setFilteredCount(st.filteredCount);
          setHookError(st.hookError);
        }
      });
    };
    poll();
    const id = hasKnob && knobFilterEnabled && showDebugCounter ? window.setInterval(poll, 500) : null;
    return () => {
      active = false;
      if (id !== null) window.clearInterval(id);
    };
  }, [hasNative, hasKnob, knobFilterEnabled, showDebugCounter]);

  const [experimentalBoards, setExperimentalBoards] = useState(() =>
    getExperimentalRongyuanEnabled()
  );

  useEffect(() => subscribeExperimentalRongyuan(setExperimentalBoards), []);

  const handleToggleExperimentalBoards = () => {
    const next = !experimentalBoards;
    setExperimentalRongyuanEnabled(next);
    setExperimentalBoards(next);
    onNotify(
      next
        ? `Experimental Akko / MonsGeek HE boards enabled (${getExperimentalBoardCount()} models, ry5088 & yc3121, wired & wireless)`
        : 'Experimental Akko / MonsGeek HE boards disabled'
    );
  };
  const handleToggleDebugCounter = () => {
    const next = !showDebugCounter;
    setShowDebugCounter(next);
    try {
      localStorage.setItem('gauss-knob-debug-counter', String(next));
    } catch {
      // ignore
    }
  };

  const handleResetCounter = async () => {
    await resetKnobFilterCounts();
    setPassedCount(0);
    setFilteredCount(0);
  };

  useEffect(() => {
    if (!hasNative) return;
    let mounted = true;
    const refresh = () => {
      void getAutostart()
        .then((res) => {
          if (!mounted) return;
          setAutostartEnabled(res.enabled);
          setStartMinimized(res.startMinimized);
          setDisabledByTaskManager(res.disabledByTaskManager);
        })
        .finally(() => {
          if (mounted) setAutostartLoading(false);
        });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      mounted = false;
      window.removeEventListener('focus', refresh);
    };
  }, [hasNative]);

  const applyAutostart = async (nextEnabled: boolean, nextMinimized: boolean) => {
    setAutostartErr(null);
    setAutostartLoading(true);
    try {
      await setAutostart(nextEnabled, nextMinimized);
      setAutostartEnabled(nextEnabled);
      setStartMinimized(nextMinimized);
      setDisabledByTaskManager(false);
      onNotify(
        nextEnabled
          ? nextMinimized
            ? 'Gauss will start minimized to tray with Windows'
            : 'Gauss will start with Windows'
          : 'Removed Gauss from Windows startup'
      );
    } catch (err) {
      setAutostartErr(err instanceof Error ? err.message : String(err));
    } finally {
      setAutostartLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Page Header */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/12">
            <SlidersHorizontal className="h-5 w-5 text-amber-400" />
          </div>
          <div>
            <h2 className="text-base font-bold tracking-tight text-zinc-100">App Settings</h2>
            <p className="text-xs text-zinc-400">
              Preferences for Gauss itself — stored locally on this PC, separate from your keyboard&apos;s onboard profiles.
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-mono text-[10.5px] text-zinc-400">
          {isDesktop ? 'Desktop App' : helperConnected ? 'Web + Gauss Helper' : 'Web App'}
        </span>
      </div>

      {/* Updates Card — Desktop App, Web App & Gauss Helper (Manual + Auto Check) */}
      <div className="space-y-3 rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Updates</h3>
            {updateStatus?.checkedAt && (
              <span className="font-mono text-[10px] text-zinc-500">
                Checked {new Date(updateStatus.checkedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={updateStatus?.binary?.releaseUrl ?? GAUSS_RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[10.5px] font-medium text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
            >
              Releases <ExternalLink className="h-3 w-3" />
            </a>
            <button
              type="button"
              disabled={checkingUpdate}
              onClick={() => void onCheckUpdates(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1 text-[11px] font-semibold text-zinc-200 transition hover:border-amber-400/70 hover:text-amber-200 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${checkingUpdate ? 'animate-spin' : ''}`} />
              {checkingUpdate ? 'Checking…' : 'Check for Updates'}
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {/* Web App Row (browser mode) */}
          {!isDesktop && (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                updateStatus?.web?.hasUpdate
                  ? 'border-sky-500/45 bg-sky-500/10'
                  : 'border-zinc-800 bg-zinc-950/75'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-zinc-100">Gauss Web App</span>
                  <span className="font-mono text-[10.5px] text-zinc-400">v{appVersion}</span>
                  {updateStatus?.web?.hasUpdate ? (
                    <span className="rounded-full border border-sky-400/40 bg-sky-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-200">
                      {updateStatus.web.latestVersion !== updateStatus.web.currentVersion
                        ? `v${updateStatus.web.currentVersion} → v${updateStatus.web.latestVersion}`
                        : 'New Build Ready'}
                    </span>
                  ) : updateStatus?.web ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" /> Up to date
                    </span>
                  ) : updateStatus?.webCheckFailed ? (
                    <span className="font-mono text-[10px] text-zinc-500">Check failed</span>
                  ) : null}
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-400">
                  {updateStatus?.web?.hasUpdate
                    ? 'A newer Web App update was pushed. Click Update to refresh and load it.'
                    : 'Checks the live deployed web build manifest on demand.'}
                </div>
              </div>
              {updateStatus?.web?.hasUpdate && (
                <button
                  type="button"
                  onClick={() => void refreshToUpdateWebApp()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-1.5 text-[11px] font-bold text-zinc-950 shadow shadow-sky-500/20 transition hover:bg-sky-400"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Update
                </button>
              )}
            </div>
          )}

          {/* Desktop App or Gauss Helper Row */}
          {(isDesktop || helperConnected) && (() => {
            const prog = binaryUpdateProgress;
            const isBinaryUpdating =
              prog?.phase === 'checking' ||
              prog?.phase === 'downloading' ||
              prog?.phase === 'verifying' ||
              prog?.phase === 'installing' ||
              prog?.phase === 'restarting';
            const binaryErr = prog?.phase === 'error' ? prog.error : null;
            const hasBinaryUpdate = Boolean(updateStatus?.binary?.hasUpdate);
            const targetVer = updateStatus?.binary?.latestVersion ?? prog?.latestVersion ?? '';

            return (
              <div
                className={`space-y-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  binaryErr
                    ? 'border-red-500/45 bg-red-500/10'
                    : hasBinaryUpdate || isBinaryUpdating
                      ? 'border-amber-500/45 bg-amber-500/10'
                      : 'border-zinc-800 bg-zinc-950/75'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-zinc-100">
                        {isDesktop ? 'Gauss Desktop App' : 'Gauss Helper'}
                      </span>
                      <span className="font-mono text-[10.5px] text-zinc-400">
                        v{isDesktop ? appVersion : (getHelperVersion() ?? appVersion)}
                      </span>
                      {hasBinaryUpdate ? (
                        <span className="rounded-full border border-amber-500/40 bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-200">
                          v{updateStatus!.binary!.currentVersion} → v{updateStatus!.binary!.latestVersion}
                        </span>
                      ) : updateStatus?.binary ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> Up to date
                        </span>
                      ) : updateStatus?.binaryCheckFailed ? (
                        <span
                          title={formatBinaryCheckErrorDetail(updateStatus.binaryCheckError)}
                          className="font-mono text-[10px] text-zinc-500"
                        >
                          {formatBinaryCheckErrorBadge(updateStatus.binaryCheckError)}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-400">
                      {binaryErr ? (
                        <span className="text-red-300">{binaryErr}</span>
                      ) : isBinaryUpdating ? (
                        <span className="text-amber-200">
                          {prog?.phase === 'downloading'
                            ? `Downloading ${isDesktop ? 'Gauss Desktop' : 'Gauss Helper'} v${targetVer}… ${prog.percent}%`
                            : prog?.message || `Updating to v${targetVer}…`}
                        </span>
                      ) : hasBinaryUpdate ? (
                        isDesktop ? (
                          <>
                            Downloads and replaces <span className="font-mono text-amber-200">gauss.exe</span>{' '}
                            in place, verifies integrity, and restarts automatically.
                          </>
                        ) : (
                          <>
                            Right-click the <span className="font-semibold text-amber-200">Gauss Helper</span>{' '}
                            icon in your Windows system tray and click{' '}
                            <span className="font-semibold text-amber-200">Update Available</span> to download
                            and restart automatically.
                          </>
                        )
                      ) : (
                        'Checks GitHub Releases for newer Windows builds.'
                      )}
                    </div>
                  </div>
                  {isDesktop && (hasBinaryUpdate || isBinaryUpdating || binaryErr) && (
                    <button
                      type="button"
                      disabled={isBinaryUpdating}
                      onClick={() => void onInstallDesktopUpdate()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 text-[11px] font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400 disabled:opacity-65"
                    >
                      {isBinaryUpdating ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          {prog?.phase === 'downloading'
                            ? `${prog.percent}%`
                            : prog?.phase === 'restarting'
                              ? 'Restarting…'
                              : 'Installing…'}
                        </>
                      ) : (
                        <>
                          <Download className="h-3.5 w-3.5" />
                          {binaryErr ? 'Retry Update' : 'Update Now'}
                        </>
                      )}
                    </button>
                  )}
                  {!isDesktop && (hasBinaryUpdate || isBinaryUpdating) && (
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-mono text-[10.5px] font-semibold text-amber-200">
                      {isBinaryUpdating ? (
                        <>
                          <Loader2 className="h-3 w-3 animate-spin" />
                          {prog?.phase === 'downloading'
                            ? `Updating ${prog.percent}%`
                            : prog?.phase === 'restarting'
                              ? 'Restarting…'
                              : 'Updating…'}
                        </>
                      ) : (
                        <>Update in Tray Menu</>
                      )}
                    </span>
                  )}
                </div>
                {isBinaryUpdating && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-500/20">
                    <div
                      className="h-full rounded-full bg-amber-400 transition-all duration-150"
                      style={{
                        width: `${
                          prog?.phase === 'downloading' ? Math.max(6, prog.percent) : 100
                        }%`,
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {/* Platform Notice Card (Non-Windows Web App) */}
      {!isDesktop && hostOs !== 'windows' && <PlatformNoticeCard os={hostOs} compact />}

      {/* Background Companion Service Card (Windows Web App only) */}
      {!isDesktop && hostOs === 'windows' && (
        <div className="space-y-3 rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PlugZap className={`h-4 w-4 ${helperConnected ? 'text-teal-400' : 'text-zinc-500'}`} />
              <h3 className="text-sm font-semibold text-zinc-100">
                Background Companion (Gauss Helper)
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {helperConnected ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/35 bg-teal-500/12 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-teal-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                  Connected{getHelperVersion() ? ` · v${getHelperVersion()}` : ''}
                </span>
              ) : helperTrying ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/35 bg-teal-500/10 px-2.5 py-0.5 font-mono text-[10.5px] text-teal-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {helperPhase === 'launching' ? 'Waiting…' : 'Checking…'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 font-mono text-[10.5px] text-zinc-400">
                  Not Running
                </span>
              )}
              {helperPhase === 'launching' ? (
                <button
                  type="button"
                  onClick={() => cancelLaunchHelper()}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-[10.5px] font-semibold text-zinc-300 transition hover:border-zinc-500 hover:text-white"
                >
                  Cancel
                </button>
              ) : (
                <Tooltip content="Try launching or connecting to local Gauss Helper">
                  <button
                    type="button"
                    disabled={helperChecking || helperTrying}
                    onClick={() => void handleRecheckHelper()}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[10.5px] font-semibold text-zinc-300 transition hover:border-teal-500/50 hover:text-teal-200 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${helperChecking || helperTrying ? 'animate-spin' : ''}`} />
                    {helperConnected ? 'Re-check' : 'Launch / Retry'}
                  </button>
                </Tooltip>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 text-[11px] leading-relaxed text-zinc-400">
            <div className="min-w-0 flex-1">
              {helperConnected ? (
                <>
                  Connected to <span className="font-mono text-teal-300">gauss-helper.exe</span> on{' '}
                  <span className="font-mono text-zinc-300">127.0.0.1:47629</span>. Fast batched
                  native HID{hasKnob ? ', Rotary Knob 2:1 Filter' : ''}, Analog Gamepad Mode (with Snappy Joystick,
                  global hotkey &amp; OSD), and tray profile switching are active—and keep running in
                  the background even after you close this browser tab.
                </>
              ) : helperTrying ? (
                <>
                  {helperPhase === 'launching' ? (
                    <>
                      Waiting for <span className="font-mono text-teal-300">gauss-helper.exe</span>{' '}
                      to open and connect on{' '}
                      <span className="font-mono text-zinc-300">127.0.0.1:47629</span>…
                    </>
                  ) : (
                    <>
                      Checking for <span className="font-mono text-teal-300">gauss-helper.exe</span>{' '}
                      on <span className="font-mono text-zinc-300">127.0.0.1:47629</span>…
                    </>
                  )}
                </>
              ) : (
                <>
                  Install the lightweight <span className="font-mono text-zinc-200">Gauss Helper</span>{' '}
                  tray companion (~670 KB, no WebView2) or the standalone{' '}
                  <span className="font-mono text-zinc-200">Gauss Desktop App</span> using the
                  unified Windows installer to unlock{hasKnob ? ' Rotary Knob 2:1 Filter,' : ''} Analog Gamepad Mode
                  (ViGEmBus + Snappy Joystick), global hotkeys, and 5× faster batched native HID.
                </>
              )}
            </div>
            {!helperConnected && !helperTrying && (
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <a
                  href={GAUSS_INSTALLER_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-[11px] font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400"
                >
                  <Download className="h-3.5 w-3.5" /> Download Gauss Setup
                </a>
                <a
                  href={GAUSS_RELEASES_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
                >
                  Releases <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Locked Background Feature Preview when running Web-only without Gauss Helper */}
      {!hasNative && (
        <div className="space-y-3 rounded-2xl border border-zinc-800/70 bg-[#0d1017]/60 p-5 opacity-60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Disc3 className="h-4 w-4 text-zinc-500" />
              <h3 className="text-sm font-semibold text-zinc-300">
                {hasKnob
                  ? 'Background Features (Knob 2:1 Filter · Startup · ViGEmBus)'
                  : 'Background Features (Startup · ViGEmBus)'}
              </h3>
            </div>
            <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-400">
              {hostOs === 'windows'
                ? 'Requires Helper or Desktop App'
                : 'Windows Only · Requires Helper or Desktop App'}
            </span>
          </div>
          <div className={`grid grid-cols-1 gap-2.5 ${hasKnob ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
            {[
              ...(hasKnob
                ? [
                    {
                      title: 'Rotary Knob 2:1 Filter',
                      desc: '1 volume step per tactile click via Windows hook',
                    },
                  ]
                : []),
              {
                title: 'Start with Windows',
                desc: 'Auto-launch quietly in tray & auto-connect HID',
              },
              {
                title: 'ViGEmBus Driver Manager',
                desc: '1-click install/uninstall for Analog Gamepad Mode',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3"
              >
                <div className="text-xs font-semibold text-zinc-400">{item.title}</div>
                <div className="mt-0.5 text-[10.5px] text-zinc-500">{item.desc}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Desktop / Helper Startup & Window Behavior */}
      {hasNative && (
        <div className="space-y-3 rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
          <div className="flex items-center gap-2">
            <Monitor className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-zinc-100">
              {isDesktop ? 'Windows Startup & System Tray' : 'Gauss Helper Startup & Auto-Connect'}
            </h3>
          </div>

          {autostartErr && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {autostartErr}
            </div>
          )}

          {/* Start with Windows */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5">
            <div className="flex items-start gap-2.5">
              <Rocket className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-zinc-100">Start with Windows</span>
                  {disabledByTaskManager && (
                    <span className="rounded-md border border-amber-500/40 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                      Disabled in Task Manager
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-zinc-400">
                  {isDesktop
                    ? 'Automatically launch Gauss on sign-in (synced with Windows Task Manager → Startup apps)'
                    : 'Automatically launch Gauss Helper quietly in the system tray on Windows sign-in'}
                </div>
              </div>
            </div>
            <StudioSwitch
              checked={autostartEnabled}
              disabled={autostartLoading}
              accent="amber"
              showText
              label="Start with Windows"
              onChange={() => void applyAutostart(!autostartEnabled, startMinimized)}
            />
          </div>

          {/* Start Minimized to Tray (Desktop App only) */}
          {isDesktop && (
            <div
              className={`flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 transition hover:border-zinc-700/80 ${
                autostartEnabled ? '' : 'opacity-50'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AppWindow className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Start Minimized to Tray</div>
                  <div className="text-[11px] text-zinc-400">
                    Launch quietly in the system tray on Windows boot without opening a window
                  </div>
                </div>
              </div>
              <StudioSwitch
                checked={startMinimized}
                disabled={autostartLoading || !autostartEnabled}
                accent="sky"
                showText
                label="Start Minimized to Tray"
                onChange={() => void applyAutostart(autostartEnabled, !startMinimized)}
              />
            </div>
          )}

          {/* Close Button (X) Behavior (Desktop App only) */}
          {isDesktop && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 transition-colors hover:border-zinc-700/80">
              <div>
                <div className="text-xs font-semibold text-zinc-100">Close Button (×) Action</div>
                <div className="text-[11px] text-zinc-400">
                  Choose whether clicking × hides Gauss to the system tray or exits completely
                </div>
              </div>
              <div
                ref={closeActionPill.containerRef}
                className="relative flex rounded-xl border border-zinc-800 bg-zinc-900 p-1 text-[11px]"
              >
                <SlidingPill
                  rect={closeActionPill.rect}
                  className="rounded-lg bg-amber-500 shadow"
                />
                <button
                  type="button"
                  data-sliding-active={minimizeToTray ? 'true' : undefined}
                  onClick={() => onChangeMinimizeToTray(true)}
                  className={`relative z-10 rounded-lg px-3 py-1.5 font-semibold transition-colors active:scale-95 ${
                    minimizeToTray ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Minimize to Tray
                </button>
                <button
                  type="button"
                  data-sliding-active={!minimizeToTray ? 'true' : undefined}
                  onClick={() => onChangeMinimizeToTray(false)}
                  className={`relative z-10 rounded-lg px-3 py-1.5 font-semibold transition-colors active:scale-95 ${
                    !minimizeToTray ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Quit App
                </button>
              </div>
            </div>
          )}

          {/* Tray Memory Mode (Desktop only, when Minimize to Tray is enabled) */}
          {isDesktop && minimizeToTray && (
            <div className="animate-panel-in flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 transition-colors hover:border-zinc-700/80">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-zinc-100">Tray Memory Mode</div>
                <div className="text-[11px] text-zinc-400">
                  {trayMemoryMode === 'low-memory'
                    ? 'Unloads WebView2 in tray (~5–10 MB RAM, ~400 ms reopen)'
                    : 'Suspends WebView2 in tray (~60–100 MB RAM, <50 ms reopen)'}
                </div>
              </div>
              <div
                ref={trayMemoryPill.containerRef}
                className="relative flex shrink-0 rounded-xl border border-zinc-800 bg-zinc-900 p-1 text-[11px]"
              >
                <SlidingPill
                  rect={trayMemoryPill.rect}
                  className="rounded-lg bg-amber-500 shadow"
                />
                <button
                  type="button"
                  data-sliding-active={trayMemoryMode === 'low-memory' ? 'true' : undefined}
                  onClick={() => handleChangeTrayMemoryMode('low-memory')}
                  className={`relative z-10 rounded-lg px-3 py-1.5 font-semibold transition-colors active:scale-95 ${
                    trayMemoryMode === 'low-memory'
                      ? 'text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Low Memory
                </button>
                <button
                  type="button"
                  data-sliding-active={trayMemoryMode === 'instant-reopen' ? 'true' : undefined}
                  onClick={() => handleChangeTrayMemoryMode('instant-reopen')}
                  className={`relative z-10 rounded-lg px-3 py-1.5 font-semibold transition-colors active:scale-95 ${
                    trayMemoryMode === 'instant-reopen'
                      ? 'text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Instant Reopen
                </button>
              </div>
            </div>
          )}

          {/* Auto-Connect on Launch */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 transition-colors hover:border-zinc-700/80">
            <div className="flex items-start gap-2.5">
              <PlugZap className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div>
                <div className="text-xs font-semibold text-zinc-100">Auto-Connect Keyboard on Launch</div>
                <div className="text-[11px] text-zinc-400">
                  Immediately connect to your keyboard over native HID when Gauss opens
                </div>
              </div>
            </div>
            <StudioSwitch
              checked={autoConnect}
              accent="emerald"
              showText
              label="Auto-Connect Keyboard on Launch"
              onChange={() => onChangeAutoConnect(!autoConnect)}
            />
          </div>

          {/* Quick Tray & Exit Actions (Desktop App only) */}
          {isDesktop && (
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onHideToTray}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition hover:border-amber-400/70 hover:text-amber-200 active:scale-[0.98]"
              >
                <AppWindow className="h-3.5 w-3.5" /> Hide to Tray Now
              </button>
              <button
                type="button"
                onClick={onQuitDesktop}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-xs font-medium text-zinc-400 transition hover:border-red-500/50 hover:text-red-300 active:scale-[0.98]"
              >
                <Power className="h-3.5 w-3.5" /> Quit Gauss
              </button>
            </div>
          )}
        </div>
      )}

      {/* Rotary Knob Double-Input Filter (Desktop or Gauss Helper Background Service) */}
      {hasNative && hasKnob && (
        <div className="space-y-3 rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Disc3 className="h-4 w-4 text-teal-400" />
              <h3 className="text-sm font-semibold text-zinc-100">
                Rotary Knob 2:1 Click Filter
              </h3>
            </div>
            {knobFilterEnabled && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/35 bg-teal-500/12 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-teal-300">
                <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                Active
              </span>
            )}
          </div>

          {hookError && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {hookError}
            </div>
          )}

          <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 transition-colors hover:border-zinc-700/80">
            <div>
              <div className="text-xs font-semibold text-zinc-100">
                Filter Duplicate Knob Pulses (1 Input per Detent)
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-400">
                Blocks the in-between 1st pulse directly in Windows before it registers and lets the
                detent click through cleanly. Currently watching:{' '}
                <span className="font-mono text-teal-300">{knobActionsLabel}</span>
              </div>
            </div>
            <StudioSwitch
              checked={knobFilterEnabled}
              accent="teal"
              showText
              label="Filter Duplicate Knob Pulses"
              onChange={() => onChangeKnobFilter(!knobFilterEnabled, knobFilterWindowMs)}
            />
          </div>

          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 transition ${
              knobFilterEnabled ? '' : 'opacity-50'
            }`}
          >
            <div>
              <div className="text-xs font-semibold text-zinc-100">Parity Reset Timeout</div>
              <div className="text-[11px] text-zinc-400">
                Set to <span className="font-mono text-zinc-300">0 ms</span> for strict 2:1 counting
                (recommended), or set a timeout to reset half-step parity after idling
              </div>
            </div>
            <StudioNumberInput
              compact
              disabled={!knobFilterEnabled}
              min={0}
              max={5000}
              step={50}
              suffix="ms"
              accent="teal"
              value={knobFilterWindowMs}
              onChange={(ms) => onChangeKnobFilter(knobFilterEnabled, ms)}
              ariaLabel="Knob parity reset timeout in milliseconds"
              className="w-[96px]"
            />
          </div>

          {/* Optional Developer Debug Counter Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/55 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Bug className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              <span className="text-[11px] font-medium text-zinc-400">Debug Pulse Counter</span>
              {showDebugCounter && (
                <span className="animate-badge-in inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2 py-0.5 font-mono text-[10.5px] text-teal-300">
                  {passedCount} passed · {filteredCount} blocked
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {showDebugCounter && (
                <Tooltip content="Reset pulse counter">
                  <button
                    type="button"
                    onClick={() => void handleResetCounter()}
                    className="animate-badge-in inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[10px] font-medium text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200 active:scale-95"
                  >
                    <RotateCcw className="h-3 w-3" /> Reset
                  </button>
                </Tooltip>
              )}
              <StudioSwitch
                checked={showDebugCounter}
                size="sm"
                accent="teal"
                label="Debug Pulse Counter"
                onChange={handleToggleDebugCounter}
              />
            </div>
          </div>
        </div>
      )}

      {/* Optional Virtual Gamepad Driver (ViGEmBus) Management */}
      {hasNative && (
        <div className="space-y-3 rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gamepad2 className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-zinc-100">
                Virtual Gamepad Driver (ViGEmBus)
              </h3>
            </div>
            {vigemChecking ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-0.5 font-mono text-[10.5px] text-zinc-400">
                <Loader2 className="h-3 w-3 animate-spin" /> Checking…
              </span>
            ) : vigemInstalled ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3 w-3" /> Installed
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 font-mono text-[10.5px] text-zinc-400">
                Not Installed
              </span>
            )}
          </div>

          {vigemErr && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {vigemErr}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-zinc-100">
                Nefarius ViGEmBus v1.22.0 (Microsoft WHQL-Signed)
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-400">
                Optional Windows virtual Xbox 360 driver used by Analog Gamepad Mode. Downloaded
                directly from GitHub with SHA-256 verification — install or remove anytime.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {vigemInstalled ? (
                <button
                  type="button"
                  disabled={vigemBusy !== null}
                  onClick={() => void handleUninstallVigem()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/12 px-3.5 py-1.5 text-[11px] font-bold text-red-200 transition hover:bg-red-500/20 disabled:cursor-wait disabled:opacity-50"
                >
                  {vigemBusy === 'uninstall' ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Uninstalling…
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-3.5 w-3.5" /> Uninstall ViGEmBus
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={vigemBusy !== null}
                  onClick={() => void handleInstallVigem()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 text-[11px] font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400 disabled:cursor-wait disabled:opacity-50"
                >
                  {vigemBusy === 'install' ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Installing…
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" /> Install ViGEmBus
                    </>
                  )}
                </button>
              )}
              <a
                href="https://github.com/nefarius/ViGEmBus/releases/tag/v1.22.0"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
              >
                Release <ExternalLink className="h-3 w-3" />
              </a>
              <Tooltip content="Re-check ViGEmBus driver status">
                <button
                  type="button"
                  disabled={vigemBusy !== null || vigemChecking}
                  onClick={() => void refreshVigem()}
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${vigemChecking ? 'animate-spin' : ''}`} />
                </button>
              </Tooltip>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-200/90">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <div>
              <strong className="text-amber-200">Anti-Cheat Warning:</strong> Do not use ViGEmBus
              or Analog Gamepad Mode in games with anti-cheat (e.g., Vanguard, EAC, BattlEye,
              FACEIT, Ricochet). Virtual controller drivers and keyboard-to-gamepad input may be
              flagged, restricted, or result in a ban.
            </div>
          </div>
        </div>
      )}

      {/* Interface & Display Preferences (Desktop + Web) */}
      <div className="space-y-3 rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Display &amp; Interface</h3>
        </div>

        {/* Keycap Legend Language (Physical layout is fixed to the connected keyboard hardware) */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
              <Globe className="h-3.5 w-3.5 text-sky-400" /> Keycap Legend Language
            </span>
            <div className="flex items-center gap-1.5">
              <span className="rounded border border-zinc-700/80 bg-zinc-900 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase text-zinc-300">
                Physical: {boardPhysicalLayout}
              </span>
              <span className="font-mono text-[10px] text-sky-300">{osLayoutLabel}</span>
            </div>
          </div>
          <StudioSelect<LayoutOverride>
            ariaLabel="Keycap Legend Language"
            value={boardPhysicalLayout === 'iso' && osLayoutOverride === 'us' ? 'auto' : osLayoutOverride}
            options={
              boardPhysicalLayout === 'iso'
                ? [
                    { value: 'auto', label: 'Auto — Follow Active OS Layout', hint: 'OS' },
                    { value: 'uk', label: 'UK (QWERTY)', hint: 'UK' },
                    { value: 'de', label: 'German (QWERTZ)', hint: 'DE' },
                    { value: 'fr', label: 'French (AZERTY)', hint: 'FR' },
                    { value: 'nordic', label: 'Nordic', hint: 'SE/NO/DK' },
                    { value: 'jp', label: 'Japanese (JIS)', hint: 'JP' },
                  ]
                : boardPhysicalLayout === 'jis'
                  ? [
                      { value: 'auto', label: 'Auto — Follow Active OS Layout', hint: 'OS' },
                      { value: 'jp', label: 'Japanese (JIS)', hint: 'JP' },
                      { value: 'us', label: 'US (QWERTY)', hint: 'US' },
                      { value: 'uk', label: 'UK (QWERTY)', hint: 'UK' },
                      { value: 'de', label: 'German (QWERTZ)', hint: 'DE' },
                      { value: 'fr', label: 'French (AZERTY)', hint: 'FR' },
                      { value: 'nordic', label: 'Nordic', hint: 'SE/NO/DK' },
                    ]
                  : [
                      { value: 'auto', label: 'Auto — Follow Active OS Layout', hint: 'OS' },
                      { value: 'us', label: 'US (QWERTY)', hint: 'US' },
                      { value: 'uk', label: 'UK (QWERTY)', hint: 'UK' },
                      { value: 'de', label: 'German (QWERTZ)', hint: 'DE' },
                      { value: 'fr', label: 'French (AZERTY)', hint: 'FR' },
                      { value: 'nordic', label: 'Nordic', hint: 'SE/NO/DK' },
                      { value: 'jp', label: 'Japanese (JIS)', hint: 'JP' },
                    ]
            }
            onChange={(val) => onSetOsLayoutOverride(val)}
          />
        </div>

        {/* App Key Guard */}
        <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 transition-colors hover:border-zinc-700/80">
          <div>
            <div className="text-xs font-semibold text-zinc-100">App Key Guard (Tab &amp; Space)</div>
            <div className="text-[11px] text-zinc-400">
              Prevent Tab focus navigation and Spacebar button activation or scrolling while testing keys in Gauss
            </div>
          </div>
          <StudioSwitch
            checked={appKeyGuard}
            accent="emerald"
            showText
            label="App Key Guard"
            onChange={() => onChangeAppKeyGuard(!appKeyGuard)}
          />
        </div>

        {/* Experimental Akko / MonsGeek Rongyuan HE Boards */}
        <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 transition-colors hover:border-amber-500/40">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
              <span>Experimental HE Boards (Akko / MonsGeek)</span>
              <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-300">
                +{getExperimentalBoardCount()} Models
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-400">
              Unlock additional Akko &amp; MonsGeek <span className="font-mono text-zinc-300">ry5088</span> &amp; <span className="font-mono text-zinc-300">yc3121</span> Hall-Effect boards (wired &amp; wireless) beyond MOD007S V3 HE and 5087V5 HE. Strictly matched by firmware <span className="font-mono text-zinc-300">dev_id</span>, config-only (no flashing). Also available on the Connect screen.
            </div>
          </div>
          <StudioSwitch
            checked={experimentalBoards}
            accent="amber"
            showText
            label="Experimental HE Boards"
            onChange={handleToggleExperimentalBoards}
          />
        </div>

        {/* Reduce Animations */}
        <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 transition-colors hover:border-zinc-700/80">
          <div>
            <div className="text-xs font-semibold text-zinc-100">Reduce Motion &amp; Animations</div>
            <div className="text-[11px] text-zinc-400">
              Disable panel transitions, glow pulses, and animated micro-interactions
            </div>
          </div>
          <StudioSwitch
            checked={reduceMotion}
            accent="amber"
            showText
            label="Reduce Motion & Animations"
            onChange={() => onChangeReduceMotion(!reduceMotion)}
          />
        </div>
      </div>
    </div>
  );
};
