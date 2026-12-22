import {
  cancelLaunchHelper,
  createHelperHidLink,
  getHelperPhase,
  getHelperVersion,
  helperGet,
  helperPost,
  isDesktopAppDetected,
  isHelperConnected,
  onHelperEvent,
  probeHelper,
  startHelperMonitor,
  subscribeDesktopDetected,
  subscribeHelperPhase,
  subscribeHelperStatus,
  tryLaunchHelper,
  type HelperPhase,
} from './helperClient';

export {
  cancelLaunchHelper,
  createHelperHidLink,
  getHelperPhase,
  getHelperVersion,
  isDesktopAppDetected,
  isHelperConnected,
  probeHelper,
  startHelperMonitor,
  subscribeDesktopDetected,
  subscribeHelperPhase,
  subscribeHelperStatus,
  tryLaunchHelper,
  type HelperPhase,
};

export const GAUSS_RELEASES_URL = 'https://github.com/ItzBrooksFTW/gauss/releases/latest';
export const GAUSS_INSTALLER_URL =
  'https://github.com/ItzBrooksFTW/gauss/releases/latest/download/Gauss-Setup.exe';

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function hasNativeBackend(): boolean {
  return isTauriDesktop() || isHelperConnected();
}

export async function getWebAppActive(): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('get_web_app_active');
  } catch {
    return false;
  }
}

export async function listenWebAppPresenceChanged(
  cb: (active: boolean) => void,
): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = await listen<{ active?: boolean }>('web-app-presence-changed', (ev) => {
      cb(Boolean(ev.payload?.active));
    });
    return unlisten;
  } catch {
    return () => {};
  }
}

import type { WirelessBatterySource } from './rongyuan/wirelessLink';
import type { ConnectionType } from './types';

export interface NativeHidDiscoveredDevice {
  path: string;
  vid: number;
  pid: number;
  devId: number;
  productName: string;
  interfaceNumber: number;
  hasTelemetry: boolean;
  connectionType?: ConnectionType;
  battery?: number | null;
}

export async function listNativeHidDevices(
  opts?: HidConnectOptions
): Promise<NativeHidDiscoveredDevice[]> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<NativeHidDiscoveredDevice[]>('hid_list_devices', {
        filters: opts?.filters ?? null,
      });
    } catch {
      return [];
    }
  }
  if (isHelperConnected()) {
    try {
      const res = await helperPost<{ devices?: NativeHidDiscoveredDevice[] }>(
        '/api/hid/devices',
        { filters: opts?.filters ?? undefined }
      );
      return Array.isArray(res.devices) ? res.devices : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function probeDesktopKeyboard(opts?: HidConnectOptions): Promise<boolean> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<boolean>('hid_probe_connected', {
        filters: opts?.filters ?? null,
      });
    } catch {
      return false;
    }
  }
  if (isHelperConnected()) {
    try {
      if (opts?.filters && opts.filters.length > 0) {
        const res = await helperPost<{ connected: boolean }>('/api/hid/probe', {
          filters: opts.filters,
        });
        return !!res.connected;
      }
      const res = await helperGet<{ connected: boolean }>('/api/hid/probe');
      return !!res.connected;
    } catch {
      return false;
    }
  }
  return false;
}

export type TrayMemoryMode = 'low-memory' | 'instant-reopen';

export async function getTrayMemoryMode(): Promise<TrayMemoryMode> {
  if (!isTauriDesktop()) return 'low-memory';
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const mode = await invoke<TrayMemoryMode>('get_tray_memory_mode');
    return mode === 'instant-reopen' ? 'instant-reopen' : 'low-memory';
  } catch {
    return 'low-memory';
  }
}

export async function setTrayMemoryMode(mode: TrayMemoryMode): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_tray_memory_mode', { mode });
  } catch {
    // ignore
  }
}

export async function setMinimizeToTray(enabled: boolean): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_minimize_to_tray', { enabled });
  } catch {
    // ignore
  }
}

export interface AutostartStatus {
  enabled: boolean;
  startMinimized: boolean;
  disabledByTaskManager: boolean;
}

export async function getAutostart(): Promise<AutostartStatus> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<AutostartStatus>('get_autostart');
    } catch {
      return { enabled: false, startMinimized: true, disabledByTaskManager: false };
    }
  }
  if (isHelperConnected()) {
    try {
      return await helperGet<AutostartStatus>('/api/autostart');
    } catch {
      return { enabled: false, startMinimized: true, disabledByTaskManager: false };
    }
  }
  return { enabled: false, startMinimized: true, disabledByTaskManager: false };
}

export async function setAutostart(enabled: boolean, startMinimized: boolean): Promise<void> {
  if (isTauriDesktop()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_autostart', { enabled, startMinimized });
    return;
  }
  if (isHelperConnected()) {
    await helperPost('/api/autostart', { enabled });
  }
}

export interface NativePrefsPayload {
  osdEnabled?: boolean;
  chimeEnabled?: boolean;
  presetName?: string;
  profile?: number;
  webLiveStream?: boolean;
  gamepadStore?: GamepadStore;
  hasKnob?: boolean;
  maxProfiles?: number;
  unitsPerMm?: number;
  knobActionsLabel?: string;
  firmware?: string;
  pollingLabel?: string;
  profileNames?: [string, string, string, string];
}

