import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bell,
  Car,
  CheckCircle2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Gamepad2,
  Keyboard,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Shield,
  Sliders,
  Trash2,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {
  KEY_BY_IDX,
  UK_ISO_KEYS,
  formatAkkoKeycode,
  getSwitchMaxTravelMm,
  isMechanicalSwitch,
  type BoardLayoutDef,
} from '../data/ukIsoLayout';
import type { RongyuanMatrixSlot } from '../protocol/rongyuan/types';
import type { ConnectionType, KeyHallConfig } from '../protocol/types';
import { Tooltip } from './Tooltip';
import {
  GAUSS_INSTALLER_URL,
  GAUSS_RELEASES_URL,
  akkoCodeToWinVk,
  domCodeToWinVk,
  gamepadGetPreview,
  gamepadInstallVigembus,
  gamepadProbeDriver,
  gamepadSetHotkeySuspended,
  cancelLaunchHelper,
  getHelperPhase,
  isHelperConnected,
  isTauriDesktop,
  subscribeHelperPhase,
  subscribeHelperStatus,
  tryLaunchHelper,
  type GamepadBinding,
  type GamepadConfig,
  type GamepadHotkey,
  type GamepadLivePreview,
  type GamepadSettingsScope,
  type GamepadStore,
  type GamepadTarget,
  type HelperPhase,
  type StickSocdMode,
} from '../protocol/desktopHid';
import { CommitSlider } from './CommitSlider';
import { SlidingPill } from './SlidingPill';
import { StudioSelect } from './StudioSelect';
import { StudioSwitch } from './StudioSwitch';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';
import { detectHostOs, getHostOsLabel } from '../utils/platformSupport';

export interface GamepadTargetMeta {
  id: GamepadTarget;
  label: string;
  short: string;
  group: 'Left Stick' | 'Right Stick' | 'Triggers' | 'Face & Bumpers' | 'D-Pad & System';
  analog: boolean;
}

export const GAMEPAD_TARGETS: GamepadTargetMeta[] = [
  { id: 'lsUp', label: 'Left Stick Up', short: 'LS↑', group: 'Left Stick', analog: true },
  { id: 'lsDown', label: 'Left Stick Down', short: 'LS↓', group: 'Left Stick', analog: true },
  { id: 'lsLeft', label: 'Left Stick Left', short: 'LS←', group: 'Left Stick', analog: true },
  { id: 'lsRight', label: 'Left Stick Right', short: 'LS→', group: 'Left Stick', analog: true },
  { id: 'rsUp', label: 'Right Stick Up', short: 'RS↑', group: 'Right Stick', analog: true },
  { id: 'rsDown', label: 'Right Stick Down', short: 'RS↓', group: 'Right Stick', analog: true },
  { id: 'rsLeft', label: 'Right Stick Left', short: 'RS←', group: 'Right Stick', analog: true },
  { id: 'rsRight', label: 'Right Stick Right', short: 'RS→', group: 'Right Stick', analog: true },
  { id: 'lt', label: 'Left Trigger (LT)', short: 'LT', group: 'Triggers', analog: true },
  { id: 'rt', label: 'Right Trigger (RT)', short: 'RT', group: 'Triggers', analog: true },
  { id: 'a', label: 'Button A', short: 'A', group: 'Face & Bumpers', analog: false },
  { id: 'b', label: 'Button B', short: 'B', group: 'Face & Bumpers', analog: false },
  { id: 'x', label: 'Button X', short: 'X', group: 'Face & Bumpers', analog: false },
  { id: 'y', label: 'Button Y', short: 'Y', group: 'Face & Bumpers', analog: false },
  { id: 'lb', label: 'Left Bumper (LB)', short: 'LB', group: 'Face & Bumpers', analog: false },
  { id: 'rb', label: 'Right Bumper (RB)', short: 'RB', group: 'Face & Bumpers', analog: false },
  { id: 'l3', label: 'Left Stick Click (L3)', short: 'L3', group: 'Face & Bumpers', analog: false },
  { id: 'r3', label: 'Right Stick Click (R3)', short: 'R3', group: 'Face & Bumpers', analog: false },
  { id: 'dpadUp', label: 'D-Pad Up', short: 'D↑', group: 'D-Pad & System', analog: false },
  { id: 'dpadDown', label: 'D-Pad Down', short: 'D↓', group: 'D-Pad & System', analog: false },
  { id: 'dpadLeft', label: 'D-Pad Left', short: 'D←', group: 'D-Pad & System', analog: false },
  { id: 'dpadRight', label: 'D-Pad Right', short: 'D→', group: 'D-Pad & System', analog: false },
  { id: 'start', label: 'Start / Menu', short: 'STR', group: 'D-Pad & System', analog: false },
  { id: 'back', label: 'Back / View', short: 'BCK', group: 'D-Pad & System', analog: false },
];

export const GAMEPAD_TARGET_BY_ID = new Map<GamepadTarget, GamepadTargetMeta>(
  GAMEPAD_TARGETS.map((t) => [t.id, t])
);

function resolveKeyDefaultCode(
  keyIdx: number,
  boardLayout?: BoardLayoutDef,
  slotByIdx?: Map<number, RongyuanMatrixSlot> | null
): number {
  const fromBoard = boardLayout?.keyByIdx.get(keyIdx)?.defaultCode;
  if (fromBoard !== undefined) return fromBoard;
  const fromSlot = slotByIdx?.get(keyIdx)?.defaultCode;
  if (fromSlot !== undefined) return fromSlot;
  if (!boardLayout && !slotByIdx) return KEY_BY_IDX.get(keyIdx)?.defaultCode ?? 0;
  return 0;
}

function makeBinding(
  keyIdx: number,
  target: GamepadTarget,
  baseKeymap?: Record<number, number>,
  boardLayout?: BoardLayoutDef,
  slotByIdx?: Map<number, RongyuanMatrixSlot> | null
): GamepadBinding {
  const code = baseKeymap?.[keyIdx] ?? resolveKeyDefaultCode(keyIdx, boardLayout, slotByIdx);
  const vk = akkoCodeToWinVk(code).vk ?? 0;
  return { keyIdx, target, vkCode: vk };
}

function findKeyIdxByHidUsage(
  usageCode: number,
  boardLayout?: BoardLayoutDef,
  slots?: RongyuanMatrixSlot[]
): number | null {
  if (boardLayout) {
    for (const k of boardLayout.keys) {
      if (k.defaultCode === usageCode) return k.keyIdx;
    }
    return null;
  }
  if (slots) {
    for (const s of slots) {
      if (s.defaultCode === usageCode) return s.keyIdx;
    }
    return null;
  }
  for (const k of UK_ISO_KEYS) {
    if (k.defaultCode === usageCode) return k.keyIdx;
  }
  return null;
}

const HID_W = 0x001a0000;
const HID_S = 0x00160000;
const HID_A = 0x00040000;
const HID_D = 0x00070000;
const HID_Q = 0x00140000;
const HID_E = 0x00080000;
const HID_R = 0x00150000;
const HID_F = 0x00090000;
const HID_C = 0x00060000;
const HID_SPACE = 0x002c0000;
const HID_LSHIFT = 0x00e10000;
const HID_LCTRL = 0x00e00000;
const HID_ENTER = 0x00280000;
const HID_UP = 0x00520000;
const HID_DOWN = 0x00510000;
const HID_LEFT = 0x00500000;
const HID_RIGHT = 0x004f0000;

