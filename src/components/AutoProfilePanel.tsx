import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AppWindow,
  FolderOpen,
  Gamepad2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  browseExecutableDialog,
  browseFolderDialog,
  getAutoProfileStatus,
  listRunningApps,
  scanInstalledGames,
  type AutoProfileConfig,
  type AutoProfileFallback,
  type AutoProfileMatchType,
  type AutoProfileRule,
  type AutoProfileStatus,
  type InstalledGameInfo,
  type RunningAppInfo,
} from '../protocol/desktopHid';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';
import { SlidingPill } from './SlidingPill';
import { StudioSwitch } from './StudioSwitch';
import { Tooltip } from './Tooltip';
import { HelperRequiredNotice } from './HelperRequiredNotice';

interface PendingRuleDraft {
  name: string;
  matchType: AutoProfileMatchType;
  pattern: string;
  clearManualOnConfirm?: boolean;
}

interface AutoProfilePanelProps {
  config: AutoProfileConfig;
  hasNative: boolean;
  isDesktop: boolean;
  isSimulator?: boolean;
  maxProfiles?: number;
  onChangeConfig: (next: AutoProfileConfig) => void;
  onNotify: (msg: string) => void;
}

type AddMode = 'installed' | 'running' | 'manual';

function formatProfileLabel(idx: number, names: [string, string, string, string]): string {
  const custom = names[idx]?.trim();
  return custom ? `P${idx + 1} · ${custom}` : `P${idx + 1}`;
}

function makeRuleId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const LAUNCHER_COLORS: Record<string, string> = {
  Steam: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  Epic: 'border-zinc-500/40 bg-zinc-500/15 text-zinc-200',
  Riot: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  GOG: 'border-purple-500/40 bg-purple-500/15 text-purple-300',
  Ubisoft: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
  Xbox: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
};