export async function syncNativePrefs(prefs: NativePrefsPayload): Promise<void> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('sync_desktop_prefs', { prefs });
    } catch {
      // ignore
    }
    return;
  }
  if (isHelperConnected()) {
    try {
      await helperPost('/api/prefs', prefs);
    } catch {
      // ignore
    }
  }
}

export const syncHelperPrefs = syncNativePrefs;

export async function hideToTray(): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('hide_to_tray');
  } catch {
    // ignore
  }
}

export interface TraySnapshot {
  connected: boolean;
  isSimulator: boolean;
  firmware: string;
  profile: number;
  pollingLabel: string;
  knobFilterEnabled: boolean;
  knobActionsLabel: string;
  gamepadEnabled: boolean;
  gamepadPresetLabel: string;
  hasKnob?: boolean;
  maxProfiles?: number;
  updateAvailableVersion?: string | null;
  profileNames?: [string, string, string, string];
}

export type AppUpdatePhase =
  | 'idle'
  | 'checking'
  | 'upToDate'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'restarting'
  | 'error';

export interface AppUpdateSnapshot {
  phase: AppUpdatePhase;
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string | null;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  message: string | null;
  error: string | null;
  checkedAtMs: number | null;
}

export async function getDesktopUpdateState(): Promise<AppUpdateSnapshot | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<AppUpdateSnapshot>('get_app_update_state');
  } catch {
    return null;
  }
}

export async function installDesktopUpdate(): Promise<void> {
  if (!isTauriDesktop()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('install_app_update');
}

export async function listenDesktopUpdateProgress(
  cb: (snap: AppUpdateSnapshot) => void
): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<AppUpdateSnapshot>('app-update-progress', (ev) => {
      if (ev.payload) cb(ev.payload);
    });
  } catch {
    return () => {};
  }
}

export async function getHelperUpdateStatus(): Promise<AppUpdateSnapshot | null> {
  if (!isHelperConnected()) return null;
  try {
    return await helperGet<AppUpdateSnapshot>('/api/update/status');
  } catch {
    return null;
  }
}

export async function triggerHelperUpdateCheck(): Promise<AppUpdateSnapshot | null> {
  if (!isHelperConnected()) return null;
  try {
    return await helperPost<AppUpdateSnapshot>('/api/update/check');
  } catch {
    return null;
  }
}

export function listenHelperUpdateStatus(
  cb: (snap: AppUpdateSnapshot) => void
): () => void {
  if (!isHelperConnected()) return () => {};
  return onHelperEvent<AppUpdateSnapshot>('helper-update-status', (payload) => {
    if (payload && typeof payload === 'object' && 'phase' in payload) {
      cb(payload);
    }
  });
}

export type GamepadTarget =
  | 'lsUp'
  | 'lsDown'
  | 'lsLeft'
  | 'lsRight'
  | 'rsUp'
  | 'rsDown'
  | 'rsLeft'
  | 'rsRight'
  | 'lt'
  | 'rt'
  | 'a'
  | 'b'
  | 'x'
  | 'y'
  | 'lb'
  | 'rb'
  | 'l3'
  | 'r3'
  | 'start'
  | 'back'
  | 'guide'
  | 'dpadUp'
  | 'dpadDown'
  | 'dpadLeft'
  | 'dpadRight';

export interface GamepadBinding {
  keyIdx: number;
  target: GamepadTarget;
  vkCode: number;
}

export type StickSocdMode = 'classic' | 'snappy' | 'lastInput';

export interface GamepadConfig {
  enabled: boolean;
  suppressKeys: boolean;
  deadzoneMm: number;
  maxTravelMm: number;
  buttonThresholdMm: number;
  curveGamma: number;
  circularClamp: boolean;
  stickSocdMode: StickSocdMode;
  bindings: GamepadBinding[];
  /** Internal travel units per 1.00 mm (default 200.0; class Z boards can be 100, 200, or 1000) */
  unitsPerMm?: number;
}

export type GamepadSettingsConfig = Omit<GamepadConfig, 'enabled'>;

export interface GamepadProfileSlot {
  presetName: string;
  enabled: boolean;
  config: GamepadSettingsConfig;
}

export type GamepadSettingsScope = 'perProfile' | 'shared';

export interface GamepadStore {
  version: 2;
  scope: GamepadSettingsScope;
  shared: {
    presetName: string;
    config: GamepadSettingsConfig;
  };
  profiles: [
    GamepadProfileSlot,
    GamepadProfileSlot,
    GamepadProfileSlot,
    GamepadProfileSlot,
  ];
}

export interface GamepadLivePreview {
  active: boolean;
  driverInstalled: boolean;
  error: string | null;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  lt: number;
  rt: number;
  buttons: number;
}

export async function gamepadProbeDriver(): Promise<GamepadLivePreview | null> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<GamepadLivePreview>('gamepad_probe_driver');
    } catch {
      return null;
    }
  }
  if (isHelperConnected()) {
    try {
      return await helperGet<GamepadLivePreview>('/api/gamepad/probe');
    } catch {
      return null;
    }
  }
  return null;
}