export function buildGamepadPreset(
  preset: 'movement' | 'racing' | 'dualstick',
  baseKeymap?: Record<number, number>,
  boardLayout?: BoardLayoutDef,
  slots?: RongyuanMatrixSlot[]
): { label: string; curveGamma: number; bindings: GamepadBinding[] } {
  const slotByIdx = slots ? new Map(slots.map((s) => [s.keyIdx, s])) : null;
  const resolveList = (pairs: [number, GamepadTarget][]): GamepadBinding[] => {
    const out: GamepadBinding[] = [];
    for (const [usage, target] of pairs) {
      const idx = findKeyIdxByHidUsage(usage, boardLayout, slots);
      if (idx !== null) {
        out.push(makeBinding(idx, target, baseKeymap, boardLayout, slotByIdx));
      }
    }
    return out;
  };

  if (preset === 'racing') {
    return {
      label: 'Racing',
      curveGamma: 1.65,
      bindings: resolveList([
        [HID_W, 'rt'],      // W -> Throttle (RT)
        [HID_S, 'lt'],      // S -> Brake (LT)
        [HID_A, 'lsLeft'],  // A -> Steer Left
        [HID_D, 'lsRight'], // D -> Steer Right
        [HID_SPACE, 'a'],   // Space -> Handbrake (A)
        [HID_E, 'rb'],      // E -> Shift Up (RB)
        [HID_Q, 'lb'],      // Q -> Shift Down (LB)
        [HID_C, 'y'],       // C -> Camera (Y)
        [HID_R, 'x'],       // R -> Rewind (X)
        [HID_LSHIFT, 'b'],  // LShift -> Nitro/Clutch (B)
      ]),
    };
  }
  if (preset === 'dualstick') {
    return {
      label: 'Dual-Stick',
      curveGamma: 1.2,
      bindings: resolveList([
        [HID_W, 'lsUp'],
        [HID_S, 'lsDown'],
        [HID_A, 'lsLeft'],
        [HID_D, 'lsRight'],
        [HID_UP, 'rsUp'],
        [HID_DOWN, 'rsDown'],
        [HID_LEFT, 'rsLeft'],
        [HID_RIGHT, 'rsRight'],
        [HID_Q, 'lt'],
        [HID_E, 'rt'],
        [HID_SPACE, 'a'],
        [HID_LSHIFT, 'b'],
        [HID_ENTER, 'start'],
      ]),
    };
  }
  // Default: Analog Movement (WASD Left Stick + hybrid controls)
  return {
    label: 'Analog Movement',
    curveGamma: 1.15,
    bindings: resolveList([
      [HID_W, 'lsUp'],
      [HID_S, 'lsDown'],
      [HID_A, 'lsLeft'],
      [HID_D, 'lsRight'],
      [HID_SPACE, 'a'],
      [HID_LCTRL, 'b'],
      [HID_R, 'x'],
      [HID_E, 'y'],
      [HID_LSHIFT, 'l3'],
      [HID_Q, 'lb'],
      [HID_F, 'rb'],
    ]),
  };
}

const CURVE_OPTIONS = [
  { value: '1', label: 'Linear (1.0)', hint: '1:1' },
  { value: '1.35', label: 'Smooth (1.35)', hint: 'Balanced' },
  { value: '1.65', label: 'Fine Steering (1.65)', hint: 'Racing' },
  { value: '2.2', label: 'Ultra-Precise (2.2)', hint: 'Micro' },
  { value: '0.65', label: 'Snappy (0.65)', hint: 'Fast' },
];

interface GamepadPanelProps {
  config: GamepadConfig;
  presetName: string;
  activeProfile: 0 | 1 | 2 | 3;
  gamepadStore: GamepadStore;
  hotkey: GamepadHotkey | null;
  osdEnabled: boolean;
  chimeEnabled: boolean;
  selectedKeyIdx: number | null;
  baseKeymap: Record<number, number>;
  keys?: Record<number, KeyHallConfig>;
  boardLayout?: BoardLayoutDef;
  slots?: RongyuanMatrixSlot[];
  unitsPerMm?: number;
  profileMaxTravelMm?: number;
  supportsSwitchTypes?: boolean;
  maxProfiles?: number;
  osLayoutMap?: Map<string, string>;
  liveTravel: Record<number, number>;
  isSimulator: boolean;
  connectionType?: ConnectionType;
  onChangeConfig: (next: GamepadConfig, presetLabel?: string) => void;
  onChangeScope: (scope: GamepadSettingsScope) => void;
  onSetProfileEnabled: (target: 0 | 1 | 2 | 3 | 'all' | 'none') => void;
  onCopyToProfile: (target: 0 | 1 | 2 | 3 | 'all') => void;
  onChangeHotkey: (next: GamepadHotkey | null) => void;
  onChangeOsdEnabled: (next: boolean) => void;
  onChangeChimeEnabled: (next: boolean) => void;
  onSelectKey: (keyIdx: number) => void;
  onNotify: (msg: string) => void;
  onCapturingHotkeyChange?: (active: boolean) => void;
}

const DEFAULT_PREVIEW: GamepadLivePreview = {
  active: false,
  driverInstalled: false,
  error: null,
  lx: 0,
  ly: 0,
  rx: 0,
  ry: 0,
  lt: 0,
  rt: 0,
  buttons: 0,
};

const StickScope: React.FC<{
  label: string;
  x: number;
  y: number;
  active: boolean;
  circularClamp: boolean;
  socdMode: StickSocdMode;
}> = ({ label, x, y, active, circularClamp, socdMode }) => {
  const cx = 44 + x * 34;
  const cy = 44 - y * 34;
  const mag = Math.hypot(x, y);
  return (
    <div className="flex flex-col items-center gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-950/80 px-3 py-2.5">
      <div className="flex w-full items-center justify-between gap-1 text-[10px]">
        <span className="font-semibold uppercase tracking-wider text-zinc-500">{label}</span>
        <div className="flex items-center gap-1">
          {socdMode !== 'classic' && (
            <span className="rounded border border-teal-500/35 bg-teal-500/12 px-1 py-0.25 font-mono text-[9px] font-semibold text-teal-300">
              {socdMode === 'snappy' ? 'Snappy' : 'SOCD'}
            </span>
          )}
          <span className="rounded border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.25 font-mono text-[9px] text-zinc-400">
            {circularClamp ? 'Circle' : 'Square'}
          </span>
        </div>
      </div>
      <svg width="88" height="88" viewBox="0 0 88 88" className="overflow-visible">
        {circularClamp ? (
          <>
            <circle cx="44" cy="44" r="36" fill="#07090d" stroke="#27272a" strokeWidth="1.5" />
            <circle
              cx="44"
              cy="44"
              r="18"
              fill="none"
              stroke="#18181b"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
          </>
        ) : (
          <>
            <rect
              x="8"
              y="8"
              width="72"
              height="72"
              rx="6"
              fill="#07090d"
              stroke="#3f3f46"
              strokeWidth="1.5"
            />
            <rect
              x="26"
              y="26"
              width="36"
              height="36"
              rx="3"
              fill="none"
              stroke="#18181b"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <circle
              cx="44"
              cy="44"
              r="36"
              fill="none"
              stroke="#27272a"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          </>
        )}
        <line x1="8" y1="44" x2="80" y2="44" stroke="#1f232c" strokeWidth="1" />
        <line x1="44" y1="8" x2="44" y2="80" stroke="#1f232c" strokeWidth="1" />
        {mag > 0.01 && (
          <line
            x1="44"
            y1="44"
            x2={cx}
            y2={cy}
            stroke={active ? '#2dd4bf' : '#f59e0b'}
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.7"
          />
        )}
        <circle
          cx={cx}
          cy={cy}
          r={mag > 0.01 ? 5.5 : 4.5}
          fill={mag > 0.01 ? (active ? '#2dd4bf' : '#f59e0b') : '#52525b'}
          stroke="#090b10"
          strokeWidth="2"
        />
      </svg>
      <div className="font-mono text-[10px] text-zinc-400">
        {x.toFixed(2)}, {y.toFixed(2)}
      </div>
    </div>
  );
};