export const AutoProfilePanel: React.FC<AutoProfilePanelProps> = ({
  config,
  hasNative,
  isDesktop,
  isSimulator = false,
  maxProfiles = 4,
  onChangeConfig,
  onNotify,
}) => {
  const profileCount = Math.max(1, Math.min(4, maxProfiles));
  const profileIndices = useMemo(
    () => [0, 1, 2, 3].slice(0, profileCount),
    [profileCount]
  );
  const profileRangeLabel = profileCount === 1 ? 'P1' : `P1–P${profileCount}`;

  const [status, setStatus] = useState<AutoProfileStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<AddMode>('installed');
  const [pendingRule, setPendingRule] = useState<PendingRuleDraft | null>(null);
  const [displayedPendingRule, setDisplayedPendingRule] = useState<PendingRuleDraft | null>(null);
  const backdropPointerDownRef = useRef(false);

  useEffect(() => {
    if (pendingRule) setDisplayedPendingRule(pendingRule);
  }, [pendingRule]);

  useEffect(() => {
    if (!pendingRule) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingRule(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingRule]);

  const profilePickPresence = useAnimatedPresence(pendingRule !== null, 150);

  // Installed games scanner state
  const [installedGames, setInstalledGames] = useState<InstalledGameInfo[] | null>(null);
  const [scanningGames, setScanningGames] = useState(false);
  const [gameSearch, setGameSearch] = useState('');

  // Running apps state
  const [runningApps, setRunningApps] = useState<RunningAppInfo[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);

  // Manual / Browse state
  const [manualName, setManualName] = useState('');
  const [manualPattern, setManualPattern] = useState('');
  const [manualMatchType, setManualMatchType] = useState<AutoProfileMatchType>('exeName');
  const [browsingExe, setBrowsingExe] = useState(false);
  const [browsingFolder, setBrowsingFolder] = useState(false);
  const [lastPickedExe, setLastPickedExe] = useState<RunningAppInfo | null>(null);

  // Sliding pill indicators for segmented switchers
  const fallbackPill = useSlidingIndicator(config.fallback.mode);
  const fixedProfilePill = useSlidingIndicator(
    config.fallback.mode === 'fixed' ? config.fallback.profile : null
  );
  const debouncePill = useSlidingIndicator(config.debounceMs);
  const addModePill = useSlidingIndicator(addOpen ? addMode : null);
  const manualMatchPill = useSlidingIndicator(
    addOpen && addMode === 'manual' ? manualMatchType : null
  );

  const refreshStatus = async () => {
    if (isSimulator) {
      setStatus({
        enabled: config.enabled,
        hookInstalled: true,
        lastExe: 'demo-sandbox.exe',
        lastFullPath: 'C:\\Demo\\demo-sandbox.exe',
        lastTitle: 'Gauss Demo Sandbox',
        matchedRuleId: null,
        matchedRuleName: null,
        activeProfile: 0,
        savedPreviousProfile: null,
      });
      return;
    }
    if (!hasNative) return;
    setStatusLoading(true);
    try {
      const st = await getAutoProfileStatus();
      if (st) setStatus(st);
    } finally {
      setStatusLoading(false);
    }
  };

  useEffect(() => {
    if (!hasNative && !isSimulator) return;
    void refreshStatus();
  }, [hasNative, isSimulator, config.enabled, config.rules.length]);

  useEffect(() => {
    if (isSimulator || !hasNative || !config.enabled) return;
    const onFocus = () => {
      void refreshStatus();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
    };
  }, [isSimulator, hasNative, config.enabled]);

  const handleScanGames = async () => {
    if (isSimulator) {
      setInstalledGames([
        {
          name: 'Apex Legends',
          launcher: 'Steam',
          installDir: 'C:\\Demo\\Steam\\Apex Legends',
          primaryExe: 'r5apex.exe',
        },
        {
          name: 'Rocket League',
          launcher: 'Epic',
          installDir: 'C:\\Demo\\Epic\\RocketLeague',
          primaryExe: 'RocketLeague.exe',
        },
        {
          name: 'Cyberpunk 2077',
          launcher: 'GOG',
          installDir: 'C:\\Demo\\GOG\\Cyberpunk 2077',
          primaryExe: 'Cyberpunk2077.exe',
        },
      ]);
      return;
    }
    if (!hasNative || scanningGames) return;
    setScanningGames(true);
    try {
      const games = await scanInstalledGames();
      setInstalledGames(games);
    } finally {
      setScanningGames(false);
    }
  };

  const handleLoadRunningApps = async () => {
    if (isSimulator) {
      setRunningApps([
        {
          exeName: 'cs2.exe',
          fullPath: 'C:\\Demo\\Steam\\Counter-Strike 2\\cs2.exe',
          windowTitle: 'Counter-Strike 2 (Demo)',
        },
        {
          exeName: 'VALORANT-Win64-Shipping.exe',
          fullPath: 'C:\\Demo\\Riot\\VALORANT\\VALORANT-Win64-Shipping.exe',
          windowTitle: 'VALORANT (Demo)',
        },
      ]);
      return;
    }
    if (!hasNative || loadingApps) return;
    setLoadingApps(true);
    try {
      const apps = await listRunningApps();
      setRunningApps(apps);
    } finally {
      setLoadingApps(false);
    }
  };

  useEffect(() => {
    if (!addOpen || (!hasNative && !isSimulator)) return;
    if (addMode === 'installed' && installedGames === null) {
      void handleScanGames();
    } else if (addMode === 'running') {
      void handleLoadRunningApps();
    }
  }, [addOpen, addMode, hasNative, isSimulator]);

  const filteredGames = useMemo(() => {
    if (!installedGames) return [];
    const q = gameSearch.trim().toLowerCase();
    if (!q) return installedGames;
    return installedGames.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.launcher.toLowerCase().includes(q) ||
        g.installDir.toLowerCase().includes(q)
    );
  }, [installedGames, gameSearch]);

  const addRule = (
    name: string,
    matchType: AutoProfileMatchType,
    pattern: string,
    profile: number
  ) => {
    const cleanPattern = pattern.trim();
    if (!cleanPattern) return;
    const cleanName = name.trim() || cleanPattern;
    const norm = cleanPattern.toLowerCase();
    if (
      config.rules.some(
        (r) => r.matchType === matchType && r.pattern.trim().toLowerCase() === norm
      )
    ) {
      onNotify(`${cleanName} is already in your auto-switch rules`);
      return;
    }
    const nextRule: AutoProfileRule = {
      id: makeRuleId(),
      name: cleanName,
      matchType,
      pattern: cleanPattern,
      profile: profile & 3,
      enabled: true,
    };
    onChangeConfig({
      ...config,
      rules: [...config.rules, nextRule],
    });
    onNotify(`Added rule: ${cleanName} → ${formatProfileLabel(profile & 3, config.profileNames)}`);
  };

  const getParentDir = (fullPath: string): string => {
    const trimmed = fullPath.replace(/[\\/]+$/, '');
    const sep = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'));
    return sep > 0 ? trimmed.slice(0, sep) : trimmed;
  };

  const getPatternForMatchType = (
    picked: RunningAppInfo,
    matchType: AutoProfileMatchType
  ): string => {
    if (matchType === 'fullPath') return picked.fullPath;
    if (matchType === 'folder') return getParentDir(picked.fullPath);
    return picked.exeName;
  };

  const handleBrowseExe = async () => {
    if (!hasNative || browsingExe) return;
    setBrowsingExe(true);
    try {
      const picked = await browseExecutableDialog();
      if (picked) {
        setLastPickedExe(picked);
        setManualName(picked.windowTitle || picked.exeName.replace(/\.exe$/i, ''));
        setManualPattern(getPatternForMatchType(picked, manualMatchType));
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setBrowsingExe(false);
    }
  };

  const handleBrowseFolder = async () => {
    if (!hasNative || browsingFolder) return;
    setBrowsingFolder(true);
    try {
      const picked = await browseFolderDialog();
      if (picked) {
        setLastPickedExe(null);
        setManualName(picked.name);
        setManualPattern(picked.folderPath);
        setManualMatchType('folder');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setBrowsingFolder(false);
    }
  };

  const handleSelectManualMatchType = (nextType: AutoProfileMatchType) => {
    setManualMatchType(nextType);
    if (lastPickedExe) {
      const normCurrent = manualPattern.trim().toLowerCase();
      const knownPatterns = [
        lastPickedExe.exeName.toLowerCase(),
        lastPickedExe.fullPath.toLowerCase(),
        getParentDir(lastPickedExe.fullPath).toLowerCase(),
      ];
      if (!normCurrent || knownPatterns.includes(normCurrent)) {
        setManualPattern(getPatternForMatchType(lastPickedExe, nextType));
      }
    }
  };

  const openProfilePicker = (draft: PendingRuleDraft) => {
    const cleanPattern = draft.pattern.trim();
    if (!cleanPattern) return;
    const cleanName = draft.name.trim() || cleanPattern;
    const norm = cleanPattern.toLowerCase();
    if (
      config.rules.some(
        (r) => r.matchType === draft.matchType && r.pattern.trim().toLowerCase() === norm
      )
    ) {
      onNotify(`${cleanName} is already in your auto-switch rules`);
      return;
    }
    if (profileCount === 1) {
      addRule(cleanName, draft.matchType, cleanPattern, 0);
      if (draft.clearManualOnConfirm) {
        setManualName('');
        setManualPattern('');
        setLastPickedExe(null);
      }
      return;
    }
    setPendingRule({
      ...draft,
      name: cleanName,
      pattern: cleanPattern,
    });
  };

  const confirmPendingRule = (profile: number) => {
    if (!pendingRule) return;
    addRule(pendingRule.name, pendingRule.matchType, pendingRule.pattern, profile);
    if (pendingRule.clearManualOnConfirm) {
      setManualName('');
      setManualPattern('');
      setLastPickedExe(null);
    }
    setPendingRule(null);
  };

  const handleManualAdd = () => {
    const pat = manualPattern.trim();
    if (!pat) return;
    const fallbackName = pat
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.exe$/i, '') || pat;
    openProfilePicker({
      name: manualName.trim() || fallbackName,
      matchType: manualMatchType,
      pattern: pat,
      clearManualOnConfirm: true,
    });
  };

  const handleUpdateRule = (id: string, patch: Partial<AutoProfileRule>) => {
    onChangeConfig({
      ...config,
      rules: config.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });
  };

  const handleDeleteRule = (id: string) => {
    onChangeConfig({
      ...config,
      rules: config.rules.filter((r) => r.id !== id),
    });
  };

  const handleProfileNameChange = (idx: number, val: string) => {
    const nextNames = [...config.profileNames] as [string, string, string, string];
    nextNames[idx] = val.slice(0, 20);
    onChangeConfig({ ...config, profileNames: nextNames });
  };

  const setFallbackMode = (mode: AutoProfileFallback['mode']) => {
    if (mode === 'previous') {
      onChangeConfig({ ...config, fallback: { mode: 'previous' } });
    } else if (mode === 'stay') {
      onChangeConfig({ ...config, fallback: { mode: 'stay' } });
    } else {
      const currentFixed = config.fallback.mode === 'fixed' ? config.fallback.profile : 0;
      onChangeConfig({ ...config, fallback: { mode: 'fixed', profile: currentFixed } });
    }
  };

  return (
    <div
      id="auto-profile-section"
      className="space-y-4 rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-zinc-100">
            Automatic Profile Switching per Game
          </h3>
          {!hasNative ? (
            <span className="animate-badge-in rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-zinc-400">
              Helper
            </span>
          ) : config.enabled ? (
            <span className="animate-badge-in rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-300">
              Active
            </span>
          ) : null}
        </div>
        {hasNative && (
          <StudioSwitch
            checked={config.enabled}
            accent="emerald"
            showText
            label="Automatic Profile Switching"
            onChange={() => onChangeConfig({ ...config, enabled: !config.enabled })}
          />
        )}
      </div>

      <p className="text-xs text-zinc-400">
        Automatically switches your keyboard&apos;s onboard profile (
        <span className="font-mono text-zinc-300">{profileRangeLabel}</span>) and per-profile Analog Gamepad
        Mode when a configured game gains focus. Uses an event-driven Windows foreground hook
        (0% idle CPU) and never alters your onboard keymaps.
      </p>

      {/* Profile Nicknames (works in all modes, host-side only) */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-zinc-200">Profile Nicknames (Optional)</span>
          <span className="font-mono text-[10px] text-zinc-500">Host-side labels only</span>
        </div>
        <div
          className={`grid gap-2 ${
            profileCount === 1
              ? 'grid-cols-1 max-w-xs'
              : profileCount === 2
                ? 'grid-cols-2'
                : profileCount === 3
                  ? 'grid-cols-3'
                  : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          {profileIndices.map((p) => (
            <div
              key={p}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#0b0e14] px-2 py-1.5 focus-within:border-amber-500/60"
            >
              <span className="shrink-0 font-mono text-[10.5px] font-bold text-amber-400">
                P{p + 1}
              </span>
              <input
                type="text"
                value={config.profileNames[p] ?? ''}
                onChange={(e) => handleProfileNameChange(p, e.target.value)}
                placeholder={['Desktop', 'FPS', 'Racing', 'Work'][p]}
                maxLength={20}
                className="w-full min-w-0 bg-transparent text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none"
              />
            </div>
          ))}
        </div>
      </div>

      {!hasNative ? (
        <HelperRequiredNotice
          onNotify={onNotify}
          description={
            <>
              Automatic game detection requires{' '}
              <strong className="text-zinc-200">Gauss Helper</strong> or{' '}
              <strong className="text-zinc-200">Gauss Desktop</strong> because browsers cannot read
              active Windows applications. Launch or install Gauss Helper to enable per-game profile
              switching — it even keeps switching automatically when this browser tab is closed.
            </>
          }
          nonWindowsDescription={
            <>
              Automatic game detection requires{' '}
              <strong className="text-zinc-200">Gauss Helper</strong> or{' '}
              <strong className="text-zinc-200">Gauss Desktop</strong> (Windows-only) because
              browsers cannot read active Windows applications.
            </>
          }
        />
      ) : (
        <>
          {/* Fallback & Timing Controls */}
          <div className="grid gap-3 sm:grid-cols-2">
            {/* Fallback Mode */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 transition-colors hover:border-zinc-700/80">
              <div className="mb-2 text-xs font-semibold text-zinc-200">
                When Leaving a Matched Game
              </div>
              <div ref={fallbackPill.containerRef} className="relative grid grid-cols-3 gap-1">
                <SlidingPill
                  above
                  rect={fallbackPill.rect}
                  className="rounded-lg border border-amber-500/60 bg-amber-500/15"
                />
                {(
                  [
                    { id: 'previous', label: 'Previous' },
                    { id: 'fixed', label: 'Fixed' },
                    { id: 'stay', label: 'Stay' },
                  ] as const
                ).map((opt) => {
                  const active = config.fallback.mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-sliding-active={active ? 'true' : undefined}
                      onClick={() => setFallbackMode(opt.id)}
                      className={`relative z-10 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition active:scale-95 ${
                        active
                          ? 'border-transparent text-amber-200'
                          : 'border-zinc-800 bg-[#0b0e14] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 text-[11px] text-zinc-400">
                {config.fallback.mode === 'previous' &&
                  'Restores whichever profile was active before the game launched.'}
                {config.fallback.mode === 'stay' &&
                  'Stays on the matched profile until another rule matches or you switch manually.'}
                {config.fallback.mode === 'fixed' && (
                  <div className="animate-panel-in mt-1 flex items-center justify-between gap-2">
                    <span>Always revert to:</span>
                    <div ref={fixedProfilePill.containerRef} className="relative flex gap-1">
                      <SlidingPill
                        above
                        rect={fixedProfilePill.rect}
                        className="rounded-md border border-amber-400 bg-amber-500/20"
                      />
                      {profileIndices.map((p) => {
                        const active =
                          config.fallback.mode === 'fixed' && config.fallback.profile === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            data-sliding-active={active ? 'true' : undefined}
                            onClick={() =>
                              onChangeConfig({
                                ...config,
                                fallback: { mode: 'fixed', profile: p },
                              })
                            }
                            className={`relative z-10 rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-bold transition active:scale-95 ${
                              active
                                ? 'border-transparent text-amber-200'
                                : 'border-zinc-800 bg-[#0b0e14] text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            P{p + 1}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Debounce & OSD */}
            <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 transition-colors hover:border-zinc-700/80">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-200">Alt-Tab Debounce</span>
                  <span className="font-mono text-[10px] text-zinc-500">Protects MCU flash</span>
                </div>
                <div ref={debouncePill.containerRef} className="relative grid grid-cols-3 gap-1">
                  <SlidingPill
                    above
                    rect={debouncePill.rect}
                    className="rounded-lg border border-sky-500/60 bg-sky-500/15"
                  />
                  {[200, 350, 600].map((ms) => {
                    const active = config.debounceMs === ms;
                    return (
                      <button
                        key={ms}
                        type="button"
                        data-sliding-active={active ? 'true' : undefined}
                        onClick={() => onChangeConfig({ ...config, debounceMs: ms })}
                        className={`relative z-10 rounded-lg border px-2 py-1 font-mono text-[11px] font-semibold transition active:scale-95 ${
                          active
                            ? 'border-transparent text-sky-200'
                            : 'border-zinc-800 bg-[#0b0e14] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                        }`}
                      >
                        {ms} ms
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-zinc-800/80 pt-2">
                <span className="text-[11px] text-zinc-300">Show OSD toast on auto-switch</span>
                <StudioSwitch
                  checked={config.osdEnabled}
                  accent="sky"
                  label="Show OSD toast on auto-switch"
                  onChange={() => onChangeConfig({ ...config, osdEnabled: !config.osdEnabled })}
                />
              </div>
            </div>
          </div>

          {/* Live Detection Status Strip */}
          {config.enabled && (
            <div className="animate-panel-in flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/90 bg-zinc-950/80 px-3.5 py-2 text-[11px]">
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-zinc-400">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    status?.hookInstalled ? 'bg-emerald-400' : 'bg-zinc-600'
                  }`}
                />
                <span>
                  Last foreground:{' '}
                  {status?.lastFullPath ? (
                    <Tooltip content={status.lastFullPath}>
                      <span className="cursor-help font-mono text-zinc-200 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                        {status.lastExe ?? 'Waiting for window change…'}
                      </span>
                    </Tooltip>
                  ) : (
                    <span className="font-mono text-zinc-200">
                      {status?.lastExe ?? 'Waiting for window change…'}
                    </span>
                  )}
                </span>
                {status?.matchedRuleName && (
                  <span className="animate-badge-in rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                    Matched: {status.matchedRuleName} →{' '}
                    {formatProfileLabel(status.activeProfile, config.profileNames)}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={statusLoading}
                onClick={() => void refreshStatus()}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10.5px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100 active:scale-95 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${statusLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          )}

          {/* Game Rules List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-zinc-200">
                Game &amp; App Rules ({config.rules.length})
              </div>
              <button
                type="button"
                onClick={() => setAddOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-200 transition hover:border-amber-400 hover:bg-amber-500/25 active:scale-95"
              >
                <Plus className="h-3.5 w-3.5" />
                {addOpen ? 'Close Picker' : 'Add Game / App'}
              </button>
            </div>

            {/* Add Game / App Picker Drawer */}
            {addOpen && (
              <div className="animate-panel-in space-y-3 rounded-xl border border-amber-500/30 bg-[#0b0e14] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div ref={addModePill.containerRef} className="relative flex flex-wrap gap-1">
                    <SlidingPill
                      above
                      rect={addModePill.rect}
                      className="rounded-lg border border-amber-500/60 bg-amber-500/15"
                    />
                    {(
                      [
                        { id: 'installed', label: 'Installed Games', icon: Gamepad2 },
                        { id: 'running', label: 'Running Apps', icon: AppWindow },
                        { id: 'manual', label: 'Browse / Manual', icon: FolderOpen },
                      ] as const
                    ).map((tab) => {
                      const Icon = tab.icon;
                      const active = addMode === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          data-sliding-active={active ? 'true' : undefined}
                          onClick={() => setAddMode(tab.id)}
                          className={`relative z-10 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 ${
                            active
                              ? 'border-transparent text-amber-200'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Tab 1: Installed Games Scanner */}
                {addMode === 'installed' && (
                  <div key="installed" className="animate-panel-in space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                        <input
                          type="text"
                          value={gameSearch}
                          onChange={(e) => setGameSearch(e.target.value)}
                          placeholder="Filter scanned games (Steam, Epic, Riot, GOG, Ubisoft, Xbox)…"
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500/60 focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={scanningGames}
                        onClick={() => void handleScanGames()}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-200 transition hover:border-zinc-700 disabled:opacity-50"
                      >
                        {scanningGames ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        Rescan
                      </button>
                    </div>

                    {scanningGames ? (
                      <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-400">
                        <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                        Scanning installed game libraries…
                      </div>
                    ) : filteredGames.length === 0 ? (
                      <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 py-5 text-center text-xs text-zinc-500">
                        {installedGames && installedGames.length > 0
                          ? 'No games match your filter.'
                          : 'No installed launcher games found. Try Running Apps or Browse .exe.'}
                      </div>
                    ) : (
                      <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                        {filteredGames.map((game) => {
                          const existingRule = config.rules.find(
                            (r) =>
                              r.matchType === 'folder' &&
                              r.pattern.toLowerCase() === game.installDir.toLowerCase()
                          );
                          return (
                            <div
                              key={`${game.launcher}:${game.installDir}`}
                              className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/80 px-3 py-2 text-xs hover:border-zinc-700"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="truncate font-semibold text-zinc-100">
                                    {game.name}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                                      LAUNCHER_COLORS[game.launcher] ??
                                      'border-zinc-700 bg-zinc-900 text-zinc-300'
                                    }`}
                                  >
                                    {game.launcher}
                                  </span>
                                </div>
                                <div className="truncate font-mono text-[10px] text-zinc-500">
                                  {game.installDir}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={Boolean(existingRule)}
                                onClick={() =>
                                  openProfilePicker({
                                    name: game.name,
                                    matchType: 'folder',
                                    pattern: game.installDir,
                                  })
                                }
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition hover:border-amber-400 hover:bg-amber-500/20 active:scale-95 disabled:border-zinc-800 disabled:bg-zinc-900 disabled:text-zinc-500 disabled:active:scale-100"
                              >
                                {!existingRule && <Plus className="h-3 w-3" />}
                                {existingRule ? `Added · P${existingRule.profile + 1}` : 'Add'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="text-[10.5px] text-zinc-500">
                      <Sparkles className="mr-1 inline h-3 w-3 text-amber-400" />
                      Scanned games use <strong className="text-zinc-300">Folder matching</strong> so
                      multi-executable titles (Unreal Shipping, DX11/DX12/Vulkan) match reliably.
                    </div>
                  </div>
                )}

                {/* Tab 2: Running Apps */}
                {addMode === 'running' && (
                  <div key="running" className="animate-panel-in space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Open a game or app and click to add its executable:</span>
                      <button
                        type="button"
                        disabled={loadingApps}
                        onClick={() => void handleLoadRunningApps()}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:border-zinc-700"
                      >
                        <RefreshCw className={`h-3 w-3 ${loadingApps ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>
                    </div>
                    {loadingApps ? (
                      <div className="flex items-center justify-center gap-2 py-5 text-xs text-zinc-400">
                        <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                        Reading open windows…
                      </div>
                    ) : runningApps.length === 0 ? (
                      <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 py-5 text-center text-xs text-zinc-500">
                        No open application windows detected.
                      </div>
                    ) : (
                      <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
                        {runningApps.map((app) => {
                          const existingRule = config.rules.find(
                            (r) =>
                              r.matchType === 'exeName' &&
                              r.pattern.toLowerCase() === app.exeName.toLowerCase()
                          );
                          return (
                            <div
                              key={app.exeName}
                              className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/80 px-3 py-2 text-xs hover:border-zinc-700"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-semibold text-zinc-100">
                                  {app.windowTitle}
                                </div>
                                <div className="truncate font-mono text-[10px] text-zinc-500">
                                  {app.exeName}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={Boolean(existingRule)}
                                onClick={() =>
                                  openProfilePicker({
                                    name: app.windowTitle,
                                    matchType: 'exeName',
                                    pattern: app.exeName,
                                  })
                                }
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition hover:border-amber-400 hover:bg-amber-500/20 active:scale-95 disabled:border-zinc-800 disabled:bg-zinc-900 disabled:text-zinc-500 disabled:active:scale-100"
                              >
                                {!existingRule && <Plus className="h-3 w-3" />}
                                {existingRule ? `Added · P${existingRule.profile + 1}` : 'Add'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 3: Browse / Manual */}
                {addMode === 'manual' && (
                  <div key="manual" className="animate-panel-in space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {manualMatchType === 'folder' ? (
                        <button
                          type="button"
                          disabled={browsingFolder}
                          onClick={() => void handleBrowseFolder()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-amber-400/70 hover:text-amber-200 active:scale-95 disabled:opacity-50"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          {browsingFolder ? 'Waiting for dialog…' : 'Browse Folder…'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={browsingExe}
                          onClick={() => void handleBrowseExe()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-amber-400/70 hover:text-amber-200 active:scale-95 disabled:opacity-50"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          {browsingExe ? 'Waiting for dialog…' : 'Browse .exe…'}
                        </button>
                      )}
                      <div className="flex items-center gap-1 text-[11px] text-zinc-400">
                        <span>Match by:</span>
                        <div ref={manualMatchPill.containerRef} className="relative flex gap-1">
                          <SlidingPill
                            above
                            rect={manualMatchPill.rect}
                            className="rounded-md border border-sky-500/60 bg-sky-500/15"
                          />
                          {(
                            [
                              { id: 'exeName', label: 'EXE Name' },
                              { id: 'folder', label: 'Folder' },
                              { id: 'fullPath', label: 'Full Path' },
                            ] as const
                          ).map((m) => {
                            const active = manualMatchType === m.id;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                data-sliding-active={active ? 'true' : undefined}
                                onClick={() => handleSelectManualMatchType(m.id)}
                                className={`relative z-10 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition active:scale-95 ${
                                  active
                                    ? 'border-transparent text-sky-200'
                                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={manualName}
                        onChange={(e) => setManualName(e.target.value)}
                        placeholder="Display Name (e.g. Valorant)"
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500/60 focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={manualPattern}
                          onChange={(e) => setManualPattern(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleManualAdd();
                          }}
                          placeholder={
                            manualMatchType === 'folder'
                              ? 'D:\\Games\\Valorant'
                              : manualMatchType === 'fullPath'
                                ? 'C:\\Games\\cs2.exe'
                                : 'cs2.exe'
                          }
                          className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 font-mono text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500/60 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={!manualPattern.trim()}
                          onClick={handleManualAdd}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/30 active:scale-95 disabled:opacity-40 disabled:active:scale-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Existing Rules */}
            {config.rules.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 px-4 py-5 text-center text-xs text-zinc-500">
                No game rules yet. Click <strong className="text-zinc-300">Add Game / App</strong> to
                scan your installed Steam, Epic, Riot, GOG, Ubisoft, or Xbox games — or pick any
                running app.
              </div>
            ) : (
              <div className="space-y-1.5">
                {config.rules.map((rule) => {
                  const isMatched = config.enabled && status?.matchedRuleId === rule.id;
                  const outOfRange = rule.profile >= profileCount;
                  return (
                    <div
                      key={rule.id}
                      className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 transition ${
                        isMatched
                          ? 'border-emerald-500/45 bg-emerald-500/10'
                          : outOfRange
                            ? 'border-amber-500/35 bg-amber-500/[0.05]'
                            : 'border-zinc-800 bg-zinc-950/75 hover:border-zinc-700/80'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <StudioSwitch
                          checked={rule.enabled}
                          accent="emerald"
                          label={`Toggle ${rule.name}`}
                          onChange={() => handleUpdateRule(rule.id, { enabled: !rule.enabled })}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`truncate text-xs font-semibold ${
                                rule.enabled ? 'text-zinc-100' : 'text-zinc-500 line-through'
                              }`}
                            >
                              {rule.name}
                            </span>
                            <span className="shrink-0 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-zinc-400">
                              {rule.matchType === 'folder'
                                ? 'Folder'
                                : rule.matchType === 'fullPath'
                                  ? 'Path'
                                  : 'EXE'}
                            </span>
                            {outOfRange && (
                              <Tooltip
                                content={`This keyboard only supports ${profileRangeLabel}; pick an available slot or this rule will clamp to P${profileCount}.`}
                              >
                                <span className="shrink-0 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-300">
                                  P{rule.profile + 1} unavailable
                                </span>
                              </Tooltip>
                            )}
                          </div>
                          <Tooltip content={rule.pattern}>
                            <div className="truncate font-mono text-[10.5px] text-zinc-500">
                              {rule.pattern}
                            </div>
                          </Tooltip>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <div className="flex gap-0.5 rounded-lg border border-zinc-800 bg-[#0b0e14] p-0.5">
                          {profileIndices.map((p) => (
                            <Tooltip
                              key={p}
                              content={formatProfileLabel(p, config.profileNames)}
                            >
                              <button
                                type="button"
                                onClick={() => handleUpdateRule(rule.id, { profile: p })}
                                className={`rounded-md px-2 py-0.5 font-mono text-[10.5px] font-bold transition active:scale-95 ${
                                  rule.profile === p
                                    ? 'bg-amber-500 text-zinc-950 shadow shadow-amber-500/20'
                                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                                }`}
                              >
                                P{p + 1}
                              </button>
                            </Tooltip>
                          ))}
                        </div>
                        <Tooltip content="Remove rule">
                          <button
                            type="button"
                            onClick={() => handleDeleteRule(rule.id)}
                            className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-500 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300 active:scale-95"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {!isDesktop && (
            <div className="text-[11px] text-zinc-500">
              Rules are saved to Gauss Helper and continue switching automatically in the background
              even when this browser tab is closed.
            </div>
          )}
        </>
      )}

      {/* Profile Picker Dialog when adding a rule */}
      {profilePickPresence.mounted &&
        displayedPendingRule &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm ${
              profilePickPresence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
            }`}
            onPointerDown={(e) => {
              backdropPointerDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              if (backdropPointerDownRef.current && e.target === e.currentTarget) {
                setPendingRule(null);
              }
              backdropPointerDownRef.current = false;
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-sm rounded-2xl border border-zinc-800 bg-[#0d1017] p-5 shadow-2xl ${
                profilePickPresence.exiting ? 'animate-modal-out' : 'animate-modal-in'
              }`}
            >
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-amber-400" />
                  <h3 className="text-sm font-bold text-zinc-100">Assign Profile</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingRule(null)}
                  className="rounded-lg p-1 text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mb-4 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="truncate text-xs font-bold text-zinc-100">
                    {displayedPendingRule.name}
                  </span>
                  <span className="shrink-0 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-zinc-400">
                    {displayedPendingRule.matchType === 'folder'
                      ? 'Folder'
                      : displayedPendingRule.matchType === 'fullPath'
                        ? 'Path'
                        : 'EXE'}
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">
                  {displayedPendingRule.pattern}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {profileIndices.map((p) => {
                  const customName = config.profileNames[p]?.trim();
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => confirmPendingRule(p)}
                      className="flex flex-col items-start rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2.5 text-left transition hover:border-amber-400/70 hover:bg-amber-500/10 active:scale-[0.98]"
                    >
                      <span className="font-mono text-xs font-bold text-amber-300">
                        P{p + 1}
                      </span>
                      <span className="mt-0.5 w-full truncate text-[11px] text-zinc-400">
                        {customName || `Profile ${p + 1}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