export async function gamepadInstallVigembus(): Promise<GamepadLivePreview | null> {
  if (isTauriDesktop()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<GamepadLivePreview>('gamepad_install_vigembus');
  }
  if (isHelperConnected()) {
    return await helperPost<GamepadLivePreview>('/api/gamepad/install-vigembus');
  }
  return null;
}

export async function gamepadUninstallVigembus(): Promise<GamepadLivePreview | null> {
  if (isTauriDesktop()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<GamepadLivePreview>('gamepad_uninstall_vigembus');
  }
  if (isHelperConnected()) {
    return await helperPost<GamepadLivePreview>('/api/gamepad/uninstall-vigembus');
  }
  return null;
}

export async function gamepadConfigure(config: GamepadConfig): Promise<GamepadLivePreview | null> {
  if (isTauriDesktop()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<GamepadLivePreview>('gamepad_configure', { config });
  }
  if (isHelperConnected()) {
    return await helperPost<GamepadLivePreview>('/api/gamepad/configure', config);
  }
  return null;
}

export async function gamepadGetPreview(): Promise<GamepadLivePreview | null> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<GamepadLivePreview>('gamepad_get_preview');
    } catch {
      return null;
    }
  }
  if (isHelperConnected()) {
    try {
      return await helperGet<GamepadLivePreview>('/api/gamepad/preview');
    } catch {
      return null;
    }
  }
  return null;
}

export async function trayToggleGamepad(): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('tray_toggle_gamepad');
  } catch {
    // ignore
  }
}

export interface GamepadHotkey {
  vk: number;
  mods: number; // 1=Ctrl, 2=Shift, 4=Alt, 8=Win
  label: string;
}

/** Map a DOM KeyboardEvent.code (including F13–F24, Pause, ScrollLock, etc.) to a Win32 VK code */
export function domCodeToWinVk(code: string): { vk: number; name: string } | null {
  if (/^Key[A-Z]$/.test(code)) {
    const ch = code.charAt(3);
    return { vk: ch.charCodeAt(0), name: ch };
  }
  if (/^Digit[0-9]$/.test(code)) {
    const d = code.charAt(5);
    return { vk: d.charCodeAt(0), name: d };
  }
  const fnMatch = /^F(\d+)$/.exec(code);
  if (fnMatch) {
    const n = Number(fnMatch[1]);
    if (n >= 1 && n <= 24) return { vk: 0x70 + (n - 1), name: `F${n}` };
  }
  const numMatch = /^Numpad([0-9])$/.exec(code);
  if (numMatch) {
    const n = Number(numMatch[1]);
    return { vk: 0x60 + n, name: `Num ${n}` };
  }
  const MAP: Record<string, { vk: number; name: string }> = {
    Pause: { vk: 0x13, name: 'Pause' },
    ScrollLock: { vk: 0x91, name: 'Scroll Lock' },
    PrintScreen: { vk: 0x2c, name: 'PrtSc' },
    Insert: { vk: 0x2d, name: 'Insert' },
    Delete: { vk: 0x2e, name: 'Delete' },
    Home: { vk: 0x24, name: 'Home' },
    End: { vk: 0x23, name: 'End' },
    PageUp: { vk: 0x21, name: 'PgUp' },
    PageDown: { vk: 0x22, name: 'PgDn' },
    ArrowUp: { vk: 0x26, name: '↑' },
    ArrowDown: { vk: 0x28, name: '↓' },
    ArrowLeft: { vk: 0x25, name: '←' },
    ArrowRight: { vk: 0x27, name: '→' },
    Tab: { vk: 0x09, name: 'Tab' },
    Space: { vk: 0x20, name: 'Space' },
    Enter: { vk: 0x0d, name: 'Enter' },
    Backspace: { vk: 0x08, name: 'Bksp' },
    Backquote: { vk: 0xdf, name: '`' },
    Minus: { vk: 0xbd, name: '-' },
    Equal: { vk: 0xbb, name: '=' },
    BracketLeft: { vk: 0xdb, name: '[' },
    BracketRight: { vk: 0xdd, name: ']' },
    Semicolon: { vk: 0xba, name: ';' },
    Quote: { vk: 0xc0, name: "'" },
    Backslash: { vk: 0xdc, name: '\\' },
    Comma: { vk: 0xbc, name: ',' },
    Period: { vk: 0xbe, name: '.' },
    Slash: { vk: 0xbf, name: '/' },
    NumpadAdd: { vk: 0x6b, name: 'Num +' },
    NumpadSubtract: { vk: 0x6d, name: 'Num -' },
    NumpadMultiply: { vk: 0x6a, name: 'Num *' },
    NumpadDivide: { vk: 0x6f, name: 'Num /' },
  };
  return MAP[code] ?? null;
}

export async function gamepadSetHotkey(
  vk: number,
  mods: number,
  label = ''
): Promise<void> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('gamepad_set_hotkey', { vk, mods });
    } catch {
      // ignore
    }
    return;
  }
  if (isHelperConnected()) {
    try {
      await helperPost('/api/gamepad/hotkey', { vk, mods, label });
    } catch {
      // ignore
    }
  }
}

export async function gamepadSetHotkeySuspended(suspended: boolean): Promise<void> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('gamepad_set_hotkey_suspended', { suspended });
    } catch {
      // ignore
    }
    return;
  }
  if (isHelperConnected()) {
    try {
      await helperPost('/api/gamepad/hotkey-suspended', { suspended });
    } catch {
      // ignore
    }
  }
}