export const GamepadPanel: React.FC<GamepadPanelProps> = ({
  config,
  presetName,
  activeProfile,
  gamepadStore,
  hotkey,
  osdEnabled,
  chimeEnabled,
  selectedKeyIdx,
  baseKeymap,
  keys,
  boardLayout,
  slots,
  unitsPerMm = 200,
  profileMaxTravelMm,
  supportsSwitchTypes = true,
  maxProfiles = 4,
  osLayoutMap,
  liveTravel,
  isSimulator,
  connectionType,
  onChangeConfig,
  onChangeScope,
  onSetProfileEnabled,
  onCopyToProfile,
  onChangeHotkey,
  onChangeOsdEnabled,
  onChangeChimeEnabled,
  onSelectKey,
  onNotify,
  onCapturingHotkeyChange,
}) => {
  const stickSocdPill = useSlidingIndicator(config.stickSocdMode);
  const scopePill = useSlidingIndicator(gamepadStore.scope);
  const profileCount = Math.max(1, Math.min(4, maxProfiles));
  const profileIndices = useMemo(
    () => ([0, 1, 2, 3] as const).slice(0, profileCount),
    [profileCount]
  );
  const slotByIdx = useMemo(
    () => (slots ? new Map(slots.map((s) => [s.keyIdx, s])) : null),
    [slots]
  );
  const allProfilesEnabled = profileIndices.every((idx) => gamepadStore.profiles[idx]?.enabled);
  const noProfilesEnabled = profileIndices.every((idx) => !gamepadStore.profiles[idx]?.enabled);
  const isDesktop = isTauriDesktop();
  const hostOs = isDesktop ? 'windows' : detectHostOs();
  const [helperConnected, setHelperConnected] = useState<boolean>(() => isHelperConnected());
  const [helperPhase, setHelperPhase] = useState<HelperPhase>(() => getHelperPhase());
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

  const switchMaxTravelMm = useMemo(() => {
    const fallbackMm = profileMaxTravelMm ?? getSwitchMaxTravelMm();
    if (!supportsSwitchTypes || !keys) return fallbackMm;
    const boundIds = config.bindings
      .map((b) => keys[b.keyIdx]?.switchTypeId)
      .filter((id): id is number => id !== undefined && !isMechanicalSwitch(id));
    const ids =
      boundIds.length > 0
        ? boundIds
        : Object.values(keys)
            .map((k) => k.switchTypeId)
            .filter((id) => !isMechanicalSwitch(id));
    if (ids.length === 0) return fallbackMm;
    return Math.max(...ids.map((id) => getSwitchMaxTravelMm(id)));
  }, [keys, config.bindings, supportsSwitchTypes, profileMaxTravelMm]);
  const effectiveMaxTravelMm = Math.min(config.maxTravelMm, switchMaxTravelMm);

  const [draftDeadzone, setDraftDeadzone] = useState<number | null>(null);
  const [draftMaxTravel, setDraftMaxTravel] = useState<number | null>(null);
  const [draftButtonThreshold, setDraftButtonThreshold] = useState<number | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const resetConfirmPresence = useAnimatedPresence(confirmResetOpen, 140);

  useEffect(() => {
    if (!confirmResetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setConfirmResetOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmResetOpen]);

  useEffect(() => {
    setDraftDeadzone(null);
    setDraftMaxTravel(null);
    setDraftButtonThreshold(null);
  }, [config.deadzoneMm, config.maxTravelMm, config.buttonThresholdMm]);

  const [preview, setPreview] = useState<GamepadLivePreview>(DEFAULT_PREVIEW);
  const [probing, setProbing] = useState(hasNative);
  const [installingDriver, setInstallingDriver] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [recordingHotkey, setRecordingHotkey] = useState(false);

  const onChangeHotkeyRef = useRef(onChangeHotkey);
  onChangeHotkeyRef.current = onChangeHotkey;
  const onCapturingHotkeyChangeRef = useRef(onCapturingHotkeyChange);
  onCapturingHotkeyChangeRef.current = onCapturingHotkeyChange;
  const resumeTimerRef = useRef<number | null>(null);

  // Suspend global hotkey interception while actively recording a new shortcut.
  // Uses refs for callbacks so parent re-renders never tear down & re-arm the global hotkey mid-capture.
  useEffect(() => {
    if (!recordingHotkey) return;
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    void gamepadSetHotkeySuspended(true);

    let capturedCode: string | null = null;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.repeat) return;

      if (e.code === 'Escape' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        setRecordingHotkey(false);
        return;
      }

      // Ignore bare modifier presses until the main key is struck
      if (
        e.code === 'ControlLeft' ||
        e.code === 'ControlRight' ||
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight' ||
        e.code === 'AltLeft' ||
        e.code === 'AltRight' ||
        e.code === 'MetaLeft' ||
        e.code === 'MetaRight'
      ) {
        return;
      }

      const mapped = domCodeToWinVk(e.code);
      if (!mapped) return;

      let mods = 0;
      const parts: string[] = [];
      if (e.ctrlKey) {
        mods |= 1;
        parts.push('Ctrl');
      }
      if (e.shiftKey) {
        mods |= 2;
        parts.push('Shift');
      }
      if (e.altKey) {
        mods |= 4;
        parts.push('Alt');
      }
      if (e.metaKey) {
        mods |= 8;
        parts.push('Win');
      }
      parts.push(mapped.name);

      capturedCode = e.code;
      onChangeHotkeyRef.current({ vk: mapped.vk, mods, label: parts.join(' + ') });
      setRecordingHotkey(false);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (capturedCode) {
        // Wait until the captured key is physically released (or 450 ms safety fallback)
        // before re-arming the global hotkey so holding the key can never trigger Gamepad Mode.
        const releaseCode = capturedCode;
        let resumed = false;
        const finishResume = () => {
          if (resumed) return;
          resumed = true;
          window.removeEventListener('keyup', onKeyUp, true);
          if (resumeTimerRef.current !== null) {
            window.clearTimeout(resumeTimerRef.current);
            resumeTimerRef.current = null;
          }
          void gamepadSetHotkeySuspended(false);
        };
        const onKeyUp = (ev: KeyboardEvent) => {
          if (ev.code === releaseCode) finishResume();
        };
        window.addEventListener('keyup', onKeyUp, true);
        resumeTimerRef.current = window.setTimeout(finishResume, 450);
      } else {
        void gamepadSetHotkeySuspended(false);
      }
    };
  }, [recordingHotkey]);

  useEffect(() => {
    onCapturingHotkeyChangeRef.current?.(recordingHotkey);
    return () => {
      onCapturingHotkeyChangeRef.current?.(false);
    };
  }, [recordingHotkey]);

  const probeDriver = async () => {
    if (!hasNative) return;
    setProbing(true);
    try {
      const st = await gamepadProbeDriver();
      if (st) setPreview(st);
    } finally {
      setProbing(false);
    }
  };

  const handleInstallVigembus = async () => {
    if (!hasNative || installingDriver) return;
    setInstallError(null);
    setInstallingDriver(true);
    try {
      const st = await gamepadInstallVigembus();
      if (st) {
        setPreview(st);
        if (st.driverInstalled) {
          onNotify('ViGEmBus v1.22.0 installed — virtual Xbox 360 output is ready!');
        } else {
          setInstallError(
            'Installer closed, but ViGEmBus was not detected yet. Click Re-check (or reboot if Windows prompted).'
          );
        }
      }
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstallingDriver(false);
    }
  };

  useEffect(() => {
    void probeDriver();
  }, [hasNative]);

  // Poll live Xbox preview at ~30 Hz only while Gamepad Mode is enabled & tab is visible
  useEffect(() => {
    if (!hasNative) return;
    let active = true;
    const syncOnce = () => {
      void gamepadGetPreview().then((st) => {
        if (!active || !st) return;
        setPreview((prev) =>
          prev.active === st.active &&
          prev.driverInstalled === st.driverInstalled &&
          prev.error === st.error &&
          prev.lx === st.lx &&
          prev.ly === st.ly &&
          prev.rx === st.rx &&
          prev.ry === st.ry &&
          prev.lt === st.lt &&
          prev.rt === st.rt &&
          prev.buttons === st.buttons
            ? prev
            : st
        );
      });
    };
    syncOnce();
    if (!config.enabled) {
      return () => {
        active = false;
      };
    }
    const id = window.setInterval(() => {
      if (document.hidden || !document.hasFocus()) return;
      syncOnce();
    }, 33);
    const onFocus = () => syncOnce();
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
    };
  }, [hasNative, config.enabled]);

  // Track press-order sequence for local Demo Mode / Web preview Snappy Joystick + SOCD
  const localSeqRef = useRef<{ counter: number; seq: Record<number, number> }>({
    counter: 0,
    seq: {},
  });

  // Compute local preview fallback for Demo Mode / Web preview
  const effectivePreview = useMemo<GamepadLivePreview>(() => {
    if (hasNative && !isSimulator) return preview;
    const dz = config.deadzoneMm;
    const dzUnits = dz * unitsPerMm;
    const span = Math.max(0.1, effectiveMaxTravelMm - dz);
    const norm = (idx: number) => {
      const mm = (liveTravel[idx] ?? 0) / unitsPerMm;
      if (mm <= dz) return 0;
      return Math.pow(Math.min(1, (mm - dz) / span), config.curveGamma);
    };

    const seqState = localSeqRef.current;
    for (const b of config.bindings) {
      const u = liveTravel[b.keyIdx] ?? 0;
      if (u <= dzUnits) {
        seqState.seq[b.keyIdx] = 0;
      } else if (!seqState.seq[b.keyIdx]) {
        seqState.counter += 1;
        seqState.seq[b.keyIdx] = seqState.counter;
      }
    }

    let lsU = 0, lsUSeq = 0, lsD = 0, lsDSeq = 0, lsL = 0, lsLSeq = 0, lsR = 0, lsRSeq = 0;
    let rsU = 0, rsUSeq = 0, rsD = 0, rsDSeq = 0, rsL = 0, rsLSeq = 0, rsR = 0, rsRSeq = 0;
    let lt = 0, rt = 0;
    let buttons = 0;
    const thresh = config.buttonThresholdMm * unitsPerMm;
    const pick = (curV: number, curS: number, v: number, s: number): [number, number] =>
      v > curV || (v === curV && v > 0 && s > curS) ? [v, s] : [curV, curS];

    for (const b of config.bindings) {
      const u = liveTravel[b.keyIdx] ?? 0;
      const s = seqState.seq[b.keyIdx] ?? 0;
      switch (b.target) {
        case 'lsUp': [lsU, lsUSeq] = pick(lsU, lsUSeq, norm(b.keyIdx), s); break;
        case 'lsDown': [lsD, lsDSeq] = pick(lsD, lsDSeq, norm(b.keyIdx), s); break;
        case 'lsLeft': [lsL, lsLSeq] = pick(lsL, lsLSeq, norm(b.keyIdx), s); break;
        case 'lsRight': [lsR, lsRSeq] = pick(lsR, lsRSeq, norm(b.keyIdx), s); break;
        case 'rsUp': [rsU, rsUSeq] = pick(rsU, rsUSeq, norm(b.keyIdx), s); break;
        case 'rsDown': [rsD, rsDSeq] = pick(rsD, rsDSeq, norm(b.keyIdx), s); break;
        case 'rsLeft': [rsL, rsLSeq] = pick(rsL, rsLSeq, norm(b.keyIdx), s); break;
        case 'rsRight': [rsR, rsRSeq] = pick(rsR, rsRSeq, norm(b.keyIdx), s); break;
        case 'lt': lt = Math.max(lt, norm(b.keyIdx)); break;
        case 'rt': rt = Math.max(rt, norm(b.keyIdx)); break;
        case 'a': if (u >= thresh) buttons |= 0x1000; break;
        case 'b': if (u >= thresh) buttons |= 0x2000; break;
        case 'x': if (u >= thresh) buttons |= 0x4000; break;
        case 'y': if (u >= thresh) buttons |= 0x8000; break;
        case 'lb': if (u >= thresh) buttons |= 0x0100; break;
        case 'rb': if (u >= thresh) buttons |= 0x0200; break;
        case 'l3': if (u >= thresh) buttons |= 0x0040; break;
        case 'r3': if (u >= thresh) buttons |= 0x0080; break;
        case 'start': if (u >= thresh) buttons |= 0x0010; break;
        case 'back': if (u >= thresh) buttons |= 0x0020; break;
        case 'dpadUp': if (u >= thresh) buttons |= 0x0001; break;
        case 'dpadDown': if (u >= thresh) buttons |= 0x0002; break;
        case 'dpadLeft': if (u >= thresh) buttons |= 0x0004; break;
        case 'dpadRight': if (u >= thresh) buttons |= 0x0008; break;
      }
    }
    const resolveAxis = (pos: number, posSeq: number, neg: number, negSeq: number) => {
      if (config.stickSocdMode === 'snappy') {
        if (pos <= 0 && neg <= 0) return 0;
        if (pos > neg) return pos;
        if (neg > pos) return -neg;
        return posSeq >= negSeq ? pos : -neg;
      }
      if (config.stickSocdMode === 'lastInput') {
        if (pos <= 0 && neg <= 0) return 0;
        if (pos > 0 && neg <= 0) return pos;
        if (neg > 0 && pos <= 0) return -neg;
        return posSeq >= negSeq ? pos : -neg;
      }
      return pos - neg;
    };
    const clamp = (x: number, y: number) => {
      if (config.circularClamp) {
        const m = Math.hypot(x, y);
        if (m > 1) return [x / m, y / m];
      }
      return [Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y))];
    };
    const [lx, ly] = clamp(resolveAxis(lsR, lsRSeq, lsL, lsLSeq), resolveAxis(lsU, lsUSeq, lsD, lsDSeq));
    const [rx, ry] = clamp(resolveAxis(rsR, rsRSeq, rsL, rsLSeq), resolveAxis(rsU, rsUSeq, rsD, rsDSeq));
    return { ...preview, lx, ly, rx, ry, lt, rt, buttons };
  }, [hasNative, isSimulator, preview, config, effectiveMaxTravelMm, liveTravel, unitsPerMm]);

  const selectedKeyLabel =
    selectedKeyIdx !== null
      ? formatAkkoKeycode(
          baseKeymap[selectedKeyIdx] ??
            resolveKeyDefaultCode(selectedKeyIdx, boardLayout, slotByIdx),
          osLayoutMap
        )
      : 'None';
  const selectedKeyIsMechanical =
    selectedKeyIdx !== null && isMechanicalSwitch(keys?.[selectedKeyIdx]?.switchTypeId);
  const selectedBinding =
    selectedKeyIdx !== null
      ? config.bindings.find((b) => b.keyIdx === selectedKeyIdx) ?? null
      : null;

  const setKeyBinding = (keyIdx: number, target: GamepadTarget | 'none') => {
    const filtered = config.bindings.filter((b) => b.keyIdx !== keyIdx);
    const nextBindings =
      target === 'none'
        ? filtered
        : [...filtered, makeBinding(keyIdx, target, baseKeymap, boardLayout, slotByIdx)];
    onChangeConfig({ ...config, bindings: nextBindings }, 'Custom');
  };

  const applyPreset = (kind: 'movement' | 'racing' | 'dualstick') => {
    const p = buildGamepadPreset(kind, baseKeymap, boardLayout, slots);
    onChangeConfig({ ...config, curveGamma: p.curveGamma, bindings: p.bindings }, p.label);
    onNotify(`Loaded ${p.label} gamepad preset`);
  };

  const resetToDefault = () => {
    const def = buildGamepadPreset('movement', baseKeymap, boardLayout, slots);
    setDraftDeadzone(null);
    setDraftMaxTravel(null);
    setDraftButtonThreshold(null);
    onChangeConfig(
      {
        enabled: config.enabled,
        suppressKeys: true,
        deadzoneMm: 0.15,
        maxTravelMm: Math.min(3.3, switchMaxTravelMm),
        buttonThresholdMm: 1.2,
        curveGamma: def.curveGamma,
        circularClamp: true,
        stickSocdMode: 'classic',
        bindings: def.bindings,
      },
      def.label
    );
    onNotify('Reset gamepad settings to defaults');
  };

  // Curve SVG path preview (0..100 x 0..48)
  const curvePath = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const y = Math.pow(t, config.curveGamma);
      pts.push(`${i === 0 ? 'M' : 'L'} ${(t * 100).toFixed(1)} ${(48 - y * 44).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [config.curveGamma]);

  const btnBit = (mask: number) => (effectivePreview.buttons & mask) !== 0;

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-teal-500/35 bg-teal-500/12">
            <Gamepad2 className="h-5 w-5 text-teal-400" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold tracking-tight text-zinc-100">
                Analog Gamepad Mode
              </h2>
              <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                {gamepadStore.scope === 'shared' ? 'Shared' : `P${activeProfile + 1}`} · Xbox 360
                (XInput) · {presetName}
              </span>
              {config.enabled && effectivePreview.active && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Controller Plugged In
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400">
              Pure software Hall-effect analog controller powered by live key travel — never modifies your onboard keyboard profiles.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Tooltip content="Reset gamepad bindings, curve, deadzone, and travel settings to defaults">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200 active:scale-[0.98]"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset to Default
            </button>
          </Tooltip>
          <button
            type="button"
            disabled={
              !hasNative ||
              isSimulator ||
              connectionType === '24g' ||
              connectionType === 'bt' ||
              (!config.enabled && !preview.driverInstalled)
            }
            onClick={() => onChangeConfig({ ...config, enabled: !config.enabled })}
            className={`shrink-0 rounded-xl px-4 py-2 text-xs font-bold transition active:scale-[0.98] disabled:opacity-40 ${
              config.enabled && connectionType !== '24g' && connectionType !== 'bt'
                ? 'bg-teal-400 text-zinc-950 shadow-lg shadow-teal-500/20 hover:bg-teal-300'
                : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-teal-400/70 hover:text-teal-200'
            }`}
          >
            {config.enabled && connectionType !== '24g' && connectionType !== 'bt'
              ? 'Gamepad Mode: ON'
              : 'Enable Gamepad Mode'}
          </button>
        </div>
      </div>

      {/* Wireless Connection Notice */}
      {!isSimulator && (connectionType === '24g' || connectionType === 'bt') && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <div className="font-semibold text-amber-200">
              USB Wired Connection Required for Analog Gamepad Mode
            </div>
            <div className="mt-0.5 text-[11px] text-amber-200/80">
              {connectionType === 'bt' ? 'Bluetooth' : '2.4 GHz wireless'} connections do not stream
              real-time Hall-effect key travel telemetry, so Analog Gamepad Mode is disabled to
              prevent locking out your bound keys. Plug in via USB to use virtual Xbox 360 output.
            </div>
          </div>
        </div>
      )}

      {/* ViGEmBus Driver Status Banner */}
      {hasNative && !preview.driverInstalled && !probing && (
        <div className="space-y-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <div className="font-semibold text-amber-200">
                  ViGEmBus v1.22.0 Driver Required for Virtual Xbox 360 Output
                </div>
                <div className="mt-0.5 text-[11px] text-amber-200/80">
                  Gauss downloads the official Microsoft WHQL-signed{' '}
                  <strong>ViGEmBus v1.22.0</strong> installer directly from GitHub, verifies its
                  SHA-256 checksum, and launches setup for you.
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={installingDriver}
                onClick={() => void handleInstallVigembus()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 text-[11px] font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400 disabled:cursor-wait disabled:opacity-60"
              >
                {installingDriver ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Downloading &amp; Installing…
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" /> Download &amp; Install ViGEmBus
                  </>
                )}
              </button>
              <a
                href="https://github.com/nefarius/ViGEmBus/releases/tag/v1.22.0"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-amber-500/35 bg-zinc-950/60 px-2.5 py-1.5 text-[11px] font-medium text-amber-200/90 transition hover:border-amber-400"
              >
                GitHub <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                disabled={installingDriver}
                onClick={() => void probeDriver()}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-500/35 bg-zinc-950/60 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:border-amber-400 disabled:opacity-50"
              >
                <RefreshCw className="h-3 w-3" /> Re-check
              </button>
            </div>
          </div>
          {installError && (
            <div className="rounded-xl border border-red-500/40 bg-red-950/60 px-3 py-2 text-[11px] text-red-200">
              {installError}
            </div>
          )}
        </div>
      )}

      {/* Anti-Cheat Disclaimer for ViGEmBus / Virtual Gamepad */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/[0.07] px-4 py-2.5 text-[11px] leading-relaxed text-amber-200/90">
        <Shield className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div>
          <strong className="text-amber-200">Anti-Cheat Disclaimer:</strong> Do not use ViGEmBus
          or Analog Gamepad Mode in games protected by anti-cheat (e.g., Vanguard, EAC, BattlEye,
          FACEIT, Ricochet). Virtual controller drivers and keyboard-to-gamepad input may be
          blocked or flagged by anti-cheat systems.
        </div>
      </div>

      {!hasNative && helperTrying && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-teal-500/35 bg-teal-500/10 px-4 py-3 text-xs text-teal-200">
          <div className="flex items-center gap-2.5">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-400" />
            <span>
              {helperPhase === 'launching'
                ? 'Waiting for Gauss Helper to open…'
                : 'Checking for local Gauss Helper…'}
            </span>
          </div>
          {helperPhase === 'launching' && (
            <button
              type="button"
              onClick={() => cancelLaunchHelper()}
              className="rounded-lg border border-teal-400/35 bg-zinc-950/70 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition hover:border-zinc-500 hover:text-white"
            >
              Use Web-only
            </button>
          )}
        </div>
      )}

      {!hasNative && !helperTrying && hostOs !== 'windows' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3.5 text-xs text-amber-100">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <Gamepad2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <div className="font-semibold text-amber-200">
                Analog Gamepad Mode is Windows-Only ({getHostOsLabel(hostOs)} detected)
              </div>
              <div className="mt-0.5 text-[11px] text-amber-200/80">
                Virtual Xbox 360 emulation relies on the Windows <strong>ViGEmBus</strong> driver
                and Win32 keyboard hooks via <strong>Gauss Helper</strong> or{' '}
                <strong>Gauss Desktop</strong>, which are not available on {getHostOsLabel(hostOs)}.
                All onboard Hall-effect, keymap, macro, and RGB features continue to work normally
                over WebHID.
              </div>
            </div>
          </div>
        </div>
      )}

      {!hasNative && !helperTrying && hostOs === 'windows' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3.5 text-xs text-amber-100">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <Gamepad2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <div className="font-semibold text-amber-200">
                Install Gauss Helper or Gauss Desktop App to enable Analog Gamepad Mode
              </div>
              <div className="mt-0.5 text-[11px] text-amber-200/80">
                Virtual Xbox 360 output (ViGEmBus), key suppression, Snappy Joystick, and global
                toggle hotkeys require direct background access. Use the unified Windows installer
                to install the lightweight <strong>Gauss Helper</strong> (for this Web App) or the
                standalone <strong>Gauss Desktop App</strong>.
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void tryLaunchHelper().then((ok) => {
                  setHelperConnected(ok);
                  onNotify(
                    ok
                      ? 'Connected to Gauss Helper!'
                      : 'Gauss Helper did not respond — install Gauss Setup if not installed yet.'
                  );
                })
              }
              className="inline-flex items-center gap-1 rounded-xl border border-amber-500/45 bg-zinc-950/70 px-3 py-2 text-[11px] font-semibold text-amber-200 transition hover:border-amber-400"
            >
              <RefreshCw className="h-3 w-3" /> Launch Helper
            </button>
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
              className="inline-flex items-center gap-1 rounded-xl border border-amber-500/35 bg-zinc-950/60 px-2.5 py-2 text-[11px] font-medium text-amber-200/90 transition hover:border-amber-400"
            >
              Releases <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      )}

      {preview.error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
          {preview.error}
        </div>
      )}

      {/* Profile State & Settings Scope Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-4 lg:grid-cols-2">
        {/* Left: Saved ON/OFF State per Profile */}
        <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-3.5 w-3.5 shrink-0 text-teal-400" />
              <span className="text-xs font-semibold text-zinc-100">Active on Profiles</span>
            </div>
            <div className="flex items-center gap-1">
              {profileIndices.map((idx) => {
                const isOn = gamepadStore.profiles[idx]?.enabled;
                const isCurrent = activeProfile === idx;
                return (
                  <Tooltip
                    key={idx}
                    content={`Profile P${idx + 1}${isCurrent ? ' (Active)' : ''}: Gamepad Mode ${isOn ? 'ON' : 'OFF'} — click to toggle`}
                  >
                    <button
                      type="button"
                      onClick={() => onSetProfileEnabled(idx)}
                      className={`relative inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-bold transition active:scale-95 ${
                        isOn
                          ? 'border-teal-400/60 bg-teal-400/15 text-teal-200 hover:bg-teal-400/25'
                          : 'border-zinc-800 bg-zinc-900/80 text-zinc-500 hover:border-zinc-700 hover:text-zinc-300'
                      } ${isCurrent ? 'ring-1 ring-amber-400/60 ring-offset-1 ring-offset-[#090b10]' : ''}`}
                    >
                      {isCurrent && (
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                      )}
                      P{idx + 1}
                    </button>
                  </Tooltip>
                );
              })}
              {profileCount > 1 && (
                <>
                  <span className="mx-0.5 h-4 w-px bg-zinc-800" />
                  <Tooltip content={`Save Gamepad Mode ON for all ${profileCount} profiles`}>
                    <button
                      type="button"
                      onClick={() => onSetProfileEnabled('all')}
                      className={`rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition active:scale-95 ${
                        allProfilesEnabled
                          ? 'border-teal-400/50 bg-teal-400/15 text-teal-200'
                          : 'border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      All
                    </button>
                  </Tooltip>
                  <Tooltip content={`Save Gamepad Mode OFF for all ${profileCount} profiles`}>
                    <button
                      type="button"
                      onClick={() => onSetProfileEnabled('none')}
                      className={`rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition active:scale-95 ${
                        noProfilesEnabled
                          ? 'border-zinc-700 bg-zinc-800 text-zinc-200'
                          : 'border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      None
                    </button>
                  </Tooltip>
                </>
              )}
            </div>
          </div>
          <p className="text-[10.5px] leading-snug text-zinc-400">
            Remembers your last ON/OFF choice for each profile — switching via app, tray, or
            keyboard profile keys automatically restores it.
          </p>
        </div>

        {/* Right: Settings Scope (Per-Profile vs Shared) & Copy */}
        <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sliders className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span className="text-xs font-semibold text-zinc-100">Settings per Profile</span>
            </div>
            <div
              ref={scopePill.containerRef}
              className="relative inline-flex shrink-0 items-center rounded-lg border border-zinc-800 bg-[#090b10] p-0.5"
            >
              <SlidingPill
                rect={scopePill.rect}
                className={
                  gamepadStore.scope === 'perProfile'
                    ? 'rounded-md bg-amber-400 shadow-sm'
                    : 'rounded-md bg-teal-400 shadow-sm'
                }
              />
              {(
                [
                  { id: 'perProfile', label: 'Per-Profile' },
                  { id: 'shared', label: 'Shared (All)' },
                ] as const
              ).map((opt) => {
                const active = gamepadStore.scope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-sliding-active={active ? 'true' : undefined}
                    onClick={() => onChangeScope(opt.id)}
                    className={`relative z-10 rounded-md px-2.5 py-1 text-[10.5px] font-bold transition-colors active:scale-95 ${
                      active ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {gamepadStore.scope === 'perProfile' ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10.5px] text-zinc-400">
                Editing <span className="font-mono font-semibold text-amber-300">P{activeProfile + 1}</span>{' '}
                bindings &amp; curve independently.
              </span>
              {profileCount > 1 && (
                <div className="flex items-center gap-1">
                  <span className="inline-flex items-center gap-1 text-[10px] text-zinc-500">
                    <Copy className="h-3 w-3" /> Copy to:
                  </span>
                  {profileIndices
                    .filter((idx) => idx !== activeProfile)
                    .map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onCopyToProfile(idx)}
                        className="rounded-md border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-300 transition hover:border-amber-400/50 hover:text-amber-200 active:scale-95"
                      >
                        P{idx + 1}
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => onCopyToProfile('all')}
                    className="rounded-md border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300 transition hover:border-amber-400/50 hover:text-amber-200 active:scale-95"
                  >
                    All
                  </button>
                </div>
              )}
            </div>
          ) : (
            <p className="text-[10.5px] leading-snug text-zinc-400">
              All {profileCount} {profileCount === 1 ? 'profile shares' : 'profiles share'} the same bindings, curve, deadzone, and SOCD settings.
            </p>
          )}
        </div>
      </div>

      <div
        className={`grid grid-cols-1 gap-4 xl:grid-cols-12 ${
          !hasNative ? 'opacity-65' : ''
        }`}
      >
        {/* Left: Live Xbox Controller Visualizer & Presets */}
        <div className="space-y-4 xl:col-span-5">
          {/* Live Controller Visualizer */}
          <div className="rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <Gamepad2 className="h-4 w-4 text-teal-400" /> Live Xbox 360 Output
              </div>
              {hasNative && preview.driverInstalled && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" /> ViGEmBus Ready
                </span>
              )}
            </div>

            {/* Analog Triggers */}
            <div className="mb-3 grid grid-cols-2 gap-2.5">
              {[
                { label: 'LT (Left Trigger)', val: effectivePreview.lt },
                { label: 'RT (Right Trigger)', val: effectivePreview.rt },
              ].map((tr) => (
                <div
                  key={tr.label}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2"
                >
                  <div className="mb-1 flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-zinc-400">{tr.label}</span>
                    <span className="font-mono text-teal-300">{Math.round(tr.val * 100)}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-zinc-900">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-400 transition-[width] duration-75"
                      style={{ width: `${Math.round(tr.val * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Dual Analog Sticks */}
            <div className="mb-3 grid grid-cols-2 gap-2.5">
              <StickScope
                label="Left Stick"
                x={effectivePreview.lx}
                y={effectivePreview.ly}
                active={config.enabled}
                circularClamp={config.circularClamp}
                socdMode={config.stickSocdMode}
              />
              <StickScope
                label="Right Stick"
                x={effectivePreview.rx}
                y={effectivePreview.ry}
                active={config.enabled}
                circularClamp={config.circularClamp}
                socdMode={config.stickSocdMode}
              />
            </div>

            {/* Digital Buttons Live Strip */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/80 p-2.5">
              <div className="flex items-center gap-1">
                {[
                  { label: 'LB', mask: 0x0100 },
                  { label: 'RB', mask: 0x0200 },
                  { label: 'L3', mask: 0x0040 },
                  { label: 'R3', mask: 0x0080 },
                  { label: 'BCK', mask: 0x0020 },
                  { label: 'STR', mask: 0x0010 },
                ].map((b) => (
                  <span
                    key={b.label}
                    className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold transition ${
                      btnBit(b.mask)
                        ? 'border-teal-400 bg-teal-400 text-zinc-950'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-500'
                    }`}
                  >
                    {b.label}
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-1">
                {[
                  { label: 'A', mask: 0x1000, on: 'bg-emerald-400 border-emerald-300 text-zinc-950' },
                  { label: 'B', mask: 0x2000, on: 'bg-rose-500 border-rose-400 text-zinc-950' },
                  { label: 'X', mask: 0x4000, on: 'bg-sky-400 border-sky-300 text-zinc-950' },
                  { label: 'Y', mask: 0x8000, on: 'bg-amber-400 border-amber-300 text-zinc-950' },
                ].map((b) => (
                  <span
                    key={b.label}
                    className={`flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[10.5px] font-black transition ${
                      btnBit(b.mask)
                        ? b.on
                        : 'border-zinc-800 bg-zinc-900 text-zinc-500'
                    }`}
                  >
                    {b.label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* 1-Click Presets */}
          <div className="rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-200">Quick Presets</span>
              <button
                type="button"
                onClick={() => onChangeConfig({ ...config, bindings: [] }, 'Empty')}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[10.5px] text-zinc-400 transition hover:border-red-500/40 hover:text-red-300"
              >
                <Trash2 className="h-3 w-3" /> Clear All
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => applyPreset('movement')}
                className="flex flex-col items-start gap-1 rounded-xl border border-zinc-800 bg-zinc-950/80 p-2.5 text-left transition hover:border-teal-500/50 hover:bg-teal-500/5"
              >
                <Compass className="h-4 w-4 text-teal-400" />
                <div className="text-[11px] font-semibold text-zinc-100">Movement</div>
                <div className="text-[10px] text-zinc-500">WASD Left Stick</div>
              </button>
              <button
                type="button"
                onClick={() => applyPreset('racing')}
                className="flex flex-col items-start gap-1 rounded-xl border border-zinc-800 bg-zinc-950/80 p-2.5 text-left transition hover:border-amber-500/50 hover:bg-amber-500/5"
              >
                <Car className="h-4 w-4 text-amber-400" />
                <div className="text-[11px] font-semibold text-zinc-100">Racing</div>
                <div className="text-[10px] text-zinc-500">W/S Triggers · A/D</div>
              </button>
              <button
                type="button"
                onClick={() => applyPreset('dualstick')}
                className="flex flex-col items-start gap-1 rounded-xl border border-zinc-800 bg-zinc-950/80 p-2.5 text-left transition hover:border-sky-500/50 hover:bg-sky-500/5"
              >
                <Gamepad2 className="h-4 w-4 text-sky-400" />
                <div className="text-[11px] font-semibold text-zinc-100">Dual-Stick</div>
                <div className="text-[10px] text-zinc-500">WASD + Arrows</div>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Key Binder + Analog Curve & Tuning */}
        <div className="space-y-4 xl:col-span-7">
          {/* Global Toggle Hotkey & In-Game Audio Chime */}
          {hasNative && (
            <div className="rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <Keyboard className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-zinc-100">
                        Global Toggle Hotkey
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-bold ${
                          recordingHotkey
                            ? 'animate-pulse border-amber-400 bg-amber-500/20 text-amber-200'
                            : hotkey
                              ? 'border-teal-500/40 bg-teal-500/12 text-teal-300'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-500'
                        }`}
                      >
                        {recordingHotkey ? 'Press key combo… (Esc cancels)' : hotkey?.label ?? 'Not Set'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-zinc-400">
                      Toggle Gamepad Mode from anywhere (even in-game). Supports standard combos
                      (e.g. <span className="font-mono text-zinc-300">Ctrl + Alt + G</span>) or{' '}
                      <span className="font-mono text-zinc-300">F13–F24</span> if mapped to your Fn
                      layer.
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRecordingHotkey((r) => !r)}
                    className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition active:scale-[0.98] ${
                      recordingHotkey
                        ? 'bg-amber-500 text-zinc-950'
                        : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-amber-400/70 hover:text-amber-200'
                    }`}
                  >
                    {recordingHotkey ? 'Cancel' : hotkey ? 'Change' : 'Record Hotkey'}
                  </button>
                  {hotkey && !recordingHotkey && (
                    <button
                      type="button"
                      onClick={() => onChangeHotkey(null)}
                      className="rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-400 transition hover:border-red-500/40 hover:text-red-300"
                    >
                      Clear
                    </button>
                  )}
                  <Tooltip content="Show a non-focus-stealing popup notification when toggling Gamepad Mode">
                    <button
                      type="button"
                      onClick={() => onChangeOsdEnabled(!osdEnabled)}
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                        osdEnabled
                          ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      <Bell className="h-3.5 w-3.5" />
                      Popup {osdEnabled ? 'ON' : 'OFF'}
                    </button>
                  </Tooltip>
                  <Tooltip content="Play a subtle rising/falling audio chime when toggling Gamepad Mode">
                    <button
                      type="button"
                      onClick={() => onChangeChimeEnabled(!chimeEnabled)}
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                        chimeEnabled
                          ? 'border-teal-500/40 bg-teal-500/12 text-teal-300'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      Chime {chimeEnabled ? 'ON' : 'OFF'}
                    </button>
                  </Tooltip>
                </div>
              </div>
            </div>
          )}

          {/* Selected Key Binder */}
          <div className="rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-zinc-200">
                Bind Selected Key:{' '}
                <span className="rounded-md border border-amber-500/35 bg-amber-500/12 px-2 py-0.5 font-mono text-[11px] text-amber-300">
                  {selectedKeyLabel}
                </span>
              </div>
              <span className="text-[11px] text-zinc-500">
                Click any key on the keyboard above to assign or change its gamepad control
              </span>
            </div>

            {selectedKeyIdx !== null && selectedKeyIsMechanical && (
              <div className="animate-panel-in mb-3 flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>
                  <strong>{selectedKeyLabel}</strong> is set to Mechanical Switch mode (0x07) and does not report analog Hall travel. Switch it back to a magnetic profile in <strong>Performance</strong> to use it as an analog axis or trigger.
                </span>
              </div>
            )}

            {selectedKeyIdx !== null && (
              <div className="animate-panel-in mb-3 flex items-center gap-2">
                <div className="flex-1">
                  <StudioSelect<GamepadTarget | 'none'>
                    ariaLabel="Assign selected key to gamepad input"
                    value={selectedBinding?.target ?? 'none'}
                    options={[
                      { value: 'none', label: 'Unbound (Normal Keyboard Key)', hint: 'Off' },
                      ...GAMEPAD_TARGETS.map((t) => ({
                        value: t.id,
                        label: t.label,
                        hint: t.short,
                        description: t.analog ? 'Analog axis / trigger' : 'Digital button',
                      })),
                    ]}
                    onChange={(val) => setKeyBinding(selectedKeyIdx, val)}
                  />
                </div>
                {selectedBinding && (
                  <button
                    type="button"
                    onClick={() => setKeyBinding(selectedKeyIdx, 'none')}
                    className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-400 transition hover:border-red-500/40 hover:text-red-300"
                  >
                    Unbind
                  </button>
                )}
              </div>
            )}

            {/* Active Bindings Chips */}
            <div className="flex flex-wrap gap-1.5">
              {config.bindings.length === 0 ? (
                <div className="text-[11px] text-zinc-500">
                  No keys mapped yet — pick a preset on the left or click any key above.
                </div>
              ) : (
                config.bindings.map((b) => {
                  const meta = GAMEPAD_TARGET_BY_ID.get(b.target);
                  const kLabel = formatAkkoKeycode(
                    baseKeymap[b.keyIdx] ??
                      resolveKeyDefaultCode(b.keyIdx, boardLayout, slotByIdx),
                    osLayoutMap
                  );
                  const isSel = selectedKeyIdx === b.keyIdx;
                  const isMech = isMechanicalSwitch(keys?.[b.keyIdx]?.switchTypeId);
                  return (
                    <div
                      key={`${b.keyIdx}-${b.target}`}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition ${
                        isSel
                          ? 'border-amber-500/60 bg-amber-500/12 text-amber-200'
                          : isMech
                            ? 'border-amber-500/35 bg-amber-500/[0.06] text-amber-200 hover:border-amber-400/60'
                            : 'border-zinc-800 bg-zinc-950/80 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900/70'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectKey(b.keyIdx)}
                        className="inline-flex items-center gap-1.5 font-mono"
                      >
                        <span className="font-bold text-zinc-100">{kLabel}</span>
                        {isMech && (
                          <span className="rounded bg-amber-500/20 px-1 py-px text-[9px] font-bold text-amber-300">
                            MX
                          </span>
                        )}
                        <span className="text-zinc-600">→</span>
                        <span className={meta?.analog ? 'text-teal-300' : 'text-sky-300'}>
                          {meta?.short ?? b.target}
                        </span>
                      </button>
                      <Tooltip content="Remove binding">
                        <button
                          type="button"
                          onClick={() => setKeyBinding(b.keyIdx, 'none')}
                          className="text-zinc-600 transition hover:text-red-400"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Tooltip>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Analog Response & Input Suppression */}
          <div className="rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <Sliders className="h-4 w-4 text-amber-400" /> Analog Curve &amp; Behavior
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Suppress Mapped Keyboard Keys */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3 transition-colors hover:border-zinc-700/80">
                <div className="flex items-start gap-2">
                  <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-400" />
                  <div>
                    <div className="text-[11.5px] font-semibold text-zinc-100">
                      Suppress Mapped Keys
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      Block keyboard input for bound keys while active
                    </div>
                  </div>
                </div>
                <StudioSwitch
                  checked={config.suppressKeys}
                  accent="teal"
                  showText
                  label="Suppress Mapped Keys"
                  onChange={() =>
                    onChangeConfig({ ...config, suppressKeys: !config.suppressKeys })
                  }
                />
              </div>

              {/* Circular Stick Clamping */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3 transition-colors hover:border-zinc-700/80">
                <div>
                  <div className="text-[11.5px] font-semibold text-zinc-100">
                    Circular Stick Clamp
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    Normalize diagonal stick input to true 100% radius
                  </div>
                </div>
                <StudioSwitch
                  checked={config.circularClamp}
                  accent="amber"
                  showText
                  label="Circular Stick Clamp"
                  onChange={() =>
                    onChangeConfig({ ...config, circularClamp: !config.circularClamp })
                  }
                />
              </div>
            </div>

            {/* Snappy Joystick / Opposing Stick Axis Resolution */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3 transition-colors hover:border-zinc-700/80">
              <div className="flex min-w-0 items-start gap-2">
                <Zap
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 transition-colors ${
                    config.stickSocdMode !== 'classic' ? 'text-teal-400' : 'text-zinc-500'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold text-zinc-100">
                    Snappy Joystick (Opposing Directions)
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    {config.stickSocdMode === 'snappy'
                      ? 'Deeper opposing key wins at full analog output (last-pressed breaks bottom-out ties).'
                      : config.stickSocdMode === 'lastInput'
                        ? 'Analog SOCD — newest pressed opposing direction immediately takes over at its analog depth.'
                        : 'Classic subtraction — opposing keys (e.g. A + D) cancel toward center.'}
                  </div>
                </div>
              </div>
              <div
                ref={stickSocdPill.containerRef}
                className="relative inline-flex shrink-0 items-center rounded-lg border border-zinc-800 bg-[#090b10] p-0.5"
              >
                <SlidingPill
                  rect={stickSocdPill.rect}
                  className={
                    config.stickSocdMode === 'classic'
                      ? 'rounded-md bg-zinc-800'
                      : 'rounded-md bg-teal-400 shadow-sm'
                  }
                />
                {(
                  [
                    { id: 'classic', label: 'Classic' },
                    { id: 'snappy', label: 'Snappy' },
                    { id: 'lastInput', label: 'Last Input' },
                  ] as const
                ).map((opt) => {
                  const active = config.stickSocdMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-sliding-active={active ? 'true' : undefined}
                      onClick={() => onChangeConfig({ ...config, stickSocdMode: opt.id })}
                      className={`relative z-10 rounded-md px-2.5 py-1 text-[10.5px] font-bold transition-colors active:scale-95 ${
                        active
                          ? opt.id === 'classic'
                            ? 'text-zinc-100'
                            : 'text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sliders + Response Curve */}
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3">
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="font-medium text-zinc-300">Analog Deadzone</span>
                    <span className="font-mono text-teal-300">
                      {(draftDeadzone ?? config.deadzoneMm).toFixed(2)} mm
                    </span>
                  </div>
                  <CommitSlider
                    min={5}
                    max={150}
                    step={5}
                    accent="emerald"
                    value={Math.round(config.deadzoneMm * 100)}
                    onDraftChange={(v) => setDraftDeadzone(v / 100)}
                    onCommit={(v) => {
                      setDraftDeadzone(null);
                      onChangeConfig({
                        ...config,
                        deadzoneMm: v / 100,
                        maxTravelMm: Math.min(
                          switchMaxTravelMm,
                          Math.max(effectiveMaxTravelMm, v / 100 + 0.3)
                        ),
                      });
                    }}
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="font-medium text-zinc-300">Full 100% Travel</span>
                    <span className="font-mono text-amber-300">
                      {(draftMaxTravel ?? effectiveMaxTravelMm).toFixed(2)} mm
                    </span>
                  </div>
                  <CommitSlider
                    min={50}
                    max={Math.round(switchMaxTravelMm * 100)}
                    step={5}
                    accent="amber"
                    value={Math.round(effectiveMaxTravelMm * 100)}
                    onDraftChange={(v) => setDraftMaxTravel(v / 100)}
                    onCommit={(v) => {
                      setDraftMaxTravel(null);
                      onChangeConfig({
                        ...config,
                        maxTravelMm: Math.min(
                          switchMaxTravelMm,
                          Math.max(config.deadzoneMm + 0.3, v / 100)
                        ),
                      });
                    }}
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="font-medium text-zinc-300">Digital Button Threshold</span>
                    <span className="font-mono text-sky-300">
                      {(draftButtonThreshold ?? config.buttonThresholdMm).toFixed(2)} mm
                    </span>
                  </div>
                  <CommitSlider
                    min={20}
                    max={300}
                    step={5}
                    accent="sky"
                    value={Math.round(config.buttonThresholdMm * 100)}
                    onDraftChange={(v) => setDraftButtonThreshold(v / 100)}
                    onCommit={(v) => {
                      setDraftButtonThreshold(null);
                      onChangeConfig({ ...config, buttonThresholdMm: v / 100 });
                    }}
                  />
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-950/75 p-3">
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-zinc-300">
                    Analog Response Curve
                  </div>
                  <StudioSelect<string>
                    ariaLabel="Analog response curve"
                    value={String(config.curveGamma)}
                    options={CURVE_OPTIONS}
                    onChange={(v) => onChangeConfig({ ...config, curveGamma: Number(v) })}
                  />
                </div>
                <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-zinc-800/80 bg-[#07090d] px-3 py-2">
                  <svg width="104" height="52" viewBox="0 0 104 52" className="shrink-0">
                    <line x1="2" y1="48" x2="102" y2="4" stroke="#27272a" strokeWidth="1" strokeDasharray="2 3" />
                    <path d={curvePath} fill="none" stroke="#2dd4bf" strokeWidth="2.2" strokeLinecap="round" />
                  </svg>
                  <div className="text-[10.5px] leading-snug text-zinc-400">
                    {config.curveGamma > 1.2
                      ? 'Softer precision near light presses, full output at bottom-out.'
                      : config.curveGamma < 0.9
                        ? 'Fast initial ramp for quick directional snaps.'
                        : 'Direct 1:1 linear mapping from key travel to stick/trigger.'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Modal for Reset to Default */}
      {resetConfirmPresence.mounted &&
        createPortal(
          <div
            className={`${
              resetConfirmPresence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
            } fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm`}
            onClick={() => setConfirmResetOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="gamepad-reset-confirm-title"
              className={`${
                resetConfirmPresence.exiting ? 'animate-modal-out' : 'animate-modal-in'
              } w-full max-w-md rounded-2xl border border-amber-500/35 bg-[#0d1017] p-5 shadow-2xl shadow-black/80`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/15 text-amber-400">
                  <RotateCcw className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="gamepad-reset-confirm-title"
                    className="text-sm font-semibold text-zinc-100"
                  >
                    Reset {gamepadStore.scope === 'shared' ? 'Shared' : `Profile P${activeProfile + 1}`}{' '}
                    Gamepad Settings?
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                    This will replace{' '}
                    {gamepadStore.scope === 'shared'
                      ? 'your shared gamepad'
                      : `Profile P${activeProfile + 1}'s`}{' '}
                    bindings and tuning values with the default{' '}
                    <span className="font-semibold text-zinc-200">Analog Movement</span>{' '}
                    configuration.
                  </p>
                </div>
              </div>

              <div className="mb-4 space-y-1.5 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500">Bindings Preset</span>
                  <span className="font-medium text-zinc-200">Analog Movement</span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-1.5">
                  <span className="text-zinc-500">Deadzone / Full Travel</span>
                  <span className="font-mono text-zinc-200">
                    0.15 mm / {Math.min(3.3, switchMaxTravelMm).toFixed(2)} mm
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-1.5">
                  <span className="text-zinc-500">Button Threshold / Curve</span>
                  <span className="font-mono text-zinc-200">1.20 mm / 1.15</span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-1.5">
                  <span className="text-zinc-500">Opposing Mode / Clamp</span>
                  <span className="font-medium text-zinc-200">Classic / Circular ON</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(false)}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmResetOpen(false);
                    resetToDefault();
                  }}
                  className="rounded-lg border border-amber-400/60 bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
                >
                  Reset to Default
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
