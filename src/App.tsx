import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bug,
  Download,
  FolderKanban,
  Gamepad2,
  Info,
  Keyboard,
  Layers,
  Lightbulb,
  ListVideo,
  Loader2,
  Monitor,
  Play,
  Plug,
  PlugZap,
  Radio,
  Redo2,
  RefreshCw,
  RotateCcw,
  Settings,
  Sliders,
  SlidersHorizontal,
  Terminal,
  Undo2,
  Zap,
} from 'lucide-react';
import { AboutPanel, GaussMark } from './components/AboutPanel';
import { buildGitHubIssueUrl } from './utils/githubIssue';
import { UpdateModal, type UpdateModalMode } from './components/UpdateModal';
import {
  AdvancedKeysPanel,
  getFirstAdvancedTabForKey,
  type AdvSubTab,
} from './components/AdvancedKeysPanel';
import { AppSettingsPanel } from './components/AppSettingsPanel';
import { DesktopTitlebar } from './components/DesktopTitlebar';
import { InstanceConflictOverlay } from './components/InstanceConflictOverlay';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import {
  GAMEPAD_TARGET_BY_ID,
  GamepadPanel,
  buildGamepadPreset,
} from './components/GamepadPanel';
import {
  KeyboardVisual,
  type KeyboardHighlightFeature,
  type StudioTab,
} from './components/KeyboardVisual';
import { KeymapPanel, LightingPanel, type LightingSubTab } from './components/LightingAndKeymapPanel';
import { ScreenPanel } from './components/ScreenPanel';
import {
  getKeycodeVisual,
  isConfirmableKeyboardFunction,
  isHardlockedKeycode,
} from './components/KeyVisuals';
import { MacroPanel } from './components/MacroPanel';
import { MatrixGridFallback } from './components/MatrixGridFallback';
import { PerformancePanel } from './components/PerformancePanel';
import {
  ProfileLibraryPanel,
  type ApplyProfileOptions,
  type SaveProfileMetaInput,
} from './components/ProfileLibraryPanel';
import { ProtocolDrawer } from './components/ProtocolDrawer';
import { SettingsPanel } from './components/SettingsPanel';
import { SlidingPill } from './components/SlidingPill';
import { StudioSwitch } from './components/StudioSwitch';
import { Tooltip } from './components/Tooltip';
import { PlatformNoticeCard } from './components/PlatformNoticeCard';
import { BatteryBadge } from './components/BatteryBadge';
import { BoardPickerPage } from './components/BoardPickerPage';
import { KeyboardSilhouette } from './components/KeyboardSilhouette';
import { UnsupportedPlatformScreen } from './components/UnsupportedPlatformScreen';
import { useAnimatedPresence } from './hooks/useAnimatedPresence';
import { useHistoryStack } from './hooks/useHistoryStack';
import { useSlidingIndicator } from './hooks/useSlidingIndicator';
import { resolveRongyuanBoardLayout } from './data/keyboardLayouts';
import {
  POLLING_RATES,
  RGB_EFFECTS,
  TRAVEL_SHIFT_MULTIPLIERS,
  TRAVEL_STEP_OPTIONS,
  formatAkkoKeycode,
  getMod007V509Layout,
  getTravelStepOptions,
  resolveKeyDomCodes,
  type BoardLayoutDef,
} from './data/ukIsoLayout';
import { useOsKeyboardLayout } from './hooks/useOsKeyboardLayout';
import {
  connectKeyboardAuto,
  listRecognizedDevices,
  type RecognizedDevice,
} from './protocol/hidTransport';
import { createMockRongyuanTransport } from './protocol/rongyuan/mockHidLink';
import {
  getActiveHidFilters,
  getExperimentalBoardCount,
  getExperimentalRongyuanEnabled,
  resolveRongyuanProfileByDevId,
  setExperimentalRongyuanEnabled,
  subscribeExperimentalRongyuan,
} from './protocol/rongyuan/registry';
import {
  buildHelperIndicatorSyncPayload,
  buildStaticPerKeyMap,
  buildUniformPerKeyMap,
  composePerKeyWithIndicator,
  detectProfileSwitchKeys,
  loadProfileIndicatorConfig,
  loadProfileIndicatorConfigFromCache,
  persistProfileIndicatorConfig,
  resolveBasePerKeyMap,
  type IndicatorLayoutKey,
  type ProfileIndicatorConfig,
} from './protocol/profileIndicator';
import {
  captureLightingLayoutFromBoard,
  loadLightingGallery,
  loadLightingGalleryFromCache,
  makeLightingLayoutId,
  persistLightingGallery,
  resolveLightingLayoutForBoard,
  sanitizeLightingAuthor,
  sanitizeLightingName,
  sanitizeLightingTags,
  serializeLightingLayoutToJson,
  type LightingGalleryStore,
  type SavedLightingLayout,
} from './protocol/lightingGallery';
import type { SaveLightingLayoutMeta } from './components/LightingGalleryPanel';
import {
  adaptKeyHallConfigForTarget,
  analyzeProfileCompatibility,
  cloneSnapshot,
  loadLocalProfileLibrary,
  loadLocalProfileLibraryFromCache,
  makeProfileId,
  persistLocalProfileLibrary,
  removeProfileFromSlotBindings,
  sanitizeProfileAuthor,
  sanitizeProfileName,
  sanitizeProfileTags,
  serializeLocalProfileForExport,
  setSlotBindingForDevice,
  type FnLayerMapping,
  type KeymapApplyScope,
  type LocalProfile,
  type LocalProfileLibrary,
  type PerformanceApplyScope,
  type RgbApplyScope,
  type SettingsApplyScope,
} from './protocol/profileLibrary';
import {
  captureLighting,
  colorsDiffer,
  indicatorForLighting,
  loadLighting,
  restoreProfileLighting,
  rgbSettingsDiffer,
  saveLighting,
  toggleLighting,
  type ProfileLighting,
} from './protocol/profileLighting';
import {
  GAUSS_INSTALLER_URL,
  GAUSS_RELEASES_URL,
  LEGACY_KNOB_PROXY_CCW,
  LEGACY_KNOB_PROXY_CW,
  akkoCodeToWinVk,
  gamepadConfigure,
  gamepadPlayChime,
  gamepadSetHotkey,
  cancelLaunchHelper,
  getDesktopUpdateState,
  getHelperAutoProfileConfig,
  getHelperPhase,
  getHelperUpdateStatus,
  getHelperVersion,
  getWebAppActive,
  hasNativeBackend,
  hideToTray,
  installDesktopUpdate,
  isDesktopAppDetected,
  isHelperConnected,
  isTauriDesktop,
  listenAutoProfileSwitch,
  listenDesktopUpdateProgress,
  listenDesktopWindowResumed,
  listenGamepadHotkeyPressed,
  listenHelperUpdateStatus,
  listenTrayGamepadToggle,
  listenTrayKnobFilterToggle,
  listenTrayProfileSwitch,
  listenWebAppPresenceChanged,
  probeDesktopKeyboard,
  probeHelper,
  quitDesktopApp,
  saveJsonFileDialog,
  setAutoProfileConfig,
  setKnobFilter,
  setMinimizeToTray,
  showOsdToast,
  startHelperMonitor,
  subscribeDesktopDetected,
  subscribeHelperPhase,
  subscribeHelperStatus,
  syncAutoProfileActiveProfile,
  syncHelperPrefs,
  syncHelperProfileIndicator,
  syncTrayState,
  triggerHelperUpdateCheck,
  tryLaunchHelper,
  updateTrayTooltip,
  type AppUpdateSnapshot,
  type AutoProfileConfig,
  type AutoProfileSwitchEvent,
  type GamepadConfig,
  type GamepadHotkey,
  type GamepadProfileSlot,
  type GamepadSettingsConfig,
  type GamepadSettingsScope,
  type GamepadStore,
  type HelperPhase,
} from './protocol/desktopHid';
import { makeMacroKeycode } from './protocol/macroCodec';
import { MockAkkoTransport } from './protocol/mockDevice';
import { createDemoSandboxState, type DemoSandboxState } from './protocol/demoSandbox';
import {
  checkForUpdates,
  formatBinaryCheckErrorDetail,
  refreshToUpdateWebApp,
  type AllUpdatesStatus,
} from './protocol/updateChecker';
import { detectHostOs, detectWebAppPlatformSupport } from './utils/platformSupport';

declare const __APP_VERSION__: string;
declare const __BUILD_ID__: string;
import type {
  DeviceSettings,
  KeyHallConfig,
  KeymapLayerId,
  KeyboardSnapshot,
  KeyboardTransport,
  MacroEvent,
  MacroRepeatMode,
  MacroSlot,
  PacketLogEntry,
  BatteryStatus,
  RgbColor,
  RgbSettings,
} from './protocol/types';

const GAMEPAD_STORE_STORAGE_KEY = 'gauss-gamepad-store-v2';
const AUTO_PROFILE_STORAGE_KEY = 'gauss-auto-profile-v1';

function makeDefaultAutoProfileConfig(): AutoProfileConfig {
  return {
    enabled: false,
    fallback: { mode: 'previous' },
    debounceMs: 350,
    osdEnabled: true,
    profileNames: ['', '', '', ''],
    rules: [],
  };
}

function normalizeAutoProfileConfig(raw: Partial<AutoProfileConfig> | null | undefined): AutoProfileConfig {
  const def = makeDefaultAutoProfileConfig();
  if (!raw || typeof raw !== 'object') return def;
  const names: [string, string, string, string] = [0, 1, 2, 3].map((i) =>
    typeof raw.profileNames?.[i] === 'string' ? raw.profileNames[i].slice(0, 20) : ''
  ) as [string, string, string, string];
  let fallback = def.fallback;
  if (raw.fallback && typeof raw.fallback === 'object') {
    if (raw.fallback.mode === 'stay') {
      fallback = { mode: 'stay' };
    } else if (raw.fallback.mode === 'fixed') {
      fallback = { mode: 'fixed', profile: ((raw.fallback as { profile?: number }).profile ?? 0) & 3 };
    } else {
      fallback = { mode: 'previous' };
    }
  }
  const rules = Array.isArray(raw.rules)
    ? raw.rules
        .filter((r) => r && typeof r === 'object' && typeof r.pattern === 'string')
        .map((r) => ({
          id: typeof r.id === 'string' && r.id ? r.id : `rule-${Math.random().toString(36).slice(2, 8)}`,
          name: typeof r.name === 'string' && r.name ? r.name : r.pattern,
          matchType:
            r.matchType === 'folder' || r.matchType === 'fullPath' ? r.matchType : ('exeName' as const),
          pattern: r.pattern,
          profile: (typeof r.profile === 'number' ? r.profile : 0) & 3,
          enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
        }))
    : [];
  return {
    enabled: Boolean(raw.enabled),
    fallback,
    debounceMs: typeof raw.debounceMs === 'number' ? Math.max(50, Math.min(3000, raw.debounceMs)) : 350,
    osdEnabled: typeof raw.osdEnabled === 'boolean' ? raw.osdEnabled : true,
    profileNames: names,
    rules,
  };
}

function loadInitialAutoProfileConfig(): AutoProfileConfig {
  try {
    const raw = localStorage.getItem(AUTO_PROFILE_STORAGE_KEY);
    if (raw) return normalizeAutoProfileConfig(JSON.parse(raw) as Partial<AutoProfileConfig>);
  } catch {
    // ignore malformed config
  }
  return makeDefaultAutoProfileConfig();
}

function saveAutoProfileConfig(cfg: AutoProfileConfig): void {
  try {
    localStorage.setItem(AUTO_PROFILE_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

function makeDefaultGamepadSettings(
  baseKeymap?: Record<number, number>,
  boardLayout?: BoardLayoutDef,
  slots?: KeyboardSnapshot['slots']
): { presetName: string; config: GamepadSettingsConfig } {
  const def = buildGamepadPreset('movement', baseKeymap, boardLayout, slots);
  return {
    presetName: def.label,
    config: {
      suppressKeys: true,
      deadzoneMm: 0.15,
      maxTravelMm: 3.3,
      buttonThresholdMm: 1.2,
      curveGamma: def.curveGamma,
      circularClamp: true,
      stickSocdMode: 'classic',
      bindings: def.bindings,
    },
  };
}

function normalizeGamepadSettings(
  raw: Partial<GamepadSettingsConfig> | undefined,
  fallback: GamepadSettingsConfig
): GamepadSettingsConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback, bindings: fallback.bindings.map((b) => ({ ...b })) };
  }
  return {
    suppressKeys: typeof raw.suppressKeys === 'boolean' ? raw.suppressKeys : fallback.suppressKeys,
    deadzoneMm: typeof raw.deadzoneMm === 'number' ? raw.deadzoneMm : fallback.deadzoneMm,
    maxTravelMm: typeof raw.maxTravelMm === 'number' ? raw.maxTravelMm : fallback.maxTravelMm,
    buttonThresholdMm:
      typeof raw.buttonThresholdMm === 'number' ? raw.buttonThresholdMm : fallback.buttonThresholdMm,
    curveGamma: typeof raw.curveGamma === 'number' ? raw.curveGamma : fallback.curveGamma,
    circularClamp:
      typeof raw.circularClamp === 'boolean' ? raw.circularClamp : fallback.circularClamp,
    stickSocdMode:
      raw.stickSocdMode === 'snappy' || raw.stickSocdMode === 'lastInput'
        ? raw.stickSocdMode
        : 'classic',
    bindings: Array.isArray(raw.bindings)
      ? raw.bindings.map((b) => ({ ...b }))
      : fallback.bindings.map((b) => ({ ...b })),
  };
}

function cloneGamepadSettings(cfg: GamepadSettingsConfig): GamepadSettingsConfig {
  return { ...cfg, bindings: cfg.bindings.map((b) => ({ ...b })) };
}

function getGamepadStoreStorageKey(deviceId?: number): string {
  return deviceId !== undefined
    ? `${GAMEPAD_STORE_STORAGE_KEY}-${deviceId}`
    : GAMEPAD_STORE_STORAGE_KEY;
}

function loadInitialGamepadStore(
  deviceId?: number,
  baseKeymap?: Record<number, number>,
  boardLayout?: BoardLayoutDef,
  slots?: KeyboardSnapshot['slots']
): GamepadStore {
  const def = makeDefaultGamepadSettings(baseKeymap, boardLayout, slots);
  try {
    const scopedKey = getGamepadStoreStorageKey(deviceId);
    const rawV2 =
      localStorage.getItem(scopedKey) ??
      (deviceId === undefined || deviceId === 2704
        ? localStorage.getItem(GAMEPAD_STORE_STORAGE_KEY)
        : null);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<GamepadStore>;
      if (parsed && Array.isArray(parsed.profiles) && parsed.profiles.length === 4) {
        const sharedCfg = normalizeGamepadSettings(parsed.shared?.config, def.config);
        const sharedPreset =
          typeof parsed.shared?.presetName === 'string' && parsed.shared.presetName
            ? parsed.shared.presetName
            : def.presetName;
        const slotsArr = parsed.profiles.map((slot) => ({
          presetName:
            typeof slot?.presetName === 'string' && slot.presetName
              ? slot.presetName
              : sharedPreset,
          enabled: Boolean(slot?.enabled),
          config: normalizeGamepadSettings(slot?.config, sharedCfg),
        })) as [GamepadProfileSlot, GamepadProfileSlot, GamepadProfileSlot, GamepadProfileSlot];
        return {
          version: 2,
          scope: parsed.scope === 'shared' ? 'shared' : 'perProfile',
          shared: { presetName: sharedPreset, config: sharedCfg },
          profiles: slotsArr,
        };
      }
    }
  } catch {
    // ignore malformed v2 store and fall back to legacy migration
  }

  // Migrate legacy single-profile config only for MOD007 / unscoped initial load
  let legacyPreset = def.presetName;
  let legacyCfg = def.config;
  if (deviceId === undefined || deviceId === 2704) {
    try {
      const savedPreset = localStorage.getItem('gauss-gamepad-preset');
      if (savedPreset) legacyPreset = savedPreset;
      const rawLegacy = localStorage.getItem('gauss-gamepad-config');
      if (rawLegacy) {
        const parsed = JSON.parse(rawLegacy) as Partial<GamepadConfig>;
        legacyCfg = normalizeGamepadSettings(parsed, def.config);
      }
    } catch {
      // ignore malformed legacy config
    }
  }

  const makeSlot = (): GamepadProfileSlot => ({
    presetName: legacyPreset,
    enabled: false,
    config: cloneGamepadSettings(legacyCfg),
  });

  return {
    version: 2,
    scope: 'perProfile',
    shared: { presetName: legacyPreset, config: cloneGamepadSettings(legacyCfg) },
    profiles: [makeSlot(), makeSlot(), makeSlot(), makeSlot()],
  };
}

function saveGamepadStore(store: GamepadStore, deviceId?: number): void {
  try {
    const serialized = JSON.stringify(store);
    localStorage.setItem(getGamepadStoreStorageKey(deviceId), serialized);
    if (deviceId === undefined || deviceId === 2704) {
      localStorage.setItem(GAMEPAD_STORE_STORAGE_KEY, serialized);
    }
  } catch {
    // ignore storage quota errors
  }
}

function resolveGamepadForProfile(
  store: GamepadStore,
  profileIdx: number
): { config: GamepadConfig; presetName: string } {
  const p = (profileIdx & 3) as 0 | 1 | 2 | 3;
  const slot = store.profiles[p];
  const src = store.scope === 'shared' ? store.shared : slot;
  return {
    config: { ...src.config, enabled: slot.enabled },
    presetName: src.presetName,
  };
}

export default function App() {
  if (!isTauriDesktop()) {
    const platformSupport = detectWebAppPlatformSupport();
    if (!platformSupport.supported) {
      return (
        <UnsupportedPlatformScreen
          reason={platformSupport.reason}
          detectedLabel={platformSupport.detectedLabel}
        />
      );
    }
  }

  return <GaussApp />;
}