export async function gamepadPlayChime(enabled: boolean): Promise<void> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('gamepad_play_chime', { enabled });
    } catch {
      // ignore
    }
    return;
  }
  if (isHelperConnected()) {
    try {
      await helperPost('/api/gamepad/chime', { enabled });
    } catch {
      // ignore
    }
  }
}

export async function showOsdToast(
  title: string,
  subtitle: string,
  active: boolean,
  kind?: 'gamepad' | 'profile' | 'battery',
  badgeText?: string
): Promise<void> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('show_osd_toast', {
        title,
        subtitle,
        active,
        kind: kind ?? null,
        badgeText: badgeText ?? null,
      });
    } catch {
      // ignore
    }
    return;
  }
  if (isHelperConnected()) {
    try {
      await helperPost('/api/osd', {
        title,
        subtitle,
        active,
        kind: kind ?? null,
        badgeText: badgeText ?? null,
      });
    } catch {
      // ignore
    }
  }
}

export async function listenGamepadHotkeyPressed(cb: () => void): Promise<() => void> {
  if (isTauriDesktop()) {
    try {
      const { listen } = await import('@tauri-apps/api/event');
      return await listen('gamepad-hotkey-pressed', () => cb());
    } catch {
      return () => {};
    }
  }
  // In Gauss Helper mode, hotkey toggles autonomously in Rust and emits tray-gamepad-toggle with alreadyApplied state
  return () => {};
}

export async function listenTrayGamepadToggle(
  cb: (enabled: boolean, alreadyApplied?: boolean) => void
): Promise<() => void> {
  if (isTauriDesktop()) {
    try {
      const { listen } = await import('@tauri-apps/api/event');
      return await listen<boolean>('tray-gamepad-toggle', (ev) => {
        if (typeof ev.payload === 'boolean') cb(ev.payload, false);
      });
    } catch {
      return () => {};
    }
  }
  if (isHelperConnected()) {
    return onHelperEvent<{ enabled: boolean }>('tray-gamepad-toggle', (ev) => {
      if (ev && typeof ev.enabled === 'boolean') cb(ev.enabled, true);
    });
  }
  return () => {};
}

export async function syncTrayState(snapshot: TraySnapshot): Promise<void> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('sync_tray_state', { snapshot });
    } catch {
      // ignore
    }
    return;
  }
  if (isHelperConnected()) {
    await syncNativePrefs({
      presetName: snapshot.gamepadPresetLabel,
      profile: snapshot.profile,
      hasKnob: snapshot.hasKnob,
      maxProfiles: snapshot.maxProfiles,
      knobActionsLabel: snapshot.knobActionsLabel,
      firmware: snapshot.firmware,
      pollingLabel: snapshot.pollingLabel,
      profileNames: snapshot.profileNames,
    });
  }
}

export async function getTrayState(): Promise<TraySnapshot | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<TraySnapshot>('get_tray_state');
  } catch {
    return null;
  }
}

export async function listenDesktopWindowResumed(
  cb: (snap: TraySnapshot) => void
): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<TraySnapshot>('desktop-window-resumed', (ev) => {
      if (ev.payload) cb(ev.payload);
    });
  } catch {
    return () => {};
  }
}

export async function listenTrayStateUpdated(
  cb: (snap: TraySnapshot) => void
): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<TraySnapshot>('tray-state-updated', (ev) => {
      if (ev.payload) cb(ev.payload);
    });
  } catch {
    return () => {};
  }
}

export async function trayOpenMain(): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('tray_open_main');
  } catch {
    // ignore
  }
}

export async function trayHideMenu(): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('tray_hide_menu');
  } catch {
    // ignore
  }
}

export async function traySelectProfile(profile: number): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('tray_select_profile', { profile });
  } catch {
    // ignore
  }
}

export async function trayToggleKnobFilter(): Promise<boolean | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('tray_toggle_knob_filter');
  } catch {
    return null;
  }
}

export async function resetKnobFilterCounts(): Promise<void> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('reset_knob_filter_counts');
    } catch {
      // ignore
    }
    return;
  }
  if (isHelperConnected()) {
    try {
      await helperPost('/api/knob-filter/reset');
    } catch {
      // ignore
    }
  }
}

export async function updateTrayTooltip(tooltip: string): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('update_tray_tooltip', { tooltip });
  } catch {
    // ignore
  }
}

export async function quitDesktopApp(): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('app_quit');
  } catch {
    // ignore
  }
}

export async function listenTrayProfileSwitch(
  cb: (profile: number) => void
): Promise<() => void> {
  if (isTauriDesktop()) {
    try {
      const { listen } = await import('@tauri-apps/api/event');
      return await listen<number>('tray-switch-profile', (ev) => {
        if (typeof ev.payload === 'number' && ev.payload >= 0 && ev.payload <= 3) {
          cb(ev.payload);
        }
      });
    } catch {
      return () => {};
    }
  }
  if (isHelperConnected()) {
    return onHelperEvent<number>('tray-switch-profile', (p) => {
      if (typeof p === 'number' && p >= 0 && p <= 3) cb(p);
    });
  }
  return () => {};
}

export const LEGACY_KNOB_PROXY_CCW = 0x00720000; // HID F23
export const LEGACY_KNOB_PROXY_CW = 0x00730000;  // HID F24

export interface KnobFilterStats {
  enabled: boolean;
  hookInstalled: boolean;
  hookError: string | null;
  passedCount: number;
  filteredCount: number;
  trackedVks: number[];
  resetWindowMs: number;
}

/** Map an Akko 32-bit keycode to its Windows Virtual Key (VK) code for the desktop knob filter */
export function akkoCodeToWinVk(code: number): { vk: number | null; isWheel: boolean } {
  const u = code >>> 0;
  if (u === 0) return { vk: null, isWheel: false };
  // Mouse Wheel Up / Down
  if (u === 0x01f50001 || u === 0xfff50001) return { vk: null, isWheel: true };

  // Consumer / Media controls (type 0x03)
  const CONSUMER_VK: Record<number, number> = {
    0x00e90003: 0xaf, // VK_VOLUME_UP
    0x00ea0003: 0xae, // VK_VOLUME_DOWN
    0x00e20003: 0xad, // VK_VOLUME_MUTE
    0x00b50003: 0xb0, // VK_MEDIA_NEXT_TRACK
    0x00b60003: 0xb1, // VK_MEDIA_PREV_TRACK
    0x00b70003: 0xb2, // VK_MEDIA_STOP
    0x00cd0003: 0xb3, // VK_MEDIA_PLAY_PAUSE
  };
  if (CONSUMER_VK[u]) return { vk: CONSUMER_VK[u], isWheel: false };

  // Standard HID Keyboard usage (type 0x00)
  if ((u & 0xff) === 0) {
    const usage = (u >>> 16) & 0xff;
    if (usage >= 0x04 && usage <= 0x1d) return { vk: 0x41 + (usage - 0x04), isWheel: false }; // A-Z
    if (usage >= 0x1e && usage <= 0x26) return { vk: 0x31 + (usage - 0x1e), isWheel: false }; // 1-9
    if (usage === 0x27) return { vk: 0x30, isWheel: false }; // 0
    if (usage >= 0x3a && usage <= 0x45) return { vk: 0x70 + (usage - 0x3a), isWheel: false }; // F1-F12
    if (usage >= 0x68 && usage <= 0x73) return { vk: 0x7c + (usage - 0x68), isWheel: false }; // F13-F24
    const MISC_VK: Record<number, number> = {
      0x28: 0x0d, // Enter
      0x29: 0x1b, // Esc
      0x2a: 0x08, // Backspace
      0x2b: 0x09, // Tab
      0x2c: 0x20, // Space
      0x2d: 0xbd, // -
      0x2e: 0xbb, // =
      0x2f: 0xdb, // [
      0x30: 0xdd, // ]
      0x31: 0xdc, // ANSI \
      0x32: 0xde, // ISO #
      0x33: 0xba, // ;
      0x34: 0xc0, // '
      0x35: 0xdf, // `
      0x36: 0xbc, // ,
      0x37: 0xbe, // .
      0x38: 0xbf, // /
      0x39: 0x14, // CapsLock
      0x49: 0x2d, // Insert
      0x4a: 0x24, // Home
      0x4b: 0x21, // PgUp
      0x4c: 0x2e, // Delete
      0x4d: 0x23, // End
      0x4e: 0x22, // PgDn
      0x4f: 0x27, // Right
      0x50: 0x25, // Left
      0x51: 0x28, // Down
      0x52: 0x26, // Up
      0x56: 0x6d, // Num -
      0x57: 0x6b, // Num +
      0x64: 0xe2, // ISO \
      0xe0: 0xa2, // LCtrl
      0xe1: 0xa0, // LShift
      0xe2: 0xa4, // LAlt
      0xe3: 0x5b, // LWin
      0xe4: 0xa3, // RCtrl
      0xe5: 0xa1, // RShift
      0xe6: 0xa5, // RAlt / AltGr
      0xe7: 0x5c, // RWin
    };
    if (MISC_VK[usage]) return { vk: MISC_VK[usage], isWheel: false };
  }
  return { vk: null, isWheel: false };
}

export async function setKnobFilter(
  enabled: boolean,
  vks: number[],
  resetWindowMs: number
): Promise<KnobFilterStats | null> {
  if (isTauriDesktop()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<KnobFilterStats>('set_knob_filter', {
      enabled,
      vks,
      resetWindowMs,
    });
  }
  if (isHelperConnected()) {
    return await helperPost<KnobFilterStats>('/api/knob-filter', {
      enabled,
      vks,
      resetWindowMs,
    });
  }
  return null;
}

export async function getKnobFilterStats(): Promise<KnobFilterStats | null> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<KnobFilterStats>('get_knob_filter_stats');
    } catch {
      return null;
    }
  }
  if (isHelperConnected()) {
    try {
      return await helperGet<KnobFilterStats>('/api/knob-filter/stats');
    } catch {
      return null;
    }
  }
  return null;
}

export async function listenTrayKnobFilterToggle(
  cb: (enabled: boolean) => void
): Promise<() => void> {
  if (isTauriDesktop()) {
    try {
      const { listen } = await import('@tauri-apps/api/event');
      return await listen<boolean>('tray-knob-filter-changed', (ev) => {
        if (typeof ev.payload === 'boolean') cb(ev.payload);
      });
    } catch {
      return () => {};
    }
  }
  if (isHelperConnected()) {
    return onHelperEvent<boolean>('tray-knob-filter-changed', (enabled) => {
      if (typeof enabled === 'boolean') cb(enabled);
    });
  }
  return () => {};
}