function GaussApp() {
  const transportRef = useRef<KeyboardTransport | null>(null);
  const adcTimerRef = useRef<number | null>(null);
  const workspaceScrollRef = useRef<HTMLDivElement | null>(null);

  const [snapshot, setSnapshot] = useState<KeyboardSnapshot | null>(null);
  const [batteryStatus, setBatteryStatus] = useState<BatteryStatus | null>(null);
  const batteryUnsubRef = useRef<(() => void) | null>(null);
  const lowBatteryNotifiedRef = useRef(false);
  const resolvedRongyuanLayout = useMemo(() => {
    if (snapshot?.info.layoutMode !== 'matrix-fallback') return null;
    return resolveRongyuanBoardLayout(snapshot.info.keyLayout, snapshot.slots);
  }, [snapshot?.info.layoutMode, snapshot?.info.keyLayout, snapshot?.slots]);
  const activeBoardLayout = useMemo(
    () => resolvedRongyuanLayout ?? getMod007V509Layout(),
    [resolvedRongyuanLayout]
  );
  const osLayout = useOsKeyboardLayout(activeBoardLayout.physicalLayout);
  const getBoardKeysForSnapshot = useCallback(
    (snap: KeyboardSnapshot): readonly IndicatorLayoutKey[] => {
      if (snap.info.layoutMode === 'matrix-fallback') {
        const resolved = resolveRongyuanBoardLayout(snap.info.keyLayout, snap.slots);
        if (resolved) return resolved.keys;
        if (snap.slots && snap.slots.length > 0) return snap.slots;
      }
      return getMod007V509Layout().keys;
    },
    []
  );
  const hasKnob = Boolean(activeBoardLayout.knob);
  useEffect(() => {
    if (activeBoardLayout.physicalLayout === 'iso' && osLayout.override === 'us') {
      osLayout.setOverride('auto');
    }
  }, [activeBoardLayout.physicalLayout, osLayout.override, osLayout.setOverride]);
  const [activeTab, setActiveTab] = useState<StudioTab>('performance');
  const [demoSandbox, setDemoSandbox] = useState<DemoSandboxState | null>(null);
  const demoSandboxRef = useRef<DemoSandboxState | null>(null);
  demoSandboxRef.current = demoSandbox;
  const [demoInteractiveInput, setDemoInteractiveInput] = useState(false);

  const updateDemoSandbox = useCallback(
    (updater: (prev: DemoSandboxState) => DemoSandboxState) => {
      setDemoSandbox((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        demoSandboxRef.current = next;
        return next;
      });
    },
    []
  );

  const isDemoActive = Boolean(
    snapshot && (transportRef.current?.isSimulator ?? false) && demoSandbox
  );

  const [realAutoProfileConfig, setRealAutoProfileConfigState] = useState<AutoProfileConfig>(() =>
    loadInitialAutoProfileConfig()
  );
  const autoProfileConfig =
    isDemoActive && demoSandbox ? demoSandbox.autoProfileConfig : realAutoProfileConfig;
  const autoProfileConfigRef = useRef<AutoProfileConfig>(autoProfileConfig);
  autoProfileConfigRef.current = autoProfileConfig;
  const pendingAutoSwitchRef = useRef<AutoProfileSwitchEvent | null>(null);
  const dispatchAutoProfileSwitchRef = useRef<(ev: AutoProfileSwitchEvent) => void>(() => {});
  const [advSubTab, setAdvSubTab] = useState<AdvSubTab>('socd');
  const [lightingSubTab, setLightingSubTab] = useState<LightingSubTab>('edit');
  const [activeLayer, setActiveLayer] = useState<KeymapLayerId>('base');
  const [selectedKeys, setSelectedKeys] = useState<Set<number>>(new Set());
  const [hoveredFeature, setHoveredFeature] = useState<KeyboardHighlightFeature>(null);

  useLayoutEffect(() => {
    if (workspaceScrollRef.current) {
      workspaceScrollRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  useEffect(() => {
    setSelectedKeys((prev) => (prev.size === 0 ? prev : new Set()));
    setHoveredFeature(null);
  }, [activeTab]);

  const advMaxSelect = activeTab === 'advanced' ? (advSubTab === 'socd' ? 2 : 1) : undefined;
  useEffect(() => {
    if (advMaxSelect !== undefined && selectedKeys.size > advMaxSelect) {
      setSelectedKeys(new Set(Array.from(selectedKeys).slice(0, advMaxSelect)));
    }
  }, [advMaxSelect, selectedKeys]);

  const handleSelectKeys = (next: Set<number>) => {
    setSelectedKeys(next);
    if (activeTab === 'advanced' && next.size === 1 && snapshot) {
      const [keyIdx] = next;
      const tab = getFirstAdvancedTabForKey(snapshot.keys[keyIdx]);
      if (tab) {
        setAdvSubTab(tab);
      }
    }
  };

  const handleToggleFallbackKey = (idx: number, additive: boolean) => {
    if (additive) {
      const next = new Set(selectedKeys);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        if (advMaxSelect !== undefined && next.size >= advMaxSelect) {
          const first = next.values().next().value;
          if (first !== undefined) next.delete(first);
        }
        next.add(idx);
      }
      handleSelectKeys(next);
    } else {
      handleSelectKeys(new Set([idx]));
    }
  };

  const [experimentalBoards, setExperimentalBoards] = useState<boolean>(() =>
    getExperimentalRongyuanEnabled()
  );
  useEffect(() => subscribeExperimentalRongyuan(setExperimentalBoards), []);
  const handleToggleExperimentalBoards = (next: boolean) => {
    const prev = experimentalBoards;
    if (prev === next) return;
    setExperimentalRongyuanEnabled(next);
    setExperimentalBoards(next);
    history.push({
      label: next ? 'Enable experimental HE boards' : 'Disable experimental HE boards',
      scope: 'host',
      undo: () => handleToggleExperimentalBoards(prev),
      redo: () => handleToggleExperimentalBoards(next),
    });
    flashStatus(
      next
        ? `Experimental Akko / MonsGeek HE boards enabled (+${getExperimentalBoardCount()} USB wired)`
        : 'Experimental HE boards disabled'
    );
  };
  const [liveTravel, setLiveTravel] = useState<Record<number, number>>({});
  const liveTravelRef = useRef<Record<number, number>>({});
  const travelSampleListenersRef = useRef<
    Set<(ev: { keyIdx: number; travelUnits: number; ts: number }) => void>
  >(new Set());
  const subscribeTravelSample = useCallback(
    (cb: (ev: { keyIdx: number; travelUnits: number; ts: number }) => void) => {
      travelSampleListenersRef.current.add(cb);
      return () => {
        travelSampleListenersRef.current.delete(cb);
      };
    },
    []
  );
  const pendingTravelRef = useRef<Record<number, number> | null>(null);
  const pendingLastKeyRef = useRef<number | null>(null);
  const travelRafRef = useRef<number | null>(null);
  const [lastTravelEvent, setLastTravelEvent] = useState<{ keyIdx: number; seq: number; ts: number } | null>(null);
  const travelSeqRef = useRef(0);

  const clearLiveTravel = useCallback(() => {
    if (travelRafRef.current !== null) {
      window.cancelAnimationFrame(travelRafRef.current);
      travelRafRef.current = null;
    }
    pendingTravelRef.current = null;
    pendingLastKeyRef.current = null;
    liveTravelRef.current = {};
    setLiveTravel({});
  }, []);

  const handleIncomingTravel = useCallback(
    (ev: { keyIdx: number; travelUnits: number }, trackLastKey: boolean) => {
      const prevVal = liveTravelRef.current[ev.keyIdx];
      if (prevVal === ev.travelUnits) return;
      const ts = performance.now();
      liveTravelRef.current[ev.keyIdx] = ev.travelUnits;
      if (travelSampleListenersRef.current.size > 0) {
        const sample = { keyIdx: ev.keyIdx, travelUnits: ev.travelUnits, ts };
        for (const cb of travelSampleListenersRef.current) cb(sample);
      }

      if (!pendingTravelRef.current) {
        pendingTravelRef.current = {};
      }
      pendingTravelRef.current[ev.keyIdx] = ev.travelUnits;

      const unitsPerMm = snapshotRef.current?.info.travelMultiplier ?? 200;
      const followThresh = Math.max(2, Math.round(0.1 * unitsPerMm));
      if (trackLastKey && ev.travelUnits > followThresh) {
        pendingLastKeyRef.current = ev.keyIdx;
      }

      if (travelRafRef.current === null && !document.hidden) {
        travelRafRef.current = window.requestAnimationFrame(() => {
          travelRafRef.current = null;
          const batch = pendingTravelRef.current;
          pendingTravelRef.current = null;
          const lastIdx = pendingLastKeyRef.current;
          pendingLastKeyRef.current = null;

          if (batch) {
            setLiveTravel((prev) => ({ ...prev, ...batch }));
          }
          if (lastIdx !== null) {
            travelSeqRef.current += 1;
            setLastTravelEvent({
              keyIdx: lastIdx,
              seq: travelSeqRef.current,
              ts: performance.now(),
            });
          }
        });
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (travelRafRef.current !== null) {
        window.cancelAnimationFrame(travelRafRef.current);
        travelRafRef.current = null;
      }
    };
  }, []);
  const [osPressedCodes, setOsPressedCodes] = useState<Set<string>>(() => new Set());
  const [windowFocused, setWindowFocused] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hasFocus() : true
  );
  const [liveAdc, setLiveAdc] = useState<Record<number, number>>({});
  const [streamEnabled, setStreamEnabled] = useState(true);
  const streamEnabledRef = useRef(streamEnabled);
  streamEnabledRef.current = streamEnabled;
  const [adcPolling, setAdcPolling] = useState(false);
  const [busyTask, setBusyTask] = useState<string | null>(null);
  const [keyWriteToast, setKeyWriteToast] = useState<string | null>(null);
  const busy = busyTask !== null;
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [demoPickerOpen, setDemoPickerOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [logs, setLogs] = useState<PacketLogEntry[]>([]);
  const [brushColor, setBrushColor] = useState<RgbColor>({ r: 245, g: 158, b: 11 });
  const [paintBrushActive, setPaintBrushActive] = useState(false);
  const perKeyDraftRef = useRef<Record<number, RgbColor> | null>(null);
  const perKeyStrokeBeforeRef = useRef<Record<number, RgbColor> | null>(null);
  const flushPendingKeyWritesRef = useRef<() => Promise<void>>(async () => {});
  const macroRecordingRef = useRef(false);
  const gamepadCapturingHotkeyRef = useRef(false);
  const macroDraftHistoryRef = useRef<{
    canUndo: boolean;
    canRedo: boolean;
    undo: () => void;
    redo: () => void;
  } | null>(null);
  const screenLanguageRef = useRef<boolean | number | null>(null);
  const history = useHistoryStack({
    maxEntries: 50,
    onBeforeReplay: () => flushPendingKeyWritesRef.current(),
    ensureProfile: async (targetProfile, deviceId) => {
      const tr = transportRef.current;
      const snap = snapshotRef.current;
      if (!tr?.isConnected || !snap) return { ok: false, switched: false };
      if (deviceId !== undefined && snap.info.deviceId !== deviceId) {
        return { ok: false, switched: false };
      }
      if ((snap.settings.profile & 3) === (targetProfile & 3)) {
        return { ok: true, switched: false };
      }
      await switchProfileRef.current(targetProfile);
      const after = snapshotRef.current;
      if (!after || (after.settings.profile & 3) !== (targetProfile & 3)) {
        return { ok: false, switched: false };
      }
      return { ok: true, switched: true };
    },
  });
  const [macroSlots, setMacroSlots] = useState<Record<number, MacroSlot>>({});
  const macroSlotsRef = useRef<Record<number, MacroSlot>>(macroSlots);
  macroSlotsRef.current = macroSlots;
  const hydratedDksKeysRef = useRef<Set<string>>(new Set());
  const [pendingRemapConfirm, setPendingRemapConfirm] = useState<{
    keyIdx: number;
    layer: KeymapLayerId;
    currentCode: number;
    nextCode: number;
  } | null>(null);
  const lastRemapConfirmRef = useRef(pendingRemapConfirm);
  if (pendingRemapConfirm) lastRemapConfirmRef.current = pendingRemapConfirm;
  const remapConfirmPresence = useAnimatedPresence(Boolean(pendingRemapConfirm), 140);
  const profilePill = useSlidingIndicator(snapshot?.settings.profile ?? null);
  const navPill = useSlidingIndicator(activeTab);
  const pollingPill = useSlidingIndicator(snapshot?.settings.pollingRateCode ?? null);
  const [minimizeToTray, setMinimizeToTrayState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('gauss-minimize-to-tray');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [autoConnect, setAutoConnectState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('gauss-auto-connect');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [reduceMotion, setReduceMotionState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gauss-reduce-motion') === 'true';
    } catch {
      return false;
    }
  });
  const [appKeyGuard, setAppKeyGuardState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('gauss-app-key-guard');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [travelStepUnits, setTravelStepUnitsState] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('gauss-travel-step-units'));
      return (TRAVEL_STEP_OPTIONS as readonly number[]).includes(saved) ? saved : 1;
    } catch {
      return 1;
    }
  });
  const [travelShiftMultiplier, setTravelShiftMultiplierState] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('gauss-travel-shift-mult'));
      return (TRAVEL_SHIFT_MULTIPLIERS as readonly number[]).includes(saved) ? saved : 10;
    } catch {
      return 10;
    }
  });
  const [realKnobFilterEnabled, setRealKnobFilterEnabledState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gauss-knob-filter') === 'true';
    } catch {
      return false;
    }
  });
  const [realKnobFilterWindowMs, setRealKnobFilterWindowMsState] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('gauss-knob-filter-ms-v2'));
      return Number.isFinite(saved) && (saved === 0 || (saved >= 80 && saved <= 5000)) ? saved : 0;
    } catch {
      return 0;
    }
  });
  const knobFilterEnabled =
    isDemoActive && demoSandbox ? demoSandbox.knobFilter.enabled : realKnobFilterEnabled;
  const knobFilterWindowMs =
    isDemoActive && demoSandbox ? demoSandbox.knobFilter.windowMs : realKnobFilterWindowMs;
  const legacyKnobRestoreRef = useRef(false);

  const [realGamepadStore, setRealGamepadStoreState] = useState<GamepadStore>(loadInitialGamepadStore);
  const gamepadStore = isDemoActive && demoSandbox ? demoSandbox.gamepadStore : realGamepadStore;
  const gamepadStoreRef = useRef(gamepadStore);
  gamepadStoreRef.current = gamepadStore;

  const [realProfileLibrary, setRealProfileLibraryState] = useState<LocalProfileLibrary>(
    loadLocalProfileLibraryFromCache
  );
  const profileLibrary =
    isDemoActive && demoSandbox ? demoSandbox.profileLibrary : realProfileLibrary;
  const profileLibraryRef = useRef(profileLibrary);
  profileLibraryRef.current = profileLibrary;

  const [realLightingGallery, setRealLightingGalleryState] = useState<LightingGalleryStore>(
    loadLightingGalleryFromCache
  );
  const lightingGallery =
    isDemoActive && demoSandbox ? demoSandbox.lightingGallery : realLightingGallery;
  const lightingGalleryRef = useRef(lightingGallery);
  lightingGalleryRef.current = lightingGallery;

  const [realProfileIndicator, setRealProfileIndicatorState] = useState<ProfileIndicatorConfig>(
    loadProfileIndicatorConfigFromCache
  );
  const profileIndicator =
    isDemoActive && demoSandbox ? demoSandbox.profileIndicator : realProfileIndicator;
  const profileIndicatorRef = useRef(profileIndicator);
  profileIndicatorRef.current = profileIndicator;
  const [pickingIndicatorKey, setPickingIndicatorKey] = useState(false);

  const commitProfileIndicator = useCallback(
    (updater: (prev: ProfileIndicatorConfig) => ProfileIndicatorConfig) => {
      const next = updater(profileIndicatorRef.current);
      profileIndicatorRef.current = next;
      if (transportRef.current?.isSimulator && demoSandboxRef.current) {
        updateDemoSandbox((prev) => ({ ...prev, profileIndicator: next }));
        return next;
      }
      setRealProfileIndicatorState(next);
      void persistProfileIndicatorConfig(next);
      return next;
    },
    [updateDemoSandbox]
  );

  const commitProfileLibrary = useCallback(
    (updater: (prev: LocalProfileLibrary) => LocalProfileLibrary) => {
      const next = updater(profileLibraryRef.current);
      profileLibraryRef.current = next;
      if (transportRef.current?.isSimulator && demoSandboxRef.current) {
        updateDemoSandbox((prev) => ({ ...prev, profileLibrary: next }));
        return;
      }
      setRealProfileLibraryState(next);
      void persistLocalProfileLibrary(next);
    },
    [updateDemoSandbox]
  );

  const commitLightingGallery = useCallback(
    (updater: (prev: LightingGalleryStore) => LightingGalleryStore) => {
      const next = updater(lightingGalleryRef.current);
      lightingGalleryRef.current = next;
      if (transportRef.current?.isSimulator && demoSandboxRef.current) {
        updateDemoSandbox((prev) => ({ ...prev, lightingGallery: next }));
        return;
      }
      setRealLightingGalleryState(next);
      void persistLightingGallery(next);
    },
    [updateDemoSandbox]
  );

  const activeProfileIdx = ((snapshot?.settings.profile ?? 0) & 3) as 0 | 1 | 2 | 3;
  const activeProfileRef = useRef<0 | 1 | 2 | 3>(activeProfileIdx);
  activeProfileRef.current = activeProfileIdx;

  const { config: gamepadConfig, presetName: gamepadPresetName } = useMemo(
    () => resolveGamepadForProfile(gamepadStore, activeProfileIdx),
    [gamepadStore, activeProfileIdx]
  );
  const gamepadConfigRef = useRef(gamepadConfig);
  gamepadConfigRef.current = gamepadConfig;
  const gamepadLiveEnabledRef = useRef(false);
  const applyGamepadForProfileRef = useRef<
    (profileIdx: number, opts?: { reason?: 'connect' | 'switch'; isSimulator?: boolean }) => void
  >(() => {});

  const [realGamepadHotkey, setRealGamepadHotkeyState] = useState<GamepadHotkey | null>(() => {
    try {
      const raw = localStorage.getItem('gauss-gamepad-hotkey');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GamepadHotkey>;
        if (typeof parsed.vk === 'number' && parsed.vk > 0 && typeof parsed.label === 'string') {
          return { vk: parsed.vk, mods: Number(parsed.mods) || 0, label: parsed.label };
        }
      }
    } catch {
      // ignore
    }
    return null;
  });
  const gamepadHotkey =
    isDemoActive && demoSandbox ? demoSandbox.gamepadPrefs.hotkey : realGamepadHotkey;
  const [realGamepadOsdEnabled, setRealGamepadOsdEnabledState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('gauss-gamepad-osd');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const gamepadOsdEnabled =
    isDemoActive && demoSandbox ? demoSandbox.gamepadPrefs.osdEnabled : realGamepadOsdEnabled;
  const gamepadOsdRef = useRef(gamepadOsdEnabled);
  gamepadOsdRef.current = gamepadOsdEnabled;
  const gamepadPresetRef = useRef(gamepadPresetName);
  gamepadPresetRef.current = gamepadPresetName;

  const [realGamepadChimeEnabled, setRealGamepadChimeEnabledState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('gauss-gamepad-chime');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const gamepadChimeEnabled =
    isDemoActive && demoSandbox ? demoSandbox.gamepadPrefs.chimeEnabled : realGamepadChimeEnabled;
  const gamepadChimeRef = useRef(gamepadChimeEnabled);
  gamepadChimeRef.current = gamepadChimeEnabled;

  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reduceMotion);
  }, [reduceMotion]);

  useEffect(() => {
    if (!appKeyGuard) return;
    const isTextEditable = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type?.toLowerCase() ?? 'text';
        return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file'].includes(
          type
        );
      }
      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Tab' && e.code !== 'Space') {
        return;
      }
      if (isTextEditable(e.target)) return;
      if (e.code === 'Space' && document.querySelector('[role="listbox"]') !== null) return;
      e.preventDefault();
    };

    const onPointerUp = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const interactive = target?.closest(
        'button, [role="button"], [role="combobox"], input[type="range"], input[type="checkbox"]'
      ) as HTMLElement | null;
      if (!interactive) return;
      window.setTimeout(() => {
        const active = document.activeElement as HTMLElement | null;
        if (active && !isTextEditable(active)) {
          active.blur();
        }
      }, 0);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerup', onPointerUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerup', onPointerUp, true);
    };
  }, [appKeyGuard]);

  // Track real OS keydown/keyup events from the keyboard so visualizers reflect actual hardware actuation
  const isHardwareConnected = Boolean(snapshot && snapshot.info.protocolType !== 'simulator');
  useEffect(() => {
    if (!isHardwareConnected) {
      setOsPressedCodes((prev) => (prev.size === 0 ? prev : new Set()));
      return;
    }
    const clearPressed = () => {
      setOsPressedCodes((prev) => (prev.size === 0 ? prev : new Set()));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.code) return;
      setOsPressedCodes((prev) => {
        if (prev.has(e.code)) return prev;
        const next = new Set(prev);
        next.add(e.code);
        return next;
      });
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!e.code) return;
      setOsPressedCodes((prev) => {
        if (!prev.has(e.code)) return prev;
        const next = new Set(prev);
        next.delete(e.code);
        return next;
      });
    };
    const onFocus = () => setWindowFocused(true);
    const onBlur = () => {
      setWindowFocused(false);
      clearPressed();
    };
    const onVisibilityChange = () => {
      if (document.hidden) clearPressed();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isHardwareConnected]);

  const flashStatus = useCallback((msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg((prev) => (prev === msg ? null : prev)), 2500);
  }, []);

  const stopLiveTimers = useCallback(async () => {
    if (adcTimerRef.current !== null) {
      window.clearInterval(adcTimerRef.current);
      adcTimerRef.current = null;
    }
    setAdcPolling(false);
    if (transportRef.current?.isConnected && streamEnabled) {
      try {
        await transportRef.current.setLiveTravelStream(false);
      } catch {
        // ignore
      }
    }
    setStreamEnabled(false);
  }, [streamEnabled]);

  useEffect(() => {
    return () => {
      if (adcTimerRef.current !== null) window.clearInterval(adcTimerRef.current);
      if (pendingKeyTimerRef.current !== null) window.clearTimeout(pendingKeyTimerRef.current);
    };
  }, []);

  const lightingRef = useRef<ProfileLighting>({ enabled: false, slots: {} });
  const [profileLighting, setProfileLighting] = useState(false);

  const setLightingStore = (next: ProfileLighting) => {
    lightingRef.current = next;
    setProfileLighting(next.enabled);
  };

  const persistLighting = (next: ProfileLighting, snap: KeyboardSnapshot) => {
    const tr = transportRef.current;
    if (!tr || snapshotRef.current?.info.deviceId !== snap.info.deviceId) return;
    setLightingStore(next);
    void saveLighting(next, tr, snap, getBoardKeysForSnapshot(snap)).catch(() =>
      setError('Could not save profile lighting. Check local storage and your Gauss Helper version.')
    );
  };

  // Only successful edits update the slot. Reading shared LEDs during a switch must never save them.
  const rememberLighting = (snap: KeyboardSnapshot) => {
    const store = lightingRef.current;
    if (!store.enabled || snap.rgb.mode === 21 || snap.rgb.mode === 22) return;
    const slot = snap.settings.profile;
    const lighting = captureLighting(snap, hasNativeBackend() ? profileIndicatorRef.current : undefined);
    if (lighting.rgb.mode !== 13 && store.slots[slot]) {
      lighting.perKeyRgb = store.slots[slot].perKeyRgb;
    }
    persistLighting({ enabled: true, slots: { ...store.slots, [slot]: lighting } }, snap);
  };

  const applySlotLighting = async (tr: KeyboardTransport, current: KeyboardSnapshot) => {
    const slot = current.settings.profile;
    const saved = lightingRef.current.slots[slot];
    if (!lightingRef.current.enabled || !saved) return current;
    const cfg = profileIndicatorRef.current;
    try {
      if (hasNativeBackend() && cfg.enabled && !tr.isSimulator) {
        const off = saved.ledPowerOff || saved.rgb.mode === 0;
        const next = indicatorForLighting(cfg, saved);
        let target = saved;
        if (off || saved.rgb.mode === 1 || saved.rgb.mode === 13) {
          const keys = getBoardKeysForSnapshot(current);
          const base = resolveBasePerKeyMap(next, saved.perKeyRgb, keys, current.info.capabilities?.rgbCommonColor);
          const { colors } = composePerKeyWithIndicator(
            base, next, slot, current.keymaps, profileLibraryRef.current, keys, current.info.deviceId
          );
          target = {
            ...saved, ledPowerOff: false, perKeyRgb: colors,
            rgb: saved.rgb.mode === 13 ? saved.rgb : {
              ...saved.rgb, mode: 13, direction: 0, brightness: saved.rgb.brightness || 3,
            },
          };
        }
        // An animation pauses the indicator. Keep this slot's paint for a switch back to Custom.
        const restored = await restoreProfileLighting(tr, current, target);
        commitProfileIndicator(() => next);
        return restored;
      }
      return await restoreProfileLighting(tr, current, saved);
    } catch (err) {
      setError(`Could not restore P${slot + 1} lighting: ${err instanceof Error ? err.message : err}`);
      return tr.readFullSnapshot().catch(() => current);
    }
  };

  const handleToggleProfileLighting = async () => {
    const snap = snapshotRef.current;
    const tr = transportRef.current;
    if (!tr?.isConnected || !snap || busyRef.current) return;
    const store = lightingRef.current;
    const base = captureLighting(snap, hasNativeBackend() ? profileIndicatorRef.current : undefined);
    const next = toggleLighting(store, snap, base);
    persistLighting(next, snap);
    if (next.enabled && store.slots[snap.settings.profile]) {
      setBusyTask('Restoring lighting…');
      try {
        const restored = await applySlotLighting(tr, snap);
        snapshotRef.current = restored;
        setSnapshot(restored);
      } finally {
        setBusyTask(null);
      }
    }
  };

  const readSwitchedProfile = async (transport: KeyboardTransport, requestedSlot?: number) => {
    const previous = snapshotRef.current;
    const current = await transport.readFullSnapshot();
    const slot = current.settings.profile;
    if (
      transport !== transportRef.current || !transport.isConnected ||
      previous?.info.deviceId !== current.info.deviceId || previous.settings.profile === slot ||
      (requestedSlot === undefined ? busyRef.current : requestedSlot !== slot)
    ) return current;
    return applySlotLighting(transport, current);
  };

  const connectWith = async (transport: KeyboardTransport) => {
    setError(null);
    setBusyTask('Connecting…');
    try {
      clearPendingKeyWrites();
      await stopLiveTimers();
      if (transportRef.current?.isConnected) {
        await transportRef.current.disconnect();
      }
      transport.onPacketLog((entry) => {
        setLogs((prev) => [entry, ...prev].slice(0, 600));
      });
      transport.onHardwareEvent((ev) => {
        if (ev.kind === 'fnLayer') {
          setSnapshot((prev) =>
            prev
              ? { ...prev, settings: { ...prev.settings, activeFnLayer: ev.activeFnLayer } }
              : prev
          );
          setActiveLayer((prevLayer) =>
            prevLayer === 'fn1' || prevLayer === 'fn2'
              ? ev.activeFnLayer === 0
                ? 'fn1'
                : 'fn2'
              : prevLayer
          );
          flashStatus(`Keyboard switched to Fn Layer ${ev.activeFnLayer + 1}`);
        } else if (ev.kind === 'winLock') {
          setSnapshot((prev) =>
            prev ? { ...prev, settings: { ...prev.settings, winLock: ev.winLock } } : prev
          );
          flashStatus(`Win Lock ${ev.winLock ? 'ON' : 'OFF'} (hardware)`);
        } else if (ev.kind === 'rgbMode') {
          if (ev.mode !== 13) setPaintBrushActive(false);
          setSnapshot((prev) => (prev ? { ...prev, rgb: { ...prev.rgb, mode: ev.mode } } : prev));
        } else if (ev.kind === 'rgbBrightness') {
          setSnapshot((prev) =>
            prev ? { ...prev, rgb: { ...prev.rgb, brightness: ev.brightness } } : prev
          );
        } else if (ev.kind === 'rgbSpeed') {
          setSnapshot((prev) => (prev ? { ...prev, rgb: { ...prev.rgb, speed: ev.speed } } : prev));
        } else if (ev.kind === 'rgbColorPreset') {
          setSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  rgb: { ...prev.rgb, colorPreset: ev.colorPreset, direction: ev.direction },
                }
              : prev
          );
        } else if (ev.kind === 'osMode') {
          setSnapshot((prev) =>
            prev ? { ...prev, settings: { ...prev.settings, osMode: ev.osMode } } : prev
          );
          void (async () => {
            if (!transportRef.current?.isConnected) return;
            try {
              const fnLayers = snapshotRef.current?.info.capabilities?.fnLayerCount ?? 2;
              const fn1 = await transportRef.current.readKeymapLayer(0, ev.osMode, 'fn1');
              const fn2 =
                fnLayers >= 2
                  ? await transportRef.current.readKeymapLayer(0, ev.osMode, 'fn2')
                  : {};
              setSnapshot((prev) =>
                prev ? { ...prev, keymaps: { ...prev.keymaps, fn1, fn2 } } : prev
              );
            } catch {
              // ignore
            }
          })();
          flashStatus(`Keyboard switched to ${ev.osMode.toUpperCase()} mode`);
        } else if (ev.kind === 'profile' || ev.kind === 'sysSync') {
          void (async () => {
            if (!transportRef.current?.isConnected) return;
            try {
              if (ev.kind === 'profile') {
                // Allow AT32F405 flash commit (~70 ms) to settle before reading the new profile
                await new Promise((r) => window.setTimeout(r, 85));
                if (!transportRef.current?.isConnected) return;
              }
              const prevProfile = snapshotRef.current?.settings.profile;
              const refreshed = await readSwitchedProfile(transport);
              hydratedDksKeysRef.current.clear();
              for (const cfg of Object.values(refreshed.keys)) {
                if (cfg.mode === 2) {
                  hydratedDksKeysRef.current.add(`${refreshed.settings.profile}:${cfg.keyIdx}`);
                }
              }
              setSnapshot(refreshed);
              if (ev.kind === 'profile' || refreshed.settings.profile !== prevProfile) {
                void syncAutoProfileActiveProfile(
                  refreshed.settings.profile,
                  ev.kind === 'profile'
                );
                applyGamepadForProfileRef.current(refreshed.settings.profile, {
                  reason: 'switch',
                });
                if (hasNativeBackend() && profileIndicatorRef.current.enabled) {
                  await applyProfileIndicatorRef.current(profileIndicatorRef.current, refreshed, {
                    quiet: true,
                  });
                }
              }
              if (ev.kind === 'profile') {
                flashStatus(`Keyboard switched to Profile ${ev.profile + 1}`);
              }
            } catch {
              // ignore
            }
          })();
        }
      });
      await transport.connect();
      transportRef.current = transport;
      setBusyTask('Reading keyboard…');
      const snap = await transport.readFullSnapshot();
      try {
        const saved = await loadLighting(snap.info.deviceId, transport.isSimulator);
        setLightingStore(saved);
        if (saved.enabled && hasNativeBackend() && !transport.isSimulator) {
          await saveLighting(saved, transport, snap, getBoardKeysForSnapshot(snap));
        }
      } catch {
        setLightingStore({ enabled: false, slots: {} });
        setError('Could not load profile lighting. Check your Gauss version or local storage.');
      }
      if (transport.isSimulator) {
        const demoLayout =
          snap.info.layoutMode === 'matrix-fallback'
            ? (resolveRongyuanBoardLayout(snap.info.keyLayout, snap.slots) ?? getMod007V509Layout())
            : getMod007V509Layout();
        const sb = createDemoSandboxState(snap, demoLayout);
        demoSandboxRef.current = sb;
        setDemoSandbox(sb);
        setDemoInteractiveInput(false);
        transport.setDemoInteractiveMode?.(false);
      } else {
        demoSandboxRef.current = null;
        setDemoSandbox(null);
        setDemoInteractiveInput(false);
      }
      setSnapshot(snap);
      if (!snap.info.capabilities?.screen) {
        setActiveTab((prev) => (prev === 'screen' ? 'performance' : prev));
      }
      if (batteryUnsubRef.current) {
        batteryUnsubRef.current();
        batteryUnsubRef.current = null;
      }
      setBatteryStatus(null);
      lowBatteryNotifiedRef.current = false;

      const handleBatteryUpdate = (st: BatteryStatus) => {
        setBatteryStatus(st);
        if (st.online && st.level !== null) {
          if (st.level < 15 && !lowBatteryNotifiedRef.current) {
            lowBatteryNotifiedRef.current = true;
            void showOsdToast(
              'Low Battery',
              `${snap.info.productName} · ${st.level}% remaining`,
              false,
              'battery',
              `${st.level}%`
            );
          } else if (st.level >= 20) {
            lowBatteryNotifiedRef.current = false;
          }
        }
      };

      if (transport.onBatteryChange) {
        batteryUnsubRef.current = transport.onBatteryChange(handleBatteryUpdate);
      }
      if (transport.getBatteryStatus) {
        void transport
          .getBatteryStatus()
          .then((st) => {
            if (st) handleBatteryUpdate(st);
          })
          .catch(() => {});
      }

      if (!transport.isSimulator && hasNativeBackend() && profileIndicatorRef.current.enabled) {
        const saved = lightingRef.current.slots[snap.settings.profile];
        if (lightingRef.current.enabled && saved) {
          // A background switch may already have painted this slot while the UI was closed.
          commitProfileIndicator((cfg) => indicatorForLighting(cfg, saved));
        } else {
          void applyProfileIndicatorRef.current(profileIndicatorRef.current, snap, { quiet: true });
        }
      }
      setActiveLayer('base');
      history.clearHardware();
      screenLanguageRef.current = null;
      setMacroSlots({});
      hydratedDksKeysRef.current.clear();
      for (const cfg of Object.values(snap.keys)) {
        if (cfg.mode === 2) {
          hydratedDksKeysRef.current.add(`${snap.settings.profile}:${cfg.keyIdx}`);
        }
      }
      const isWirelessConn =
        snap.info.connectionType === '24g' || snap.info.connectionType === 'bt';
      if (!isWirelessConn) {
        try {
          await transport.setLiveTravelStream(true, (ev) => handleIncomingTravel(ev, true));
          setStreamEnabled(true);
        } catch {
          setStreamEnabled(false);
        }
      } else {
        setStreamEnabled(false);
      }
      flashStatus(
        transport.isSimulator
          ? 'Demo Mode active — all controls & live travel ready'
          : `Connected to ${snap.info.productName} (${snap.info.firmwareVersion})`
      );
      applyGamepadForProfileRef.current(snap.settings.profile, {
        reason: 'connect',
        isSimulator: transport.isSimulator,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const connectAuto = async (target?: { targetPath?: string; webHidDevice?: HIDDevice }) => {
    setError(null);
    setBusyTask('Connecting…');
    try {
      const transport = await connectKeyboardAuto({
        includeExperimental: experimentalBoards,
        targetPath: target?.targetPath,
        webHidDevice: target?.webHidDevice,
      });
      await connectWith(transport);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusyTask(null);
    }
  };

  const connectRecognizedDevice = (device: RecognizedDevice) => {
    void connectAuto({
      targetPath: device.path,
      webHidDevice: device.webDevice,
    });
  };

  // Opt-in Interactive Keyboard mode for Demo Mode (OFF by default — never silently reads real keyboard)
  useEffect(() => {
    const tr = transportRef.current;
    if (!isDemoActive || !tr?.isSimulator) return;
    tr.setDemoInteractiveMode?.(demoInteractiveInput);
    if (!demoInteractiveInput) return;

    const codeToKeyIdx = new Map<string, number>();
    for (const k of activeBoardLayout.keys) {
      if (k.domCode) codeToKeyIdx.set(k.domCode, k.keyIdx);
    }

    const isEditableTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    const heldKeys = new Set<number>();
    const releaseAll = () => {
      for (const idx of heldKeys) {
        transportRef.current?.setDemoKeyPressed?.(idx, false);
      }
      heldKeys.clear();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || isEditableTarget(e.target)) return;
      const idx = codeToKeyIdx.get(e.code);
      if (idx === undefined) return;
      heldKeys.add(idx);
      transportRef.current?.setDemoKeyPressed?.(idx, true);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const idx = codeToKeyIdx.get(e.code);
      if (idx === undefined) return;
      heldKeys.delete(idx);
      transportRef.current?.setDemoKeyPressed?.(idx, false);
    };

    const onVisibilityChange = () => {
      if (document.hidden) releaseAll();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      releaseAll();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isDemoActive, demoInteractiveInput, activeBoardLayout]);

  const handleResetDemoSandbox = useCallback(async () => {
    const tr = transportRef.current;
    if (!tr?.isSimulator || busy) return;
    setBusyTask('Resetting demo…');
    try {
      await tr.factoryReset();
      const freshSnap = await tr.readFullSnapshot();
      const freshLayout =
        freshSnap.info.layoutMode === 'matrix-fallback'
          ? (resolveRongyuanBoardLayout(freshSnap.info.keyLayout, freshSnap.slots) ?? getMod007V509Layout())
          : getMod007V509Layout();
      const sb = createDemoSandboxState(freshSnap, freshLayout);
      demoSandboxRef.current = sb;
      setDemoSandbox(sb);
      setDemoInteractiveInput(false);
      tr.setDemoInteractiveMode?.(false);
      setLightingStore({ enabled: false, slots: {} });
      setSnapshot(freshSnap);
      setActiveLayer('base');
      history.clearAll();
      screenLanguageRef.current = null;
      setMacroSlots({});
      clearLiveTravel();
      flashStatus('Demo sandbox reset to defaults');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  }, [busy, clearLiveTravel, flashStatus]);

  const handleDisconnect = async () => {
    setBusyTask('Disconnecting…');
    try {
      clearPendingKeyWrites();
      if (gamepadLiveEnabledRef.current) {
        gamepadLiveEnabledRef.current = false;
        const off = { ...gamepadConfigRef.current, enabled: false };
        await gamepadConfigure(off).catch(() => {});
      }
      await stopLiveTimers();
      if (batteryUnsubRef.current) {
        batteryUnsubRef.current();
        batteryUnsubRef.current = null;
      }
      setBatteryStatus(null);
      lowBatteryNotifiedRef.current = false;
      await transportRef.current?.disconnect();
      transportRef.current = null;
      demoSandboxRef.current = null;
      setDemoSandbox(null);
      setDemoInteractiveInput(false);
      setSnapshot(null);
      clearLiveTravel();
      setLiveAdc({});
      setMacroSlots({});
      history.clearHardware();
      screenLanguageRef.current = null;
      hydratedDksKeysRef.current.clear();
    } finally {
      setBusyTask(null);
    }
  };

  const handleRefresh = async () => {
    if (!transportRef.current?.isConnected || busy || keyWriteToast !== null) return;
    setBusyTask('Syncing…');
    setError(null);
    try {
      await flushPendingKeyWrites();
      const current = await transportRef.current.readFullSnapshot();
      const snap = current.settings.profile !== snapshotRef.current?.settings.profile
        ? await applySlotLighting(transportRef.current, current)
        : current;
      setSnapshot(snap);
      setActiveLayer('base');
      history.clearHardware();
      screenLanguageRef.current = null;
      setMacroSlots({});
      hydratedDksKeysRef.current.clear();
      for (const cfg of Object.values(snap.keys)) {
        if (cfg.mode === 2) {
          hydratedDksKeysRef.current.add(`${snap.settings.profile}:${cfg.keyIdx}`);
        }
      }
      flashStatus('Synced settings from keyboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const keyWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const keyWriteInFlightRef = useRef(0);
  const pendingKeyWritesRef = useRef<Map<number, { base: KeyHallConfig; next: KeyHallConfig }>>(
    new Map()
  );
  const pendingKeyTimerRef = useRef<number | null>(null);
  const pendingKeyWaitersRef = useRef<(() => void)[]>([]);
  const flushAfterInFlightRef = useRef(false);

  const clearPendingKeyWrites = useCallback(() => {
    if (pendingKeyTimerRef.current !== null) {
      window.clearTimeout(pendingKeyTimerRef.current);
      pendingKeyTimerRef.current = null;
    }
    flushAfterInFlightRef.current = false;
    pendingKeyWritesRef.current.clear();
    const waiters = pendingKeyWaitersRef.current.splice(0);
    for (const resolve of waiters) resolve();
  }, []);

  const startPendingKeyWriteBatch = useCallback((): Promise<void> => {
    if (pendingKeyTimerRef.current !== null) {
      window.clearTimeout(pendingKeyTimerRef.current);
      pendingKeyTimerRef.current = null;
    }
    flushAfterInFlightRef.current = false;

    const entries = Array.from(pendingKeyWritesRef.current.entries()).map(([keyIdx, pair]) => ({
      keyIdx,
      base: pair.base,
      next: pair.next,
    }));
    pendingKeyWritesRef.current.clear();
    const waiters = pendingKeyWaitersRef.current.splice(0);
    const transport = transportRef.current;

    if (entries.length === 0 || !transport) {
      for (const resolve of waiters) resolve();
      if (keyWriteInFlightRef.current === 0) {
        setKeyWriteToast(null);
      }
      return keyWriteQueueRef.current;
    }

    keyWriteInFlightRef.current += 1;
    busyRef.current = true;
    setKeyWriteToast(
      entries.length > 1 ? `Writing ${entries.length} keys…` : 'Writing key config…'
    );

    const snapAtStart = snapshotRef.current;
    const batchProfile = snapAtStart?.settings.profile;
    const batchDeviceId = snapAtStart?.info.deviceId;
    const historyEntries = entries.map((e) => ({
      keyIdx: e.keyIdx,
      base: structuredClone(e.base),
      next: structuredClone(e.next),
    }));

    const applyHallEntries = async (
      list: { keyIdx: number; base: KeyHallConfig; next: KeyHallConfig }[]
    ) => {
      const tr = transportRef.current;
      if (!tr?.isConnected) return;
      await tr.writeKeyHallBatch(list);
      setSnapshot((prev) => {
        if (!prev) return prev;
        const updatedKeys = { ...prev.keys };
        for (const item of list) {
          updatedKeys[item.keyIdx] = structuredClone(item.next);
        }
        const nextSnap = { ...prev, keys: updatedKeys };
        snapshotRef.current = nextSnap;
        return nextSnap;
      });
    };

    const job = keyWriteQueueRef.current
      .catch(() => {})
      .then(async () => {
        await transport.writeKeyHallBatch(entries);
        const label =
          historyEntries.length === 1
            ? `Update ${formatAkkoKeycode(
                activeBoardLayout.keyByIdx.get(historyEntries[0].keyIdx)?.defaultCode ?? 0,
                osLayout.layoutMap
              ) || `Key ${historyEntries[0].keyIdx}`} config`
            : `Update ${historyEntries.length} keys config`;
        history.push({
          label,
          scope: 'hardware',
          deviceId: batchDeviceId,
          profile: batchProfile,
          undo: async () => {
            await applyHallEntries(
              historyEntries.map((e) => ({ keyIdx: e.keyIdx, base: e.next, next: e.base }))
            );
          },
          redo: async () => {
            await applyHallEntries(historyEntries);
          },
        });
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
        setSnapshot((prev) => {
          if (!prev) return prev;
          const rolledBack = { ...prev.keys };
          for (const entry of entries) {
            if (rolledBack[entry.keyIdx] === entry.next) {
              rolledBack[entry.keyIdx] = entry.base;
            }
          }
          return { ...prev, keys: rolledBack };
        });
      })
      .finally(() => {
        keyWriteInFlightRef.current = Math.max(0, keyWriteInFlightRef.current - 1);
        for (const resolve of waiters) resolve();
        if (keyWriteInFlightRef.current === 0) {
          if (flushAfterInFlightRef.current && pendingKeyWritesRef.current.size > 0) {
            flushAfterInFlightRef.current = false;
            void startPendingKeyWriteBatch();
          } else if (pendingKeyWritesRef.current.size === 0) {
            setKeyWriteToast(null);
          }
        }
      });

    keyWriteQueueRef.current = job;
    return job;
  }, []);

  const flushPendingKeyWrites = useCallback(async (): Promise<void> => {
    while (transportRef.current) {
      if (keyWriteInFlightRef.current > 0) {
        await keyWriteQueueRef.current.catch(() => {});
        continue;
      }
      if (pendingKeyWritesRef.current.size > 0) {
        await startPendingKeyWriteBatch().catch(() => {});
        continue;
      }
      break;
    }
  }, [startPendingKeyWriteBatch]);
  flushPendingKeyWritesRef.current = flushPendingKeyWrites;

  const handleUpdateKeys = (
    indices: number[],
    patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>
  ): Promise<void> => {
    const transport = transportRef.current;
    const currentSnap = snapshotRef.current;
    if (!transport || !currentSnap || indices.length === 0) return Promise.resolve();

    const baseKeys = currentSnap.keys;
    const nextKeys = { ...baseKeys };
    let changed = false;
    for (const idx of indices) {
      const prevCfg = baseKeys[idx];
      if (!prevCfg) continue;
      const merged: KeyHallConfig = { ...prevCfg, ...patch };
      nextKeys[idx] = merged;
      const existing = pendingKeyWritesRef.current.get(idx);
      if (existing) {
        existing.next = merged;
      } else {
        pendingKeyWritesRef.current.set(idx, { base: prevCfg, next: merged });
      }
      changed = true;
    }
    if (!changed) return Promise.resolve();

    const nextSnap = { ...currentSnap, keys: nextKeys };
    snapshotRef.current = nextSnap;
    setSnapshot(nextSnap);
    setError(null);
    busyRef.current = true;
    const pendingCount = pendingKeyWritesRef.current.size;
    setKeyWriteToast(pendingCount > 1 ? `Writing ${pendingCount} keys…` : 'Writing key config…');

    if (pendingKeyTimerRef.current !== null) {
      window.clearTimeout(pendingKeyTimerRef.current);
    }
    const waiter = new Promise<void>((resolve) => {
      pendingKeyWaitersRef.current.push(resolve);
    });
    pendingKeyTimerRef.current = window.setTimeout(() => {
      pendingKeyTimerRef.current = null;
      if (keyWriteInFlightRef.current > 0) {
        // Keep coalescing until the in-flight verified write completes
        flushAfterInFlightRef.current = true;
        return;
      }
      void startPendingKeyWriteBatch();
    }, 200);

    return waiter;
  };

  const handleUpdateSettings = async (next: DeviceSettings) => {
    const snap = snapshotRef.current;
    if (!transportRef.current || !snap) return;
    const prevSettings = structuredClone(snap.settings);
    const nextSettings = structuredClone(next);
    const osChanged = nextSettings.osMode !== prevSettings.osMode;
    setBusyTask('Writing settings…');
    setError(null);
    try {
      await transportRef.current.setKeyboardSettings(nextSettings);
      let nextKeymaps = snap.keymaps;
      if (osChanged) {
        setBusyTask(`Reading ${nextSettings.osMode.toUpperCase()} Fn layers…`);
        const fnLayers = snap.info.capabilities?.fnLayerCount ?? 2;
        const fn1 = await transportRef.current.readKeymapLayer(
          nextSettings.profile,
          nextSettings.osMode,
          'fn1'
        );
        const fn2 =
          fnLayers >= 2
            ? await transportRef.current.readKeymapLayer(
                nextSettings.profile,
                nextSettings.osMode,
                'fn2'
              )
            : snap.keymaps.fn2;
        nextKeymaps = { ...snap.keymaps, fn1, fn2 };
      }
      const updated = { ...snap, settings: nextSettings, keymaps: nextKeymaps };
      snapshotRef.current = updated;
      setSnapshot(updated);
      history.push({
        label: 'Update keyboard settings',
        scope: 'hardware',
        deviceId: snap.info.deviceId,
        profile: snap.settings.profile,
        undo: () => handleUpdateSettings(prevSettings),
        redo: () => handleUpdateSettings(nextSettings),
      });
      flashStatus('Saved keyboard settings');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const disableProfileIndicatorForModeSwitch = async (snap: KeyboardSnapshot) => {
    if (!hasNativeBackend() || !profileIndicatorRef.current.enabled) {
      return { disabled: false, restoredPerKey: snap.perKeyRgb };
    }
    setPickingIndicatorKey(false);
    const prevCfg = profileIndicatorRef.current;
    const nextCfg = commitProfileIndicator((prev) => ({
      ...prev,
      enabled: false,
      backgroundOrigin: undefined,
      savedPerKeyCustom: undefined,
    }));
    const hasSavedPerKey =
      Boolean(prevCfg.savedPerKeyCustom && Object.keys(prevCfg.savedPerKeyCustom).length > 0);
    const restoredPerKey = hasSavedPerKey
      ? structuredClone(prevCfg.savedPerKeyCustom!)
      : snap.perKeyRgb;
    if (transportRef.current?.isConnected && hasSavedPerKey) {
      await transportRef.current.writePerKeyRgb(restoredPerKey, 0);
    }
    if (helperConnected) {
      const boardKeys = getBoardKeysForSnapshot(snap);
      void syncHelperProfileIndicator(
        buildHelperIndicatorSyncPayload(
          nextCfg,
          restoredPerKey,
          snap.keymaps,
          profileLibraryRef.current,
          boardKeys,
          snap.info.deviceId
        )
      );
    }
    return { disabled: true, restoredPerKey };
  };

  const handleUpdatePowerFlags = async (ledPowerOff: boolean, winLock: boolean) => {
    const snap = snapshotRef.current;
    if (!transportRef.current || !snap) return;
    const prevLedOff = snap.settings.ledPowerOff;
    const prevWinLock = snap.settings.winLock;
    const prevInd = structuredClone(profileIndicatorRef.current);
    const prevPerKey = structuredClone(snap.perKeyRgb);
    if (ledPowerOff) setPaintBrushActive(false);
    setBusyTask('Writing LED power flag…');
    setError(null);
    try {
      const turningOffFromPerKey =
        ledPowerOff &&
        !prevLedOff &&
        snap.rgb.mode === 13 &&
        hasNativeBackend() &&
        profileIndicatorRef.current.enabled;
      const { disabled: indicatorTurnedOff, restoredPerKey } = turningOffFromPerKey
        ? await disableProfileIndicatorForModeSwitch(snap)
        : { disabled: false, restoredPerKey: snap.perKeyRgb };
      await transportRef.current.setPowerFlags(ledPowerOff, winLock);
      const updated = {
        ...snap,
        perKeyRgb: restoredPerKey,
        settings: { ...snap.settings, ledPowerOff, winLock },
      };
      snapshotRef.current = updated;
      setSnapshot(updated);
      if (ledPowerOff !== prevLedOff) rememberLighting(updated);
      const label =
        winLock !== prevWinLock
          ? `${winLock ? 'Enable' : 'Disable'} Win Lock`
          : `${ledPowerOff ? 'Turn off' : 'Turn on'} keyboard LEDs`;
      history.push({
        label,
        scope: 'hardware',
        deviceId: snap.info.deviceId,
        profile: snap.settings.profile,
        undo: async () => {
          await handleUpdatePowerFlags(prevLedOff, prevWinLock);
          if (indicatorTurnedOff && prevInd.enabled) {
            const latest = snapshotRef.current;
            const restoredInd = commitProfileIndicator(() => structuredClone(prevInd));
            if (latest && transportRef.current?.isConnected) {
              await transportRef.current.writePerKeyRgb(prevPerKey, 0);
              const nextSnap = { ...latest, perKeyRgb: structuredClone(prevPerKey) };
              snapshotRef.current = nextSnap;
              setSnapshot(nextSnap);
              await applyProfileIndicatorToHardware(restoredInd, nextSnap, { quiet: true });
            }
          }
        },
        redo: () => handleUpdatePowerFlags(ledPowerOff, winLock),
      });
      flashStatus(
        indicatorTurnedOff
          ? 'Lights Off — Profile Indicator LED turned off'
          : `LED Power Cut ${ledPowerOff ? 'ON' : 'OFF'}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleUpdatePollingRate = async (code: number) => {
    const snap = snapshotRef.current;
    if (!transportRef.current || !snap) return;
    const prevCode = snap.settings.pollingRateCode;
    if (prevCode === code) return;
    setBusyTask('Writing polling rate…');
    setError(null);
    try {
      await transportRef.current.setPollingRate(code);
      const updated = {
        ...snap,
        settings: { ...snap.settings, pollingRateCode: code },
      };
      snapshotRef.current = updated;
      setSnapshot(updated);
      const hz = POLLING_RATES.find((p) => p.code === code)?.hz ?? 8000;
      history.push({
        label: `Set polling rate to ${hz} Hz`,
        scope: 'hardware',
        deviceId: snap.info.deviceId,
        profile: snap.settings.profile,
        undo: () => handleUpdatePollingRate(prevCode),
        redo: () => handleUpdatePollingRate(code),
      });
      flashStatus(`Polling rate set to ${hz} Hz`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleOptimizeV509 = async () => {
    const snap = snapshotRef.current;
    if (!transportRef.current || !snap) return;
    const prevSettings = structuredClone(snap.settings);
    const prevInd = structuredClone(profileIndicatorRef.current);
    const prevPerKey = structuredClone(snap.perKeyRgb);
    setBusyTask('Applying competitive tune…');
    setError(null);
    try {
      const caps = snap.info.capabilities;
      const isUsb = (snap.info.connectionType ?? 'usb') === 'usb';
      const canPollRate = caps?.supportsPollingRate !== false && isUsb;
      const canFalsetouch = caps?.supportsFalsetouchGuard !== false;
      const canRtStab = caps?.supportsRtStabilizer !== false;
      const nextSettings: DeviceSettings = {
        ...snap.settings,
        ...(canPollRate ? { pollingRateCode: 0 } : {}),
        ...(canFalsetouch ? { antiJitter: false } : {}),
        ...(canRtStab ? { stabilizerLevel: 0 } : {}),
        ledPowerOff: true,
      };
      const turningOffFromPerKey =
        !snap.settings.ledPowerOff &&
        snap.rgb.mode === 13 &&
        hasNativeBackend() &&
        profileIndicatorRef.current.enabled;
      const { disabled: indicatorTurnedOff, restoredPerKey } = turningOffFromPerKey
        ? await disableProfileIndicatorForModeSwitch(snap)
        : { disabled: false, restoredPerKey: snap.perKeyRgb };
      setPaintBrushActive(false);
      if (canPollRate) {
        await transportRef.current.setPollingRate(0);
      }
      if (canFalsetouch || canRtStab) {
        await transportRef.current.setKeyboardSettings(nextSettings);
      }
      await transportRef.current.setPowerFlags(true, snap.settings.winLock);
      const updated = { ...snap, perKeyRgb: restoredPerKey, settings: nextSettings };
      snapshotRef.current = updated;
      setSnapshot(updated);
      rememberLighting(updated);
      history.push({
        label: 'Apply Max Competitive preset',
        scope: 'hardware',
        deviceId: snap.info.deviceId,
        profile: snap.settings.profile,
        undo: async () => {
          const tr = transportRef.current;
          const latest = snapshotRef.current;
          if (!tr?.isConnected || !latest) return;
          setBusyTask('Reverting competitive preset…');
          try {
            if (canPollRate) await tr.setPollingRate(prevSettings.pollingRateCode);
            if (canFalsetouch || canRtStab) await tr.setKeyboardSettings(prevSettings);
            await tr.setPowerFlags(prevSettings.ledPowerOff, prevSettings.winLock);
            let nextPerKey = latest.perKeyRgb;
            if (indicatorTurnedOff && prevInd.enabled) {
              const restoredInd = commitProfileIndicator(() => structuredClone(prevInd));
              await tr.writePerKeyRgb(prevPerKey, 0);
              nextPerKey = structuredClone(prevPerKey);
              const s = { ...latest, settings: structuredClone(prevSettings), perKeyRgb: nextPerKey };
              snapshotRef.current = s;
              setSnapshot(s);
              await applyProfileIndicatorToHardware(restoredInd, s, { quiet: true });
            } else {
              const s = { ...latest, settings: structuredClone(prevSettings), perKeyRgb: nextPerKey };
              snapshotRef.current = s;
              setSnapshot(s);
            }
            if (snapshotRef.current) rememberLighting(snapshotRef.current);
          } finally {
            setBusyTask(null);
          }
        },
        redo: () => handleOptimizeV509(),
      });
      const appliedParts = [
        canPollRate ? '8K' : null,
        canRtStab ? 'RT Stabilizer OFF' : null,
        canFalsetouch ? 'Falsetouch Guard OFF' : null,
        'RGB OFF',
      ].filter(Boolean);
      flashStatus(`Applied Max Competitive preset (${appliedParts.join(' · ')})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleSwitchProfile = async (
    profile: number,
    opts?: { fromAutoSwitch?: boolean }
  ) => {
    if (!transportRef.current || !snapshot) return;
    const maxP = Math.max(1, Math.min(4, snapshot.info.capabilities?.maxProfiles ?? 4));
    const p = Math.max(0, Math.min(maxP - 1, profile & 3));
    const customName = autoProfileConfigRef.current.profileNames[p]?.trim();
    const label = customName ? `P${p + 1} · ${customName}` : `P${p + 1}`;
    setBusyTask(`Switching to ${label}…`);
    busyRef.current = true;
    setError(null);
    try {
      await flushPendingKeyWrites();
      await transportRef.current.setProfile(p);
      const refreshed = await readSwitchedProfile(transportRef.current, p);
      snapshotRef.current = refreshed;
      setSnapshot(refreshed);
      setActiveLayer('base');
      setMacroSlots({});
      hydratedDksKeysRef.current.clear();
      for (const cfg of Object.values(refreshed.keys)) {
        if (cfg.mode === 2) {
          hydratedDksKeysRef.current.add(`${refreshed.settings.profile}:${cfg.keyIdx}`);
        }
      }
      if (!opts?.fromAutoSwitch) {
        void syncAutoProfileActiveProfile(refreshed.settings.profile, true);
      }
      applyGamepadForProfileRef.current(refreshed.settings.profile, { reason: 'switch' });
      if (hasNativeBackend() && profileIndicatorRef.current.enabled) {
        await applyProfileIndicatorRef.current(profileIndicatorRef.current, refreshed, {
          quiet: true,
        });
      }
      flashStatus(`Switched to ${label}`);
    } catch (err) {
      if (opts?.fromAutoSwitch && snapshotRef.current) {
        void syncAutoProfileActiveProfile(snapshotRef.current.settings.profile, false);
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
      busyRef.current =
        keyWriteInFlightRef.current > 0 || pendingKeyWritesRef.current.size > 0;
      if (pendingAutoSwitchRef.current) {
        setTimeout(() => {
          const pending = pendingAutoSwitchRef.current;
          if (pending) {
            pendingAutoSwitchRef.current = null;
            dispatchAutoProfileSwitchRef.current(pending);
          }
        }, 0);
      }
    }
  };

  const handleSelectLayer = async (layer: KeymapLayerId) => {
    setActiveLayer(layer);
    if (!transportRef.current || !snapshot) return;
    if (snapshot.keymaps[layer]) return;
    setBusyTask(`Reading ${layer.toUpperCase()}…`);
    try {
      const loaded = await transportRef.current.readKeymapLayer(
        snapshot.settings.profile,
        snapshot.settings.osMode,
        layer
      );
      setSnapshot((prev) =>
        prev ? { ...prev, keymaps: { ...prev.keymaps, [layer]: loaded } } : prev
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleUpdateSideRgb = async (sideRgb: RgbSettings) => {
    const t = transportRef.current;
    const snap = snapshotRef.current;
    if (!t?.setSideRgb || !snap) return;
    const prevSide = snap.sideRgb ? { ...snap.sideRgb } : undefined;
    const nextSide = { ...sideRgb };
    setBusyTask('Updating side LED strip…');
    setError(null);
    try {
      await t.setSideRgb(nextSide);
      rememberLighting({ ...snap, sideRgb: nextSide });
      setSnapshot((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, sideRgb: nextSide };
        snapshotRef.current = updated;
        return updated;
      });
      if (prevSide) {
        history.push({
          label: 'Update side LED lighting',
          scope: 'hardware',
          deviceId: snap.info.deviceId,
          profile: snap.settings.profile,
          mergeKey: prevSide.mode === nextSide.mode ? 'sideRgb:adjust' : undefined,
          undo: () => handleUpdateSideRgb(prevSide),
          redo: () => handleUpdateSideRgb(nextSide),
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyTask(null);
    }
  };

  const handleSyncScreenClock = async () => {
    const t = transportRef.current;
    if (!t?.syncScreenClock) return;
    setBusyTask('Syncing keyboard clock…');
    setError(null);
    try {
      await t.syncScreenClock();
    } finally {
      setBusyTask(null);
    }
  };

  const handleSetScreenLanguage = async (isChinese: boolean) => {
    const t = transportRef.current;
    const snap = snapshotRef.current;
    if (!t?.setScreenLanguage) return;
    const prevLang = screenLanguageRef.current;
    setBusyTask('Updating screen language…');
    setError(null);
    try {
      await t.setScreenLanguage(isChinese);
      screenLanguageRef.current = isChinese;
      if (typeof prevLang === 'boolean' && prevLang !== isChinese && snap) {
        history.push({
          label: `Set screen language (${isChinese ? 'Chinese' : 'English'})`,
          scope: 'hardware',
          deviceId: snap.info.deviceId,
          profile: snap.settings.profile,
          undo: () => handleSetScreenLanguage(prevLang),
          redo: () => handleSetScreenLanguage(isChinese),
        });
      }
    } finally {
      setBusyTask(null);
    }
  };

  const handleSetScreenLanguageIndex = async (langIndex: number) => {
    const t = transportRef.current;
    const snap = snapshotRef.current;
    if (!t?.setScreenLanguageIndex) return;
    const prevLang = screenLanguageRef.current;
    setBusyTask('Updating screen language…');
    setError(null);
    try {
      await t.setScreenLanguageIndex(langIndex);
      screenLanguageRef.current = langIndex;
      if (typeof prevLang === 'number' && prevLang !== langIndex && snap) {
        history.push({
          label: 'Change screen language',
          scope: 'hardware',
          deviceId: snap.info.deviceId,
          profile: snap.settings.profile,
          undo: () => handleSetScreenLanguageIndex(prevLang),
          redo: () => handleSetScreenLanguageIndex(langIndex),
        });
      }
    } finally {
      setBusyTask(null);
    }
  };

  const handleUploadScreenImage = async (
    width: number,
    height: number,
    rgb565BeColMajor: Uint8Array,
    layerIndex: number,
    onProgress: (pct: number) => void
  ) => {
    const t = transportRef.current;
    if (!t?.uploadScreenRgb565) return;
    setBusyTask('Uploading image to keyboard screen…');
    setError(null);
    try {
      await t.uploadScreenRgb565(width, height, rgb565BeColMajor, layerIndex, onProgress);
    } finally {
      setBusyTask(null);
    }
  };

  const restoreLightingState = async (state: {
    rgb: RgbSettings;
    ledPowerOff: boolean;
    perKeyRgb: Record<number, RgbColor>;
    indicator: ProfileIndicatorConfig;
  }) => {
    const tr = transportRef.current;
    const snap = snapshotRef.current;
    if (!tr?.isConnected || !snap) return;
    setBusyTask('Restoring lighting…');
    setError(null);
    try {
      const nextInd = commitProfileIndicator(() => structuredClone(state.indicator));
      const nextPerKey = structuredClone(state.perKeyRgb);
      if (state.ledPowerOff !== snap.settings.ledPowerOff) {
        await tr.setPowerFlags(state.ledPowerOff, snap.settings.winLock);
      }
      if (!state.ledPowerOff) {
        await tr.setRgb(state.rgb);
      }
      await tr.writePerKeyRgb(nextPerKey, 0);
      const updated: KeyboardSnapshot = {
        ...snap,
        rgb: { ...state.rgb },
        perKeyRgb: nextPerKey,
        settings: { ...snap.settings, ledPowerOff: state.ledPowerOff },
      };
      snapshotRef.current = updated;
      setSnapshot(updated);
      rememberLighting(updated);
      if (helperConnected) {
        const boardKeys = getBoardKeysForSnapshot(updated);
        void syncHelperProfileIndicator(
          buildHelperIndicatorSyncPayload(
            nextInd,
            nextPerKey,
            updated.keymaps,
            profileLibraryRef.current,
            boardKeys,
            updated.info.deviceId
          )
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleUpdateRgb = async (rgb: RgbSettings) => {
    const snap = snapshotRef.current;
    if (!transportRef.current || !snap) return;
    const beforeState = {
      rgb: { ...snap.rgb },
      ledPowerOff: snap.settings.ledPowerOff,
      perKeyRgb: structuredClone(snap.perKeyRgb),
      indicator: structuredClone(profileIndicatorRef.current),
    };
    const modeName = RGB_EFFECTS.find((fx) => fx.id === rgb.mode)?.name ?? 'RGB';
    const label =
      rgb.mode !== snap.rgb.mode ? `Set lighting mode to ${modeName}` : `Adjust ${modeName} lighting`;
    const mergeKey = rgb.mode === snap.rgb.mode ? 'rgb:adjust' : undefined;

    if (rgb.mode !== 13) setPaintBrushActive(false);
    // While Profile Indicator LED is running on a Static Color or Off backdrop (hardware mode 13):
    // - Changing color updates the Static Color backdrop live without disabling the indicator
    // - Changing brightness updates hardware + saved origin brightness without leaving Static/Off
    // - Explicitly requesting mode 13 with no color/brightness change restores Per-Key Custom
    const activeOrigin = profileIndicatorRef.current.backgroundOrigin;
    if (
      rgb.mode === 13 &&
      hasNativeBackend() &&
      profileIndicatorRef.current.enabled &&
      (activeOrigin?.kind === 'staticColor' || activeOrigin?.kind === 'off')
    ) {
      const staticColorChanged =
        activeOrigin.kind === 'staticColor' &&
        (rgb.colorPreset !== activeOrigin.rgb.colorPreset ||
          rgb.r !== activeOrigin.rgb.r ||
          rgb.g !== activeOrigin.rgb.g ||
          rgb.b !== activeOrigin.rgb.b);
      const brightnessChanged = rgb.brightness !== snap.rgb.brightness;

      if (staticColorChanged && activeOrigin.kind === 'staticColor') {
        const nextOriginRgb: RgbSettings = {
          ...activeOrigin.rgb,
          colorPreset: rgb.colorPreset,
          r: rgb.r,
          g: rgb.g,
          b: rgb.b,
          brightness: rgb.brightness,
        };
        const nextCfg = commitProfileIndicator((prev) => ({
          ...prev,
          backgroundOrigin: { kind: 'staticColor', rgb: nextOriginRgb },
        }));
        await applyProfileIndicatorToHardware(nextCfg, snap);
        rememberLighting(snap);
        const afterSnap = snapshotRef.current;
        if (afterSnap) {
          const afterState = {
            rgb: { ...afterSnap.rgb },
            ledPowerOff: afterSnap.settings.ledPowerOff,
            perKeyRgb: structuredClone(afterSnap.perKeyRgb),
            indicator: structuredClone(profileIndicatorRef.current),
          };
          history.push({
            label: 'Change Static Color backdrop',
            scope: 'hardware',
            deviceId: snap.info.deviceId,
            profile: snap.settings.profile,
            mergeKey: 'rgb:staticBackdrop',
            undo: () => restoreLightingState(beforeState),
            redo: () => restoreLightingState(afterState),
          });
        }
        return;
      }

      if (brightnessChanged) {
        setBusyTask('Writing lighting…');
        setError(null);
        try {
          await transportRef.current.setRgb(rgb);
          commitProfileIndicator((prev) => {
            if (prev.backgroundOrigin?.kind === 'staticColor') {
              return {
                ...prev,
                backgroundOrigin: {
                  kind: 'staticColor',
                  rgb: { ...prev.backgroundOrigin.rgb, brightness: rgb.brightness },
                },
              };
            }
            if (prev.backgroundOrigin?.kind === 'off') {
              return {
                ...prev,
                backgroundOrigin: {
                  ...prev.backgroundOrigin,
                  rgb: { ...prev.backgroundOrigin.rgb, brightness: rgb.brightness },
                },
              };
            }
            return prev;
          });
          setSnapshot((prev) => {
            if (!prev) return prev;
            const updated = { ...prev, rgb };
            snapshotRef.current = updated;
            return updated;
          });
          rememberLighting({ ...snap, rgb });
          const afterSnap = snapshotRef.current;
          if (afterSnap) {
            const afterState = {
              rgb: { ...afterSnap.rgb },
              ledPowerOff: afterSnap.settings.ledPowerOff,
              perKeyRgb: structuredClone(afterSnap.perKeyRgb),
              indicator: structuredClone(profileIndicatorRef.current),
            };
            history.push({
              label: 'Adjust RGB brightness',
              scope: 'hardware',
              deviceId: snap.info.deviceId,
              profile: snap.settings.profile,
              mergeKey: 'rgb:brightness',
              undo: () => restoreLightingState(beforeState),
              redo: () => restoreLightingState(afterState),
            });
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setBusyTask(null);
        }
        return;
      }

      return;
    }
    setBusyTask('Writing lighting…');
    setError(null);
    try {
      const switchingAwayFromPerKey =
        !snap.settings.ledPowerOff &&
        snap.rgb.mode === 13 &&
        rgb.mode !== 13 &&
        hasNativeBackend() &&
        profileIndicatorRef.current.enabled;
      const { disabled: indicatorTurnedOff, restoredPerKey } = switchingAwayFromPerKey
        ? await disableProfileIndicatorForModeSwitch(snap)
        : { disabled: false, restoredPerKey: snap.perKeyRgb };
      const wakeLedPower = snap.settings.ledPowerOff && rgb.mode !== 0;
      if (wakeLedPower) {
        await transportRef.current.setPowerFlags(false, snap.settings.winLock);
      }
      let perKeyRgb = restoredPerKey;
      const saved = lightingRef.current.slots[snap.settings.profile];
      if (lightingRef.current.enabled && saved && rgb.mode === 13 && snap.rgb.mode !== 13 &&
          rgb.direction === 0 && colorsDiffer(restoredPerKey, saved.perKeyRgb)) {
        perKeyRgb = saved.perKeyRgb;
        await transportRef.current.writePerKeyRgb(perKeyRgb, 0);
      }
      await transportRef.current.setRgb(rgb);
      const updated: KeyboardSnapshot = {
        ...snap,
        rgb,
        perKeyRgb,
        settings: wakeLedPower ? { ...snap.settings, ledPowerOff: false } : snap.settings,
      };
      snapshotRef.current = updated;
      setSnapshot(updated);
      rememberLighting(updated);
      const afterState = {
        rgb: { ...updated.rgb },
        ledPowerOff: updated.settings.ledPowerOff,
        perKeyRgb: structuredClone(updated.perKeyRgb),
        indicator: structuredClone(profileIndicatorRef.current),
      };
      history.push({
        label,
        scope: 'hardware',
        deviceId: snap.info.deviceId,
        profile: snap.settings.profile,
        mergeKey,
        undo: () => restoreLightingState(beforeState),
        redo: () => restoreLightingState(afterState),
      });
      if (indicatorTurnedOff) {
        flashStatus(`Switched to ${modeName} — Profile Indicator LED turned off`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleApplyPerKeyColors = async (
    nextColors: Record<number, RgbColor>,
    switchToPerKeyMode = true,
    opts?: { recordHistory?: boolean; prevSnapshot?: Record<number, RgbColor>; label?: string }
  ) => {
    const snap = snapshotRef.current;
    if (!transportRef.current || !snap) return;
    const shouldRecord = opts?.recordHistory !== false;
    const beforeState = {
      rgb: { ...snap.rgb },
      ledPowerOff: snap.settings.ledPowerOff,
      perKeyRgb: structuredClone(
        opts?.prevSnapshot ??
          (hasNativeBackend() && profileIndicatorRef.current.enabled
            ? resolveBasePerKeyMap(
                profileIndicatorRef.current,
                snap.perKeyRgb,
                getBoardKeysForSnapshot(snap),
                snap.info.capabilities?.rgbCommonColor
              )
            : snap.perKeyRgb)
      ),
      indicator: structuredClone(profileIndicatorRef.current),
    };
    const nextBaseColors = structuredClone(nextColors);
    setBusyTask('Writing per-key RGB…');
    setError(null);
    try {
      let nextColorsToWrite = nextColors;
      if (hasNativeBackend() && profileIndicatorRef.current.enabled) {
        const boardKeys = getBoardKeysForSnapshot(snap);
        const updatedInd = commitProfileIndicator((prev) => ({
          ...prev,
          savedPerKeyCustom: structuredClone(nextColors),
          backgroundOrigin: { kind: 'perKeyCustom' },
        }));
        const composed = composePerKeyWithIndicator(
          nextColors,
          updatedInd,
          snap.settings.profile,
          snap.keymaps,
          profileLibraryRef.current,
          boardKeys,
          snap.info.deviceId
        );
        nextColorsToWrite = composed.colors;
      } else if (profileIndicatorRef.current.savedPerKeyCustom) {
        commitProfileIndicator((prev) => ({
          ...prev,
          savedPerKeyCustom: undefined,
        }));
      }
      await transportRef.current.writePerKeyRgb(nextColorsToWrite, 0);
      let nextRgb = snap.rgb;
      const wakeLedPower = switchToPerKeyMode && snap.settings.ledPowerOff;
      if (wakeLedPower) {
        await transportRef.current.setPowerFlags(false, snap.settings.winLock);
      }
      if (switchToPerKeyMode && snap.rgb.mode !== 13) {
        nextRgb = {
          ...snap.rgb,
          mode: 13,
          direction: 0,
          brightness: snap.rgb.brightness === 0 ? 3 : snap.rgb.brightness,
        };
        await transportRef.current.setRgb(nextRgb);
      }
      setSnapshot((prev) => {
        if (!prev) return prev;
        const updated = {
          ...prev,
          rgb: nextRgb,
          perKeyRgb: nextColorsToWrite,
          settings: wakeLedPower ? { ...prev.settings, ledPowerOff: false } : prev.settings,
        };
        snapshotRef.current = updated;
        return updated;
      });
      rememberLighting({
        ...snap, rgb: nextRgb, perKeyRgb: nextBaseColors,
        settings: wakeLedPower ? { ...snap.settings, ledPowerOff: false } : snap.settings,
      });
      if (shouldRecord) {
        const afterSnap = snapshotRef.current;
        const afterState = {
          rgb: { ...(afterSnap?.rgb ?? nextRgb) },
          ledPowerOff: afterSnap?.settings.ledPowerOff ?? false,
          perKeyRgb: structuredClone(nextColorsToWrite),
          indicator: structuredClone(profileIndicatorRef.current),
        };
        history.push({
          label: opts?.label ?? 'Edit per-key RGB',
          scope: 'hardware',
          deviceId: snap.info.deviceId,
          profile: snap.settings.profile,
          undo: async () => {
            if (beforeState.indicator.enabled) {
              await handleApplyPerKeyColors(beforeState.perKeyRgb, true, { recordHistory: false });
              if (
                beforeState.rgb.mode !== 13 ||
                beforeState.ledPowerOff
              ) {
                await restoreLightingState({
                  ...beforeState,
                  perKeyRgb: beforeState.indicator.savedPerKeyCustom
                    ? structuredClone(beforeState.indicator.savedPerKeyCustom)
                    : beforeState.perKeyRgb,
                });
              }
            } else {
              await restoreLightingState(beforeState);
            }
          },
          redo: async () => {
            if (afterState.indicator.enabled) {
              await handleApplyPerKeyColors(nextBaseColors, switchToPerKeyMode, {
                recordHistory: false,
              });
            } else {
              await restoreLightingState(afterState);
            }
          },
        });
      }
      flashStatus('Saved per-key RGB to keyboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleUndo = useCallback(async () => {
    if (busyRef.current || history.isReplayingRef.current) return;
    try {
      const res = await history.undo();
      if (res) {
        const prefix =
          res.switchedProfile && res.entry.profile !== undefined
            ? `Switched to P${res.entry.profile + 1} & undid`
            : 'Undid';
        flashStatus(`${prefix}: ${res.entry.label}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [history, flashStatus]);

  const handleRedo = useCallback(async () => {
    if (busyRef.current || history.isReplayingRef.current) return;
    try {
      const res = await history.redo();
      if (res) {
        const prefix =
          res.switchedProfile && res.entry.profile !== undefined
            ? `Switched to P${res.entry.profile + 1} & redid`
            : 'Redid';
        flashStatus(`${prefix}: ${res.entry.label}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [history, flashStatus]);

  const handlePaintKeyLive = (keyIdx: number, clear?: boolean) => {
    const paintColor = clear ? { r: 0, g: 0, b: 0 } : { ...brushColor };
    setSnapshot((prev) => {
      if (!prev) return prev;
      if (!perKeyStrokeBeforeRef.current) {
        const cleanBase = profileIndicatorRef.current.enabled
          ? resolveBasePerKeyMap(
              profileIndicatorRef.current,
              prev.perKeyRgb,
              getBoardKeysForSnapshot(prev),
              prev.info.capabilities?.rgbCommonColor
            )
          : structuredClone(prev.perKeyRgb);
        perKeyStrokeBeforeRef.current = structuredClone(cleanBase);
        perKeyDraftRef.current = structuredClone(cleanBase);
      }
      perKeyDraftRef.current = {
        ...(perKeyDraftRef.current ?? prev.perKeyRgb),
        [keyIdx]: paintColor,
      };
      const nextPerKey = { ...prev.perKeyRgb, [keyIdx]: paintColor };
      const nextRgb = prev.rgb.mode === 13 ? prev.rgb : { ...prev.rgb, mode: 13 };
      return { ...prev, rgb: nextRgb, perKeyRgb: nextPerKey };
    });
  };

  const handlePaintStrokeEnd = () => {
    if (perKeyDraftRef.current) {
      const toCommit = perKeyDraftRef.current;
      const beforeStroke = perKeyStrokeBeforeRef.current ?? undefined;
      perKeyDraftRef.current = null;
      perKeyStrokeBeforeRef.current = null;
      void handleApplyPerKeyColors(toCommit, true, {
        recordHistory: true,
        prevSnapshot: beforeStroke,
      });
    }
  };

  const applyProfileIndicatorToHardware = async (
    cfg: ProfileIndicatorConfig,
    targetSnap?: KeyboardSnapshot,
    opts?: { forceSwitchToPerKey?: boolean; quiet?: boolean; captureFreshBase?: boolean }
  ) => {
    const snap = targetSnap ?? snapshotRef.current;
    if (!hasNativeBackend() || !transportRef.current?.isConnected || !snap || !cfg.enabled) return;

    const isPerKey = !snap.settings.ledPowerOff && snap.rgb.mode === 13;
    const isStatic = !snap.settings.ledPowerOff && snap.rgb.mode === 1;
    const isOff = snap.settings.ledPowerOff || snap.rgb.mode === 0;

    if (!isPerKey && !isStatic && !isOff && !opts?.forceSwitchToPerKey) {
      return;
    }

    const boardKeys = getBoardKeysForSnapshot(snap);
    let nextCfg = cfg;
    let baseMap: Record<number, RgbColor>;

    const resolveBackupPerKey = () =>
      !opts?.captureFreshBase &&
      cfg.savedPerKeyCustom &&
      Object.keys(cfg.savedPerKeyCustom).length > 0
        ? cfg.savedPerKeyCustom
        : structuredClone(snap.perKeyRgb);

    if (isPerKey) {
      const origin = cfg.backgroundOrigin;
      if (!opts?.captureFreshBase && (origin?.kind === 'staticColor' || origin?.kind === 'off')) {
        baseMap = resolveBasePerKeyMap(
          cfg,
          snap.perKeyRgb,
          boardKeys,
          snap.info.capabilities?.rgbCommonColor
        );
      } else {
        const saved = resolveBackupPerKey();
        if (
          opts?.captureFreshBase ||
          !cfg.savedPerKeyCustom ||
          cfg.backgroundOrigin?.kind !== 'perKeyCustom'
        ) {
          nextCfg = commitProfileIndicator((prev) => ({
            ...prev,
            savedPerKeyCustom: saved,
            backgroundOrigin: { kind: 'perKeyCustom' },
          }));
        }
        baseMap = resolveBasePerKeyMap(
          nextCfg,
          snap.perKeyRgb,
          boardKeys,
          snap.info.capabilities?.rgbCommonColor
        );
      }
    } else if (isStatic) {
      setPaintBrushActive(false);
      const saved = resolveBackupPerKey();
      nextCfg = commitProfileIndicator((prev) => ({
        ...prev,
        savedPerKeyCustom: saved,
        backgroundOrigin: { kind: 'staticColor', rgb: { ...snap.rgb } },
      }));
      baseMap = buildStaticPerKeyMap(
        snap.rgb,
        boardKeys,
        snap.info.capabilities?.rgbCommonColor
      );
    } else if (isOff) {
      setPaintBrushActive(false);
      const saved = resolveBackupPerKey();
      nextCfg = commitProfileIndicator((prev) => ({
        ...prev,
        savedPerKeyCustom: saved,
        backgroundOrigin: {
          kind: 'off',
          ledPowerOff: snap.settings.ledPowerOff,
          rgb: { ...snap.rgb },
        },
      }));
      baseMap = buildUniformPerKeyMap({ r: 0, g: 0, b: 0 }, boardKeys);
    } else {
      const saved = resolveBackupPerKey();
      nextCfg = commitProfileIndicator((prev) => ({
        ...prev,
        savedPerKeyCustom: saved,
        backgroundOrigin: { kind: 'perKeyCustom' },
      }));
      baseMap = resolveBasePerKeyMap(
        nextCfg,
        snap.perKeyRgb,
        boardKeys,
        snap.info.capabilities?.rgbCommonColor
      );
    }

    const composed = composePerKeyWithIndicator(
      baseMap,
      nextCfg,
      snap.settings.profile,
      snap.keymaps,
      profileLibraryRef.current,
      boardKeys,
      snap.info.deviceId
    );

    if (!opts?.quiet) setBusyTask('Updating profile indicator LED…');
    try {
      if (!opts?.quiet || colorsDiffer(snap.perKeyRgb, composed.colors)) {
        await transportRef.current.writePerKeyRgb(composed.colors, 0);
      }
      let nextRgb = snap.rgb;
      const wakeLedPower = snap.settings.ledPowerOff;
      if (wakeLedPower) {
        await transportRef.current.setPowerFlags(false, snap.settings.winLock);
      }
      if (snap.rgb.mode !== 13) {
        nextRgb = {
          ...snap.rgb,
          mode: 13,
          direction: 0,
          brightness: snap.rgb.brightness === 0 ? 3 : snap.rgb.brightness,
        };
        await transportRef.current.setRgb(nextRgb);
      }
      const updated = {
        ...snap,
        rgb: nextRgb,
        perKeyRgb: composed.colors,
        settings: wakeLedPower ? { ...snap.settings, ledPowerOff: false } : snap.settings,
      };
      snapshotRef.current = updated;
      setSnapshot(updated);
      if (opts?.forceSwitchToPerKey) rememberLighting(updated);
      if (helperConnected) {
        void syncHelperProfileIndicator(
          buildHelperIndicatorSyncPayload(
            nextCfg,
            baseMap,
            snap.keymaps,
            profileLibraryRef.current,
            boardKeys,
            snap.info.deviceId
          )
        );
      }
    } catch (err) {
      if (!opts?.quiet) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (!opts?.quiet) setBusyTask(null);
    }
  };

  const applyProfileIndicatorRef = useRef(applyProfileIndicatorToHardware);
  applyProfileIndicatorRef.current = applyProfileIndicatorToHardware;

  const handleToggleProfileIndicator = async (enabled: boolean) => {
    if (!hasNativeBackend()) return;
    const snap = snapshotRef.current;
    const beforeState = snap
      ? {
          rgb: { ...snap.rgb },
          ledPowerOff: snap.settings.ledPowerOff,
          perKeyRgb: structuredClone(snap.perKeyRgb),
          indicator: structuredClone(profileIndicatorRef.current),
        }
      : null;
    if (!enabled) {
      setPickingIndicatorKey(false);
      const prevCfg = profileIndicatorRef.current;
      if (transportRef.current?.isConnected && snap && snap.rgb.mode === 13) {
        setBusyTask('Restoring lighting…');
        try {
          const hasSavedPerKey = Boolean(
            prevCfg.savedPerKeyCustom && Object.keys(prevCfg.savedPerKeyCustom).length > 0
          );
          const restoredPerKey = hasSavedPerKey
            ? structuredClone(prevCfg.savedPerKeyCustom!)
            : snap.perKeyRgb;
          let nextRgb = snap.rgb;
          let nextLedOff = snap.settings.ledPowerOff;
          // Switch hardware back to Static Color / Off BEFORE restoring CMD 0x0C so the
          // keyboard never briefly flashes the backed-up Per-Key Custom layout on LEDs.
          if (prevCfg.backgroundOrigin?.kind === 'staticColor') {
            nextRgb = { ...prevCfg.backgroundOrigin.rgb };
            await transportRef.current.setRgb(nextRgb);
          } else if (prevCfg.backgroundOrigin?.kind === 'off') {
            nextRgb = { ...prevCfg.backgroundOrigin.rgb };
            nextLedOff = prevCfg.backgroundOrigin.ledPowerOff;
            if (nextLedOff) {
              await transportRef.current.setPowerFlags(true, snap.settings.winLock);
            } else {
              await transportRef.current.setRgb(nextRgb);
            }
          }
          if (hasSavedPerKey) {
            await transportRef.current.writePerKeyRgb(restoredPerKey, 0);
          }
          const nextCfg = commitProfileIndicator((prev) => ({
            ...prev,
            enabled: false,
            backgroundOrigin: undefined,
            savedPerKeyCustom: undefined,
          }));
          const updated: KeyboardSnapshot = {
            ...snap,
            rgb: nextRgb,
            perKeyRgb: restoredPerKey,
            settings: { ...snap.settings, ledPowerOff: nextLedOff },
          };
          snapshotRef.current = updated;
          setSnapshot(updated);
          if (beforeState) {
            const afterState = {
              rgb: { ...updated.rgb },
              ledPowerOff: updated.settings.ledPowerOff,
              perKeyRgb: structuredClone(updated.perKeyRgb),
              indicator: structuredClone(nextCfg),
            };
            history.push({
              label: 'Disable Profile Indicator LED',
              scope: 'hardware',
              deviceId: snap.info.deviceId,
              profile: snap.settings.profile,
              undo: () => restoreLightingState(beforeState),
              redo: () => restoreLightingState(afterState),
            });
          }
          if (helperConnected) {
            const boardKeys = getBoardKeysForSnapshot(snap);
            void syncHelperProfileIndicator(
              buildHelperIndicatorSyncPayload(
                nextCfg,
                restoredPerKey,
                snap.keymaps,
                profileLibraryRef.current,
                boardKeys,
                snap.info.deviceId
              )
            );
          }
          flashStatus('Profile indicator LED disabled — original lighting restored');
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setBusyTask(null);
        }
      } else {
        const prevOnly = structuredClone(prevCfg);
        const nextCfg = commitProfileIndicator((prev) => ({
          ...prev,
          enabled: false,
          backgroundOrigin: undefined,
          savedPerKeyCustom: undefined,
        }));
        const nextOnly = structuredClone(nextCfg);
        history.push({
          label: 'Disable Profile Indicator LED',
          scope: 'host',
          undo: () => {
            commitProfileIndicator(() => structuredClone(prevOnly));
          },
          redo: () => {
            commitProfileIndicator(() => structuredClone(nextOnly));
          },
        });
      }
      return;
    }

    const prevOnly = structuredClone(profileIndicatorRef.current);
    const nextCfg = commitProfileIndicator((prev) => ({ ...prev, enabled: true }));
    if (snap && transportRef.current?.isConnected) {
      await applyProfileIndicatorToHardware(nextCfg, snap, { captureFreshBase: true });
      const afterSnap = snapshotRef.current;
      if (beforeState && afterSnap) {
        const afterState = {
          rgb: { ...afterSnap.rgb },
          ledPowerOff: afterSnap.settings.ledPowerOff,
          perKeyRgb: structuredClone(afterSnap.perKeyRgb),
          indicator: structuredClone(profileIndicatorRef.current),
        };
        history.push({
          label: 'Enable Profile Indicator LED',
          scope: 'hardware',
          deviceId: snap.info.deviceId,
          profile: snap.settings.profile,
          undo: () => restoreLightingState(beforeState),
          redo: () => restoreLightingState(afterState),
        });
      }
    } else {
      const nextOnly = structuredClone(nextCfg);
      history.push({
        label: 'Enable Profile Indicator LED',
        scope: 'host',
        undo: () => {
          commitProfileIndicator(() => structuredClone(prevOnly));
        },
        redo: () => {
          commitProfileIndicator(() => structuredClone(nextOnly));
        },
      });
    }
  };

  const handleUpdateProfileIndicator = async (
    patch: Partial<
      Pick<
        ProfileIndicatorConfig,
        'targetMode' | 'singleKeyIdx' | 'colorSource' | 'staticColor' | 'perProfileColors'
      >
    >
  ) => {
    if (!hasNativeBackend()) return;
    const snap = snapshotRef.current;
    const beforeInd = structuredClone(profileIndicatorRef.current);
    const beforeState = snap
      ? {
          rgb: { ...snap.rgb },
          ledPowerOff: snap.settings.ledPowerOff,
          perKeyRgb: structuredClone(snap.perKeyRgb),
          indicator: beforeInd,
        }
      : null;
    const nextCfg = commitProfileIndicator((prev) => {
      const merged = { ...prev, ...patch };
      if (merged.targetMode === 'singleKey' && merged.colorSource === 'static') {
        merged.colorSource = 'savedProfiles';
      }
      return merged;
    });
    if (nextCfg.enabled && snap && transportRef.current?.isConnected) {
      await applyProfileIndicatorToHardware(nextCfg, snap);
      const afterSnap = snapshotRef.current;
      if (beforeState && afterSnap) {
        const afterState = {
          rgb: { ...afterSnap.rgb },
          ledPowerOff: afterSnap.settings.ledPowerOff,
          perKeyRgb: structuredClone(afterSnap.perKeyRgb),
          indicator: structuredClone(profileIndicatorRef.current),
        };
        history.push({
          label: 'Update Profile Indicator LED',
          scope: 'hardware',
          deviceId: snap.info.deviceId,
          profile: snap.settings.profile,
          mergeKey:
            patch.staticColor || patch.perProfileColors ? 'profileIndicator:color' : undefined,
          undo: () => restoreLightingState(beforeState),
          redo: () => restoreLightingState(afterState),
        });
      }
    } else {
      const afterInd = structuredClone(nextCfg);
      history.push({
        label: 'Update Profile Indicator LED',
        scope: 'host',
        mergeKey:
          patch.staticColor || patch.perProfileColors ? 'profileIndicator:color' : undefined,
        undo: () => {
          commitProfileIndicator(() => structuredClone(beforeInd));
        },
        redo: () => {
          commitProfileIndicator(() => structuredClone(afterInd));
        },
      });
    }
  };

  const handleSwitchIndicatorToPerKeyCustom = async () => {
    if (!hasNativeBackend()) return;
    const snap = snapshotRef.current;
    if (!snap || !transportRef.current?.isConnected) return;
    const beforeState = {
      rgb: { ...snap.rgb },
      ledPowerOff: snap.settings.ledPowerOff,
      perKeyRgb: structuredClone(snap.perKeyRgb),
      indicator: structuredClone(profileIndicatorRef.current),
    };
    const wasEnabled = profileIndicatorRef.current.enabled;
    const nextCfg = commitProfileIndicator((prev) => ({
      ...prev,
      enabled: true,
      backgroundOrigin: { kind: 'perKeyCustom' },
    }));
    await applyProfileIndicatorToHardware(nextCfg, snap, {
      forceSwitchToPerKey: true,
      captureFreshBase: !wasEnabled,
    });
    const afterSnap = snapshotRef.current;
    if (afterSnap) {
      const afterState = {
        rgb: { ...afterSnap.rgb },
        ledPowerOff: afterSnap.settings.ledPowerOff,
        perKeyRgb: structuredClone(afterSnap.perKeyRgb),
        indicator: structuredClone(profileIndicatorRef.current),
      };
      history.push({
        label: 'Switch to Per-Key Custom with Indicator',
        scope: 'hardware',
        deviceId: snap.info.deviceId,
        profile: snap.settings.profile,
        undo: () => restoreLightingState(beforeState),
        redo: () => restoreLightingState(afterState),
      });
    }
    flashStatus('Switched to Per-Key Custom with Profile Indicator LED');
  };

  const handleRestoreSavedPerKeyCustom = async () => {
    if (!hasNativeBackend()) return;
    const snap = snapshotRef.current;
    if (!snap || !transportRef.current?.isConnected) return;
    const beforeState = {
      rgb: { ...snap.rgb },
      ledPowerOff: snap.settings.ledPowerOff,
      perKeyRgb: structuredClone(snap.perKeyRgb),
      indicator: structuredClone(profileIndicatorRef.current),
    };
    const nextCfg = commitProfileIndicator((prev) => ({
      ...prev,
      backgroundOrigin: { kind: 'perKeyCustom' },
    }));
    await applyProfileIndicatorToHardware(nextCfg, snap, { forceSwitchToPerKey: true });
    const afterSnap = snapshotRef.current;
    if (afterSnap) {
      const afterState = {
        rgb: { ...afterSnap.rgb },
        ledPowerOff: afterSnap.settings.ledPowerOff,
        perKeyRgb: structuredClone(afterSnap.perKeyRgb),
        indicator: structuredClone(profileIndicatorRef.current),
      };
      history.push({
        label: 'Restore saved Per-Key Custom layout',
        scope: 'hardware',
        deviceId: snap.info.deviceId,
        profile: snap.settings.profile,
        undo: () => restoreLightingState(beforeState),
        redo: () => restoreLightingState(afterState),
      });
    }
    flashStatus('Restored saved Per-Key Custom layout');
  };

  const handlePickIndicatorKey = (keyIdx: number) => {
    setPickingIndicatorKey(false);
    void handleUpdateProfileIndicator({ targetMode: 'singleKey', singleKeyIdx: keyIdx });
  };

  const busyRef = useRef(busy);
  busyRef.current = busy || keyWriteInFlightRef.current > 0 || pendingKeyWritesRef.current.size > 0;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const adcPollingRef = useRef(adcPolling);
  adcPollingRef.current = adcPolling;
  const calibratingRef = useRef(false);

  const handleCalibratingChange = useCallback((active: boolean) => {
    calibratingRef.current = active;
  }, []);

  const handleReadAdcSnapshot = useCallback(async () => {
    if (!transportRef.current?.isConnected) return {};
    return transportRef.current.readLiveAdcSnapshot();
  }, []);

  const handleReadTravelSnapshot = useCallback(async () => {
    if (!transportRef.current?.isConnected) return {};
    return transportRef.current.readLiveTravelSnapshot();
  }, []);

  const handleTopCal = useCallback(async (active: boolean) => {
    setBusyTask(active ? 'Starting top cal…' : 'Finishing top cal…');
    try {
      await transportRef.current!.setTopCalibration(active);
    } finally {
      setBusyTask(null);
    }
  }, []);

  const handleBottomCal = useCallback(async (active: boolean) => {
    setBusyTask(active ? 'Starting bottom cal…' : 'Finishing bottom cal…');
    try {
      await transportRef.current!.setBottomCalibration(active);
    } finally {
      setBusyTask(null);
    }
  }, []);

  // Lightweight background sync (~1s) over the main Config interface (0x84/0x85/0x89/0x87)
  // Detects onboard Fn+AltGr (Fn 1/2), Fn+F9..F12 (Profile), Fn+Win, Fn+O, Fn+W, and RGB hotkeys reliably
  // even when Chrome hasn't separately granted the secondary 0xFFFF:0x01 notification interface.
  // Strictly paused while unfocused or hidden so 8000 Hz gaming on a primary monitor never sees
  // background USB Feature Report polling (syncs immediately when Gauss regains focus).
  useEffect(() => {
    if (!snapshot || transportRef.current?.isSimulator) return;
    let inFlight = false;
    const pollOnce = async () => {
      const tr = transportRef.current;
      const cur = snapshotRef.current;
      if (
        inFlight ||
        !tr?.isConnected ||
        tr.isSimulator ||
        !cur ||
        busyRef.current ||
        adcPollingRef.current ||
        calibratingRef.current ||
        document.hidden ||
        !document.hasFocus()
      ) {
        return;
      }
      inFlight = true;
      try {
        const delta = await tr.pollHardwareStateSilent();
        if (!delta || !snapshotRef.current || busyRef.current) return;
        const prev = snapshotRef.current;

        if (delta.profile !== prev.settings.profile) {
          const refreshed = await readSwitchedProfile(tr);
          hydratedDksKeysRef.current.clear();
          for (const cfg of Object.values(refreshed.keys)) {
            if (cfg.mode === 2) {
              hydratedDksKeysRef.current.add(`${refreshed.settings.profile}:${cfg.keyIdx}`);
            }
          }
          setSnapshot(refreshed);
          setActiveLayer('base');
          void syncAutoProfileActiveProfile(refreshed.settings.profile, true);
          applyGamepadForProfileRef.current(refreshed.settings.profile, { reason: 'switch' });
          if (hasNativeBackend() && profileIndicatorRef.current.enabled) {
            await applyProfileIndicatorRef.current(profileIndicatorRef.current, refreshed, {
              quiet: true,
            });
          }
          flashStatus(`Keyboard switched to Profile ${delta.profile + 1}`);
          return;
        }

        const fnChanged = delta.activeFnLayer !== prev.settings.activeFnLayer;
        const osChanged = delta.osMode !== prev.settings.osMode;
        const settingsChanged =
          fnChanged ||
          osChanged ||
          delta.ledPowerOff !== prev.settings.ledPowerOff ||
          delta.wasdArrowSwap !== prev.settings.wasdArrowSwap ||
          delta.antiJitter !== prev.settings.antiJitter ||
          delta.stabilizerLevel !== prev.settings.stabilizerLevel;
        const rgbChanged =
          delta.rgb.mode !== prev.rgb.mode ||
          delta.rgb.brightness !== prev.rgb.brightness ||
          delta.rgb.speed !== prev.rgb.speed ||
          delta.rgb.colorPreset !== prev.rgb.colorPreset ||
          delta.rgb.direction !== prev.rgb.direction ||
          delta.rgb.r !== prev.rgb.r ||
          delta.rgb.g !== prev.rgb.g ||
          delta.rgb.b !== prev.rgb.b;

        if (settingsChanged || rgbChanged) {
          let nextKeymaps = prev.keymaps;
          if (osChanged) {
            const [fn1, fn2] = await Promise.all([
              tr.readKeymapLayer(delta.profile, delta.osMode, 'fn1'),
              tr.readKeymapLayer(delta.profile, delta.osMode, 'fn2'),
            ]);
            nextKeymaps = { ...prev.keymaps, fn1, fn2 };
          }
          if (delta.rgb.mode !== 13) setPaintBrushActive(false);
          setSnapshot((s) =>
            s
              ? {
                ...s,
                settings: {
                  ...s.settings,
                  osMode: delta.osMode,
                  activeFnLayer: delta.activeFnLayer,
                  antiJitter: delta.antiJitter,
                  stabilizerLevel: delta.stabilizerLevel,
                  wasdArrowSwap: delta.wasdArrowSwap,
                  ledPowerOff: delta.ledPowerOff,
                },
                rgb: delta.rgb,
                keymaps: nextKeymaps,
              }
              : s
          );
          if (fnChanged) {
            setActiveLayer((prevLayer) =>
              prevLayer === 'fn1' || prevLayer === 'fn2'
                ? delta.activeFnLayer === 0
                  ? 'fn1'
                  : 'fn2'
                : prevLayer
            );
            flashStatus(`Keyboard switched to Fn Layer ${delta.activeFnLayer + 1}`);
          } else if (osChanged) {
            flashStatus(`Keyboard switched to ${delta.osMode.toUpperCase()} mode`);
          }
        }
      } finally {
        inFlight = false;
      }
    };
    const id = window.setInterval(() => {
      void pollOnce();
    }, 1000);
    const onFocus = () => {
      void pollOnce();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
    };
  }, [Boolean(snapshot), flashStatus]);

  // Global keyboard shortcuts for Undo (Ctrl+Z / Cmd+Z) & Redo (Ctrl+Y / Ctrl+Shift+Z / Cmd+Shift+Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (
        macroRecordingRef.current ||
        gamepadCapturingHotkeyRef.current ||
        calibratingRef.current ||
        pendingRemapConfirm !== null
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      const isUndo = k === 'z' && !e.shiftKey;
      const isRedo = k === 'y' || (k === 'z' && e.shiftKey);
      if (!isUndo && !isRedo) return;

      // On the Macros tab, prioritize local unsaved draft undo/redo when available
      if (activeTab === 'macros' && macroDraftHistoryRef.current) {
        if (isUndo && macroDraftHistoryRef.current.canUndo) {
          e.preventDefault();
          macroDraftHistoryRef.current.undo();
          return;
        }
        if (isRedo && macroDraftHistoryRef.current.canRedo) {
          e.preventDefault();
          macroDraftHistoryRef.current.redo();
          return;
        }
      }

      if (isUndo && history.canUndo) {
        e.preventDefault();
        void handleUndo();
      } else if (isRedo && history.canRedo) {
        e.preventDefault();
        void handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, pendingRemapConfirm, history.canUndo, history.canRedo, handleUndo, handleRedo]);

  const executeRemapKey = async (keyIdx: number, code: number, layer: KeymapLayerId) => {
    const snap = snapshotRef.current;
    if (!transportRef.current || !snap) return;
    const layerLabel =
      layer === 'base' ? 'Base' : layer === 'fn1' ? 'Fn Layer 1' : 'Fn Layer 2';
    const currentMap = snap.keymaps[layer] ?? {};
    const defaultCode =
      layer === 'base'
        ? activeBoardLayout.keyByIdx.get(keyIdx)?.defaultCode ??
          activeBoardLayout.knob?.actions.find((a) => a.keyIdx === keyIdx)?.defaultCode ??
          snap.slots?.find((s) => s.keyIdx === keyIdx)?.defaultCode ??
          0
        : 0;
    const prevCode = (currentMap[keyIdx] ?? defaultCode) >>> 0;
    const nextCode = code >>> 0;
    setBusyTask(`Writing ${layerLabel}…`);
    setError(null);
    try {
      await transportRef.current.writeKeymapEntry(
        snap.settings.profile,
        snap.settings.osMode,
        layer,
        keyIdx,
        nextCode,
        currentMap
      );
      setSnapshot((prev) => {
        if (!prev) return prev;
        const updated = {
          ...prev,
          keymaps: {
            ...prev.keymaps,
            [layer]: { ...(prev.keymaps[layer] ?? {}), [keyIdx]: nextCode },
          },
          actionSlots:
            layer === 'base'
              ? { ...prev.actionSlots, 0: { ...prev.actionSlots[0], [keyIdx]: nextCode } }
              : prev.actionSlots,
        };
        snapshotRef.current = updated;
        return updated;
      });
      const keyLabel =
        formatAkkoKeycode(
          activeBoardLayout.keyByIdx.get(keyIdx)?.defaultCode ?? 0,
          osLayout.layoutMap
        ) || `Key ${keyIdx}`;
      history.push({
        label: `Remap ${keyLabel} (${layerLabel})`,
        scope: 'hardware',
        deviceId: snap.info.deviceId,
        profile: snap.settings.profile,
        undo: () => executeRemapKey(keyIdx, prevCode, layer),
        redo: () => executeRemapKey(keyIdx, nextCode, layer),
      });
      flashStatus(`Updated ${layerLabel} keymap`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleRemapKey = async (keyIdx: number, code: number) => {
    if (!transportRef.current || !snapshot) return;
    const currentMap = snapshot.keymaps[activeLayer] ?? {};
    const defaultCode =
      activeLayer === 'base'
        ? activeBoardLayout.keyByIdx.get(keyIdx)?.defaultCode ??
          activeBoardLayout.knob?.actions.find((a) => a.keyIdx === keyIdx)?.defaultCode ??
          snapshot.slots?.find((s) => s.keyIdx === keyIdx)?.defaultCode ??
          0
        : 0;
    const currentCode = currentMap[keyIdx] ?? defaultCode;

    if (isHardlockedKeycode(currentCode)) {
      flashStatus('Factory Reset and Fn Layer Switching are locked and cannot be remapped');
      return;
    }

    const nextCode = code >>> 0;
    if (nextCode === (currentCode >>> 0)) return;

    if (isConfirmableKeyboardFunction(currentCode)) {
      setPendingRemapConfirm({
        keyIdx,
        layer: activeLayer,
        currentCode,
        nextCode,
      });
      return;
    }

    await executeRemapKey(keyIdx, nextCode, activeLayer);
  };

  const handleReadMacroSlot = useCallback(async (slot: number): Promise<MacroSlot | null> => {
    if (!transportRef.current?.isConnected) return null;
    setBusyTask(`Reading Macro M${slot + 1}…`);
    setError(null);
    try {
      const loaded = await transportRef.current.readMacroSlot(slot);
      setMacroSlots((prev) => ({ ...prev, [slot]: loaded }));
      return loaded;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusyTask(null);
    }
  }, []);

  const handleSaveMacroSlot = async (
    slot: number,
    repeatCount: number,
    events: MacroEvent[]
  ) => {
    const snap = snapshotRef.current;
    if (!transportRef.current?.isConnected) return;
    const prevSlot = macroSlotsRef.current[slot]
      ? structuredClone(macroSlotsRef.current[slot])
      : { slot, name: `Macro ${slot + 1}`, repeatCount: 1, events: [] as MacroEvent[] };
    const nextEvents = structuredClone(events);
    setBusyTask(`Saving Macro M${slot + 1}…`);
    setError(null);
    try {
      await transportRef.current.writeMacroSlot(slot, repeatCount, nextEvents);
      setMacroSlots((prev) => ({
        ...prev,
        [slot]: {
          slot,
          name: prev[slot]?.name || `Macro ${slot + 1}`,
          repeatCount,
          events: nextEvents,
        },
      }));
      history.push({
        label: `Save Macro M${slot + 1}`,
        scope: 'hardware',
        deviceId: snap?.info.deviceId,
        profile: snap?.settings.profile,
        undo: () => handleSaveMacroSlot(slot, prevSlot.repeatCount, prevSlot.events),
        redo: () => handleSaveMacroSlot(slot, repeatCount, nextEvents),
      });
      flashStatus(`Saved Macro M${slot + 1} to keyboard`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleBindMacroToKey = async (
    keyIdx: number,
    slot: number,
    repeatMode: MacroRepeatMode
  ) => {
    await handleRemapKey(keyIdx, makeMacroKeycode(slot, repeatMode));
  };

  const handleUnbindMacroKey = async (keyIdx: number) => {
    const defaultCode =
      activeLayer === 'base'
        ? activeBoardLayout.keyByIdx.get(keyIdx)?.defaultCode ??
          activeBoardLayout.knob?.actions.find((a) => a.keyIdx === keyIdx)?.defaultCode ??
          snapshot?.slots?.find((s) => s.keyIdx === keyIdx)?.defaultCode ??
          0
        : 0;
    await handleRemapKey(keyIdx, defaultCode);
  };

  const handleWriteActionSlot = async (
    indices: number[],
    slot: 0 | 1 | 2 | 3,
    code: number
  ) => {
    const transport = transportRef.current;
    const currentSnap = snapshotRef.current;
    if (!transport || !currentSnap || indices.length === 0) return;
    const allowedIndices =
      slot === 0
        ? indices.filter((idx) => {
            const cur =
              currentSnap.keymaps.base?.[idx] ?? activeBoardLayout.keyByIdx.get(idx)?.defaultCode ?? 0;
            return !isHardlockedKeycode(cur);
          })
        : indices;
    if (allowedIndices.length === 0) return;
    const prevCodes = allowedIndices.map((idx) => ({
      idx,
      code:
        currentSnap.actionSlots[slot]?.[idx] ??
        (slot === 0
          ? currentSnap.keymaps.base?.[idx] ?? activeBoardLayout.keyByIdx.get(idx)?.defaultCode ?? 0
          : 0),
    }));
    const applySlotPairs = async (pairs: { idx: number; code: number }[]) => {
      const tr = transportRef.current;
      const latestSnap = snapshotRef.current;
      if (!tr || !latestSnap || pairs.length === 0) return;
      setBusyTask('Saving key binding…');
      setError(null);
      try {
        await flushPendingKeyWrites();
        const p = snapshotRef.current?.settings.profile ?? latestSnap.settings.profile;
        for (const pair of pairs) {
          await tr.writeActionSlotKey(p, slot, pair.idx, pair.code);
        }
        setSnapshot((prev) => {
          if (!prev) return prev;
          const nextSlotMap = { ...prev.actionSlots[slot] };
          const nextBase = slot === 0 ? { ...prev.keymaps.base } : prev.keymaps.base;
          for (const pair of pairs) {
            nextSlotMap[pair.idx] = pair.code;
            if (slot === 0) nextBase[pair.idx] = pair.code;
          }
          const updated = {
            ...prev,
            keymaps: slot === 0 ? { ...prev.keymaps, base: nextBase } : prev.keymaps,
            actionSlots: { ...prev.actionSlots, [slot]: nextSlotMap },
          };
          snapshotRef.current = updated;
          return updated;
        });
      } finally {
        setBusyTask(null);
      }
    };
    setBusyTask('Saving key binding…');
    setError(null);
    try {
      await flushPendingKeyWrites();
      const profile = snapshotRef.current?.settings.profile ?? currentSnap.settings.profile;
      for (const idx of allowedIndices) {
        await transport.writeActionSlotKey(profile, slot, idx, code);
      }
      setSnapshot((prev) => {
        if (!prev) return prev;
        const nextSlotMap = { ...prev.actionSlots[slot] };
        const nextBase = slot === 0 ? { ...prev.keymaps.base } : prev.keymaps.base;
        for (const idx of allowedIndices) {
          nextSlotMap[idx] = code;
          if (slot === 0) nextBase[idx] = code;
        }
        const updated = {
          ...prev,
          keymaps: slot === 0 ? { ...prev.keymaps, base: nextBase } : prev.keymaps,
          actionSlots: { ...prev.actionSlots, [slot]: nextSlotMap },
        };
        snapshotRef.current = updated;
        return updated;
      });
      history.push({
        label: `Update action slot ${slot + 1} binding`,
        scope: 'hardware',
        deviceId: currentSnap.info.deviceId,
        profile,
        undo: () => applySlotPairs(prevCodes),
        redo: () => applySlotPairs(allowedIndices.map((idx) => ({ idx, code }))),
      });
      flashStatus('Saved key binding');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleHydrateDksKey = useCallback(async (keyIdx: number) => {
    const transport = transportRef.current;
    const curSnap = snapshotRef.current;
    if (!transport || !curSnap || !curSnap.keys[keyIdx]) return;
    const profile = curSnap.settings.profile;
    const cacheKey = `${profile}:${keyIdx}`;
    if (hydratedDksKeysRef.current.has(cacheKey)) return;
    hydratedDksKeysRef.current.add(cacheKey);
    try {
      await flushPendingKeyWrites();
      if (!transportRef.current?.isConnected) return;
      const loaded = await transport.readDksKeyConfig(profile, keyIdx);
      setSnapshot((prev) => {
        if (!prev || prev.settings.profile !== profile || !prev.keys[keyIdx]) return prev;
        if (pendingKeyWritesRef.current.has(keyIdx)) return prev;
        const curKey = prev.keys[keyIdx];
        const nextKeys = {
          ...prev.keys,
          [keyIdx]: { ...curKey, dksActions: loaded.dksActions },
        };
        const updated: KeyboardSnapshot = {
          ...prev,
          keys: nextKeys,
          actionSlots: {
            0: prev.actionSlots[0],
            1: { ...prev.actionSlots[1], [keyIdx]: loaded.slots[1] },
            2: { ...prev.actionSlots[2], [keyIdx]: loaded.slots[2] },
            3: { ...prev.actionSlots[3], [keyIdx]: loaded.slots[3] },
          },
        };
        snapshotRef.current = updated;
        return updated;
      });
    } catch {
      hydratedDksKeysRef.current.delete(cacheKey);
    }
  }, [flushPendingKeyWrites]);

  const handleRestoreDefaultBaseKeys = async (indices: number[]) => {
    const transport = transportRef.current;
    const currentSnap = snapshotRef.current;
    if (!transport || !currentSnap || indices.length === 0) return;

    const toRestore: { idx: number; code: number; prevCode: number }[] = [];
    for (const idx of indices) {
      const def = activeBoardLayout.keyByIdx.get(idx);
      if (!def) continue;
      const cur = currentSnap.keymaps.base?.[idx] ?? def.defaultCode;
      if (isHardlockedKeycode(cur)) continue;
      if (cur === def.defaultCode) continue;
      toRestore.push({ idx, code: def.defaultCode, prevCode: cur });
    }
    if (toRestore.length === 0) return;

    const applyBasePairs = async (pairs: { idx: number; code: number }[]) => {
      const tr = transportRef.current;
      const latestSnap = snapshotRef.current;
      if (!tr || !latestSnap) return;
      setBusyTask('Writing key binding…');
      setError(null);
      try {
        for (const { idx, code } of pairs) {
          await tr.writeActionSlotKey(latestSnap.settings.profile, 0, idx, code);
        }
        setSnapshot((prev) => {
          if (!prev) return prev;
          const nextBase = { ...prev.keymaps.base };
          const nextSlot0 = { ...prev.actionSlots[0] };
          for (const { idx, code } of pairs) {
            nextBase[idx] = code;
            nextSlot0[idx] = code;
          }
          const updated = {
            ...prev,
            keymaps: { ...prev.keymaps, base: nextBase },
            actionSlots: { ...prev.actionSlots, 0: nextSlot0 },
          };
          snapshotRef.current = updated;
          return updated;
        });
      } finally {
        setBusyTask(null);
      }
    };

    setBusyTask('Restoring default key binding…');
    setError(null);
    try {
      for (const { idx, code } of toRestore) {
        await transport.writeActionSlotKey(currentSnap.settings.profile, 0, idx, code);
      }
      setSnapshot((prev) => {
        if (!prev) return prev;
        const nextBase = { ...prev.keymaps.base };
        const nextSlot0 = { ...prev.actionSlots[0] };
        for (const { idx, code } of toRestore) {
          nextBase[idx] = code;
          nextSlot0[idx] = code;
        }
        const updated = {
          ...prev,
          keymaps: { ...prev.keymaps, base: nextBase },
          actionSlots: { ...prev.actionSlots, 0: nextSlot0 },
        };
        snapshotRef.current = updated;
        return updated;
      });
      history.push({
        label:
          toRestore.length === 1
            ? 'Restore default key binding'
            : `Restore ${toRestore.length} default key bindings`,
        scope: 'hardware',
        deviceId: currentSnap.info.deviceId,
        profile: currentSnap.settings.profile,
        undo: () => applyBasePairs(toRestore.map((r) => ({ idx: r.idx, code: r.prevCode }))),
        redo: () => applyBasePairs(toRestore.map((r) => ({ idx: r.idx, code: r.code }))),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleToggleStream = async () => {
    if (!transportRef.current) return;
    const next = !streamEnabled;
    try {
      // Keep CMD 0x1B active if Gamepad Mode is still running in the background
      const keepHwStream = next || gamepadConfigRef.current.enabled;
      await transportRef.current.setLiveTravelStream(keepHwStream, (ev) =>
        handleIncomingTravel(ev, next)
      );
      setStreamEnabled(next);
      if (!next && !gamepadConfigRef.current.enabled) {
        clearLiveTravel();
        setLastTravelEvent(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleAdcPolling = () => {
    if (!transportRef.current) return;
    if (adcPolling) {
      if (adcTimerRef.current !== null) window.clearInterval(adcTimerRef.current);
      adcTimerRef.current = null;
      setAdcPolling(false);
      return;
    }
    setAdcPolling(true);
    const poll = async () => {
      if (!transportRef.current?.isConnected || document.hidden || !document.hasFocus()) return;
      try {
        const adc = await transportRef.current.readLiveAdcSnapshot();
        setLiveAdc(adc);
      } catch {
        // ignore transient poll errors
      }
    };
    poll();
    adcTimerRef.current = window.setInterval(poll, 250);
  };

  const snapshotForExport = (snap: KeyboardSnapshot) => {
    const saved = lightingRef.current.slots[snap.settings.profile];
    if (!lightingRef.current.enabled || !saved) return cloneSnapshot(snap);
    const { ledPowerOff, ...lights } = saved;
    return cloneSnapshot({ ...snap, ...lights, settings: { ...snap.settings, ledPowerOff } });
  };

  const handleExportJson = async () => {
    if (!snapshot) return;
    const p = (snapshot.settings.profile & 3) as 0 | 1 | 2 | 3;
    const defaultName = `gauss-profile-${p + 1}.json`;
    const payload = {
      ...snapshotForExport(snapshot),
      gamepadProfile: gamepadStoreRef.current.profiles[p],
    };
    const jsonText = JSON.stringify(payload, null, 2);
    try {
      const result = await saveJsonFileDialog(defaultName, jsonText);
      if (result === 'cancelled') return;
      if (result === 'unsupported') {
        const blob = new Blob([jsonText], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        a.click();
        URL.revokeObjectURL(url);
      }
      flashStatus('Exported profile JSON');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const applyProfileToOnboardSlot = async (
    sourceSnap: KeyboardSnapshot,
    sourceGamepadProfile: Partial<GamepadProfileSlot> | undefined,
    opts: {
      targetSlot: 0 | 1 | 2 | 3;
      syncNickname?: string;
      syncGamepad: boolean;
      includePerformance?: boolean;
      performanceScope?: PerformanceApplyScope;
      includeRgb?: boolean;
      rgbScope?: RgbApplyScope;
      includeKeymaps?: boolean;
      keymapScope?: KeymapApplyScope;
      includeSettings?: boolean;
      settingsScope?: SettingsApplyScope;
      fnLayerMapping?: FnLayerMapping;
      libraryProfileId?: string;
      label: string;
    }
  ) => {
    const transport = transportRef.current;
    const currentSnap = snapshotRef.current;
    if (!transport || !currentSnap) return;

    const includePerformance = opts.includePerformance ?? true;
    const performanceScope: PerformanceApplyScope = opts.performanceScope ?? 'all';
    const includeRgb = opts.includeRgb ?? true;
    const rgbScope: RgbApplyScope = opts.rgbScope ?? 'all';
    const includeKeymaps = opts.includeKeymaps ?? true;
    const keymapScope: KeymapApplyScope = opts.keymapScope ?? 'all';
    const includeSettings = opts.includeSettings ?? true;
    const settingsScope: SettingsApplyScope = opts.settingsScope ?? 'all';
    const fnLayerMapping: FnLayerMapping = opts.fnLayerMapping ?? {
      fn1Target: 'none',
      fn2Target: 'none',
    };

    const maxProfiles = Math.max(1, Math.min(4, currentSnap.info.capabilities?.maxProfiles ?? 4));
    const targetSlot = Math.max(0, Math.min(maxProfiles - 1, opts.targetSlot & 3)) as 0 | 1 | 2 | 3;
    setError(null);
    setBusyTask(`Preparing P${targetSlot + 1}…`);

    try {
      await flushPendingKeyWrites();

      let baseline = snapshotRef.current ?? currentSnap;
      if ((baseline.settings.profile & 3) !== targetSlot) {
        setBusyTask(`Switching to P${targetSlot + 1}…`);
        await transport.setProfile(targetSlot);
        await new Promise((r) => setTimeout(r, 80));
        baseline = await transport.readFullSnapshot();
        snapshotRef.current = baseline;
        setSnapshot(baseline);
      }

      const beforeProfileSnap = cloneSnapshot(baseline);
      const beforeGamepadStore = structuredClone(gamepadStoreRef.current);
      const beforeAutoProfile = structuredClone(autoProfileConfigRef.current);
      const beforeProfileLibrary = structuredClone(profileLibraryRef.current);
      const beforeIndicator = structuredClone(profileIndicatorRef.current);

      const compat = analyzeProfileCompatibility(sourceSnap, baseline, {
        includePerformance,
        performanceScope,
        includeRgb,
        rgbScope,
        includeKeymaps,
        keymapScope,
        includeSettings,
        settingsScope,
        fnLayerMapping,
      });
      const targetCaps = baseline.info.capabilities;
      const fnLayerCount = Math.max(1, Math.min(2, targetCaps?.fnLayerCount ?? 2));

      const applyBehaviorSettings = includeSettings && settingsScope !== 'performance';
      const applyPerfSettings = includeSettings && settingsScope !== 'behavior';
      const applyMainRgb = includeRgb && rgbScope !== 'per-key';
      const applyPerKeyRgb = includeRgb && rgbScope !== 'main-side';

      const nextSettings: DeviceSettings = {
        ...baseline.settings,
        profile: targetSlot,
        ...(applyBehaviorSettings
          ? {
              osMode: sourceSnap.settings.osMode,
              wasdArrowSwap: sourceSnap.settings.wasdArrowSwap,
              winLock: sourceSnap.settings.winLock,
              activeFnLayer: fnLayerCount < 2 ? 0 : sourceSnap.settings.activeFnLayer,
            }
          : {}),
        ...(applyPerfSettings
          ? {
              pollingRateCode:
                targetCaps?.supportsPollingRate === false
                  ? baseline.settings.pollingRateCode
                  : sourceSnap.settings.pollingRateCode,
              antiJitter:
                targetCaps?.supportsFalsetouchGuard === false
                  ? baseline.settings.antiJitter
                  : sourceSnap.settings.antiJitter,
              stabilizerLevel:
                targetCaps?.supportsRtStabilizer === false
                  ? baseline.settings.stabilizerLevel
                  : sourceSnap.settings.stabilizerLevel,
            }
          : {}),
        ...(applyMainRgb ? { ledPowerOff: sourceSnap.settings.ledPowerOff } : {}),
      };

      if (includeSettings || includeRgb) {
        setBusyTask(`Flashing "${opts.label}" → P${targetSlot + 1} (Settings & RGB)…`);
      }
      if (includeSettings) {
        const settingsChanged =
          nextSettings.osMode !== baseline.settings.osMode ||
          nextSettings.activeFnLayer !== baseline.settings.activeFnLayer ||
          nextSettings.antiJitter !== baseline.settings.antiJitter ||
          nextSettings.stabilizerLevel !== baseline.settings.stabilizerLevel ||
          nextSettings.wasdArrowSwap !== baseline.settings.wasdArrowSwap;
        if (settingsChanged) {
          await transport.setKeyboardSettings(nextSettings);
        }
        if (
          applyPerfSettings &&
          targetCaps?.supportsPollingRate !== false &&
          nextSettings.pollingRateCode !== baseline.settings.pollingRateCode
        ) {
          await transport.setPollingRate(nextSettings.pollingRateCode);
        }
      }
      if (
        nextSettings.ledPowerOff !== baseline.settings.ledPowerOff ||
        nextSettings.winLock !== baseline.settings.winLock
      ) {
        await transport.setPowerFlags(nextSettings.ledPowerOff, nextSettings.winLock);
      }

      let nextRgb: RgbSettings = baseline.rgb;
      let nextSideRgb = baseline.sideRgb;
      let nextPerKeyRgb = baseline.perKeyRgb;

      if (applyMainRgb) {
        nextRgb = sourceSnap.rgb
          ? { ...sourceSnap.rgb, direction: sourceSnap.rgb.direction ?? 0 }
          : baseline.rgb;
        if (rgbSettingsDiffer(nextRgb, baseline.rgb)) {
          await transport.setRgb(nextRgb);
        }

        if (targetCaps?.supportsSideLed && transport.setSideRgb && sourceSnap.sideRgb) {
          const candSide: RgbSettings = {
            ...sourceSnap.sideRgb,
            direction: sourceSnap.sideRgb.direction ?? 0,
          };
          const curSide = baseline.sideRgb;
          if (!curSide || rgbSettingsDiffer(candSide, curSide)) {
            await transport.setSideRgb(candSide);
          }
          nextSideRgb = candSide;
        }
      }

      if (applyPerKeyRgb && sourceSnap.perKeyRgb && Object.keys(sourceSnap.perKeyRgb).length > 0) {
        let perKeyDiffers = false;
        const perKeyPairs: Array<[number, number]> = compat.isSameBoard
          ? getBoardKeysForSnapshot(baseline).map((k) => [k.keyIdx, k.keyIdx])
          : Array.from(compat.targetToSourceKeyIdx.entries());
        for (const [targetIdx, srcIdx] of perKeyPairs) {
          const a = sourceSnap.perKeyRgb[srcIdx];
          const b = baseline.perKeyRgb[targetIdx];
          if (!a) continue;
          if (!b || a.r !== b.r || a.g !== b.g || a.b !== b.b) {
            perKeyDiffers = true;
            break;
          }
        }
        if (perKeyDiffers) {
          const mergedPerKey: Record<number, RgbColor> = { ...baseline.perKeyRgb };
          for (const [targetIdx, srcIdx] of perKeyPairs) {
            if (sourceSnap.perKeyRgb[srcIdx]) {
              mergedPerKey[targetIdx] = { ...sourceSnap.perKeyRgb[srcIdx] };
            }
          }
          let colorsToWrite = mergedPerKey;
          if (profileIndicatorRef.current.enabled) {
            const updatedInd = commitProfileIndicator((prev) => ({
              ...prev,
              savedPerKeyCustom: structuredClone(mergedPerKey),
              ...(nextRgb.mode === 13 ? { backgroundOrigin: { kind: 'perKeyCustom' as const } } : {}),
            }));
            if (nextRgb.mode === 13) {
              const composed = composePerKeyWithIndicator(
                mergedPerKey,
                updatedInd,
                targetSlot,
                baseline.keymaps,
                profileLibraryRef.current,
                getBoardKeysForSnapshot(baseline),
                baseline.info.deviceId
              );
              colorsToWrite = composed.colors;
            }
          } else if (profileIndicatorRef.current.savedPerKeyCustom) {
            commitProfileIndicator((prev) => ({
              ...prev,
              savedPerKeyCustom: undefined,
            }));
          }
          await transport.writePerKeyRgb(colorsToWrite, nextRgb.mode === 13 ? nextRgb.direction : 0);
          nextPerKeyRgb = colorsToWrite;
        }
      }

      // Diff-based batched & verified Hall-effect key config write (rescaled & capability-safe)
      const normalizedKeys: Record<number, KeyHallConfig> = { ...baseline.keys };
      if (includePerformance) {
        setBusyTask(`Flashing "${opts.label}" → P${targetSlot + 1} (Hall Config)…`);
        const hallEntries: { keyIdx: number; base: KeyHallConfig; next: KeyHallConfig }[] = [];
        for (const [targetIdx, srcIdx] of compat.targetToSourceKeyIdx.entries()) {
          const rawCfg = sourceSnap.keys[srcIdx];
          const base = baseline.keys[targetIdx];
          if (!rawCfg || !base) continue;
          const cfg = adaptKeyHallConfigForTarget(
            rawCfg,
            targetIdx,
            base,
            compat,
            baseline,
            performanceScope
          );
          normalizedKeys[targetIdx] = cfg;
          hallEntries.push({ keyIdx: targetIdx, base, next: cfg });
        }
        if (hallEntries.length > 0) {
          await transport.writeKeyHallBatch(hallEntries);
        }
      }

      // Diff-based keymap & action slots (Base + DKS/MT slots 1..3)
      const nextBase = { ...(baseline.keymaps.base ?? {}) };
      const nextSlots: Record<0 | 1 | 2 | 3, Record<number, number>> = {
        0: { ...(baseline.actionSlots[0] ?? baseline.keymaps.base ?? {}) },
        1: { ...(baseline.actionSlots[1] ?? {}) },
        2: { ...(baseline.actionSlots[2] ?? {}) },
        3: { ...(baseline.actionSlots[3] ?? {}) },
      };

      const includeAdvancedSlots = includePerformance && performanceScope !== 'actuation-rt';

      if (includeKeymaps || includeAdvancedSlots) {
        setBusyTask(`Flashing "${opts.label}" → P${targetSlot + 1} (Keymaps)…`);
      }

      if (includeKeymaps) {
        const sourceBase = sourceSnap.keymaps?.base ?? sourceSnap.actionSlots?.[0];
        if (sourceBase) {
          for (const [targetIdx, srcIdx] of compat.targetToSourceKeyIdx.entries()) {
            const rawCode = sourceBase[srcIdx];
            if (rawCode === undefined) continue;
            const code = Number(rawCode) >>> 0;
            if (keymapScope === 'remaps-only') {
              const srcDefault = compat.sourceDefaultCodes.get(srcIdx);
              if (srcDefault !== undefined && code === (srcDefault >>> 0)) {
                continue;
              }
            }
            const cur = (baseline.keymaps.base?.[targetIdx] ?? 0) >>> 0;
            if (code === cur) continue;
            if (isHardlockedKeycode(cur) || isHardlockedKeycode(code)) continue;
            await transport.writeActionSlotKey(targetSlot, 0, targetIdx, code);
            nextBase[targetIdx] = code;
            nextSlots[0][targetIdx] = code;
          }
        }
      }

      if (includeAdvancedSlots) {
        for (const slotIdx of [1, 2, 3] as const) {
          const srcSlot = sourceSnap.actionSlots?.[slotIdx];
          if (!srcSlot) continue;
          for (const [targetIdx, srcIdx] of compat.targetToSourceKeyIdx.entries()) {
            const rawCode = srcSlot[srcIdx];
            if (rawCode === undefined) continue;
            const code = Number(rawCode) >>> 0;
            const cur = (baseline.actionSlots[slotIdx]?.[targetIdx] ?? 0) >>> 0;
            if (code === cur) continue;
            await transport.writeActionSlotKey(targetSlot, slotIdx, targetIdx, code);
            nextSlots[slotIdx][targetIdx] = code;
          }
        }
      }

      // Optional global Fn1 / Fn2 layers with explicit Source -> Target routing
      let nextFn1 = baseline.keymaps.fn1;
      let nextFn2 = baseline.keymaps.fn2;
      if (fnLayerMapping.fn1Target !== 'none' || fnLayerMapping.fn2Target !== 'none') {
        const isV509FullLayerWrite = baseline.info.protocolType === 'akko-v509';
        const writeFnLayerIfChanged = async (
          targetLayer: 'fn1' | 'fn2',
          srcLayer: Record<number, number> | undefined,
          curLayer: Record<number, number>
        ): Promise<Record<number, number>> => {
          if (!srcLayer || Object.keys(srcLayer).length === 0) return curLayer;
          const changedKeys: number[] = [];
          const merged: Record<number, number> = { ...curLayer };
          for (const [targetIdx, srcIdx] of compat.targetToSourceKeyIdx.entries()) {
            const rawCode = srcLayer[srcIdx];
            if (rawCode === undefined) continue;
            const code = Number(rawCode) >>> 0;
            const cur = (curLayer[targetIdx] ?? 0) >>> 0;
            if (code !== cur) {
              merged[targetIdx] = code;
              changedKeys.push(targetIdx);
            }
          }
          if (changedKeys.length === 0) return curLayer;
          if (isV509FullLayerWrite) {
            await transport.writeKeymapEntry(
              targetSlot,
              nextSettings.osMode,
              targetLayer,
              changedKeys[0],
              merged[changedKeys[0]],
              merged
            );
          } else {
            for (const targetIdx of changedKeys) {
              await transport.writeKeymapEntry(
                targetSlot,
                nextSettings.osMode,
                targetLayer,
                targetIdx,
                merged[targetIdx],
                merged
              );
            }
          }
          return merged;
        };

        if (fnLayerMapping.fn1Target !== 'none') {
          const srcFn = sourceSnap.keymaps?.[fnLayerMapping.fn1Target];
          nextFn1 = await writeFnLayerIfChanged('fn1', srcFn, baseline.keymaps.fn1);
        }
        if (fnLayerCount >= 2 && fnLayerMapping.fn2Target !== 'none') {
          const srcFn = sourceSnap.keymaps?.[fnLayerMapping.fn2Target];
          nextFn2 = await writeFnLayerIfChanged('fn2', srcFn, baseline.keymaps.fn2);
        }
      }

      const updatedSnap: KeyboardSnapshot = {
        ...baseline,
        settings: nextSettings,
        rgb: nextRgb,
        ...(nextSideRgb ? { sideRgb: nextSideRgb } : {}),
        perKeyRgb: nextPerKeyRgb,
        keys: normalizedKeys,
        keymaps: { base: nextBase, fn1: nextFn1, fn2: nextFn2 },
        actionSlots: nextSlots,
      };
      snapshotRef.current = updatedSnap;
      setSnapshot(updatedSnap);
      if (includeRgb) rememberLighting(updatedSnap);
      setMacroSlots({});
      hydratedDksKeysRef.current.clear();
      for (const cfg of Object.values(updatedSnap.keys)) {
        if (cfg.mode === 2) {
          hydratedDksKeysRef.current.add(`${targetSlot}:${cfg.keyIdx}`);
        }
      }
      void syncAutoProfileActiveProfile(targetSlot, true);

      // Sync optional slot nickname
      if (opts.syncNickname !== undefined) {
        const curAuto = autoProfileConfigRef.current;
        const nextNames = [...curAuto.profileNames] as [string, string, string, string];
        nextNames[targetSlot] = opts.syncNickname.trim().slice(0, 20);
        handleChangeAutoProfileConfig({ ...curAuto, profileNames: nextNames });
      }

      // Sync optional Gamepad Mode profile slot
      if (opts.syncGamepad && sourceGamepadProfile && typeof sourceGamepadProfile === 'object') {
        const def = makeDefaultGamepadSettings();
        const curStore = gamepadStoreRef.current;
        const nextProfiles = [...curStore.profiles] as GamepadStore['profiles'];
        nextProfiles[targetSlot] = {
          presetName:
            typeof sourceGamepadProfile.presetName === 'string' && sourceGamepadProfile.presetName
              ? sourceGamepadProfile.presetName
              : curStore.profiles[targetSlot].presetName,
          enabled: Boolean(sourceGamepadProfile.enabled),
          config: normalizeGamepadSettings(sourceGamepadProfile.config, def.config),
        };
        const nextStore: GamepadStore = { ...curStore, profiles: nextProfiles };
        commitGamepadStore(nextStore);
      }
      applyGamepadForProfileRef.current(targetSlot, { reason: 'switch' });

      // Record informational per-device slot binding if flashed from Local Profile Library
      if (opts.libraryProfileId) {
        commitProfileLibrary((prev) =>
          setSlotBindingForDevice(prev, baseline.info.deviceId, targetSlot, opts.libraryProfileId!)
        );
      }

      const afterProfileSnap = cloneSnapshot(updatedSnap);
      const afterGamepadStore = structuredClone(gamepadStoreRef.current);
      const afterAutoProfile = structuredClone(autoProfileConfigRef.current);
      const afterProfileLibrary = structuredClone(profileLibraryRef.current);
      const afterIndicator = structuredClone(profileIndicatorRef.current);
      const replayScopeOpts = {
        targetSlot,
        syncGamepad: false,
        includePerformance,
        performanceScope,
        includeRgb,
        rgbScope,
        includeKeymaps,
        keymapScope,
        includeSettings,
        settingsScope,
        fnLayerMapping: {
          fn1Target: (fnLayerMapping.fn1Target !== 'none' ? 'fn1' : 'none') as 'none' | 'fn1',
          fn2Target: (fnLayerMapping.fn2Target !== 'none' ? 'fn2' : 'none') as 'none' | 'fn2',
        },
        label: opts.label,
      };
      history.push({
        label: `Apply profile "${opts.label}" to P${targetSlot + 1}`,
        scope: 'hardware',
        deviceId: baseline.info.deviceId,
        profile: targetSlot,
        undo: async () => {
          commitProfileIndicator(() => structuredClone(beforeIndicator));
          await applyProfileToOnboardSlot(beforeProfileSnap, undefined, replayScopeOpts);
          commitGamepadStore(structuredClone(beforeGamepadStore));
          applyGamepadForProfileRef.current(targetSlot, { reason: 'switch' });
          handleChangeAutoProfileConfig(structuredClone(beforeAutoProfile));
          commitProfileLibrary(() => structuredClone(beforeProfileLibrary));
        },
        redo: async () => {
          commitProfileIndicator(() => structuredClone(afterIndicator));
          await applyProfileToOnboardSlot(afterProfileSnap, undefined, replayScopeOpts);
          commitGamepadStore(structuredClone(afterGamepadStore));
          applyGamepadForProfileRef.current(targetSlot, { reason: 'switch' });
          handleChangeAutoProfileConfig(structuredClone(afterAutoProfile));
          commitProfileLibrary(() => structuredClone(afterProfileLibrary));
        },
      });

      flashStatus(
        compat.isSameBoard
          ? `Flashed "${opts.label}" to P${targetSlot + 1}`
          : `Cross-loaded "${opts.label}" → P${targetSlot + 1} (${compat.matchedCount} keys mapped)`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleImportJson = async (file: File) => {
    if (!transportRef.current || !snapshot) return;
    try {
      const parsed = JSON.parse(await file.text()) as KeyboardSnapshot & {
        gamepadProfile?: Partial<GamepadProfileSlot>;
        gaussLocalProfile?: { name?: string };
      };
      if (!parsed.keys || !parsed.settings) throw new Error('Invalid profile JSON format');
      const targetSlot = (snapshot.settings.profile & 3) as 0 | 1 | 2 | 3;
      const label =
        parsed.gaussLocalProfile?.name?.trim() ||
        file.name.replace(/\.json$/i, '') ||
        `Profile P${targetSlot + 1}`;
      await applyProfileToOnboardSlot(parsed, parsed.gamepadProfile, {
        targetSlot,
        syncGamepad: Boolean(parsed.gamepadProfile),
        label,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const commitProfileLibraryWithHistory = (
    label: string,
    updater: (prev: LocalProfileLibrary) => LocalProfileLibrary
  ) => {
    const before = structuredClone(profileLibraryRef.current);
    commitProfileLibrary(updater);
    const after = structuredClone(profileLibraryRef.current);
    history.push({
      label,
      scope: 'host',
      undo: () => {
        commitProfileLibrary(() => structuredClone(before));
      },
      redo: () => {
        commitProfileLibrary(() => structuredClone(after));
      },
    });
  };

  const handleSaveCurrentToLibrary = (meta: SaveProfileMetaInput) => {
    const snap = snapshotRef.current;
    if (!snap) return;
    const p = (snap.settings.profile & 3) as 0 | 1 | 2 | 3;
    const now = Date.now();
    const gpSlot = meta.includeGamepad
      ? (JSON.parse(JSON.stringify(gamepadStoreRef.current.profiles[p])) as GamepadProfileSlot)
      : undefined;
    const cleanAuthor = sanitizeProfileAuthor(meta.author);
    const newProfile: LocalProfile = {
      id: makeProfileId(),
      name: sanitizeProfileName(meta.name, `Profile P${p + 1}`),
      ...(cleanAuthor ? { author: cleanAuthor } : {}),
      notes: meta.notes.trim().slice(0, 240),
      tags: sanitizeProfileTags(meta.tags),
      color: meta.color,
      customColor: meta.customColor,
      createdAt: now,
      updatedAt: now,
      schemaVersion: 1,
      snapshot: snapshotForExport(snap),
      gamepadProfile: gpSlot,
    };
    commitProfileLibraryWithHistory(`Save profile "${newProfile.name}"`, (prev) =>
      setSlotBindingForDevice(
        {
          ...prev,
          profiles: [newProfile, ...prev.profiles],
        },
        snap.info.deviceId,
        p,
        newProfile.id
      )
    );
    flashStatus(`Saved "${newProfile.name}" to Local Profile Library`);
  };

  const handleOverwriteLibraryProfile = (id: string) => {
    const snap = snapshotRef.current;
    if (!snap) return;
    const p = (snap.settings.profile & 3) as 0 | 1 | 2 | 3;
    const existing = profileLibraryRef.current.profiles.find((pr) => pr.id === id);
    if (!existing) return;
    const gpSlot = existing.gamepadProfile
      ? (JSON.parse(JSON.stringify(gamepadStoreRef.current.profiles[p])) as GamepadProfileSlot)
      : undefined;
    commitProfileLibraryWithHistory(`Overwrite profile "${existing.name}"`, (prev) => ({
      ...prev,
      profiles: prev.profiles.map((pr) =>
        pr.id === id
          ? {
              ...pr,
              updatedAt: Date.now(),
              snapshot: snapshotForExport(snap),
              gamepadProfile: gpSlot,
            }
          : pr
      ),
    }));
    flashStatus(`Updated "${existing.name}" from active P${p + 1}`);
  };

  const handleUpdateLibraryProfileMeta = (
    id: string,
    patch: Pick<LocalProfile, 'name' | 'author' | 'notes' | 'tags' | 'color' | 'customColor'>
  ) => {
    const cleanAuthor = sanitizeProfileAuthor(patch.author ?? '');
    commitProfileLibraryWithHistory(`Edit profile "${patch.name}"`, (prev) => ({
      ...prev,
      profiles: prev.profiles.map((pr) =>
        pr.id === id
          ? {
              ...pr,
              name: sanitizeProfileName(patch.name, pr.name),
              author: cleanAuthor || undefined,
              notes: patch.notes.trim().slice(0, 240),
              tags: sanitizeProfileTags(patch.tags),
              color: patch.color,
              customColor: patch.customColor,
              updatedAt: Date.now(),
            }
          : pr
      ),
    }));
    flashStatus(`Updated profile "${patch.name}"`);
  };

  const handleDuplicateLibraryProfile = (id: string) => {
    const src = profileLibraryRef.current.profiles.find((pr) => pr.id === id);
    if (!src) return;
    const now = Date.now();
    const copy: LocalProfile = {
      ...src,
      id: makeProfileId(),
      name: sanitizeProfileName(`${src.name} Copy`),
      createdAt: now,
      updatedAt: now,
      snapshot: cloneSnapshot(src.snapshot),
      gamepadProfile: src.gamepadProfile
        ? (JSON.parse(JSON.stringify(src.gamepadProfile)) as GamepadProfileSlot)
        : undefined,
    };
    commitProfileLibraryWithHistory(`Duplicate profile "${src.name}"`, (prev) => ({
      ...prev,
      profiles: [copy, ...prev.profiles],
    }));
    flashStatus(`Duplicated "${src.name}"`);
  };

  const handleDeleteLibraryProfile = (id: string) => {
    const target = profileLibraryRef.current.profiles.find((pr) => pr.id === id);
    commitProfileLibraryWithHistory(
      target ? `Delete profile "${target.name}"` : 'Delete profile',
      (prev) => ({
        ...prev,
        profiles: prev.profiles.filter((pr) => pr.id !== id),
        ...removeProfileFromSlotBindings(prev, id),
      })
    );
    if (target) flashStatus(`Deleted "${target.name}" from library`);
  };

  const handleExportLibraryProfile = async (id: string) => {
    const prof = profileLibraryRef.current.profiles.find((pr) => pr.id === id);
    if (!prof) return;
    const slug = prof.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'profile';
    const defaultName = `gauss-${slug}.json`;
    const jsonText = serializeLocalProfileForExport(prof);
    try {
      const result = await saveJsonFileDialog(defaultName, jsonText);
      if (result === 'cancelled') return;
      if (result === 'unsupported') {
        const blob = new Blob([jsonText], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        a.click();
        URL.revokeObjectURL(url);
      }
      flashStatus(`Exported "${prof.name}" JSON`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportLibraryProfile = (profile: LocalProfile): LocalProfile => {
    const item: LocalProfile = {
      ...profile,
      id: makeProfileId(),
      updatedAt: Date.now(),
    };
    commitProfileLibraryWithHistory(`Import profile "${item.name}"`, (prev) => ({
      ...prev,
      profiles: [item, ...prev.profiles],
    }));
    flashStatus(`Imported "${item.name}" into Local Profile Library`);
    return item;
  };

  const handleApplyLibraryProfile = async (profile: LocalProfile, opts: ApplyProfileOptions) => {
    await applyProfileToOnboardSlot(profile.snapshot, profile.gamepadProfile, {
      targetSlot: opts.targetSlot,
      syncNickname: opts.syncNickname ? profile.name : undefined,
      syncGamepad: opts.syncGamepad,
      includePerformance: opts.includePerformance,
      performanceScope: opts.performanceScope,
      includeRgb: opts.includeRgb,
      rgbScope: opts.rgbScope,
      includeKeymaps: opts.includeKeymaps,
      keymapScope: opts.keymapScope,
      includeSettings: opts.includeSettings,
      settingsScope: opts.settingsScope,
      fnLayerMapping: opts.fnLayerMapping,
      libraryProfileId: profile.id,
      label: profile.name,
    });
  };

  const isDesktop = isTauriDesktop();
  const hostOs = isDesktop ? 'windows' : detectHostOs();
  const [helperConnected, setHelperConnected] = useState<boolean>(() => isHelperConnected());
  const [helperPhase, setHelperPhase] = useState<HelperPhase>(() => getHelperPhase());
  const [desktopDetected, setDesktopDetected] = useState<boolean>(() => isDesktopAppDetected());
  const [webAppDetected, setWebAppDetected] = useState<boolean>(false);
  const [recheckingConflict, setRecheckingConflict] = useState(false);
  useEffect(() => {
    if (isDesktop) return;
    const unsubStatus = subscribeHelperStatus(setHelperConnected);
    const unsubPhase = subscribeHelperPhase(setHelperPhase);
    const unsubDesktop = subscribeDesktopDetected(setDesktopDetected);
    startHelperMonitor();
    setHelperConnected(isHelperConnected());
    setHelperPhase(getHelperPhase());
    setDesktopDetected(isDesktopAppDetected());
    return () => {
      unsubStatus();
      unsubPhase();
      unsubDesktop();
    };
  }, [isDesktop]);
  useEffect(() => {
    if (!isDesktop) return;
    let mounted = true;
    let unlisten: (() => void) | null = null;
    void getWebAppActive().then((active) => {
      if (mounted) setWebAppDetected(active);
    });
    void listenWebAppPresenceChanged((active) => {
      if (mounted) setWebAppDetected(active);
    }).then((fn) => {
      if (mounted) {
        unlisten = fn;
      } else {
        fn();
      }
    });
    return () => {
      mounted = false;
      unlisten?.();
    };
  }, [isDesktop]);
  const instanceConflict = isDesktop ? webAppDetected : desktopDetected;
  const handleRecheckConflict = async () => {
    setRecheckingConflict(true);
    try {
      if (isDesktop) {
        setWebAppDetected(await getWebAppActive());
      } else {
        await probeHelper(700);
      }
    } finally {
      setRecheckingConflict(false);
    }
  };
  const hasNative = isDesktop || helperConnected;
  const helperTrying = !isDesktop && (helperPhase === 'checking' || helperPhase === 'launching');

  const appVersion = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '2.0.6';
  const buildId = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : '';
  const [updateStatus, setUpdateStatus] = useState<AllUpdatesStatus | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [binaryUpdateProgress, setBinaryUpdateProgress] = useState<AppUpdateSnapshot | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateModalMode, setUpdateModalMode] = useState<UpdateModalMode>('prompt');
  const promptedUpdateKeyRef = useRef<string | null>(null);
  const lastAutoCheckRef = useRef<number>(0);
  const prevHelperVersionRef = useRef<string | null>(null);

  const SKIPPED_UPDATE_STORAGE_KEY = 'gauss-skipped-update-version';
  const getUpdateVersionKey = (status: AllUpdatesStatus | null): string | null => {
    if (status?.binary?.hasUpdate) {
      return `binary:${status.binary.target}:${status.binary.latestVersion}`;
    }
    if (status?.web?.hasUpdate) {
      return `web:${status.web.latestVersion}:${status.web.latestBuildId}`;
    }
    return null;
  };
  const hasAvailableUpdate = Boolean(
    updateStatus?.web?.hasUpdate || updateStatus?.binary?.hasUpdate
  );

  const handleOpenChangelog = useCallback(() => {
    setUpdateModalMode('changelog');
    setUpdateModalOpen(true);
  }, []);

  const handleSkipUpdateVersion = useCallback(() => {
    const versionKey = getUpdateVersionKey(updateStatus);
    if (versionKey) {
      try {
        localStorage.setItem(SKIPPED_UPDATE_STORAGE_KEY, versionKey);
      } catch {
        // ignore storage errors
      }
      promptedUpdateKeyRef.current = versionKey;
    }
    setUpdateModalOpen(false);
  }, [updateStatus]);

  const isBinaryUpdating =
    binaryUpdateProgress?.phase === 'checking' ||
    binaryUpdateProgress?.phase === 'downloading' ||
    binaryUpdateProgress?.phase === 'verifying' ||
    binaryUpdateProgress?.phase === 'installing' ||
    binaryUpdateProgress?.phase === 'restarting';

  const handleInstallDesktopUpdate = useCallback(async () => {
    if (!isDesktop || isBinaryUpdating) return;
    try {
      await installDesktopUpdate();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setBinaryUpdateProgress({
        phase: 'error',
        currentVersion: appVersion,
        latestVersion: updateStatus?.binary?.latestVersion ?? null,
        releaseUrl: updateStatus?.binary?.releaseUrl ?? null,
        downloadedBytes: 0,
        totalBytes: 0,
        percent: 0,
        message: null,
        error: msg,
        checkedAtMs: Date.now(),
      });
      flashStatus(`Update failed: ${msg}`);
    }
  }, [isDesktop, isBinaryUpdating, appVersion, updateStatus?.binary, flashStatus]);

  useEffect(() => {
    if (isDesktop) {
      let unlisten: (() => void) | null = null;
      void getDesktopUpdateState().then((s) => {
        if (s && s.phase !== 'idle') setBinaryUpdateProgress(s);
      });
      void listenDesktopUpdateProgress((s) => {
        setBinaryUpdateProgress(s);
      }).then((fn) => {
        unlisten = fn;
      });
      return () => {
        unlisten?.();
      };
    }

    if (helperConnected) {
      const curVer = getHelperVersion();
      if (
        prevHelperVersionRef.current &&
        curVer &&
        curVer !== prevHelperVersionRef.current
      ) {
        flashStatus(`Gauss Helper updated to v${curVer}`);
        setBinaryUpdateProgress(null);
      }
      if (curVer) {
        prevHelperVersionRef.current = curVer;
      }

      void getHelperUpdateStatus().then((s) => {
        if (s && s.phase !== 'idle') setBinaryUpdateProgress(s);
      });
      const unsub = listenHelperUpdateStatus((s) => {
        setBinaryUpdateProgress(s);
      });
      return () => {
        unsub();
      };
    }

    setBinaryUpdateProgress((prev) => (prev?.phase === 'restarting' ? prev : null));
  }, [isDesktop, helperConnected, flashStatus]);

  const handleCheckUpdates = useCallback(
    async (force = false) => {
      setCheckingUpdate(true);
      try {
        const res = await checkForUpdates({
          isDesktop,
          appVersion,
          buildId,
          helperVersion: isDesktop || !helperConnected ? null : getHelperVersion(),
          force,
        });
        lastAutoCheckRef.current = Date.now();
        setUpdateStatus(res);

        // Keep Helper's native tray menu synced immediately when a newer Helper version is detected
        // (skip redundant Helper API hits if the frontend just received a definitive 404 or rate-limit)
        const skipHelperRedundantCheck =
          res.binaryCheckError === 'not-found' || res.binaryCheckError === 'rate-limited';
        if (
          !isDesktop &&
          helperConnected &&
          (res.binary?.hasUpdate || (force && !skipHelperRedundantCheck))
        ) {
          void triggerHelperUpdateCheck();
        }

        if (force) {
          const msgs: string[] = [];
          if (res.web?.hasUpdate) {
            msgs.push('New Web App update ready — click Update to refresh');
          }
          if (res.binary?.hasUpdate) {
            if (res.binary.target === 'desktop') {
              msgs.push(
                `Gauss Desktop update available: v${res.binary.currentVersion} → v${res.binary.latestVersion}`
              );
            } else {
              msgs.push(
                `Gauss Helper v${res.binary.latestVersion} available — update from the Helper tray menu`
              );
            }
          }
          if (msgs.length > 0) {
            flashStatus(msgs.join(' · '));
          } else if (isDesktop && res.binaryCheckFailed) {
            flashStatus(formatBinaryCheckErrorDetail(res.binaryCheckError));
          } else if (!isDesktop && res.webCheckFailed && (!helperConnected || res.binaryCheckFailed)) {
            flashStatus(
              helperConnected && res.binaryCheckError && res.binaryCheckError !== 'network'
                ? formatBinaryCheckErrorDetail(res.binaryCheckError)
                : 'Could not reach update server — check your connection'
            );
          } else if (isDesktop && res.binary) {
            flashStatus(`Gauss Desktop v${res.binary.currentVersion} is up to date`);
          } else if (helperConnected && res.binary) {
            flashStatus(
              `Web App v${appVersion} & Gauss Helper v${res.binary.currentVersion} are up to date`
            );
          } else if (helperConnected && res.binaryCheckFailed) {
            flashStatus(
              `Web App v${appVersion} is up to date · ${formatBinaryCheckErrorDetail(res.binaryCheckError)}`
            );
          } else {
            flashStatus(`Gauss Web App v${appVersion} is up to date`);
          }
        }
      } finally {
        setCheckingUpdate(false);
      }
    },
    [isDesktop, helperConnected, appVersion, buildId, flashStatus]
  );

  // Check for updates automatically on launch / helper connect
  useEffect(() => {
    void handleCheckUpdates(false);
  }, [isDesktop, helperConnected, handleCheckUpdates]);

  // Show launch update popup once per session when a new version is found (unless user skipped this version)
  useEffect(() => {
    if (instanceConflict) return;
    const versionKey = getUpdateVersionKey(updateStatus);
    if (!versionKey) return;
    if (promptedUpdateKeyRef.current === versionKey) return;
    try {
      if (localStorage.getItem(SKIPPED_UPDATE_STORAGE_KEY) === versionKey) {
        promptedUpdateKeyRef.current = versionKey;
        return;
      }
    } catch {
      // ignore storage errors
    }
    promptedUpdateKeyRef.current = versionKey;
    setUpdateModalMode('prompt');
    setUpdateModalOpen(true);
  }, [updateStatus, instanceConflict]);

  // In Web App mode, quietly check for freshly deployed web builds when returning to the tab (>5 min)
  useEffect(() => {
    if (isDesktop) return;
    const onVis = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastAutoCheckRef.current > 5 * 60 * 1000) {
        void handleCheckUpdates(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [isDesktop, handleCheckUpdates]);

  const webHidSupported = typeof navigator !== 'undefined' && 'hid' in navigator;
  const hidSupported = hasNative || webHidSupported;
  const autoConnectAttemptedRef = useRef(false);
  const [recognizedDevices, setRecognizedDevices] = useState<RecognizedDevice[]>([]);
  const [scanningDevices, setScanningDevices] = useState(false);

  const scanRecognizedDevices = useCallback(async () => {
    if (instanceConflict || snapshot) return;
    setScanningDevices(true);
    try {
      const devices = await listRecognizedDevices({
        includeExperimental: experimentalBoards,
      });
      setRecognizedDevices(devices);
    } finally {
      setScanningDevices(false);
    }
  }, [instanceConflict, snapshot, experimentalBoards]);

  useEffect(() => {
    if (instanceConflict || snapshot) return;
    void scanRecognizedDevices();
  }, [instanceConflict, snapshot, hasNative, experimentalBoards, scanRecognizedDevices]);

  useEffect(() => {
    if (instanceConflict || snapshot || hasNative) return;
    if (typeof navigator === 'undefined' || !('hid' in navigator)) return;
    const onHidChange = () => {
      void scanRecognizedDevices();
    };
    navigator.hid.addEventListener('connect', onHidChange);
    navigator.hid.addEventListener('disconnect', onHidChange);
    return () => {
      navigator.hid.removeEventListener('connect', onHidChange);
      navigator.hid.removeEventListener('disconnect', onHidChange);
    };
  }, [instanceConflict, snapshot, hasNative, scanRecognizedDevices]);
  const switchProfileRef = useRef(handleSwitchProfile);
  switchProfileRef.current = handleSwitchProfile;

  // Sync minimize-to-tray preference with native Tauri tray state
  useEffect(() => {
    if (!isDesktop) return;
    void setMinimizeToTray(minimizeToTray);
  }, [isDesktop, minimizeToTray]);

  // Load device-scoped GamepadStore whenever the connected board changes (real hardware only)
  const lastGamepadDeviceIdRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (transportRef.current?.isSimulator) return;
    const devId = snapshot?.info.deviceId;
    if (devId === undefined || devId === lastGamepadDeviceIdRef.current) return;
    lastGamepadDeviceIdRef.current = devId;
    const nextStore = loadInitialGamepadStore(
      devId,
      snapshot?.keymaps.base,
      activeBoardLayout,
      snapshot?.slots
    );
    gamepadStoreRef.current = nextStore;
    setRealGamepadStoreState(nextStore);
  }, [snapshot?.info.deviceId, activeBoardLayout]);

  // Sync rotary knob 2:1 click filter with native main-thread WH_KEYBOARD_LL hook (Desktop or Gauss Helper)
  const knobCcwAction = activeBoardLayout.knob?.actions.find((a) => a.id === 'ccw');
  const knobCwAction = activeBoardLayout.knob?.actions.find((a) => a.id === 'cw');
  const knobCcwIdx = knobCcwAction?.keyIdx ?? 90;
  const knobCwIdx = knobCwAction?.keyIdx ?? 91;
  const knobCcwCode = snapshot?.keymaps.base?.[knobCcwIdx] ?? knobCcwAction?.defaultCode ?? 0x00ea0003; // default Vol -
  const knobCwCode = snapshot?.keymaps.base?.[knobCwIdx] ?? knobCwAction?.defaultCode ?? 0x00e90003;  // default Vol +

  useEffect(() => {
    if (!hasNative || isDemoActive) return;
    const ccw = akkoCodeToWinVk(knobCcwCode);
    const cw = akkoCodeToWinVk(knobCwCode);
    const vks = [ccw.vk, cw.vk].filter((v): v is number => v !== null);
    const effectiveVks = vks.length > 0 ? vks : [0xae, 0xaf];
    void setKnobFilter(hasKnob ? realKnobFilterEnabled : false, effectiveVks, realKnobFilterWindowMs).catch((err) =>
      setError(err instanceof Error ? err.message : String(err))
    );
  }, [hasNative, isDemoActive, hasKnob, realKnobFilterEnabled, realKnobFilterWindowMs, knobCcwCode, knobCwCode]);

  // One-time cleanup: if a previous test build left F23/F24 on the MOD007 knob, automatically restore Vol-/Vol+
  useEffect(() => {
    if (!hasNative || !snapshot || legacyKnobRestoreRef.current) return;
    if (snapshot.info.protocolType !== 'akko-v509') return;
    const tr = transportRef.current;
    if (!tr?.isConnected || tr.isSimulator) return;
    const ccw = snapshot.keymaps.base?.[90];
    const cw = snapshot.keymaps.base?.[91];
    if (ccw === LEGACY_KNOB_PROXY_CCW && cw === LEGACY_KNOB_PROXY_CW) {
      legacyKnobRestoreRef.current = true;
      let restoreCcw = 0x00ea0003;
      let restoreCw = 0x00e90003;
      try {
        const savedCcw = Number(localStorage.getItem('gauss-knob-proxy-ccw'));
        const savedCw = Number(localStorage.getItem('gauss-knob-proxy-cw'));
        if (Number.isFinite(savedCcw) && savedCcw > 0) restoreCcw = savedCcw >>> 0;
        if (Number.isFinite(savedCw) && savedCw > 0) restoreCw = savedCw >>> 0;
      } catch {
        // ignore
      }
      void (async () => {
        try {
          const { profile, osMode } = snapshot.settings;
          const base = snapshot.keymaps.base ?? {};
          await tr.writeKeymapEntry(profile, osMode, 'base', 90, restoreCcw, base);
          await tr.writeKeymapEntry(profile, osMode, 'base', 91, restoreCw, base);
          setSnapshot((prev) =>
            prev
              ? {
                ...prev,
                keymaps: {
                  ...prev.keymaps,
                  base: { ...prev.keymaps.base, 90: restoreCcw, 91: restoreCw },
                },
                actionSlots: {
                  ...prev.actionSlots,
                  0: { ...prev.actionSlots[0], 90: restoreCcw, 91: restoreCw },
                },
              }
              : prev
          );
          flashStatus('Restored knob binding back to Vol - / Vol +');
        } catch {
          // ignore
        } finally {
          legacyKnobRestoreRef.current = false;
        }
      })();
    }
  }, [hasNative, snapshot?.settings.profile, snapshot?.keymaps.base?.[90], snapshot?.keymaps.base?.[91], flashStatus]);

  // Listen for Knob Filter toggle clicks from the Windows system tray menu (Desktop or Gauss Helper)
  useEffect(() => {
    if (!hasNative) return;
    let unlisten: (() => void) | null = null;
    void listenTrayKnobFilterToggle((enabled) => {
      setRealKnobFilterEnabledState(enabled);
      try {
        localStorage.setItem('gauss-knob-filter', String(enabled));
      } catch {
        // ignore
      }
      flashStatus(enabled ? 'Knob 2:1 filter enabled' : 'Knob 2:1 filter disabled');
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [hasNative, flashStatus]);

  const handleChangeKnobFilter = (enabled: boolean, windowMs: number) => {
    const prevEnabled = knobFilterEnabled;
    const prevWindowMs = knobFilterWindowMs;
    if (enabled === prevEnabled && windowMs === prevWindowMs) return;
    const label =
      enabled !== prevEnabled
        ? `${enabled ? 'Enable' : 'Disable'} Knob 2:1 filter`
        : 'Adjust Knob 2:1 filter window';
    const mergeKey = enabled === prevEnabled ? 'knobFilter:window' : undefined;
    if (transportRef.current?.isSimulator && demoSandboxRef.current) {
      updateDemoSandbox((prev) => ({ ...prev, knobFilter: { enabled, windowMs } }));
      history.push({
        label,
        scope: 'host',
        mergeKey,
        undo: () => handleChangeKnobFilter(prevEnabled, prevWindowMs),
        redo: () => handleChangeKnobFilter(enabled, windowMs),
      });
      if (enabled !== prevEnabled) {
        flashStatus(
          enabled
            ? 'Knob 2:1 click filter enabled (Demo)'
            : 'Knob 2:1 click filter disabled (Demo)'
        );
      }
      return;
    }
    setRealKnobFilterEnabledState(enabled);
    setRealKnobFilterWindowMsState(windowMs);
    try {
      localStorage.setItem('gauss-knob-filter', String(enabled));
      localStorage.setItem('gauss-knob-filter-ms-v2', String(windowMs));
    } catch {
      // ignore
    }
    history.push({
      label,
      scope: 'host',
      mergeKey,
      undo: () => handleChangeKnobFilter(prevEnabled, prevWindowMs),
      redo: () => handleChangeKnobFilter(enabled, windowMs),
    });
    if (enabled !== prevEnabled) {
      flashStatus(enabled ? 'Knob 2:1 click filter enabled' : 'Knob 2:1 click filter disabled');
    }
  };

  // Listen for Quick Profile Switch clicks from the Windows system tray menu (Desktop or Gauss Helper)
  useEffect(() => {
    if (!hasNative) return;
    let unlisten: (() => void) | null = null;
    void listenTrayProfileSwitch((profileIdx) => {
      if (transportRef.current?.isConnected && !transportRef.current.isSimulator && !busyRef.current) {
        void switchProfileRef.current(profileIdx);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [hasNative]);

  const handleChangeAutoProfileConfig = useCallback(
    (next: AutoProfileConfig) => {
      const before = structuredClone(autoProfileConfigRef.current);
      const normalized = normalizeAutoProfileConfig(next);
      const after = structuredClone(normalized);
      autoProfileConfigRef.current = normalized;
      if (transportRef.current?.isSimulator && demoSandboxRef.current) {
        updateDemoSandbox((prev) => ({ ...prev, autoProfileConfig: normalized }));
      } else {
        setRealAutoProfileConfigState(normalized);
        saveAutoProfileConfig(normalized);
        if (hasNative) {
          void setAutoProfileConfig(normalized);
        }
      }
      history.push({
        label: 'Update Auto-Profile settings',
        scope: 'host',
        mergeKey: 'autoProfile:config',
        undo: () => handleChangeAutoProfileConfig(structuredClone(before)),
        redo: () => handleChangeAutoProfileConfig(structuredClone(after)),
      });
    },
    [hasNative, updateDemoSandbox, history]
  );

  // Sync Automatic Profile Switching config with Desktop / Gauss Helper on native availability
  useEffect(() => {
    if (!hasNative) return;
    let cancelled = false;
    void (async () => {
      if (!isTauriDesktop()) {
        const helperCfg = await getHelperAutoProfileConfig();
        if (cancelled) return;
        const localCfg = loadInitialAutoProfileConfig();
        const localEmpty =
          !localCfg.enabled &&
          localCfg.rules.length === 0 &&
          localCfg.profileNames.every((n) => !n.trim());
        if (helperCfg && localEmpty && (helperCfg.enabled || helperCfg.rules.length > 0)) {
          const hydrated = normalizeAutoProfileConfig(helperCfg);
          if (!transportRef.current?.isSimulator) {
            autoProfileConfigRef.current = hydrated;
          }
          setRealAutoProfileConfigState(hydrated);
          saveAutoProfileConfig(hydrated);
          return;
        }
      }
      await setAutoProfileConfig(loadInitialAutoProfileConfig());
    })();
    return () => {
      cancelled = true;
    };
  }, [hasNative]);

  // Load Local Profile Library from shared disk store (%APPDATA%\Gauss\profile-library.json) on Desktop/Helper
  useEffect(() => {
    if (!hasNative) return;
    let cancelled = false;
    void loadLocalProfileLibrary().then((loaded) => {
      if (cancelled) return;
      if (!transportRef.current?.isSimulator) {
        profileLibraryRef.current = loaded;
      }
      setRealProfileLibraryState(loaded);
    });
    void loadProfileIndicatorConfig().then((loaded) => {
      if (cancelled) return;
      if (!transportRef.current?.isSimulator) {
        profileIndicatorRef.current = loaded;
      }
      setRealProfileIndicatorState(loaded);
    });
    void loadLightingGallery().then((loaded) => {
      if (cancelled) return;
      if (!transportRef.current?.isSimulator) {
        lightingGalleryRef.current = loaded;
      }
      setRealLightingGalleryState(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [hasNative]);

  // Keep Helper's autonomous background indicator payload synced whenever config, library, or keymaps change
  useEffect(() => {
    if (!hasNative || !snapshot || transportRef.current?.isSimulator) return;
    const boardKeys = getBoardKeysForSnapshot(snapshot);
    const baseMap = resolveBasePerKeyMap(
      profileIndicator,
      snapshot.perKeyRgb,
      boardKeys,
      snapshot.info.capabilities?.rgbCommonColor
    );
    void syncHelperProfileIndicator(
      buildHelperIndicatorSyncPayload(
        profileIndicator,
        baseMap,
        snapshot.keymaps,
        profileLibrary,
        boardKeys,
        snapshot.info.deviceId
      )
    );
  }, [hasNative, profileIndicator, profileLibrary, snapshot?.keymaps, snapshot?.settings.profile, snapshot?.info.deviceId, getBoardKeysForSnapshot]);

  // Live-update indicator LED if Saved Profile colors or slot bindings change while enabled
  const prevProfileLibraryForIndicatorRef = useRef(profileLibrary);
  useEffect(() => {
    if (prevProfileLibraryForIndicatorRef.current === profileLibrary) return;
    prevProfileLibraryForIndicatorRef.current = profileLibrary;
    const cfg = profileIndicatorRef.current;
    if (
      !hasNativeBackend() ||
      !cfg.enabled ||
      cfg.colorSource !== 'savedProfiles' ||
      !transportRef.current?.isConnected ||
      !snapshotRef.current ||
      snapshotRef.current.settings.ledPowerOff ||
      snapshotRef.current.rgb.mode !== 13
    ) {
      return;
    }
    void applyProfileIndicatorRef.current(cfg, snapshotRef.current, {
      quiet: true,
    });
  }, [profileLibrary]);

  // Exit key-picking mode when navigating away from Lighting tab or pressing Escape
  useEffect(() => {
    if (activeTab !== 'lighting' && pickingIndicatorKey) {
      setPickingIndicatorKey(false);
    }
  }, [activeTab, pickingIndicatorKey]);

  useEffect(() => {
    if (!pickingIndicatorKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPickingIndicatorKey(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickingIndicatorKey]);

  // Listen for Automatic Profile Switch events triggered by foreground game detection
  dispatchAutoProfileSwitchRef.current = (ev: AutoProfileSwitchEvent) => {
    if (!transportRef.current?.isConnected || transportRef.current.isSimulator) {
      return;
    }
    if (busyRef.current) {
      pendingAutoSwitchRef.current = ev;
      return;
    }
    const maxP = Math.max(1, Math.min(4, snapshotRef.current?.info.capabilities?.maxProfiles ?? 4));
    const target = Math.max(0, Math.min(maxP - 1, ev.profile & 3));
    if (snapshotRef.current?.settings.profile === target) {
      return;
    }
    void switchProfileRef.current(target, { fromAutoSwitch: true }).then(() => {
      const cfg = autoProfileConfigRef.current;
      if (!cfg.osdEnabled) return;
      const customName = cfg.profileNames[target]?.trim();
      const title = customName ? `P${target + 1} · ${customName}` : `Profile P${target + 1}`;
      const sub = ev.ruleName
        ? `Auto · ${ev.ruleName}`
        : ev.isFallback
          ? 'Auto · Restored profile'
          : `Auto · ${ev.exeName}`;
      void showOsdToast(title, sub, true, 'profile', `P${target + 1}`);
    });
  };

  useEffect(() => {
    if (!hasNative) return;
    let unlisten: (() => void) | null = null;
    void listenAutoProfileSwitch((ev) => {
      dispatchAutoProfileSwitchRef.current(ev);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [hasNative]);

  const commitGamepadStore = useCallback(
    (nextStore: GamepadStore, presetNameForHelper?: string) => {
      gamepadStoreRef.current = nextStore;
      if (transportRef.current?.isSimulator && demoSandboxRef.current) {
        updateDemoSandbox((prev) => ({ ...prev, gamepadStore: nextStore }));
        return;
      }
      setRealGamepadStoreState(nextStore);
      saveGamepadStore(nextStore, snapshotRef.current?.info.deviceId);
      if (hasNative) {
        const resolved = resolveGamepadForProfile(nextStore, activeProfileRef.current);
        void syncHelperPrefs({
          gamepadStore: nextStore,
          presetName: presetNameForHelper ?? resolved.presetName,
          profile: activeProfileRef.current,
        });
      }
    },
    [hasNative, updateDemoSandbox]
  );

  const applyGamepadForProfile = useCallback(
    (
      profileIdx: number,
      opts?: { reason?: 'connect' | 'switch' | 'toggle'; isSimulator?: boolean }
    ) => {
      const p = (profileIdx & 3) as 0 | 1 | 2 | 3;
      const isSim = opts?.isSimulator ?? (transportRef.current?.isSimulator ?? false);
      if (!hasNative || isSim) return;

      const { config: targetCfg, presetName } = resolveGamepadForProfile(
        gamepadStoreRef.current,
        p
      );
      const connType = snapshotRef.current?.info.connectionType;
      const isWireless = connType === '24g' || connType === 'bt';
      const wasLive = gamepadLiveEnabledRef.current;
      const wantLive = isWireless ? false : targetCfg.enabled;

      void (async () => {
        try {
          await gamepadConfigure({
            ...targetCfg,
            enabled: wantLive,
            unitsPerMm: snapshotRef.current?.info.travelMultiplier ?? 200,
          });
          gamepadLiveEnabledRef.current = wantLive;
          const tr = transportRef.current;

          if (wantLive !== wasLive) {
            if (wantLive) {
              if (tr?.isConnected && !streamEnabledRef.current) {
                await tr.setLiveTravelStream(true, (ev) => handleIncomingTravel(ev, false));
              }
              if (gamepadOsdRef.current) {
                void showOsdToast('Gamepad Mode', `P${p + 1} · ${presetName} · Xbox 360`, true);
              }
              if (gamepadChimeRef.current) void gamepadPlayChime(true);
              if (opts?.reason !== 'connect') {
                flashStatus(`Gamepad Mode ON · P${p + 1} (${presetName})`);
              }
            } else {
              if (tr?.isConnected && !streamEnabledRef.current) {
                await tr.setLiveTravelStream(false);
              }
              if (gamepadOsdRef.current && opts?.reason !== 'connect') {
                void showOsdToast(
                  'Gamepad Mode',
                  `P${p + 1} · Controller disconnected`,
                  false
                );
              }
              if (gamepadChimeRef.current && opts?.reason !== 'connect') {
                void gamepadPlayChime(false);
              }
              if (opts?.reason !== 'connect') {
                flashStatus(`Gamepad Mode OFF · P${p + 1}`);
              }
            }
          } else if (wantLive && opts?.reason === 'switch') {
            if (gamepadOsdRef.current) {
              void showOsdToast('Gamepad Profile', `P${p + 1} · ${presetName}`, true);
            }
          }
        } catch (err) {
          gamepadLiveEnabledRef.current = false;
          const msg = err instanceof Error ? err.message : String(err);
          if (opts?.reason !== 'connect') {
            setError(msg);
          }
          if (wantLive) {
            const cur = gamepadStoreRef.current;
            const nextProfiles = [...cur.profiles] as GamepadStore['profiles'];
            nextProfiles[p] = { ...nextProfiles[p], enabled: false };
            commitGamepadStore({ ...cur, profiles: nextProfiles });
          }
        }
      })();
    },
    [hasNative, flashStatus, commitGamepadStore]
  );
  applyGamepadForProfileRef.current = applyGamepadForProfile;

  const handleChangeGamepadConfig = useCallback(
    (next: GamepadConfig, presetLabel?: string) => {
      const connType = snapshotRef.current?.info.connectionType;
      if (next.enabled && (connType === '24g' || connType === 'bt')) {
        setError('Analog Gamepad Mode requires a USB wired connection for live travel telemetry.');
        return;
      }
      const p = activeProfileRef.current;
      const curStore = gamepadStoreRef.current;
      const prevEnabled = curStore.profiles[p].enabled;
      const toggled = next.enabled !== prevEnabled;

      const { enabled, ...settingsOnly } = next;
      const nextProfiles = [...curStore.profiles] as GamepadStore['profiles'];
      const curSlot = nextProfiles[p];
      let nextShared = curStore.shared;

      if (curStore.scope === 'shared') {
        nextShared = {
          presetName: presetLabel ?? curStore.shared.presetName,
          config: cloneGamepadSettings(settingsOnly),
        };
        nextProfiles[p] = { ...curSlot, enabled };
      } else {
        nextProfiles[p] = {
          presetName: presetLabel ?? curSlot.presetName,
          enabled,
          config: cloneGamepadSettings(settingsOnly),
        };
      }

      const beforeStore = structuredClone(curStore);
      const nextStore: GamepadStore = {
        ...curStore,
        shared: nextShared,
        profiles: nextProfiles,
      };
      const afterStore = structuredClone(nextStore);
      const effectivePreset =
        nextStore.scope === 'shared'
          ? nextStore.shared.presetName
          : nextStore.profiles[p].presetName;

      commitGamepadStore(nextStore, effectivePreset);
      const replayGamepadStore = (targetStore: GamepadStore) => {
        const cloned = structuredClone(targetStore);
        const curP = activeProfileRef.current;
        const resolved = resolveGamepadForProfile(cloned, curP);
        commitGamepadStore(cloned, resolved.presetName);
        if (hasNative && !transportRef.current?.isSimulator) {
          void gamepadConfigure({
            ...resolved.config,
            unitsPerMm: snapshotRef.current?.info.travelMultiplier ?? 200,
          }).catch(() => {});
          gamepadLiveEnabledRef.current = resolved.config.enabled;
        }
      };
      history.push({
        label: toggled
          ? `${next.enabled ? 'Enable' : 'Disable'} Gamepad Mode (P${p + 1})`
          : presetLabel
            ? `Apply Gamepad preset "${presetLabel}"`
            : 'Update Gamepad config',
        scope: 'host',
        mergeKey: toggled || presetLabel ? undefined : 'gamepad:config',
        undo: () => replayGamepadStore(beforeStore),
        redo: () => replayGamepadStore(afterStore),
      });

      if (!hasNative || transportRef.current?.isSimulator) {
        return;
      }

      void (async () => {
        try {
          await gamepadConfigure({
            ...next,
            unitsPerMm: snapshotRef.current?.info.travelMultiplier ?? 200,
          });
          gamepadLiveEnabledRef.current = next.enabled;
          if (toggled) {
            const tr = transportRef.current;
            if (next.enabled) {
              if (tr?.isConnected && !streamEnabledRef.current) {
                await tr.setLiveTravelStream(true, (ev) => handleIncomingTravel(ev, false));
              }
              if (gamepadOsdRef.current) {
                void showOsdToast(
                  'Gamepad Mode',
                  `P${p + 1} · ${effectivePreset} · Xbox 360`,
                  true
                );
              }
              if (gamepadChimeRef.current) void gamepadPlayChime(true);
              flashStatus(`Gamepad Mode enabled for P${p + 1} (Virtual Xbox 360 active)`);
            } else {
              if (tr?.isConnected && !streamEnabledRef.current) {
                await tr.setLiveTravelStream(false);
              }
              if (gamepadOsdRef.current) {
                void showOsdToast('Gamepad Mode', `P${p + 1} · Controller disconnected`, false);
              }
              if (gamepadChimeRef.current) void gamepadPlayChime(false);
              flashStatus(`Gamepad Mode disabled for P${p + 1}`);
            }
          }
        } catch (err) {
          gamepadLiveEnabledRef.current = false;
          const msg = err instanceof Error ? err.message : String(err);
          setError(msg);
          if (next.enabled) {
            const latest = gamepadStoreRef.current;
            const reverted = [...latest.profiles] as GamepadStore['profiles'];
            reverted[p] = { ...reverted[p], enabled: false };
            commitGamepadStore({ ...latest, profiles: reverted });
          }
        }
      })();
    },
    [hasNative, flashStatus, commitGamepadStore]
  );

  const handleChangeGamepadScope = useCallback(
    (nextScope: GamepadSettingsScope) => {
      const curStore = gamepadStoreRef.current;
      if (curStore.scope === nextScope) return;
      const p = activeProfileRef.current;
      let nextShared = curStore.shared;
      if (nextScope === 'shared') {
        // Seed shared settings from the active profile so switching to Shared feels seamless
        nextShared = {
          presetName: curStore.profiles[p].presetName,
          config: cloneGamepadSettings(curStore.profiles[p].config),
        };
      }
      const beforeStore = structuredClone(curStore);
      const nextStore: GamepadStore = {
        ...curStore,
        scope: nextScope,
        shared: nextShared,
      };
      const afterStore = structuredClone(nextStore);
      commitGamepadStore(nextStore);
      const replayScopeStore = (targetStore: GamepadStore) => {
        const cloned = structuredClone(targetStore);
        const curP = activeProfileRef.current;
        const resolved = resolveGamepadForProfile(cloned, curP);
        commitGamepadStore(cloned, resolved.presetName);
        if (hasNative && !transportRef.current?.isSimulator) {
          void gamepadConfigure({
            ...resolved.config,
            unitsPerMm: snapshotRef.current?.info.travelMultiplier ?? 200,
          }).catch(() => {});
        }
      };
      history.push({
        label:
          nextScope === 'shared'
            ? 'Share Gamepad settings across profiles'
            : 'Use per-profile Gamepad settings',
        scope: 'host',
        undo: () => replayScopeStore(beforeStore),
        redo: () => replayScopeStore(afterStore),
      });
      if (hasNative && !transportRef.current?.isSimulator) {
        const resolved = resolveGamepadForProfile(nextStore, p);
        void gamepadConfigure({
          ...resolved.config,
          unitsPerMm: snapshotRef.current?.info.travelMultiplier ?? 200,
        }).catch(() => {});
      }
      flashStatus(
        nextScope === 'shared'
          ? 'Gamepad settings shared across all profiles'
          : `Per-profile Gamepad settings active (editing P${p + 1})`
      );
    },
    [hasNative, commitGamepadStore, flashStatus]
  );

  const handleSetProfileGamepadEnabled = useCallback(
    (target: 0 | 1 | 2 | 3 | 'all' | 'none') => {
      const curStore = gamepadStoreRef.current;
      const activeP = activeProfileRef.current;
      const prevActiveEnabled = curStore.profiles[activeP].enabled;
      const nextProfiles = [...curStore.profiles] as GamepadStore['profiles'];

      if (target === 'all') {
        for (let i = 0; i < 4; i++) {
          nextProfiles[i] = { ...nextProfiles[i], enabled: true };
        }
      } else if (target === 'none') {
        for (let i = 0; i < 4; i++) {
          nextProfiles[i] = { ...nextProfiles[i], enabled: false };
        }
      } else {
        nextProfiles[target] = {
          ...nextProfiles[target],
          enabled: !nextProfiles[target].enabled,
        };
      }

      const beforeStore = structuredClone(curStore);
      const nextStore: GamepadStore = { ...curStore, profiles: nextProfiles };
      const afterStore = structuredClone(nextStore);
      commitGamepadStore(nextStore);
      const replayEnabledStore = (targetStore: GamepadStore) => {
        const cloned = structuredClone(targetStore);
        const curP = activeProfileRef.current;
        commitGamepadStore(cloned);
        applyGamepadForProfile(curP, { reason: 'toggle' });
      };
      history.push({
        label:
          target === 'all'
            ? 'Enable Gamepad for all profiles'
            : target === 'none'
              ? 'Disable Gamepad for all profiles'
              : `Toggle Gamepad for P${target + 1}`,
        scope: 'host',
        undo: () => replayEnabledStore(beforeStore),
        redo: () => replayEnabledStore(afterStore),
      });

      const nextActiveEnabled = nextProfiles[activeP].enabled;
      if (nextActiveEnabled !== prevActiveEnabled) {
        applyGamepadForProfile(activeP, { reason: 'toggle' });
      } else if (target === 'all') {
        flashStatus('Gamepad Mode saved ON for all profiles (P1–P4)');
      } else if (target === 'none') {
        flashStatus('Gamepad Mode saved OFF for all profiles (P1–P4)');
      } else {
        flashStatus(
          `Gamepad Mode saved ${nextProfiles[target].enabled ? 'ON' : 'OFF'} for Profile P${target + 1}`
        );
      }
    },
    [commitGamepadStore, applyGamepadForProfile, flashStatus]
  );

  const handleCopyGamepadSettingsTo = useCallback(
    (target: 0 | 1 | 2 | 3 | 'all') => {
      const curStore = gamepadStoreRef.current;
      const srcP = activeProfileRef.current;
      const srcSlot = curStore.profiles[srcP];
      const nextProfiles = [...curStore.profiles] as GamepadStore['profiles'];

      if (target === 'all') {
        for (let i = 0; i < 4; i++) {
          if (i === srcP) continue;
          nextProfiles[i] = {
            ...nextProfiles[i],
            presetName: srcSlot.presetName,
            config: cloneGamepadSettings(srcSlot.config),
          };
        }
      } else if (target !== srcP) {
        nextProfiles[target] = {
          ...nextProfiles[target],
          presetName: srcSlot.presetName,
          config: cloneGamepadSettings(srcSlot.config),
        };
      }

      const beforeStore = structuredClone(curStore);
      const nextStore: GamepadStore = { ...curStore, profiles: nextProfiles };
      const afterStore = structuredClone(nextStore);
      commitGamepadStore(nextStore);
      history.push({
        label:
          target === 'all'
            ? `Copy P${srcP + 1} Gamepad settings to all profiles`
            : `Copy P${srcP + 1} Gamepad settings to P${target + 1}`,
        scope: 'host',
        undo: () => commitGamepadStore(structuredClone(beforeStore)),
        redo: () => commitGamepadStore(structuredClone(afterStore)),
      });
      flashStatus(
        target === 'all'
          ? `Copied P${srcP + 1} gamepad settings to all profiles`
          : `Copied P${srcP + 1} gamepad settings to P${target + 1}`
      );
    },
    [commitGamepadStore, flashStatus]
  );

  // Sync global Gamepad toggle hotkey & saved Gamepad config to native hook / Gauss Helper
  useEffect(() => {
    if (!hasNative || isDemoActive) return;
    void gamepadSetHotkey(
      realGamepadHotkey?.vk ?? 0,
      realGamepadHotkey?.mods ?? 0,
      realGamepadHotkey?.label ?? ''
    );
  }, [hasNative, isDemoActive, realGamepadHotkey]);

  // When Desktop or Gauss Helper is active, push persisted per-profile gamepad store & board capabilities so autonomous tray/hotkey/Fn+F9..F12 work identically
  useEffect(() => {
    if (!hasNative || isDemoActive) return;
    const resolved = resolveGamepadForProfile(realGamepadStore, activeProfileRef.current);
    const unitsPerMm = snapshotRef.current?.info.travelMultiplier ?? 200;
    const maxProfiles = Math.max(
      1,
      Math.min(4, snapshotRef.current?.info.capabilities?.maxProfiles ?? 4)
    );
    void syncHelperPrefs({
      osdEnabled: realGamepadOsdEnabled,
      chimeEnabled: realGamepadChimeEnabled,
      presetName: resolved.presetName,
      profile: activeProfileRef.current,
      gamepadStore: realGamepadStore,
      hasKnob,
      maxProfiles,
      unitsPerMm,
    });
    if (helperConnected) {
      const isConnectedReal = Boolean(
        transportRef.current?.isConnected && !transportRef.current.isSimulator
      );
      void gamepadConfigure({
        ...resolved.config,
        enabled: isConnectedReal ? resolved.config.enabled : false,
        unitsPerMm,
      }).catch(() => { });
    }
  }, [hasNative, isDemoActive, helperConnected, hasKnob, realGamepadStore, realGamepadOsdEnabled, realGamepadChimeEnabled, snapshot?.info.travelMultiplier, snapshot?.info.capabilities?.maxProfiles]);

  // Listen for global Gamepad toggle hotkey presses (Desktop Tauri mode; Helper handles autonomously via tray-gamepad-toggle)
  useEffect(() => {
    if (!isDesktop) return;
    let unlisten: (() => void) | null = null;
    void listenGamepadHotkeyPressed(() => {
      if (!transportRef.current?.isConnected || transportRef.current.isSimulator) return;
      handleChangeGamepadConfig({
        ...gamepadConfigRef.current,
        enabled: !gamepadConfigRef.current.enabled,
      });
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [isDesktop, handleChangeGamepadConfig]);

  // Sync UI state if background actions (profile switch, knob toggle, gamepad toggle) ran while Desktop window was suspended in tray
  useEffect(() => {
    if (!isDesktop) return;
    let unlisten: (() => void) | null = null;
    void listenDesktopWindowResumed((snap) => {
      setRealKnobFilterEnabledState(snap.knobFilterEnabled);
      try {
        localStorage.setItem('gauss-knob-filter', String(snap.knobFilterEnabled));
      } catch {
        // ignore
      }
      if (!transportRef.current?.isSimulator) {
        const p = (snap.profile & 3) as 0 | 1 | 2 | 3;
        const cur = gamepadStoreRef.current;
        if (cur.profiles[p].enabled !== snap.gamepadEnabled) {
          gamepadLiveEnabledRef.current = snap.gamepadEnabled;
          const nextProfiles = [...cur.profiles] as GamepadStore['profiles'];
          nextProfiles[p] = { ...nextProfiles[p], enabled: snap.gamepadEnabled };
          const nextStore: GamepadStore = { ...cur, profiles: nextProfiles };
          gamepadStoreRef.current = nextStore;
          setRealGamepadStoreState(nextStore);
          saveGamepadStore(nextStore, snapshotRef.current?.info.deviceId);
        }
      }
      if (
        transportRef.current?.isConnected &&
        !transportRef.current.isSimulator &&
        snap.profile !== activeProfileRef.current
      ) {
        void handleSwitchProfile(snap.profile);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [isDesktop, handleSwitchProfile]);

  const handleChangeGamepadHotkey = useCallback(
    (next: GamepadHotkey | null) => {
      const prevHotkey =
        transportRef.current?.isSimulator && demoSandboxRef.current
          ? demoSandboxRef.current.gamepadPrefs.hotkey
          : realGamepadHotkey;
      const before = prevHotkey ? { ...prevHotkey } : null;
      const after = next ? { ...next } : null;
      if (transportRef.current?.isSimulator && demoSandboxRef.current) {
        updateDemoSandbox((prev) => ({
          ...prev,
          gamepadPrefs: { ...prev.gamepadPrefs, hotkey: next },
        }));
        history.push({
          label: next ? `Set Gamepad hotkey (${next.label})` : 'Clear Gamepad hotkey',
          scope: 'host',
          undo: () => handleChangeGamepadHotkey(before),
          redo: () => handleChangeGamepadHotkey(after),
        });
        flashStatus(
          next
            ? `Gamepad toggle hotkey set to ${next.label} (Demo)`
            : 'Cleared gamepad toggle hotkey (Demo)'
        );
        return;
      }
      setRealGamepadHotkeyState(next);
      try {
        if (next) {
          localStorage.setItem('gauss-gamepad-hotkey', JSON.stringify(next));
        } else {
          localStorage.removeItem('gauss-gamepad-hotkey');
        }
      } catch {
        // ignore
      }
      history.push({
        label: next ? `Set Gamepad hotkey (${next.label})` : 'Clear Gamepad hotkey',
        scope: 'host',
        undo: () => handleChangeGamepadHotkey(before),
        redo: () => handleChangeGamepadHotkey(after),
      });
      flashStatus(next ? `Gamepad toggle hotkey set to ${next.label}` : 'Cleared gamepad toggle hotkey');
    },
    [flashStatus, updateDemoSandbox, realGamepadHotkey, history]
  );

  const handleChangeGamepadOsd = useCallback(
    (next: boolean) => {
      const prevVal =
        transportRef.current?.isSimulator && demoSandboxRef.current
          ? demoSandboxRef.current.gamepadPrefs.osdEnabled
          : realGamepadOsdEnabled;
      if (prevVal === next) return;
      if (transportRef.current?.isSimulator && demoSandboxRef.current) {
        updateDemoSandbox((prev) => ({
          ...prev,
          gamepadPrefs: { ...prev.gamepadPrefs, osdEnabled: next },
        }));
        history.push({
          label: `${next ? 'Enable' : 'Disable'} Gamepad OSD popup`,
          scope: 'host',
          undo: () => handleChangeGamepadOsd(prevVal),
          redo: () => handleChangeGamepadOsd(next),
        });
        return;
      }
      setRealGamepadOsdEnabledState(next);
      try {
        localStorage.setItem('gauss-gamepad-osd', String(next));
      } catch {
        // ignore
      }
      void syncHelperPrefs({ osdEnabled: next });
      history.push({
        label: `${next ? 'Enable' : 'Disable'} Gamepad OSD popup`,
        scope: 'host',
        undo: () => handleChangeGamepadOsd(prevVal),
        redo: () => handleChangeGamepadOsd(next),
      });
      if (next && !history.isReplayingRef.current) {
        void showOsdToast('Gamepad Mode', `${gamepadPresetRef.current} · Popup preview`, true);
      }
    },
    [updateDemoSandbox, realGamepadOsdEnabled, history]
  );

  const handleChangeGamepadChime = useCallback(
    (next: boolean) => {
      const prevVal =
        transportRef.current?.isSimulator && demoSandboxRef.current
          ? demoSandboxRef.current.gamepadPrefs.chimeEnabled
          : realGamepadChimeEnabled;
      if (prevVal === next) return;
      if (transportRef.current?.isSimulator && demoSandboxRef.current) {
        updateDemoSandbox((prev) => ({
          ...prev,
          gamepadPrefs: { ...prev.gamepadPrefs, chimeEnabled: next },
        }));
        history.push({
          label: `${next ? 'Enable' : 'Disable'} Gamepad chime`,
          scope: 'host',
          undo: () => handleChangeGamepadChime(prevVal),
          redo: () => handleChangeGamepadChime(next),
        });
        return;
      }
      setRealGamepadChimeEnabledState(next);
      try {
        localStorage.setItem('gauss-gamepad-chime', String(next));
      } catch {
        // ignore
      }
      void syncHelperPrefs({ chimeEnabled: next });
      history.push({
        label: `${next ? 'Enable' : 'Disable'} Gamepad chime`,
        scope: 'host',
        undo: () => handleChangeGamepadChime(prevVal),
        redo: () => handleChangeGamepadChime(next),
      });
      if (next && !history.isReplayingRef.current) void gamepadPlayChime(true);
    },
    [updateDemoSandbox, realGamepadChimeEnabled, history]
  );

  // Listen for Gamepad Mode toggle events from the system tray or Gauss Helper autonomous hotkey
  useEffect(() => {
    if (!hasNative) return;
    let unlisten: (() => void) | null = null;
    void listenTrayGamepadToggle((wantEnabled, alreadyApplied) => {
      if (transportRef.current?.isSimulator) return;
      if (alreadyApplied) {
        gamepadLiveEnabledRef.current = wantEnabled;
        const p = activeProfileRef.current;
        const cur = gamepadStoreRef.current;
        if (cur.profiles[p].enabled !== wantEnabled) {
          const nextProfiles = [...cur.profiles] as GamepadStore['profiles'];
          nextProfiles[p] = { ...nextProfiles[p], enabled: wantEnabled };
          const nextStore: GamepadStore = { ...cur, profiles: nextProfiles };
          gamepadStoreRef.current = nextStore;
          setRealGamepadStoreState(nextStore);
          saveGamepadStore(nextStore, snapshotRef.current?.info.deviceId);
        }
        flashStatus(
          wantEnabled
            ? `Gamepad Mode enabled for P${p + 1} (Virtual Xbox 360 active)`
            : `Gamepad Mode disabled for P${p + 1}`
        );
        return;
      }
      if (!transportRef.current?.isConnected || transportRef.current.isSimulator) return;
      handleChangeGamepadConfig({ ...gamepadConfigRef.current, enabled: wantEnabled });
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [hasNative, handleChangeGamepadConfig, flashStatus]);

  // Keep the system tray tooltip & custom tray popup synced with live Profile, Polling Rate, Knob Filter & Gamepad Mode
  const knobActionsLabel = `${formatAkkoKeycode(knobCcwCode, osLayout.layoutMap)} / ${formatAkkoKeycode(knobCwCode, osLayout.layoutMap)}`;

  useEffect(() => {
    if (!hasNative) return;
    const desktopUpdateVer =
      isDesktop && updateStatus?.binary?.hasUpdate
        ? updateStatus.binary.latestVersion
        : null;
    if (!snapshot) {
      if (isDesktop) {
        void updateTrayTooltip(
          desktopUpdateVer
            ? `Gauss — Update v${desktopUpdateVer} available · Not Connected`
            : 'Gauss — Not Connected'
        );
      }
      void syncTrayState({
        connected: false,
        isSimulator: false,
        firmware: '',
        profile: 0,
        pollingLabel: '8K',
        knobFilterEnabled,
        knobActionsLabel,
        gamepadEnabled: false,
        gamepadPresetLabel: gamepadPresetName,
        hasKnob,
        maxProfiles: 4,
        updateAvailableVersion: desktopUpdateVer,
        profileNames: autoProfileConfig.profileNames,
      });
      return;
    }
    const supportsPoll = snapshot.info.capabilities?.supportsPollingRate !== false;
    const connType = snapshot.info.connectionType ?? 'usb';
    const maxP = Math.max(1, Math.min(4, snapshot.info.capabilities?.maxProfiles ?? 4));
    const poll = !supportsPoll
      ? ''
      : connType === 'bt'
        ? 'BT'
        : POLLING_RATES.find((p) => p.code === snapshot.settings.pollingRateCode)?.short ?? '8K';
    const isSim = transportRef.current?.isSimulator ?? false;
    const modeTag = isSim ? 'Demo' : snapshot.info.firmwareVersion;
    const pollPart = poll ? ` · ${poll}` : '';
    if (isDesktop) {
      void updateTrayTooltip(
        desktopUpdateVer
          ? `Gauss — Update v${desktopUpdateVer} available · P${snapshot.settings.profile + 1}${pollPart} (${modeTag})`
          : `Gauss — P${snapshot.settings.profile + 1}${pollPart} (${modeTag})`
      );
    }
    void syncTrayState({
      connected: true,
      isSimulator: isSim,
      firmware: snapshot.info.firmwareVersion,
      profile: snapshot.settings.profile,
      pollingLabel: poll,
      knobFilterEnabled,
      knobActionsLabel,
      gamepadEnabled: gamepadConfig.enabled,
      gamepadPresetLabel: gamepadPresetName,
      hasKnob,
      maxProfiles: maxP,
      updateAvailableVersion: desktopUpdateVer,
      profileNames: autoProfileConfig.profileNames,
    });
  }, [
    hasNative,
    isDesktop,
    hasKnob,
    autoProfileConfig.profileNames,
    snapshot?.settings.profile,
    snapshot?.settings.pollingRateCode,
    snapshot?.info.firmwareVersion,
    snapshot?.info.connectionType,
    snapshot?.info.capabilities?.supportsPollingRate,
    snapshot?.info.capabilities?.maxProfiles,
    knobFilterEnabled,
    knobActionsLabel,
    gamepadConfig.enabled,
    gamepadPresetName,
    updateStatus?.binary?.hasUpdate,
    updateStatus?.binary?.latestVersion,
  ]);

  const handleToggleMinimizeToTray = (next: boolean) => {
    const prev = minimizeToTray;
    if (prev === next) return;
    setMinimizeToTrayState(next);
    try {
      localStorage.setItem('gauss-minimize-to-tray', String(next));
    } catch {
      // ignore
    }
    void setMinimizeToTray(next);
    history.push({
      label: `${next ? 'Enable' : 'Disable'} Minimize to Tray`,
      scope: 'host',
      undo: () => handleToggleMinimizeToTray(prev),
      redo: () => handleToggleMinimizeToTray(next),
    });
    flashStatus(next ? 'Close button minimizes to system tray' : 'Close button exits Gauss');
  };

  const handleToggleAutoConnect = (next: boolean) => {
    const prev = autoConnect;
    if (prev === next) return;
    setAutoConnectState(next);
    try {
      localStorage.setItem('gauss-auto-connect', String(next));
    } catch {
      // ignore
    }
    history.push({
      label: `${next ? 'Enable' : 'Disable'} Auto-connect`,
      scope: 'host',
      undo: () => handleToggleAutoConnect(prev),
      redo: () => handleToggleAutoConnect(next),
    });
    flashStatus(next ? 'Auto-connect on launch enabled' : 'Auto-connect on launch disabled');
  };

  const handleToggleReduceMotion = (next: boolean) => {
    const prev = reduceMotion;
    if (prev === next) return;
    setReduceMotionState(next);
    try {
      localStorage.setItem('gauss-reduce-motion', String(next));
    } catch {
      // ignore
    }
    history.push({
      label: `${next ? 'Enable' : 'Disable'} Reduced Motion`,
      scope: 'host',
      undo: () => handleToggleReduceMotion(prev),
      redo: () => handleToggleReduceMotion(next),
    });
    flashStatus(next ? 'Reduced motion enabled' : 'Animations enabled');
  };

  const handleToggleAppKeyGuard = (next: boolean) => {
    const prev = appKeyGuard;
    if (prev === next) return;
    setAppKeyGuardState(next);
    try {
      localStorage.setItem('gauss-app-key-guard', String(next));
    } catch {
      // ignore
    }
    history.push({
      label: `${next ? 'Enable' : 'Disable'} App Key Guard`,
      scope: 'host',
      undo: () => handleToggleAppKeyGuard(prev),
      redo: () => handleToggleAppKeyGuard(next),
    });
    flashStatus(next ? 'App Key Guard enabled (Tab & Space)' : 'App Key Guard disabled');
  };

  const handleSetOsLayoutOverride = (next: typeof osLayout.override) => {
    const prev = osLayout.override;
    if (prev === next) return;
    osLayout.setOverride(next);
    history.push({
      label: `Set OS keyboard layout (${next.toUpperCase()})`,
      scope: 'host',
      undo: () => handleSetOsLayoutOverride(prev),
      redo: () => handleSetOsLayoutOverride(next),
    });
  };

  const activeUnitsPerMm = snapshot?.info.travelMultiplier ?? 200;

  useEffect(() => {
    const valid = getTravelStepOptions(activeUnitsPerMm);
    if (!valid.includes(travelStepUnits)) {
      setTravelStepUnitsState(valid[1] ?? valid[0] ?? 1);
    }
  }, [activeUnitsPerMm, travelStepUnits]);

  const handleChangeTravelStepUnits = (next: number) => {
    const valid = getTravelStepOptions(activeUnitsPerMm);
    if (!valid.includes(next)) return;
    const prev = travelStepUnits;
    if (prev === next) return;
    setTravelStepUnitsState(next);
    try {
      localStorage.setItem('gauss-travel-step-units', String(next));
    } catch {
      // ignore
    }
    history.push({
      label: 'Change travel step precision',
      scope: 'host',
      undo: () => handleChangeTravelStepUnits(prev),
      redo: () => handleChangeTravelStepUnits(next),
    });
  };

  const handleChangeTravelShiftMultiplier = (next: number) => {
    if (!(TRAVEL_SHIFT_MULTIPLIERS as readonly number[]).includes(next)) return;
    const prev = travelShiftMultiplier;
    if (prev === next) return;
    setTravelShiftMultiplierState(next);
    try {
      localStorage.setItem('gauss-travel-shift-mult', String(next));
    } catch {
      // ignore
    }
    history.push({
      label: `Change Shift step multiplier (${next}×)`,
      scope: 'host',
      undo: () => handleChangeTravelShiftMultiplier(prev),
      redo: () => handleChangeTravelShiftMultiplier(next),
    });
  };

  // On Desktop (Tauri) or Web + Gauss Helper, automatically connect if enabled and a supported keyboard is plugged in
  useEffect(() => {
    if (instanceConflict || !hasNative || !autoConnect || autoConnectAttemptedRef.current || snapshot) {
      return;
    }
    autoConnectAttemptedRef.current = true;
    void (async () => {
      const detected = await probeDesktopKeyboard({
        filters: getActiveHidFilters(experimentalBoards),
      });
      if (detected && !transportRef.current?.isConnected) {
        void connectAuto();
      }
    })();
  }, [instanceConflict, hasNative, autoConnect, snapshot, experimentalBoards]);

  const isBindingTab = activeTab === 'keymap' || activeTab === 'macros';
  const visualLayer: KeymapLayerId = isBindingTab ? activeLayer : 'base';
  const activeKeymap = snapshot?.keymaps[activeLayer] ?? snapshot?.keymaps.base ?? {};
  const visualKeymap = snapshot?.keymaps[visualLayer] ?? snapshot?.keymaps.base ?? {};
  const effectiveFloorMm = snapshot ? 0.1 + 0.05 * snapshot.settings.stabilizerLevel : 0.1;

  const gamepadBadges = useMemo(() => {
    const out: Record<number, { short: string; analog: boolean }> = {};
    for (const b of gamepadConfig.bindings) {
      const meta = GAMEPAD_TARGET_BY_ID.get(b.target);
      if (meta) out[b.keyIdx] = { short: meta.short, analog: meta.analog };
    }
    return out;
  }, [gamepadConfig.bindings]);

  // Real keyboard actuation per keyIdx from live OS keydown/keyup events.
  // Keys omitted from this map (simulator, unfocused window, Fn/macros/media, or Gamepad-suppressed keys)
  // gracefully fall back to firmware-accurate analog visualization.
  const hardwareActuatedKeys = useMemo(() => {
    const out: Record<number, boolean> = {};
    if (!snapshot || snapshot.info.protocolType === 'simulator' || !windowFocused) {
      return out;
    }
    const suppressed =
      gamepadConfig.enabled && gamepadConfig.suppressKeys
        ? new Set(gamepadConfig.bindings.map((b) => b.keyIdx))
        : null;
    for (const k of activeBoardLayout.keys) {
      if (suppressed?.has(k.keyIdx)) continue;
      const codes = resolveKeyDomCodes(
        k.keyIdx,
        snapshot.keymaps.base,
        snapshot.settings,
        snapshot.keys[k.keyIdx]?.mode,
        snapshot.actionSlots,
        activeBoardLayout
      );
      if (codes.length > 0) {
        out[k.keyIdx] = codes.some((c) => osPressedCodes.has(c));
      }
    }
    return out;
  }, [
    snapshot,
    activeBoardLayout,
    windowFocused,
    osPressedCodes,
    gamepadConfig.enabled,
    gamepadConfig.suppressKeys,
    gamepadConfig.bindings,
  ]);

  const navItems: {
    id: StudioTab;
    label: string;
    icon: typeof Sliders;
    tooltip: string;
    requiresNative?: boolean;
  }[] = [
    {
      id: 'performance',
      label: 'Performance',
      icon: Sliders,
      tooltip: 'Actuation point, Rapid Trigger, deadzones & switch profile',
    },
    {
      id: 'advanced',
      label: 'Advanced Keys',
      icon: Layers,
      tooltip: 'SOCD, Dynamic Keystroke (DKS), Mod-Tap & Toggle',
    },
    {
      id: 'keymap',
      label: 'Remap & Layers',
      icon: Keyboard,
      tooltip: 'Remap Base, Fn 1 & Fn 2 layers and rotary knob actions',
    },
    {
      id: 'macros',
      label: 'Macros',
      icon: ListVideo,
      tooltip: 'Record, edit and bind multi-step onboard macros',
    },
    {
      id: 'gamepad',
      label: 'Gamepad',
      icon: Gamepad2,
      tooltip: 'Virtual Xbox 360 analog sticks, triggers & button mapping',
      requiresNative: true,
    },
    {
      id: 'lighting',
      label: 'Lighting',
      icon: Lightbulb,
      tooltip: 'Onboard RGB effects, brightness, speed & per-key painter',
    },
    ...(snapshot?.info.capabilities?.screen
      ? [
          {
            id: 'screen' as const,
            label: 'Screen',
            icon: Monitor,
            tooltip: 'Onboard TFT screen clock sync, language & RGB565 image upload',
          },
        ]
      : []),
    {
      id: 'diagnostics',
      label: 'Live Telemetry',
      icon: Activity,
      tooltip: 'Real-time travel oscilloscope, health audit & Hall calibration',
    },
    {
      id: 'profiles',
      label: 'Profiles',
      icon: FolderKanban,
      tooltip: 'Local Profile Library, P1–P4 flashing, nicknames & automatic game switching',
    },
    {
      id: 'settings',
      label: 'Keyboard Settings',
      icon: Settings,
      tooltip: 'Polling rate, travel floor, OS mode, backup & factory reset',
    },
    {
      id: 'appSettings',
      label: 'App Settings',
      icon: SlidersHorizontal,
      tooltip: 'Tray behavior, Rotary Knob 2:1 Filter & companion service',
    },
    {
      id: 'about',
      label: 'About',
      icon: Info,
      tooltip: 'Version info, updates, hardware details & compatibility',
    },
  ];

  // Landing screen before connecting
  if (!snapshot) {
    return (
      <div className="flex h-screen flex-col overflow-hidden">
        <DesktopTitlebar />
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          {demoPickerOpen ? (
            <BoardPickerPage
              busy={busy}
              onBack={() => setDemoPickerOpen(false)}
              recognizedDevices={recognizedDevices}
              onSelectRecognizedDevice={(dev) => {
                setDemoPickerOpen(false);
                const full = recognizedDevices.find((d) => d.id === dev.id);
                if (full) {
                  connectRecognizedDevice(full);
                } else {
                  void connectAuto();
                }
              }}
              onPairNewDevice={() => {
                setDemoPickerOpen(false);
                void connectAuto();
              }}
              onSelectMod007={() => {
                setDemoPickerOpen(false);
                void connectWith(new MockAkkoTransport());
              }}
              onSelectRongyuanBoard={(devId) => {
                setDemoPickerOpen(false);
                void (async () => {
                  const profile = await resolveRongyuanProfileByDevId(devId, true);
                  if (!profile) {
                    setError(`Could not load demo profile for dev_id ${devId}.`);
                    return;
                  }
                  await connectWith(createMockRongyuanTransport(profile));
                })();
              }}
            />
          ) : (
            <div
              inert={instanceConflict || undefined}
              className={`mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col items-center overflow-y-auto px-4 py-8 transition ${
                instanceConflict ? 'pointer-events-none select-none opacity-35 grayscale' : ''
              }`}
            >
          <div className="animate-panel-in my-auto w-full rounded-3xl border border-zinc-800/90 bg-[#0d1017]/95 p-7 text-center shadow-2xl">
            {recognizedDevices.length > 0 ? (
              <div className="mb-5 flex flex-wrap items-center justify-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/10">
                  <GaussMark className="h-4 w-4 text-amber-400" />
                </div>
                <h1 className="text-xl font-bold tracking-tight text-zinc-100">Gauss</h1>
                {!isDesktop && helperConnected && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/35 bg-teal-500/12 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-teal-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                    Gauss Helper
                  </span>
                )}
              </div>
            ) : (
              <>
                <div className="animate-hero-glow mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/40 bg-gradient-to-br from-amber-500/20 to-amber-700/5">
                  <GaussMark className="h-8 w-8 text-amber-400" />
                </div>
                <div className="mb-2 flex flex-wrap items-center justify-center gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-950 px-3 py-0.5 font-mono text-[11px] text-zinc-400">
                    {osLayout.detectedName}
                  </span>
                  {!isDesktop && helperConnected && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/35 bg-teal-500/12 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-teal-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                      Gauss Helper Connected
                    </span>
                  )}
                </div>
                <h1 className="mb-1.5 text-3xl font-bold tracking-tight text-zinc-100">Gauss</h1>
                <p className="mx-auto mb-1.5 max-w-md text-sm text-zinc-400">
                  Unofficial open-source Hall-effect keyboard configurator. Connect via USB or wireless (with official vendor software closed), or explore in Demo Mode.
                </p>
                <p className="mx-auto mb-6 max-w-md text-[11px] text-zinc-500">
                  Independent AGPL-3.0 project — not affiliated with Akko, MonsGeek, or Veekos.
                </p>
              </>
            )}

            {error && (
              <div className="mx-auto mb-5 max-w-lg rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-left text-xs text-red-200">
                <div>
                  <strong>Connection Error:</strong> {error}
                </div>
                {hostOs === 'linux' && /failed to open|notallowed|permission/i.test(error) && (
                  <div className="mt-1.5 text-[11px] text-amber-200/90">
                    On Linux, run the <code className="font-mono">udev</code> setup command in the{' '}
                    <strong>Using Gauss on Linux</strong> card below, then reconnect your keyboard.
                  </div>
                )}
              </div>
            )}

            {!hidSupported && (
              <div className="mx-auto mb-5 max-w-md rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                WebHID requires <strong>Chrome</strong>, <strong>Edge</strong>, or <strong>Opera</strong>. You can
                still explore everything in Demo Mode below.
              </div>
            )}

            {/* Recognized / Plugged-in Devices */}
            {hidSupported && (recognizedDevices.length > 0 || scanningDevices) && (
              <div className="mx-auto mb-6 max-w-2xl text-left">
                <div className="mb-2.5 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        recognizedDevices.length > 0 ? 'bg-emerald-400' : 'bg-zinc-600'
                      }`}
                    />
                    <span className="text-xs font-semibold tracking-wide text-zinc-300">
                      {scanningDevices && recognizedDevices.length === 0
                        ? 'Scanning for keyboards…'
                        : recognizedDevices.length === 1
                          ? 'Detected Keyboard'
                          : `Detected Keyboards (${recognizedDevices.length})`}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={scanningDevices || busy}
                    onClick={() => void scanRecognizedDevices()}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-200 active:scale-[0.97] disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${scanningDevices ? 'animate-spin' : ''}`} />
                    Rescan
                  </button>
                </div>

                {recognizedDevices.length > 0 && (
                  <div
                    className={`grid gap-3 ${
                      recognizedDevices.length === 1
                        ? 'mx-auto max-w-sm grid-cols-1'
                        : recognizedDevices.length === 2
                          ? 'grid-cols-1 sm:grid-cols-2'
                          : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                    }`}
                  >
                    {recognizedDevices.map((dev) => (
                        <button
                          key={dev.id}
                          type="button"
                          disabled={busy}
                          onClick={() => connectRecognizedDevice(dev)}
                          className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-800/90 bg-[#0e121a] text-left transition hover:border-amber-400/60 hover:bg-zinc-900/90 active:scale-[0.985] disabled:opacity-45"
                        >
                          {/* Image Stage */}
                          <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-zinc-800/70 bg-gradient-to-b from-zinc-900/95 via-[#0d1118] to-[#090c12]">
                            <div className="flex h-full w-full items-center justify-center p-5">
                              <KeyboardSilhouette
                                formFactor={dev.formFactor}
                                physicalLayout={dev.physicalLayout}
                                hasKnob={dev.hasKnob}
                                hasScreen={dev.hasScreen}
                                className="h-full max-h-24 w-full max-w-[85%] transition-transform duration-200 group-hover:scale-[1.03]"
                              />
                            </div>

                            <span
                              className={`absolute right-2.5 top-2.5 rounded-md border px-2 py-0.5 font-mono text-[9.5px] font-semibold backdrop-blur-sm ${
                                dev.tier === 'proven'
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                  : dev.tier === 'staged'
                                    ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                                    : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                              }`}
                            >
                              {dev.tier === 'proven'
                                ? 'Proven'
                                : dev.tier === 'staged'
                                  ? 'Staged'
                                  : 'Experimental'}
                            </span>
                          </div>

                          {/* Card Details */}
                          <div className="flex flex-1 flex-col justify-between p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-bold text-zinc-100 group-hover:text-amber-200">
                                {dev.displayName}
                              </span>
                              <span className="shrink-0 rounded border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-zinc-400">
                                {dev.formFactor} · {dev.physicalLayout.toUpperCase()}
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                              <span className="capitalize">
                                {dev.company} · {dev.transportLabel}
                              </span>
                              <span className="font-medium text-amber-400/90 opacity-0 transition-opacity group-hover:opacity-100">
                                Connect →
                              </span>
                            </div>
                          </div>
                        </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap justify-center gap-3">
              {(recognizedDevices.length === 0 || !hasNative) && (
                <Tooltip
                  content={
                    hidSupported
                      ? recognizedDevices.length > 0
                        ? 'Pair another USB wired keyboard via WebHID'
                        : 'Connect via USB wired HID (strictly matched by firmware dev_id)'
                      : 'WebHID is not supported in this browser (use Chrome, Edge, or Opera)'
                  }
                >
                  <button
                    disabled={busy || !hidSupported}
                    onClick={() => void connectAuto()}
                    className={`inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-40 ${
                      recognizedDevices.length === 0
                        ? 'bg-amber-500 px-6 font-bold text-zinc-950 shadow-lg shadow-amber-500/20 hover:bg-amber-400'
                        : 'border border-zinc-700 bg-zinc-900 text-zinc-100 hover:border-amber-400 hover:text-amber-200'
                    }`}
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <PlugZap className="h-4 w-4" />
                    )}
                    {busy
                      ? busyTask
                      : recognizedDevices.length > 0
                        ? 'Pair USB Device…'
                        : 'Connect Keyboard'}
                  </button>
                </Tooltip>
              )}
              <Tooltip content="Explore all features offline with a simulated MOD007S V3 HE keyboard">
                <button
                  disabled={busy}
                  onClick={() => connectWith(new MockAkkoTransport())}
                  className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-5 py-3 text-sm font-semibold text-zinc-100 transition hover:border-sky-400 hover:text-sky-300 active:scale-[0.98]"
                >
                  <Play className="h-4 w-4" /> Demo: MOD007
                </button>
              </Tooltip>
              <Tooltip content="Choose any supported or experimental Akko / MonsGeek keyboard to test offline in Demo Mode">
                <button
                  disabled={busy}
                  onClick={() => setDemoPickerOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-5 py-3 text-sm font-semibold text-amber-200 transition hover:border-amber-400 hover:bg-amber-500/20 active:scale-[0.98]"
                >
                  <Play className="h-4 w-4 text-amber-400" /> Choose Demo Board…
                </button>
              </Tooltip>
            </div>

            {/* Pre-connect Experimental Rongyuan HE Boards Toggle */}
            <div className="mx-auto mt-5 flex max-w-xl items-center justify-between gap-3 rounded-2xl border border-zinc-800/90 bg-zinc-950/75 px-4 py-3 text-left transition-colors hover:border-amber-500/35">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-zinc-200">
                  <span>Experimental HE Boards</span>
                  <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-300">
                    +{getExperimentalBoardCount()} Akko / MonsGeek · Wired &amp; Wireless
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-400">
                  Enable untested Akko &amp; MonsGeek <span className="font-mono text-zinc-300">ry5088</span> &amp; <span className="font-mono text-zinc-300">yc3121</span> Hall-Effect boards matched strictly by firmware <span className="font-mono text-zinc-300">dev_id</span> (config-only, no flashing).
                </div>
              </div>
              <StudioSwitch
                checked={experimentalBoards}
                accent="amber"
                showText
                label="Experimental HE Boards"
                onChange={() => handleToggleExperimentalBoards(!experimentalBoards)}
              />
            </div>

            {updateStatus?.web?.hasUpdate && (
              <div className="mx-auto mt-5 flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-500/45 bg-sky-500/10 px-4 py-3 text-left">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-sky-200">
                    Web App Update Available
                  </div>
                  <div className="mt-0.5 text-[11px] text-sky-200/80">
                    {updateStatus.web.latestVersion !== updateStatus.web.currentVersion ? (
                      <span className="font-mono">
                        v{updateStatus.web.currentVersion} → v{updateStatus.web.latestVersion}
                      </span>
                    ) : (
                      'A fresh build has been deployed'
                    )}{' '}
                    — refresh to load the latest version.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshToUpdateWebApp()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-zinc-950 shadow shadow-sky-500/20 transition hover:bg-sky-400"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Update
                </button>
              </div>
            )}

            {(updateStatus?.binary?.hasUpdate || isBinaryUpdating) && (
              <div className="mx-auto mt-3 max-w-xl space-y-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-left">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-amber-200">
                      {isDesktop
                        ? 'New Gauss Desktop Version Available'
                        : 'New Gauss Helper Version Available'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-amber-200/85">
                      {binaryUpdateProgress?.phase === 'error' && binaryUpdateProgress.error ? (
                        <span className="text-red-300">{binaryUpdateProgress.error}</span>
                      ) : isBinaryUpdating ? (
                        binaryUpdateProgress?.phase === 'downloading' ? (
                          `Downloading v${updateStatus?.binary?.latestVersion ?? binaryUpdateProgress.latestVersion ?? ''}… ${binaryUpdateProgress.percent}%`
                        ) : (
                          binaryUpdateProgress?.message || 'Installing update…'
                        )
                      ) : isDesktop ? (
                        <span className="font-mono">
                          v{updateStatus!.binary!.currentVersion} → v{updateStatus!.binary!.latestVersion}
                        </span>
                      ) : (
                        <>
                          <span className="font-mono">
                            v{updateStatus!.binary!.currentVersion} → v{updateStatus!.binary!.latestVersion}
                          </span>{' '}
                          — right-click the <strong>Gauss Helper</strong> icon in your system tray to download &amp; restart.
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {isDesktop ? (
                      <button
                        type="button"
                        disabled={isBinaryUpdating}
                        onClick={() => void handleInstallDesktopUpdate()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400 disabled:opacity-65"
                      >
                        {isBinaryUpdating ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            {binaryUpdateProgress?.phase === 'downloading'
                              ? `${binaryUpdateProgress.percent}%`
                              : binaryUpdateProgress?.phase === 'restarting'
                                ? 'Restarting…'
                                : 'Installing…'}
                          </>
                        ) : (
                          <>
                            <Download className="h-3.5 w-3.5" />
                            {binaryUpdateProgress?.phase === 'error' ? 'Retry Update' : 'Update Now'}
                          </>
                        )}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/45 bg-amber-500/15 px-3 py-2 font-mono text-[11px] font-semibold text-amber-200">
                        {isBinaryUpdating ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            {binaryUpdateProgress?.phase === 'downloading'
                              ? `Updating ${binaryUpdateProgress.percent}%`
                              : 'Restarting…'}
                          </>
                        ) : (
                          <>Update in Tray Menu</>
                        )}
                      </span>
                    )}
                    <a
                      href={updateStatus?.binary?.releaseUrl ?? GAUSS_RELEASES_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-xl border border-amber-500/35 bg-zinc-950/60 px-2.5 py-2 text-[11px] font-medium text-amber-200 transition hover:border-amber-400"
                    >
                      Notes
                    </a>
                  </div>
                </div>
                {isBinaryUpdating && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-500/20">
                    <div
                      className="h-full rounded-full bg-amber-400 transition-all duration-150"
                      style={{
                        width: `${
                          binaryUpdateProgress?.phase === 'downloading'
                            ? Math.max(6, binaryUpdateProgress.percent)
                            : 100
                        }%`,
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            {!hasNative && helperTrying && hostOs === 'windows' && (
              <div className="mx-auto mt-6 inline-flex items-center gap-2.5 rounded-full border border-teal-500/30 bg-teal-500/10 px-4 py-2 text-xs font-medium text-teal-200">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-400" />
                <span>
                  {helperPhase === 'launching'
                    ? 'Waiting for Gauss Helper…'
                    : 'Checking for Gauss Helper…'}
                </span>
                {helperPhase === 'launching' && (
                  <button
                    type="button"
                    onClick={() => cancelLaunchHelper()}
                    className="ml-1 rounded-full border border-teal-400/35 bg-zinc-950/70 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-200 transition hover:border-zinc-500 hover:text-white"
                  >
                    Use Web-only
                  </button>
                )}
              </div>
            )}

            {!hasNative && !helperTrying && hostOs === 'windows' && (
              <div className="mx-auto mt-6 flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800/90 bg-zinc-950/75 px-4 py-3 text-left">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-zinc-200">
                    Unlock Knob 2:1 Filter, Analog Gamepad Mode &amp; 5× Faster HID
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">
                    Install the lightweight <strong className="text-zinc-300">Gauss Helper</strong>{' '}
                    tray companion for the Web App or the standalone{' '}
                    <strong className="text-zinc-300">Gauss Desktop App</strong> (one installer, no
                    admin required).
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Tooltip content="Attempt to launch or connect to an installed Gauss Helper service">
                    <button
                      type="button"
                      onClick={() => void tryLaunchHelper()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-teal-400/70 hover:text-teal-200"
                    >
                      <Play className="h-3.5 w-3.5 text-teal-400" /> Launch Helper
                    </button>
                  </Tooltip>
                  <Tooltip content="Download Gauss-Setup.exe (installs Desktop App & Web Helper, no admin required)">
                    <a
                      href={GAUSS_INSTALLER_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-400/15 px-3.5 py-2 text-xs font-bold text-teal-300 ring-1 ring-inset ring-teal-500/40 transition hover:bg-teal-400/25"
                    >
                      <Download className="h-3.5 w-3.5" /> Download Setup
                    </a>
                  </Tooltip>
                  <Tooltip content="View all releases and changelogs on GitHub">
                    <a
                      href={GAUSS_RELEASES_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-[11px] font-medium text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
                    >
                      Releases
                    </a>
                  </Tooltip>
                </div>
              </div>
            )}

            {!isDesktop && hostOs !== 'windows' && (
              <PlatformNoticeCard os={hostOs} />
            )}

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-[11px] text-zinc-500">
              <span className="font-mono">
                {isDesktop ? 'Gauss Desktop' : 'Gauss Web'} v{appVersion}
                {!isDesktop && helperConnected && getHelperVersion()
                  ? ` · Helper v${getHelperVersion()}`
                  : ''}
              </span>
              <span className="text-zinc-700">•</span>
              <Tooltip content="Check for newer Gauss Web App and Desktop/Helper releases">
                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={() => void handleCheckUpdates(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800/90 bg-zinc-950/80 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  {checkingUpdate ? 'Checking…' : 'Check for Updates'}
                </button>
              </Tooltip>
            </div>
            {statusMsg && (
              <div className="mt-2.5 text-[11px] font-medium text-emerald-300/90">{statusMsg}</div>
            )}
          </div>
          </div>
          )}
          <UpdateModal
            open={updateModalOpen}
            mode={updateModalMode}
            isDesktop={isDesktop}
            appVersion={appVersion}
            updateStatus={updateStatus}
            binaryUpdateProgress={binaryUpdateProgress}
            onInstallDesktopUpdate={handleInstallDesktopUpdate}
            onClose={() => setUpdateModalOpen(false)}
            onSkipVersion={handleSkipUpdateVersion}
          />
          {instanceConflict && (
            <InstanceConflictOverlay
              isDesktop={isDesktop}
              checking={recheckingConflict}
              onRecheck={() => void handleRecheckConflict()}
            />
          )}
        </div>
      </div>
    );
  }

  const commitLightingGalleryWithHistory = (
    label: string,
    updater: (prev: LightingGalleryStore) => LightingGalleryStore
  ) => {
    const before = structuredClone(lightingGalleryRef.current);
    commitLightingGallery(updater);
    const after = structuredClone(lightingGalleryRef.current);
    history.push({
      label,
      scope: 'host',
      undo: () => {
        commitLightingGallery(() => structuredClone(before));
      },
      redo: () => {
        commitLightingGallery(() => structuredClone(after));
      },
    });
  };

  const handleSaveCurrentLightingLayout = (
    meta: SaveLightingLayoutMeta,
    overwriteId?: string
  ) => {
    const snap = snapshotRef.current;
    if (!snap) return;
    const baseColors = profileIndicatorRef.current.enabled
      ? resolveBasePerKeyMap(
          profileIndicatorRef.current,
          snap.perKeyRgb,
          activeBoardLayout.keys,
          snap.info.capabilities?.rgbCommonColor
        )
      : snap.perKeyRgb;

    if (overwriteId) {
      const existing = lightingGalleryRef.current.items.find((i) => i.id === overwriteId);
      const updated = captureLightingLayoutFromBoard(baseColors, activeBoardLayout, {
        id: overwriteId,
        name: meta.name,
        author: meta.author,
        notes: meta.notes,
        tags: meta.tags,
        createdAt: existing?.createdAt,
      });
      commitLightingGalleryWithHistory(`Update lighting layout "${updated.name}"`, (prev) => ({
        ...prev,
        items: prev.items.map((item) => (item.id === overwriteId ? updated : item)),
      }));
      flashStatus(`Updated lighting layout "${updated.name}"`);
      return;
    }

    const created = captureLightingLayoutFromBoard(baseColors, activeBoardLayout, meta);
    commitLightingGalleryWithHistory(`Save lighting layout "${created.name}"`, (prev) => ({
      ...prev,
      items: [created, ...prev.items],
    }));
    flashStatus(`Saved "${created.name}" to Lighting Gallery`);
  };

  const handleUpdateLightingLayoutMeta = (id: string, meta: SaveLightingLayoutMeta) => {
    commitLightingGalleryWithHistory(`Edit lighting layout "${meta.name}"`, (prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === id
          ? {
              ...item,
              name: sanitizeLightingName(meta.name, item.name),
              author: sanitizeLightingAuthor(meta.author),
              notes: meta.notes.trim().slice(0, 240),
              tags: sanitizeLightingTags(meta.tags),
              updatedAt: Date.now(),
            }
          : item
      ),
    }));
    flashStatus(`Updated "${meta.name}"`);
  };

  const handleOverwriteLightingLayoutColors = (id: string) => {
    const snap = snapshotRef.current;
    if (!snap) return;
    const existing = lightingGalleryRef.current.items.find((i) => i.id === id);
    if (!existing) return;
    const baseColors = profileIndicatorRef.current.enabled
      ? resolveBasePerKeyMap(
          profileIndicatorRef.current,
          snap.perKeyRgb,
          activeBoardLayout.keys,
          snap.info.capabilities?.rgbCommonColor
        )
      : snap.perKeyRgb;
    const updated = captureLightingLayoutFromBoard(baseColors, activeBoardLayout, {
      id: existing.id,
      name: existing.name,
      author: existing.author,
      notes: existing.notes,
      tags: existing.tags,
      createdAt: existing.createdAt,
    });
    commitLightingGalleryWithHistory(`Overwrite colors in "${existing.name}"`, (prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === id ? updated : item)),
    }));
    flashStatus(`Updated colors in "${existing.name}" from current keyboard`);
  };

  const handleDuplicateLightingLayout = (id: string) => {
    const existing = lightingGalleryRef.current.items.find((i) => i.id === id);
    if (!existing) return;
    const now = Date.now();
    const copy: SavedLightingLayout = {
      ...existing,
      id: makeLightingLayoutId(),
      name: sanitizeLightingName(`${existing.name} Copy`),
      colors: { ...existing.colors },
      ...(existing.posColors ? { posColors: { ...existing.posColors } } : {}),
      createdAt: now,
      updatedAt: now,
    };
    commitLightingGalleryWithHistory(`Duplicate lighting layout "${existing.name}"`, (prev) => ({
      ...prev,
      items: [copy, ...prev.items],
    }));
    flashStatus(`Duplicated "${existing.name}"`);
  };

  const handleDeleteLightingLayout = (id: string) => {
    const existing = lightingGalleryRef.current.items.find((i) => i.id === id);
    commitLightingGalleryWithHistory(
      existing ? `Delete lighting layout "${existing.name}"` : 'Delete lighting layout',
      (prev) => ({
        ...prev,
        items: prev.items.filter((i) => i.id !== id),
      })
    );
    if (existing) flashStatus(`Deleted lighting layout "${existing.name}"`);
  };

  const handleApplyLightingLayout = async (layout: SavedLightingLayout) => {
    if (!snapshotRef.current) return;
    const resolved = resolveLightingLayoutForBoard(layout, activeBoardLayout);
    await handleApplyPerKeyColors(resolved.perKeyRgb, true, {
      label: `Apply lighting layout "${layout.name}"`,
    });
    if (resolved.compatibility === 'partial') {
      flashStatus(
        `Applied "${layout.name}" (${resolved.matchedCount}/${resolved.totalKeys} keys matched)`
      );
    } else {
      flashStatus(`Applied lighting layout "${layout.name}"`);
    }
  };

  const handleImportLightingLayout = async (
    layout: SavedLightingLayout,
    applyImmediately: boolean
  ) => {
    const item: SavedLightingLayout = {
      ...layout,
      id: makeLightingLayoutId(),
      builtIn: undefined,
      updatedAt: Date.now(),
    };
    await history.runHistoryGroup(`Import lighting layout "${item.name}"`, async () => {
      commitLightingGalleryWithHistory(`Import lighting layout "${item.name}"`, (prev) => ({
        ...prev,
        items: [item, ...prev.items],
      }));
      if (applyImmediately) {
        await handleApplyLightingLayout(item);
      } else {
        flashStatus(`Imported "${item.name}" to Lighting Gallery`);
      }
    });
  };

  const handleExportLightingLayout = async (layout: SavedLightingLayout) => {
    const slug =
      layout.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'lighting-layout';
    const defaultName = `${slug}.gauss-lighting.json`;
    const jsonText = serializeLightingLayoutToJson(layout);
    try {
      const result = await saveJsonFileDialog(defaultName, jsonText);
      if (result === 'cancelled') return;
      if (result === 'unsupported') {
        const blob = new Blob([jsonText], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        a.click();
        URL.revokeObjectURL(url);
      }
      flashStatus(`Exported "${layout.name}" (${defaultName})`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <DesktopTitlebar
        connected
        isSimulator={transportRef.current?.isSimulator ?? false}
        subtitle={
          transportRef.current?.isSimulator
            ? 'Demo Mode'
            : `${snapshot.info.productName} · ${snapshot.info.firmwareVersion}${
                batteryStatus && batteryStatus.level !== null
                  ? ` · ${batteryStatus.online ? `${batteryStatus.level}%` : 'Asleep'}`
                  : ''
              }`
        }
      />
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          inert={instanceConflict || undefined}
          className={`flex min-h-0 flex-1 flex-col overflow-hidden transition lg:flex-row ${
            instanceConflict ? 'pointer-events-none select-none opacity-35 grayscale' : ''
          }`}
        >
        {/* Flagship Left Navigation Rail */}
        <aside className="flex w-full shrink-0 flex-col justify-between overflow-y-auto border-b border-zinc-800/80 bg-[#0a0d13]/95 p-4 lg:w-60 lg:border-b-0 lg:border-r">
          <div>
            {/* Brand */}
            <div className="mb-5 flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15">
                <GaussMark className="h-5 w-5 text-amber-400" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold tracking-tight text-zinc-100">
                  Gauss
                </div>
                <div className="flex items-start gap-1.5 font-mono text-[10px] leading-tight">
                  {busy ? (
                    <>
                      <Loader2 className="mt-0.5 h-3 w-3 shrink-0 animate-spin text-amber-400" />
                      <span className="break-words text-amber-300">{busyTask}</span>
                    </>
                  ) : (
                    <>
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                      <span className="break-words text-emerald-400">
                        {snapshot.info.productName}
                      </span>
                    </>
                  )}
                </div>
                {batteryStatus && (
                  <div className="mt-1.5">
                    <BatteryBadge status={batteryStatus} compact />
                  </div>
                )}
              </div>
            </div>

            {/* Profile Switcher */}
            <div className="mb-5">
              <div className="mb-1.5 flex items-center justify-between gap-1 px-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Onboard Profile
                </span>
                <div className="flex items-center gap-1">
                  <Tooltip
                    content={`Open Local Profile Library (${profileLibrary.profiles.length} saved)`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveTab('profiles')}
                      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold transition active:scale-95 ${
                        activeTab === 'profiles'
                          ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-sky-500/50 hover:text-sky-300'
                      }`}
                    >
                      <FolderKanban className="h-2.5 w-2.5" />
                      {profileLibrary.profiles.length > 0 ? profileLibrary.profiles.length : 'Lib'}
                    </button>
                  </Tooltip>
                  <Tooltip
                    content={
                      !hasNative
                        ? 'Automatic per-game profile switching requires Gauss Helper or Gauss Desktop — click to view in Profiles'
                        : autoProfileConfig.enabled
                          ? `Auto Profile Switching ON (${autoProfileConfig.rules.filter((r) => r.enabled).length} rules) — click to manage in Profiles`
                          : 'Automatic per-game profile switching can be configured in Profiles'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('profiles');
                        window.setTimeout(() => {
                          document
                            .getElementById('auto-profile-section')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 80);
                      }}
                      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold transition active:scale-95 ${
                        hasNative && autoProfileConfig.enabled
                          ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:border-amber-500/50 hover:text-amber-300'
                      }`}
                    >
                      <Zap className="h-2.5 w-2.5" />
                      Auto
                    </button>
                  </Tooltip>
                </div>
              </div>
              <div
                ref={profilePill.containerRef}
                className={`relative grid ${
                  (snapshot.info.capabilities?.maxProfiles ?? 4) === 1
                    ? 'grid-cols-1'
                    : (snapshot.info.capabilities?.maxProfiles ?? 4) === 2
                      ? 'grid-cols-2'
                      : (snapshot.info.capabilities?.maxProfiles ?? 4) === 3
                        ? 'grid-cols-3'
                        : 'grid-cols-4'
                } gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1`}
              >
                <SlidingPill
                  rect={profilePill.rect}
                  className="rounded-lg bg-amber-500 shadow shadow-amber-500/25"
                />
                {[0, 1, 2, 3]
                  .slice(0, snapshot.info.capabilities?.maxProfiles ?? 4)
                  .map((p) => {
                  const active = snapshot.settings.profile === p;
                  const nickname = autoProfileConfig.profileNames[p]?.trim();
                  return (
                    <Tooltip
                      key={p}
                      content={
                        nickname
                          ? `Switch to P${p + 1} · ${nickname}`
                          : `Switch to Onboard Profile ${p + 1}`
                      }
                    >
                      <button
                        disabled={busy}
                        data-sliding-active={active ? 'true' : undefined}
                        onClick={() => handleSwitchProfile(p)}
                        className={`relative z-10 w-full rounded-lg py-1.5 font-mono text-xs font-bold transition-colors duration-150 active:scale-95 ${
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
              {autoProfileConfig.profileNames[snapshot.settings.profile]?.trim() && (
                <div
                  key={snapshot.settings.profile}
                  className="animate-badge-in mt-1 truncate px-1 text-[10.5px] font-medium text-amber-300/90"
                >
                  {autoProfileConfig.profileNames[snapshot.settings.profile].trim()}
                </div>
              )}
            </div>

            {/* Nav Links */}
            <nav
              ref={navPill.containerRef}
              className="relative grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1"
            >
              <SlidingPill
                rect={navPill.rect}
                className={
                  navItems.find((n) => n.id === activeTab)?.requiresNative && !hasNative
                    ? 'rounded-xl border border-zinc-700/80 bg-zinc-900/90 shadow-[inset_2px_0_0_0_rgba(113,113,122,0.85)]'
                    : 'rounded-xl border border-amber-500/35 bg-amber-500/15 shadow-[inset_2px_0_0_0_rgba(245,158,11,0.85)]'
                }
              />
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                const locked = !!item.requiresNative && !hasNative;
                return (
                  <Tooltip
                    key={item.id}
                    side="right"
                    content={
                      locked
                        ? hostOs === 'windows'
                          ? 'Install Gauss Helper or Gauss Desktop App to enable this feature'
                          : 'Windows-only feature — requires Gauss Helper or Gauss Desktop App on Windows'
                        : item.tooltip
                    }
                  >
                    <button
                      data-sliding-active={active ? 'true' : undefined}
                      onClick={() => setActiveTab(item.id)}
                      className={`group relative z-10 flex w-full items-center justify-between gap-2 rounded-xl border border-transparent px-3 py-2.5 text-xs font-semibold transition-all duration-150 active:scale-[0.98] ${active
                          ? locked
                            ? 'text-zinc-300'
                            : 'text-amber-200'
                          : locked
                            ? 'text-zinc-500 opacity-70 hover:bg-zinc-900/60 hover:text-zinc-300 hover:opacity-95'
                            : 'text-zinc-400 hover:translate-x-0.5 hover:bg-zinc-900/70 hover:text-zinc-100'
                        }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 transition-transform duration-150 ${locked
                              ? 'text-zinc-600'
                              : active
                                ? 'scale-105 text-amber-400'
                                : 'text-zinc-500 group-hover:text-zinc-300'
                            }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {locked && (
                        <span className="shrink-0 rounded-md border border-zinc-700/80 bg-zinc-950/90 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide text-zinc-500">
                          {hostOs === 'windows' ? 'Helper' : 'Win Only'}
                        </span>
                      )}
                      {item.id === 'about' && hasAvailableUpdate && (
                        <span
                          aria-label="Update available"
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            updateStatus?.binary?.hasUpdate ? 'bg-amber-400' : 'bg-sky-400'
                          }`}
                        />
                      )}
                    </button>
                  </Tooltip>
                );
              })}
            </nav>
          </div>

          {/* Bottom Utility Controls */}
          <div className="mt-4 space-y-2 border-t border-zinc-800/80 pt-4">
            {(() => {
              const isWirelessLink =
                !(transportRef.current?.isSimulator ?? false) &&
                (snapshot.info.connectionType === '24g' || snapshot.info.connectionType === 'bt');
              return (
                <Tooltip
                  side="right"
                  content={
                    isWirelessLink
                      ? `Live travel streaming is unavailable over ${snapshot.info.connectionType === 'bt' ? 'Bluetooth' : '2.4 GHz wireless'} — connect via USB wired to stream`
                      : 'Stream live Hall-effect analog travel (mm) & ADC values from the keyboard'
                  }
                  className="flex w-full"
                >
                  <button
                    disabled={busy || isWirelessLink}
                    onClick={handleToggleStream}
                    className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:opacity-40 ${streamEnabled
                        ? 'border-sky-400/60 bg-sky-400/15 text-sky-300'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-sky-500/50'
                      }`}
                  >
                    <Radio className={`h-3.5 w-3.5 ${streamEnabled ? 'animate-pulse text-sky-400' : ''}`} />
                    {streamEnabled ? 'Live Key Test: ON' : 'Live Key Test: OFF'}
                  </button>
                </Tooltip>
              );
            })()}

            <div className="grid grid-cols-4 gap-1.5">
              <Tooltip
                content={
                  keyWriteToast
                    ? 'Waiting for key config write to finish…'
                    : 'Re-read all settings, keymaps & macros from keyboard'
                }
              >
                <button
                  disabled={busy || keyWriteToast !== null}
                  onClick={handleRefresh}
                  className="flex w-full items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-2 text-zinc-400 transition hover:border-amber-400 hover:bg-zinc-900 hover:text-amber-300 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                </button>
              </Tooltip>
              <Tooltip content="Toggle WebHID Hex Packet Log">
                <button
                  onClick={() => setLogOpen((o) => !o)}
                  className={`flex w-full items-center justify-center rounded-lg border py-2 text-xs transition active:scale-95 ${logOpen
                      ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:bg-zinc-900 hover:text-zinc-200'
                    }`}
                >
                  <Terminal className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
              <Tooltip content="Report an Issue or Submit Board Test Report on GitHub">
                <a
                  href={buildGitHubIssueUrl({
                    info: snapshot.info,
                    isSimulator: transportRef.current?.isSimulator ?? false,
                    isDesktop: isTauriDesktop(),
                    helperActive: !isTauriDesktop() && isHelperConnected(),
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="flex w-full items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-2 text-zinc-400 transition hover:border-amber-400/70 hover:bg-amber-500/10 hover:text-amber-300 active:scale-95"
                >
                  <Bug className="h-3.5 w-3.5" />
                </a>
              </Tooltip>
              <Tooltip content="Disconnect from keyboard">
                <button
                  disabled={busy}
                  onClick={handleDisconnect}
                  className="flex w-full items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-2 text-zinc-400 transition hover:border-red-500/60 hover:bg-red-500/10 hover:text-red-300 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
                >
                  <Plug className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
            </div>
          </div>
        </aside>

        {/* Main Studio Workspace */}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pt-3">
          {/* Pinned Status Bar + Keyboard Visual */}
          <div className="mx-auto w-full max-w-[1292px] shrink-0 space-y-3 px-4 lg:max-w-[1308px] lg:px-6">
            {/* Quick Hardware Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800/80 bg-[#0d1017]/90 px-4 py-1.5 text-xs">
              {snapshot.info.capabilities?.supportsPollingRate !== false &&
                (snapshot.info.connectionType === '24g' || snapshot.info.connectionType === 'bt' ? (
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-zinc-300">Link:</span>
                    <span className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-300">
                      {snapshot.info.connectionType === 'bt' ? 'Bluetooth' : '2.4 GHz Wireless'}
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-zinc-300">Polling:</span>
                    <div
                      ref={pollingPill.containerRef}
                      className="relative flex items-center gap-1 rounded-lg border border-zinc-800/90 bg-zinc-950 p-0.5"
                    >
                      <SlidingPill
                        rect={pollingPill.rect}
                        className="rounded-md bg-sky-400 shadow shadow-sky-500/25"
                      />
                      {POLLING_RATES.slice(0, 4).map((p) => {
                        const active = snapshot.settings.pollingRateCode === p.code;
                        return (
                          <Tooltip key={p.code} content={`Set USB polling rate to ${p.label} (${p.ms} interval)`}>
                            <button
                              disabled={busy}
                              data-sliding-active={active ? 'true' : undefined}
                              onClick={() => handleUpdatePollingRate(p.code)}
                              className={`relative z-10 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold transition-colors duration-150 active:scale-95 ${
                                active
                                  ? 'text-zinc-950'
                                  : 'text-zinc-400 hover:bg-zinc-900/70 hover:text-zinc-200'
                              }`}
                            >
                              {p.short}
                            </button>
                          </Tooltip>
                        );
                      })}
                    </div>
                  </div>
                ))}

              <div className="ml-auto flex flex-wrap items-center gap-2">
                <div className="flex items-center rounded-lg border border-zinc-800/90 bg-zinc-950 p-0.5">
                  <Tooltip
                    content={
                      history.canUndo && history.undoLabel
                        ? history.undoProfile !== undefined &&
                          history.undoProfile !== (snapshot.settings.profile & 3)
                          ? `Undo (P${history.undoProfile + 1}): ${history.undoLabel} (Ctrl+Z)`
                          : `Undo: ${history.undoLabel} (Ctrl+Z)`
                        : 'Nothing to undo (Ctrl+Z)'
                    }
                  >
                    <button
                      type="button"
                      disabled={busy || history.isReplaying || !history.canUndo}
                      onClick={() => void handleUndo()}
                      aria-label="Undo"
                      className="inline-flex items-center justify-center rounded-md px-2 py-1 text-zinc-300 transition hover:bg-zinc-900 hover:text-amber-300 active:scale-95 disabled:pointer-events-none disabled:opacity-35"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip
                    content={
                      history.canRedo && history.redoLabel
                        ? history.redoProfile !== undefined &&
                          history.redoProfile !== (snapshot.settings.profile & 3)
                          ? `Redo (P${history.redoProfile + 1}): ${history.redoLabel} (Ctrl+Y)`
                          : `Redo: ${history.redoLabel} (Ctrl+Y)`
                        : 'Nothing to redo (Ctrl+Y)'
                    }
                  >
                    <button
                      type="button"
                      disabled={busy || history.isReplaying || !history.canRedo}
                      onClick={() => void handleRedo()}
                      aria-label="Redo"
                      className="inline-flex items-center justify-center rounded-md px-2 py-1 text-zinc-300 transition hover:bg-zinc-900 hover:text-amber-300 active:scale-95 disabled:pointer-events-none disabled:opacity-35"
                    >
                      <Redo2 className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                </div>
                {isDemoActive && (
                  <div className="flex items-center gap-1.5">
                    <Tooltip
                      content={
                        demoInteractiveInput
                          ? 'Interactive Demo ON: pressing keys on your keyboard drives simulated analog travel, Switch Visualizer, and Diagnostics. Click to return to Simulated loop.'
                          : 'Demo Sandbox (in-memory only — your real profiles & settings are untouched). Click to drive simulated travel with your own keyboard.'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setDemoInteractiveInput((prev) => {
                            const next = !prev;
                            flashStatus(
                              next
                                ? 'Demo input: My Keyboard active — press keys to drive simulated travel'
                                : 'Demo input: Simulated loop active'
                            );
                            return next;
                          });
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition active:scale-95 ${
                          demoInteractiveInput
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:border-amber-400 hover:bg-amber-500/25'
                            : 'border-sky-500/40 bg-sky-500/12 text-sky-300 hover:border-sky-400 hover:bg-sky-500/20'
                        }`}
                      >
                        <Keyboard className="h-3 w-3" />
                        {demoInteractiveInput ? 'Demo: My Keyboard' : 'Demo: Simulated'}
                      </button>
                    </Tooltip>
                    <Tooltip content="Reset Demo Mode profiles, rules, lighting & settings back to fresh sample data">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleResetDemoSandbox()}
                        aria-label="Reset Demo Sandbox"
                        className="inline-flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/80 p-1.5 text-zinc-400 transition hover:border-sky-500/50 hover:text-sky-300 active:scale-95 disabled:opacity-40"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    </Tooltip>
                  </div>
                )}
                {batteryStatus && (
                  <BatteryBadge
                    status={batteryStatus}
                    onRefresh={async () => {
                      const st = await transportRef.current?.getBatteryStatus?.();
                      if (st) setBatteryStatus(st);
                    }}
                  />
                )}
                {updateStatus?.web?.hasUpdate && (
                  <Tooltip content="A newer Gauss Web App build is live — click to refresh and update">
                    <button
                      type="button"
                      onClick={() => void refreshToUpdateWebApp()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-sky-200 transition hover:border-sky-400 hover:bg-sky-500/25"
                    >
                      <RefreshCw className="h-3 w-3 text-sky-300" />
                      Update
                    </button>
                  </Tooltip>
                )}
                {(updateStatus?.binary?.hasUpdate || isBinaryUpdating) && (
                  <Tooltip
                    content={
                      isDesktop
                        ? isBinaryUpdating
                          ? binaryUpdateProgress?.message || 'Updating Gauss Desktop…'
                          : `Click to download and install Gauss Desktop v${updateStatus?.binary?.latestVersion ?? ''} in place`
                        : `Gauss Helper v${updateStatus?.binary?.latestVersion ?? ''} is available — right-click the Gauss Helper icon in your system tray to update`
                    }
                  >
                    <button
                      type="button"
                      disabled={isDesktop && isBinaryUpdating}
                      onClick={() => {
                        if (isDesktop) {
                          void handleInstallDesktopUpdate();
                        } else {
                          setActiveTab('about');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-200 transition hover:border-amber-400 hover:bg-amber-500/25 disabled:opacity-75"
                    >
                      {isBinaryUpdating ? (
                        <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
                      ) : (
                        <Download className="h-3 w-3 text-amber-400" />
                      )}
                      {isBinaryUpdating
                        ? binaryUpdateProgress?.phase === 'downloading'
                          ? `Updating ${binaryUpdateProgress.percent}%`
                          : binaryUpdateProgress?.phase === 'restarting'
                            ? 'Restarting…'
                            : 'Updating…'
                        : isDesktop
                          ? `Update v${updateStatus?.binary?.latestVersion ?? ''}`
                          : `Helper v${updateStatus?.binary?.latestVersion ?? ''} (Tray)`}
                    </button>
                  </Tooltip>
                )}
                {!isDesktop && helperConnected && (
                  <Tooltip content="Connected to local Gauss Helper background service — click to configure">
                    <button
                      onClick={() => setActiveTab('appSettings')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/35 bg-teal-500/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-teal-300 transition hover:border-teal-400"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                      Helper
                    </button>
                  </Tooltip>
                )}
                {gamepadConfig.enabled && (
                  <Tooltip content="Virtual Xbox 360 analog gamepad is active — click to configure">
                    <button
                      onClick={() => setActiveTab('gamepad')}
                      className="animate-badge-in inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-300 transition hover:border-emerald-400 hover:bg-emerald-500/20 active:scale-95"
                    >
                      <Gamepad2 className="h-3 w-3" />
                      Gamepad ON
                    </button>
                  </Tooltip>
                )}
                {busy && (
                  <span
                    className="animate-badge-in inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-300"
                    role="status"
                    aria-live="polite"
                  >
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {busyTask}
                  </span>
                )}
                {(snapshot.info.capabilities?.fnLayerCount ?? 2) >= 2 && (
                  <Tooltip content="Active Fn Layer on keyboard (updates live on Fn+AltGr — click to toggle)">
                    <button
                      disabled={busy}
                      onClick={() =>
                        handleUpdateSettings({
                          ...snapshot.settings,
                          activeFnLayer: snapshot.settings.activeFnLayer === 0 ? 1 : 0,
                        })
                      }
                      className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-sky-300 transition hover:border-sky-400 hover:bg-sky-500/20 active:scale-95"
                    >
                      Fn {snapshot.settings.activeFnLayer + 1}
                    </button>
                  </Tooltip>
                )}
                {(snapshot.info.capabilities?.supportsRtStabilizer !== false ||
                  snapshot.info.capabilities?.supportsFalsetouchGuard !== false) && (
                  <Tooltip content="RT Stabilizer Filter & Falsetouch Guard — click to adjust in Keyboard Settings">
                    <button
                      onClick={() => setActiveTab('settings')}
                      className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition active:scale-95 ${snapshot.settings.stabilizerLevel === 0 && !snapshot.settings.antiJitter
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:border-emerald-400 hover:bg-emerald-500/20'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:border-amber-400 hover:bg-amber-500/20'
                        }`}
                    >
                      {snapshot.info.capabilities?.supportsRtStabilizer !== false
                        ? `Floor: ${effectiveFloorMm.toFixed(2)}mm`
                        : 'Guard'}
                      {snapshot.info.capabilities?.supportsFalsetouchGuard !== false &&
                      snapshot.settings.antiJitter
                        ? snapshot.info.capabilities?.supportsRtStabilizer !== false
                          ? ' · Guard ON'
                          : ': ON'
                        : snapshot.info.capabilities?.supportsRtStabilizer === false
                          ? ': OFF'
                          : ''}
                    </button>
                  </Tooltip>
                )}
                <Tooltip content="Current onboard RGB lighting mode — click to configure Lighting">
                  <button
                    onClick={() => setActiveTab('lighting')}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition active:scale-95 ${snapshot.rgb.mode === 0
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:border-emerald-400 hover:bg-emerald-500/20'
                        : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:bg-zinc-800/80 hover:text-zinc-100'
                      }`}
                  >
                    RGB: {RGB_EFFECTS.find((e) => e.id === snapshot.rgb.mode)?.name ?? 'Custom'}
                  </button>
                </Tooltip>
              </div>
            </div>

            {/* Error Alert */}
            {error && (
              <div className="animate-panel-in rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
                <strong>Error:</strong> {error}
              </div>
            )}

            {/* Dimmed backdrop when picking a Profile Indicator key */}
            {activeTab === 'lighting' && lightingSubTab === 'edit' && pickingIndicatorKey && (
              <div
                onClick={() => setPickingIndicatorKey(false)}
                className="fixed inset-0 z-30 bg-black/70 backdrop-blur-[2px] transition-opacity duration-150"
                aria-hidden="true"
              />
            )}

            {/* Sculpted Keyboard Showcase (hidden on Lighting Gallery / Profiles / App Settings / About for clean focused views) */}
            {activeTab !== 'about' &&
              activeTab !== 'appSettings' &&
              activeTab !== 'profiles' &&
              !(activeTab === 'lighting' && lightingSubTab === 'gallery') && (
              <div
                className={
                  activeTab === 'lighting' && pickingIndicatorKey
                    ? 'relative z-40 rounded-2xl ring-2 ring-amber-400/80 shadow-[0_0_44px_rgba(245,158,11,0.22)] transition'
                    : undefined
                }
              >
                {activeTab === 'lighting' && pickingIndicatorKey && (
                  <div className="animate-badge-in pointer-events-none absolute -top-9 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-amber-400/60 bg-zinc-950/95 px-3.5 py-1 text-xs font-medium text-amber-200 shadow-lg">
                    <span className="h-2 w-2 rounded-full bg-amber-400" />
                    <span>Click any key to set as Profile Indicator LED</span>
                    <button
                      type="button"
                      onClick={() => setPickingIndicatorKey(false)}
                      className="pointer-events-auto rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10.5px] font-semibold text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
                    >
                      Esc · Cancel
                    </button>
                  </div>
                )}
                {snapshot.info.layoutMode === 'matrix-fallback' && snapshot.slots && !resolvedRongyuanLayout ? (
                  <MatrixGridFallback
                    info={snapshot.info}
                    slots={snapshot.slots}
                    keys={snapshot.keys}
                    keymaps={snapshot.keymaps}
                    activeLayer={visualLayer}
                    activeTab={activeTab}
                    rgb={snapshot.rgb}
                    ledPowerOff={snapshot.settings.ledPowerOff}
                    perKeyRgb={snapshot.perKeyRgb}
                    paintBrushActive={paintBrushActive && !pickingIndicatorKey}
                    onPaintKey={handlePaintKeyLive}
                    onPaintStrokeEnd={handlePaintStrokeEnd}
                    selectedKeys={selectedKeys}
                    maxSelect={advMaxSelect}
                    liveTravel={liveTravel}
                    osLayoutMap={osLayout.layoutMap}
                    onSelectKeys={handleSelectKeys}
                    onToggleKey={handleToggleFallbackKey}
                  />
                ) : (
                  <KeyboardVisual
                    activeTab={activeTab}
                    activeLayer={visualLayer}
                    advSubTab={advSubTab}
                    keys={snapshot.keys}
                    keymap={visualKeymap}
                    actionSlots={snapshot.actionSlots}
                    gamepadBadges={gamepadBadges}
                    rgb={snapshot.rgb}
                    ledPowerOff={snapshot.settings.ledPowerOff}
                    perKeyRgb={snapshot.perKeyRgb}
                    paintBrushActive={paintBrushActive && !pickingIndicatorKey}
                    onPaintKey={handlePaintKeyLive}
                    onPaintStrokeEnd={handlePaintStrokeEnd}
                    pickingIndicatorKey={activeTab === 'lighting' && pickingIndicatorKey}
                    onPickIndicatorKey={handlePickIndicatorKey}
                    indicatorKeyIndices={
                      activeTab === 'lighting' && profileIndicator.enabled
                        ? profileIndicator.targetMode === 'singleKey'
                          ? [profileIndicator.singleKeyIdx]
                          : [
                              detectProfileSwitchKeys(snapshot.keymaps, activeBoardLayout.keys)[
                                snapshot.settings.profile & 3
                              ],
                            ]
                        : undefined
                    }
                    selectedKeys={selectedKeys}
                    onSelectKeys={handleSelectKeys}
                    maxSelect={advMaxSelect}
                    hoveredFeature={hoveredFeature}
                    liveTravel={liveTravel}
                    liveAdc={liveAdc}
                    hardwareActuatedKeys={hardwareActuatedKeys}
                    antiJitter={snapshot.settings.antiJitter}
                    osLayoutMap={osLayout.layoutMap}
                    osShiftedMap={osLayout.shiftedMap}
                    osLayoutLabel={osLayout.detectedName}
                    boardLayout={activeBoardLayout}
                    unitsPerMm={activeUnitsPerMm}
                    profileMaxTravelMm={snapshot.info.profileMaxTravelMm}
                    reduceMotion={reduceMotion}
                    supportsSideLed={snapshot.info.capabilities?.supportsSideLed ?? false}
                    sideRgb={snapshot.sideRgb}
                    rgbCommonColor={snapshot.info.capabilities?.rgbCommonColor}
                    onClickScreen={
                      snapshot.info.capabilities?.screen
                        ? () => setActiveTab('screen')
                        : undefined
                    }
                  />
                )}
              </div>
            )}
          </div>

          {/* Scrollable Options Workspace */}
          <div
            ref={workspaceScrollRef}
            className="mt-3 min-h-0 w-full flex-1 overflow-y-auto overflow-x-hidden pb-3"
          >
            {/* Active Workspace View (smooth panel transition per tab) */}
            <div
              key={activeTab}
              className="animate-panel-in mx-auto w-full max-w-[1292px] px-4 lg:max-w-[1308px] lg:px-6"
            >
              {activeTab === 'performance' && (
                <PerformancePanel
                  selectedKeys={selectedKeys}
                  keys={snapshot.keys}
                  settings={snapshot.settings}
                  liveTravel={liveTravel}
                  hardwareActuatedKeys={hardwareActuatedKeys}
                  lastTravelEvent={lastTravelEvent}
                  osLayoutMap={osLayout.layoutMap}
                  unitsPerMm={activeUnitsPerMm}
                  boardLayout={activeBoardLayout}
                  slots={snapshot.slots}
                  supportsMechanicalSwitch={snapshot.info.capabilities?.supportsMechanicalSwitch ?? false}
                  supportsTopDeadzone={snapshot.info.capabilities?.supportsTopDeadzone ?? true}
                  supportsSwitchTypes={snapshot.info.capabilities?.supportsSwitchTypes ?? true}
                  supportsSocd={snapshot.info.capabilities?.supportsSocd ?? true}
                  supportsRtStabilizer={snapshot.info.capabilities?.supportsRtStabilizer ?? true}
                  supportsFalsetouchGuard={snapshot.info.capabilities?.supportsFalsetouchGuard ?? true}
                  profileMaxTravelMm={snapshot.info.profileMaxTravelMm}
                  busy={busy}
                  travelStepUnits={travelStepUnits}
                  travelShiftMultiplier={travelShiftMultiplier}
                  onChangeTravelStepUnits={handleChangeTravelStepUnits}
                  onChangeTravelShiftMultiplier={handleChangeTravelShiftMultiplier}
                  onUpdateKeys={handleUpdateKeys}
                  onRestoreDefaultBaseKeys={handleRestoreDefaultBaseKeys}
                  onRunHistoryGroup={history.runHistoryGroup}
                  onHoverFeature={setHoveredFeature}
                />
              )}

              {activeTab === 'advanced' && (
                <AdvancedKeysPanel
                  selectedKeys={selectedKeys}
                  subTab={advSubTab}
                  onSubTabChange={setAdvSubTab}
                  keys={snapshot.keys}
                  actionSlots={snapshot.actionSlots}
                  liveTravel={liveTravel}
                  settings={snapshot.settings}
                  travelStepUnits={travelStepUnits}
                  travelShiftMultiplier={travelShiftMultiplier}
                  unitsPerMm={activeUnitsPerMm}
                  osLayoutMap={osLayout.layoutMap}
                  boardLayout={activeBoardLayout}
                  slots={snapshot.slots}
                  profileMaxTravelMm={snapshot.info.profileMaxTravelMm}
                  supportsSwitchTypes={snapshot.info.capabilities?.supportsSwitchTypes ?? true}
                  supportsFalsetouchGuard={snapshot.info.capabilities?.supportsFalsetouchGuard ?? true}
                  supportsSocd={snapshot.info.capabilities?.supportsSocd ?? true}
                  modTapTickMs={snapshot.info.capabilities?.modTapTickMs ?? 5}
                  isYc500={Boolean(snapshot.info.capabilities?.yc500)}
                  firmwareVersion={snapshot.info.firmwareVersion}
                  busy={busy}
                  onUpdateKeys={handleUpdateKeys}
                  onWriteActionSlot={handleWriteActionSlot}
                  onHydrateDksKey={handleHydrateDksKey}
                  onRestoreDefaultBaseKeys={handleRestoreDefaultBaseKeys}
                  onRunHistoryGroup={history.runHistoryGroup}
                  onHoverFeature={setHoveredFeature}
                />
              )}

              {activeTab === 'keymap' && (
                <KeymapPanel
                  selectedKeys={selectedKeys}
                  activeLayer={activeLayer}
                  activeFnLayer={snapshot.settings.activeFnLayer}
                  osMode={snapshot.settings.osMode}
                  onSelectLayer={handleSelectLayer}
                  onSetActiveFnLayer={(fnLayer) =>
                    handleUpdateSettings({ ...snapshot.settings, activeFnLayer: fnLayer })
                  }
                  keymap={activeKeymap}
                  keys={snapshot.keys}
                  actionSlots={snapshot.actionSlots}
                  osLayoutMap={osLayout.layoutMap}
                  boardLayout={activeBoardLayout}
                  slots={snapshot.slots}
                  defaultFnKeymaps={snapshot.defaultFnKeymaps}
                  fnLayerCount={snapshot.info.capabilities?.fnLayerCount ?? 2}
                  maxProfiles={snapshot.info.capabilities?.maxProfiles ?? 4}
                  isYc500={Boolean(snapshot.info.capabilities?.yc500)}
                  busy={busy}
                  onRemapKey={handleRemapKey}
                />
              )}

              {activeTab === 'macros' && (
                <MacroPanel
                  selectedKeys={selectedKeys}
                  activeLayer={activeLayer}
                  onSelectLayer={handleSelectLayer}
                  keymap={activeKeymap}
                  allKeymaps={snapshot.keymaps}
                  macroSlots={macroSlots}
                  osLayoutMap={osLayout.layoutMap}
                  boardLayout={activeBoardLayout}
                  slots={snapshot.slots}
                  fnLayerCount={snapshot.info.capabilities?.fnLayerCount ?? 2}
                  deviceId={snapshot.info.deviceId}
                  isSimulator={transportRef.current?.isSimulator ?? false}
                  busy={busy}
                  onReadMacroSlot={handleReadMacroSlot}
                  onSaveMacroSlot={handleSaveMacroSlot}
                  onBindMacroToKey={handleBindMacroToKey}
                  onUnbindKey={handleUnbindMacroKey}
                  onRecordingChange={(active) => {
                    macroRecordingRef.current = active;
                  }}
                  onDraftHistoryChange={(api) => {
                    macroDraftHistoryRef.current = api;
                  }}
                />
              )}

              {activeTab === 'gamepad' && (
                <GamepadPanel
                  config={gamepadConfig}
                  presetName={gamepadPresetName}
                  activeProfile={activeProfileIdx}
                  gamepadStore={gamepadStore}
                  hotkey={gamepadHotkey}
                  osdEnabled={gamepadOsdEnabled}
                  chimeEnabled={gamepadChimeEnabled}
                  selectedKeyIdx={
                    Array.from(selectedKeys).find(
                      (k) => !activeBoardLayout.knob?.actions.some((a) => a.keyIdx === k)
                    ) ?? null
                  }
                  baseKeymap={snapshot.keymaps.base ?? {}}
                  keys={snapshot.keys}
                  boardLayout={activeBoardLayout}
                  slots={snapshot.slots}
                  unitsPerMm={activeUnitsPerMm}
                  profileMaxTravelMm={snapshot.info.profileMaxTravelMm}
                  supportsSwitchTypes={snapshot.info.capabilities?.supportsSwitchTypes ?? true}
                  maxProfiles={snapshot.info.capabilities?.maxProfiles ?? 4}
                  osLayoutMap={osLayout.layoutMap}
                  liveTravel={liveTravel}
                  isSimulator={transportRef.current?.isSimulator ?? false}
                  connectionType={snapshot.info.connectionType}
                  onChangeConfig={handleChangeGamepadConfig}
                  onChangeScope={handleChangeGamepadScope}
                  onSetProfileEnabled={handleSetProfileGamepadEnabled}
                  onCopyToProfile={handleCopyGamepadSettingsTo}
                  onChangeHotkey={handleChangeGamepadHotkey}
                  onChangeOsdEnabled={handleChangeGamepadOsd}
                  onChangeChimeEnabled={handleChangeGamepadChime}
                  onSelectKey={(idx) => setSelectedKeys(new Set([idx]))}
                  onNotify={flashStatus}
                  onCapturingHotkeyChange={(active) => {
                    gamepadCapturingHotkeyRef.current = active;
                  }}
                />
              )}

              {activeTab === 'lighting' && (
                <LightingPanel
                  subTab={lightingSubTab}
                  onSubTabChange={(nextTab) => {
                    if (nextTab === 'gallery') {
                      setPickingIndicatorKey(false);
                      setPaintBrushActive(false);
                    }
                    setLightingSubTab(nextTab);
                  }}
                  rgb={snapshot.rgb}
                  ledPowerOff={snapshot.settings.ledPowerOff}
                  perKeyRgb={snapshot.perKeyRgb}
                  selectedKeys={selectedKeys}
                  brushColor={brushColor}
                  paintBrushActive={paintBrushActive}
                  canUndo={history.canUndo}
                  canRedo={history.canRedo}
                  undoLabel={history.undoLabel}
                  redoLabel={history.redoLabel}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  onChangeBrushColor={setBrushColor}
                  onTogglePaintBrush={() => setPaintBrushActive((b) => !b)}
                  onApplyPerKeyColors={handleApplyPerKeyColors}
                  busy={busy}
                  onUpdateRgb={handleUpdateRgb}
                  onSetLedPowerOff={(off) =>
                    handleUpdatePowerFlags(off, snapshot.settings.winLock)
                  }
                  hasNative={hasNative}
                  activeProfile={activeProfileIdx}
                  profileNames={autoProfileConfig.profileNames}
                  keymaps={snapshot.keymaps}
                  profileLibrary={profileLibrary}
                  profileIndicator={profileIndicator}
                  pickingIndicatorKey={pickingIndicatorKey}
                  onTogglePickingIndicatorKey={() => {
                    setPaintBrushActive(false);
                    setPickingIndicatorKey((v) => !v);
                  }}
                  onToggleProfileIndicator={handleToggleProfileIndicator}
                  onUpdateProfileIndicator={handleUpdateProfileIndicator}
                  onSwitchIndicatorToPerKeyCustom={handleSwitchIndicatorToPerKeyCustom}
                  onRestoreSavedPerKeyCustom={handleRestoreSavedPerKeyCustom}
                  osLayoutMap={osLayout.layoutMap}
                  boardLayout={activeBoardLayout}
                  slots={snapshot.slots}
                  maxProfiles={snapshot.info.capabilities?.maxProfiles ?? 4}
                  deviceId={snapshot.info.deviceId}
                  rgbCommonColor={snapshot.info.capabilities?.rgbCommonColor}
                  isYc500={Boolean(snapshot.info.capabilities?.yc500)}
                  supportsSideLed={snapshot.info.capabilities?.supportsSideLed ?? false}
                  sideRgb={snapshot.sideRgb}
                  onUpdateSideRgb={handleUpdateSideRgb}
                  lightingGallery={lightingGallery}
                  onSaveCurrentLightingLayout={handleSaveCurrentLightingLayout}
                  onUpdateLightingLayoutMeta={handleUpdateLightingLayoutMeta}
                  onOverwriteLightingLayoutColors={handleOverwriteLightingLayoutColors}
                  onDuplicateLightingLayout={handleDuplicateLightingLayout}
                  onDeleteLightingLayout={handleDeleteLightingLayout}
                  onImportLightingLayout={handleImportLightingLayout}
                  onExportLightingLayout={handleExportLightingLayout}
                  onApplyLightingLayout={handleApplyLightingLayout}
                  onNotify={flashStatus}
                />
              )}

              {activeTab === 'screen' && snapshot.info.capabilities?.screen && (
                <ScreenPanel
                  screen={snapshot.info.capabilities.screen}
                  busy={busy}
                  onSyncClock={handleSyncScreenClock}
                  onSetLanguage={handleSetScreenLanguage}
                  onSetLanguageIndex={handleSetScreenLanguageIndex}
                  onUploadImage={handleUploadScreenImage}
                />
              )}

              {activeTab === 'diagnostics' && (
                <DiagnosticsPanel
                  snapshot={snapshot}
                  isSimulator={transportRef.current?.isSimulator ?? false}
                  demoInteractiveInput={demoInteractiveInput}
                  selectedKeyIdx={Array.from(selectedKeys)[0]}
                  lastTravelEvent={lastTravelEvent}
                  liveTravel={liveTravel}
                  liveTravelRef={liveTravelRef}
                  subscribeTravelSample={subscribeTravelSample}
                  liveAdc={liveAdc}
                  osLayoutMap={osLayout.layoutMap}
                  boardLayout={activeBoardLayout}
                  streamEnabled={streamEnabled}
                  adcPolling={adcPolling}
                  busy={busy}
                  onToggleStream={handleToggleStream}
                  onToggleAdcPolling={handleToggleAdcPolling}
                  onTopCal={handleTopCal}
                  onBottomCal={handleBottomCal}
                  onReadAdcSnapshot={handleReadAdcSnapshot}
                  onReadTravelSnapshot={handleReadTravelSnapshot}
                  onCalibratingChange={handleCalibratingChange}
                  onUpdateSettings={handleUpdateSettings}
                  onUpdatePollingRate={handleUpdatePollingRate}
                />
              )}

              {activeTab === 'profiles' && (
                <ProfileLibraryPanel
                  library={profileLibrary}
                  currentSnapshot={snapshot}
                  activeProfile={activeProfileIdx}
                  autoProfileConfig={autoProfileConfig}
                  hasNative={hasNative}
                  isDesktop={isDesktop}
                  isSimulator={transportRef.current?.isSimulator ?? false}
                  busy={busy}
                  busyTask={busyTask}
                  onSwitchOnboardProfile={(slot) => handleSwitchProfile(slot)}
                  onSaveCurrentProfile={handleSaveCurrentToLibrary}
                  onOverwriteProfileFromCurrent={handleOverwriteLibraryProfile}
                  onUpdateProfileMeta={handleUpdateLibraryProfileMeta}
                  onDuplicateProfile={handleDuplicateLibraryProfile}
                  onDeleteProfile={handleDeleteLibraryProfile}
                  onExportProfile={handleExportLibraryProfile}
                  onImportProfile={handleImportLibraryProfile}
                  onApplyProfileToSlot={handleApplyLibraryProfile}
                  onChangeAutoProfileConfig={handleChangeAutoProfileConfig}
                  onNotify={flashStatus}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsPanel
                  settings={snapshot.settings}
                  busy={busy}
                  unitsPerMm={activeUnitsPerMm}
                  maxProfiles={snapshot.info.capabilities?.maxProfiles ?? 4}
                  connectionType={snapshot.info.connectionType ?? 'usb'}
                  isSimulator={transportRef.current?.isSimulator ?? false}
                  allowBootloader={snapshot.info.capabilities?.allowBootloader ?? true}
                  supportsPollingRate={snapshot.info.capabilities?.supportsPollingRate ?? true}
                  supportsRtStabilizer={snapshot.info.capabilities?.supportsRtStabilizer ?? true}
                  supportsFalsetouchGuard={snapshot.info.capabilities?.supportsFalsetouchGuard ?? true}
                  onUpdateSettings={handleUpdateSettings}
                  onUpdatePowerFlags={handleUpdatePowerFlags}
                  onUpdatePollingRate={handleUpdatePollingRate}
                  onOptimizeV509={handleOptimizeV509}
                  onExportJson={handleExportJson}
                  onImportJson={handleImportJson}
                  onOpenProfileLibrary={() => setActiveTab('profiles')}
                  onFactoryReset={async () => {
                    setBusyTask('Resetting keyboard…');
                    try {
                      await transportRef.current!.factoryReset();
                      flashStatus('Factory reset sent — re-reading in 1s');
                      window.setTimeout(handleRefresh, 1000);
                    } finally {
                      setBusyTask(null);
                    }
                  }}
                  onRebootBootloader={async () => {
                    if (!transportRef.current || transportRef.current.isSimulator) return;
                    setBusyTask('Rebooting to bootloader…');
                    try {
                      await transportRef.current!.rebootToBootloader();
                      await handleDisconnect();
                      flashStatus('Keyboard rebooted into firmware bootloader mode');
                    } finally {
                      setBusyTask(null);
                    }
                  }}
                />
              )}

              {activeTab === 'appSettings' && (
                <AppSettingsPanel
                  profileLighting={profileLighting}
                  onToggleProfileLighting={handleToggleProfileLighting}
                  minimizeToTray={minimizeToTray}
                  onChangeMinimizeToTray={handleToggleMinimizeToTray}
                  autoConnect={autoConnect}
                  onChangeAutoConnect={handleToggleAutoConnect}
                  knobFilterEnabled={knobFilterEnabled}
                  knobFilterWindowMs={knobFilterWindowMs}
                  knobActionsLabel={knobActionsLabel}
                  hasKnob={hasKnob}
                  onChangeKnobFilter={handleChangeKnobFilter}
                  reduceMotion={reduceMotion}
                  onChangeReduceMotion={handleToggleReduceMotion}
                  appKeyGuard={appKeyGuard}
                  onChangeAppKeyGuard={handleToggleAppKeyGuard}
                  osLayoutOverride={osLayout.override}
                  osLayoutLabel={osLayout.detectedName}
                  boardPhysicalLayout={activeBoardLayout.physicalLayout}
                  onSetOsLayoutOverride={handleSetOsLayoutOverride}
                  onHideToTray={() => void hideToTray()}
                  onQuitDesktop={() => void quitDesktopApp()}
                  onNotify={flashStatus}
                />
              )}

              {activeTab === 'about' && (
                <AboutPanel
                  snapshot={snapshot}
                  isSimulator={transportRef.current?.isSimulator ?? false}
                  osLayoutLabel={osLayout.detectedName}
                  webHidSupported={webHidSupported}
                  updateStatus={updateStatus}
                  checkingUpdate={checkingUpdate}
                  onCheckUpdates={handleCheckUpdates}
                  binaryUpdateProgress={binaryUpdateProgress}
                  onInstallDesktopUpdate={handleInstallDesktopUpdate}
                  onOpenChangelog={handleOpenChangelog}
                />
              )}
            </div>

            <ProtocolDrawer
              open={logOpen}
              entries={logs}
              onClose={() => setLogOpen(false)}
              onClear={() => setLogs([])}
            />
          </div>
        </main>
      </div>

      {/* Confirmation Modal for Unassigning / Reassigning Keyboard Functions */}
      {remapConfirmPresence.mounted && lastRemapConfirmRef.current && (() => {
        const confirmData = lastRemapConfirmRef.current;
        const kd = activeBoardLayout.keyByIdx.get(confirmData.keyIdx);
        const knob = activeBoardLayout.knob?.actions.find((a) => a.keyIdx === confirmData.keyIdx);
        const keyName = kd
          ? formatAkkoKeycode(kd.defaultCode, osLayout.layoutMap)
          : knob
            ? knob.label
            : `Key ${confirmData.keyIdx}`;
        const layerLabel =
          confirmData.layer === 'base'
            ? 'Base'
            : confirmData.layer === 'fn1'
              ? 'Fn Layer 1'
              : 'Fn Layer 2';
        const currentMeta = getKeycodeVisual(confirmData.currentCode, osLayout.layoutMap);
        const nextMeta = getKeycodeVisual(confirmData.nextCode, osLayout.layoutMap);
        const isUnassign = confirmData.nextCode === 0;

        return (
          <div
            className={`${
              remapConfirmPresence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
            } fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm`}
            onClick={() => setPendingRemapConfirm(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="remap-confirm-title"
              className={`${
                remapConfirmPresence.exiting ? 'animate-modal-out' : 'animate-modal-in'
              } w-full max-w-md rounded-2xl border border-amber-500/35 bg-[#0d1017] p-5 shadow-2xl shadow-black/80`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/15 text-amber-400">
                  <AlertTriangle className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <h3 id="remap-confirm-title" className="text-sm font-semibold text-zinc-100">
                    {isUnassign
                      ? 'Unassign Keyboard Function?'
                      : 'Reassign Keyboard Function?'}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                    <span className="font-semibold text-zinc-200">{keyName}</span> on{' '}
                    <span className="font-semibold text-zinc-200">{layerLabel}</span> is currently
                    assigned to the keyboard function{' '}
                    <span className="font-semibold text-amber-300">{currentMeta.fullName}</span>.
                  </p>
                </div>
              </div>

              <div className="mb-4 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500">Current</span>
                  <span className="font-medium text-amber-300">{currentMeta.fullName}</span>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-1.5">
                  <span className="text-zinc-500">New</span>
                  <span className={`font-medium ${isUnassign ? 'text-red-300' : 'text-zinc-200'}`}>
                    {isUnassign
                      ? confirmData.layer === 'base'
                        ? 'Disabled (No Output)'
                        : 'Unassigned / Transparent'
                      : nextMeta.fullName}
                  </span>
                </div>
              </div>

              <p className="mb-4 text-[11.5px] leading-relaxed text-zinc-400">
                Are you sure you want to {isUnassign ? 'unassign' : 'reassign'} this keyboard
                function?
              </p>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingRemapConfirm(null)}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPendingRemapConfirm(null);
                    void executeRemapKey(confirmData.keyIdx, confirmData.nextCode, confirmData.layer);
                  }}
                  className="rounded-lg border border-amber-400/60 bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-40"
                >
                  {isUnassign ? 'Confirm Unassign' : 'Confirm Reassign'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Floating Status & Write Toasts (fixed overlay — zero layout shift) */}
      {(busy || keyWriteToast || statusMsg) && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2"
        >
          {statusMsg && (
            <div
              key={statusMsg}
              className="animate-toast-in inline-flex items-center gap-2 rounded-full border border-emerald-500/45 bg-[#0b1412]/95 px-4 py-2 text-xs font-medium text-emerald-200 shadow-lg shadow-black/60 backdrop-blur-md"
            >
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
              <span>{statusMsg}</span>
            </div>
          )}
          {(busyTask || keyWriteToast) && (
            <div className="animate-toast-in inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-[#0d1017]/95 px-3.5 py-2 text-xs font-medium text-amber-200 shadow-lg shadow-black/50 backdrop-blur-md">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              <span>{busyTask ?? keyWriteToast}</span>
            </div>
          )}
        </div>
      )}
        <UpdateModal
          open={updateModalOpen}
          mode={updateModalMode}
          isDesktop={isDesktop}
          appVersion={appVersion}
          updateStatus={updateStatus}
          binaryUpdateProgress={binaryUpdateProgress}
          onInstallDesktopUpdate={handleInstallDesktopUpdate}
          onClose={() => setUpdateModalOpen(false)}
          onSkipVersion={handleSkipUpdateVersion}
        />
        {instanceConflict && (
          <InstanceConflictOverlay
            isDesktop={isDesktop}
            checking={recheckingConflict}
            onRecheck={() => void handleRecheckConflict()}
          />
        )}
      </div>
    </div>
  );
}