// ============================================================================
// Automatic Profile Switching per Game (Desktop & Gauss Helper)
// ============================================================================

export type AutoProfileMatchType = 'exeName' | 'fullPath' | 'folder';

export type AutoProfileFallback =
  | { mode: 'previous' }
  | { mode: 'fixed'; profile: number }
  | { mode: 'stay' };

export interface AutoProfileRule {
  id: string;
  name: string;
  matchType: AutoProfileMatchType;
  pattern: string;
  profile: number;
  enabled: boolean;
}

export interface AutoProfileConfig {
  enabled: boolean;
  fallback: AutoProfileFallback;
  debounceMs: number;
  osdEnabled: boolean;
  profileNames: [string, string, string, string];
  rules: AutoProfileRule[];
}

export interface AutoProfileStatus {
  enabled: boolean;
  hookInstalled: boolean;
  lastExe: string | null;
  lastFullPath: string | null;
  lastTitle: string | null;
  matchedRuleId: string | null;
  matchedRuleName: string | null;
  activeProfile: number;
  savedPreviousProfile: number | null;
}

export interface RunningAppInfo {
  exeName: string;
  fullPath: string;
  windowTitle: string;
}

export interface FolderPickInfo {
  name: string;
  folderPath: string;
}

export interface InstalledGameInfo {
  name: string;
  launcher: string;
  installDir: string;
  primaryExe: string | null;
}

export interface AutoProfileSwitchEvent {
  profile: number;
  ruleId: string | null;
  ruleName: string | null;
  exeName: string;
  isFallback: boolean;
}

export async function getHelperAutoProfileConfig(): Promise<AutoProfileConfig | null> {
  if (!isTauriDesktop() && isHelperConnected()) {
    try {
      return await helperGet<AutoProfileConfig>('/api/auto-profile/config');
    } catch {
      return null;
    }
  }
  return null;
}

export async function setAutoProfileConfig(
  config: AutoProfileConfig
): Promise<AutoProfileStatus | null> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<AutoProfileStatus>('auto_profile_set_config', { config });
    } catch {
      return null;
    }
  }
  if (isHelperConnected()) {
    try {
      return await helperPost<AutoProfileStatus>('/api/auto-profile/config', config);
    } catch {
      return null;
    }
  }
  return null;
}

export async function getAutoProfileStatus(): Promise<AutoProfileStatus | null> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<AutoProfileStatus>('auto_profile_get_status');
    } catch {
      return null;
    }
  }
  if (isHelperConnected()) {
    try {
      return await helperGet<AutoProfileStatus>('/api/auto-profile/status');
    } catch {
      return null;
    }
  }
  return null;
}

export async function syncAutoProfileActiveProfile(
  profile: number,
  isManual: boolean
): Promise<void> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('auto_profile_sync_active_profile', { profile, isManual });
    } catch {
      // ignore
    }
    return;
  }
  if (isHelperConnected()) {
    try {
      await helperPost('/api/auto-profile/sync-profile', { profile, isManual });
    } catch {
      // ignore
    }
  }
}

export async function listRunningApps(): Promise<RunningAppInfo[]> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<RunningAppInfo[]>('auto_profile_list_running_apps');
    } catch {
      return [];
    }
  }
  if (isHelperConnected()) {
    try {
      return await helperGet<RunningAppInfo[]>('/api/auto-profile/running-apps');
    } catch {
      return [];
    }
  }
  return [];
}

export async function scanInstalledGames(): Promise<InstalledGameInfo[]> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<InstalledGameInfo[]>('auto_profile_scan_installed_games');
    } catch {
      return [];
    }
  }
  if (isHelperConnected()) {
    try {
      return await helperGet<InstalledGameInfo[]>('/api/auto-profile/installed-games');
    } catch {
      return [];
    }
  }
  return [];
}

export async function browseExecutableDialog(): Promise<RunningAppInfo | null> {
  if (isTauriDesktop()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<RunningAppInfo | null>('auto_profile_browse_exe');
  }
  if (isHelperConnected()) {
    return await helperPost<RunningAppInfo | null>('/api/auto-profile/browse-exe');
  }
  return null;
}

export async function browseFolderDialog(): Promise<FolderPickInfo | null> {
  if (isTauriDesktop()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<FolderPickInfo | null>('auto_profile_browse_folder');
  }
  if (isHelperConnected()) {
    return await helperPost<FolderPickInfo | null>('/api/auto-profile/browse-folder');
  }
  return null;
}

export async function listenAutoProfileSwitch(
  cb: (ev: AutoProfileSwitchEvent) => void
): Promise<() => void> {
  if (isTauriDesktop()) {
    try {
      const { listen } = await import('@tauri-apps/api/event');
      return await listen<AutoProfileSwitchEvent>('auto-profile-switch', (ev) => {
        if (ev.payload && typeof ev.payload.profile === 'number') {
          cb(ev.payload);
        }
      });
    } catch {
      return () => {};
    }
  }
  if (isHelperConnected()) {
    return onHelperEvent<AutoProfileSwitchEvent>('auto-profile-switch', (payload) => {
      if (payload && typeof payload.profile === 'number') {
        cb(payload);
      }
    });
  }
  return () => {};
}

export interface HidConnectOptions {
  filters?: { vid: number; pid: number }[];
  allowedDevIds?: number[];
  targetPath?: string;
}

export interface HidTransactRequest {
  data: Uint8Array<ArrayBuffer>;
  waitMs: number;
  expectEchoCmd?: number | null;
}

export interface HidLink {
  readonly isOpen: boolean;
  readonly productName: string;
  readonly hasTelemetry: boolean;
  readonly vid?: number;
  readonly pid?: number;
  readonly devId?: number;
  readonly connectionType?: ConnectionType;
  readonly initialBattery?: number | null;
  readonly batterySource?: WirelessBatterySource;
  open(onReport5: (bytes: Uint8Array) => void, opts?: HidConnectOptions): Promise<void>;
  setReportHandler?(onReport5: (bytes: Uint8Array) => void): void;
  setRawInputHandler?(onInput: (reportId: number, bytes: Uint8Array) => void): void;
  ensureTelemetry(onReport5: (bytes: Uint8Array) => void): Promise<void>;
  sendFeatureReport(reportId: number, data: Uint8Array<ArrayBuffer>): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<Uint8Array>;
  sendOutputReport?(reportId: number, data: Uint8Array<ArrayBuffer>): Promise<void>;
  transactFeatureReport?(
    reportId: number,
    data: Uint8Array<ArrayBuffer>,
    waitMs: number,
    expectEchoCmd?: number | null
  ): Promise<Uint8Array>;
  transactFeatureBatch?(
    reportId: number,
    requests: HidTransactRequest[]
  ): Promise<Uint8Array[]>;
  sendFeatureBatch?(
    reportId: number,
    packets: Uint8Array<ArrayBuffer>[],
    interDelayMs: number,
    finalDelayMs: number
  ): Promise<void>;
  close(): Promise<void>;
}

interface TauriConnectResult {
  productName: string;
  hasTelemetry: boolean;
  vid?: number;
  pid?: number;
  devId?: number;
  connectionType?: ConnectionType;
  battery?: number | null;
}

interface TauriInputReportPayload {
  reportId: number;
  data: number[];
}

export function createTauriHidLink(
  telemetryReportId: number,
  defaultOpts?: HidConnectOptions
): HidLink {
  let opened = false;
  let productName = '';
  let hasTelemetry = false;
  let vid: number | undefined;
  let pid: number | undefined;
  let devId: number | undefined;
  let connectionType: ConnectionType | undefined;
  let initialBattery: number | null | undefined;
  let reportHandler: (bytes: Uint8Array) => void = () => {};
  let rawInputHandler: ((reportId: number, bytes: Uint8Array) => void) | null = null;
  let unlisten: (() => void) | null = null;
  let invokeCached: typeof import('@tauri-apps/api/core').invoke | null = null;

  const getInvoke = async () => {
    if (!invokeCached) {
      const mod = await import('@tauri-apps/api/core');
      invokeCached = mod.invoke;
    }
    return invokeCached;
  };

  return {
    get isOpen() {
      return opened;
    },
    get productName() {
      return productName;
    },
    get hasTelemetry() {
      return hasTelemetry;
    },
    get vid() {
      return vid;
    },
    get pid() {
      return pid;
    },
    get devId() {
      return devId;
    },
    get connectionType() {
      return connectionType;
    },
    get initialBattery() {
      return initialBattery;
    },

    setReportHandler(onReport5) {
      reportHandler = onReport5;
    },

    setRawInputHandler(onInput) {
      rawInputHandler = onInput;
    },

    async open(onReport5, opts) {
      const invoke = await getInvoke();
      const { listen } = await import('@tauri-apps/api/event');

      if (unlisten) {
        unlisten();
        unlisten = null;
      }

      reportHandler = onReport5;
      unlisten = await listen<TauriInputReportPayload>('hid-input-report', (event) => {
        const bytes = new Uint8Array(event.payload.data);
        if (rawInputHandler) {
          rawInputHandler(event.payload.reportId, bytes);
        }
        if (event.payload.reportId === telemetryReportId) {
          reportHandler(bytes);
        }
      });

      const mergedOpts = opts ?? defaultOpts;
      try {
        const res = await invoke<TauriConnectResult>('hid_connect', {
          filters: mergedOpts?.filters ?? null,
          allowedDevIds: mergedOpts?.allowedDevIds ?? null,
          targetPath: mergedOpts?.targetPath ?? null,
        });
        productName = res.productName ?? '';
        hasTelemetry = !!res.hasTelemetry;
        vid = res.vid;
        pid = res.pid;
        devId = res.devId;
        connectionType = res.connectionType ?? 'usb';
        initialBattery = res.battery ?? null;
        opened = true;
      } catch (err) {
        if (unlisten) {
          unlisten();
          unlisten = null;
        }
        opened = false;
        throw new Error(typeof err === 'string' ? err : err instanceof Error ? err.message : String(err));
      }
    },

    async ensureTelemetry() {
      // Telemetry interface (0xFFFF:0x01) is opened automatically in hid_connect on Desktop
    },

    async sendFeatureReport(reportId, data) {
      const invoke = await getInvoke();
      await invoke('hid_send_feature', {
        reportId,
        data: Array.from(data),
      });
    },

    async sendOutputReport(reportId, data) {
      const invoke = await getInvoke();
      await invoke('hid_send_output', {
        reportId,
        data: Array.from(data),
      });
    },

    async receiveFeatureReport(reportId) {
      const invoke = await getInvoke();
      const bytes = await invoke<number[]>('hid_get_feature', { reportId });
      return new Uint8Array(bytes);
    },

    async transactFeatureReport(reportId, data, waitMs, expectEchoCmd) {
      const invoke = await getInvoke();
      const bytes = await invoke<number[]>('hid_transact', {
        reportId,
        data: Array.from(data),
        waitMs,
        expectEchoCmd: expectEchoCmd ?? null,
      });
      return new Uint8Array(bytes);
    },

    async transactFeatureBatch(reportId, requests) {
      const invoke = await getInvoke();
      const responses = await invoke<number[][]>('hid_transact_batch', {
        reportId,
        requests: requests.map((r) => ({
          data: Array.from(r.data),
          waitMs: r.waitMs,
          expectEchoCmd: r.expectEchoCmd ?? null,
        })),
      });
      return responses.map((b) => new Uint8Array(b));
    },

    async sendFeatureBatch(reportId, packets, interDelayMs, finalDelayMs) {
      const invoke = await getInvoke();
      await invoke('hid_send_feature_batch', {
        reportId,
        packets: packets.map((p) => Array.from(p)),
        interDelayMs,
        finalDelayMs,
      });
    },

    async close() {
      if (unlisten) {
        unlisten();
        unlisten = null;
      }
      opened = false;
      hasTelemetry = false;
      try {
        const invoke = await getInvoke();
        await invoke('hid_disconnect');
      } catch {
        // ignore disconnect errors
      }
    },
  };
}

export async function saveJsonFileDialog(
  defaultName: string,
  contents: string,
): Promise<'saved' | 'cancelled' | 'unsupported'> {
  if (isTauriDesktop()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const saved = await invoke<boolean>('save_json_file_dialog', {
      defaultName,
      contents,
    });
    return saved ? 'saved' : 'cancelled';
  }

  const picker = (
    window as unknown as {
      showSaveFilePicker?: (opts: {
        suggestedName?: string;
        startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
        types?: Array<{ description?: string; accept: Record<string, string[]> }>;
      }) => Promise<{
        createWritable: () => Promise<{
          write: (data: string) => Promise<void>;
          close: () => Promise<void>;
        }>;
      }>;
    }
  ).showSaveFilePicker;

  if (typeof picker === 'function') {
    try {
      const handle = await picker({
        suggestedName: defaultName,
        startIn: 'desktop',
        types: [
          {
            description: 'Gauss Profile JSON',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(contents);
      await writable.close();
      return 'saved';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }

  return 'unsupported';
}

/** Load or replace one model's lighting settings in the shared Desktop/Helper store. */
export async function nativeProfileLighting(deviceId: number, data?: unknown): Promise<unknown> {
  const request = { deviceId, data };
  if (isTauriDesktop()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke('profile_lighting', { request });
  }
  return helperPost('/api/profile-lighting', request);
}

export async function loadProfileLibraryNative(): Promise<string | null> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<string | null>('profile_library_load');
    } catch {
      return null;
    }
  }
  if (isHelperConnected()) {
    try {
      const res = await helperGet<{ json: string | null }>('/api/profile-library');
      return res?.json ?? null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function saveProfileLibraryNative(json: string): Promise<boolean> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('profile_library_save', { json });
      return true;
    } catch {
      return false;
    }
  }
  if (isHelperConnected()) {
    try {
      await helperPost('/api/profile-library', { json });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function loadProfileIndicatorNative(): Promise<string | null> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<string | null>('profile_indicator_load');
    } catch {
      return null;
    }
  }
  if (isHelperConnected()) {
    try {
      const res = await helperGet<{ json: string | null }>('/api/profile-indicator');
      return res?.json ?? null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function saveProfileIndicatorNative(json: string): Promise<boolean> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('profile_indicator_save', { json });
      return true;
    } catch {
      return false;
    }
  }
  if (isHelperConnected()) {
    try {
      await helperPost('/api/profile-indicator', { json });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function syncNativeProfileIndicator(payload: unknown): Promise<boolean> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('sync_profile_indicator', { payload });
      return true;
    } catch {
      return false;
    }
  }
  if (isHelperConnected()) {
    try {
      await helperPost('/api/profile-indicator-sync', payload);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export const syncHelperProfileIndicator = syncNativeProfileIndicator;

export async function loadLightingGalleryNative(): Promise<string | null> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<string | null>('lighting_gallery_load');
    } catch {
      return null;
    }
  }
  if (isHelperConnected()) {
    try {
      const res = await helperGet<{ json: string | null }>('/api/lighting-gallery');
      return res?.json ?? null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function saveLightingGalleryNative(json: string): Promise<boolean> {
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('lighting_gallery_save', { json });
      return true;
    } catch {
      return false;
    }
  }
  if (isHelperConnected()) {
    try {
      await helperPost('/api/lighting-gallery', { json });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
