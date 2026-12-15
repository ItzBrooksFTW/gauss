import type { HidConnectOptions, HidLink, HidTransactRequest } from './desktopHid';

export const HELPER_BASE = 'http://127.0.0.1:47629';
export const HELPER_URI = 'gauss-helper://start';

export type HelperPhase = 'checking' | 'launching' | 'connected' | 'unavailable';

export interface HelperHealth {
  ok: boolean;
  name: string;
  version: string;
  hidOpen: boolean;
  gamepadEnabled: boolean;
  knobFilterEnabled: boolean;
}

type StatusCb = (connected: boolean) => void;
type PhaseCb = (phase: HelperPhase) => void;
type EventCb = (payload: unknown) => void;

const webClientId: string = (() => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `web-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
})();

let helperConnected = false;
let helperVersion: string | null = null;
let helperPhase: HelperPhase = isTauri() || !isWindowsBrowser() ? 'unavailable' : 'checking';
let desktopDetected = false;
let desktopPresenceCtrl: AbortController | null = null;
let eventSource: EventSource | null = null;
let monitorStarted = false;
let launchInFlight: Promise<boolean> | null = null;
let launchSeq = 0;
let launchWake: (() => void) | null = null;
let restartReconnectTimer: number | null = null;
let expectingHelperRestart = false;

const statusListeners = new Set<StatusCb>();
const phaseListeners = new Set<PhaseCb>();
const desktopListeners = new Set<StatusCb>();
const eventListeners = new Map<string, Set<EventCb>>();

type LocalNetworkRequestInit = RequestInit & {
  targetAddressSpace?: 'loopback' | 'local' | 'private' | 'public';
};

type LnaPermissionState = 'granted' | 'denied' | 'prompt' | 'unknown';

const SUPPORTS_LOOPBACK_TARGET_SPACE: boolean = (() => {
  if (typeof Request === 'undefined') return false;
  try {
    new Request('http://127.0.0.1/', {
      targetAddressSpace: 'loopback',
    } as RequestInit);
    return true;
  } catch {
    return false;
  }
})();

let lnaPermissionStatus: PermissionStatus | null = null;
let lnaPermissionState: LnaPermissionState = 'unknown';
let lnaProbePromise: Promise<LnaPermissionState> | null = null;

function helperFetch(path: string, init: LocalNetworkRequestInit = {}): Promise<Response> {
  if (SUPPORTS_LOOPBACK_TARGET_SPACE) {
    return fetch(`${HELPER_BASE}${path}`, {
      ...init,
      targetAddressSpace: 'loopback',
    } as RequestInit);
  }
  return fetch(`${HELPER_BASE}${path}`, init);
}

async function getLocalNetworkAccessState(): Promise<LnaPermissionState> {
  if (lnaPermissionStatus) {
    lnaPermissionState = lnaPermissionStatus.state as LnaPermissionState;
    return lnaPermissionState;
  }
  if (lnaProbePromise) return lnaProbePromise;
  if (
    typeof navigator === 'undefined' ||
    !navigator.permissions ||
    typeof navigator.permissions.query !== 'function'
  ) {
    return 'unknown';
  }
  lnaProbePromise = navigator.permissions
    .query({ name: 'loopback-network' as PermissionName })
    .then((status) => {
      lnaPermissionStatus = status;
      lnaPermissionState = status.state as LnaPermissionState;
      status.onchange = () => {
        const prev = lnaPermissionState;
        lnaPermissionState = status.state as LnaPermissionState;
        if (prev !== 'granted' && lnaPermissionState === 'granted' && !helperConnected) {
          void probeHelper(600);
        } else if (lnaPermissionState === 'denied') {
          setDesktopDetected(false);
          setConnected(false);
        }
      };
      return lnaPermissionState;
    })
    .catch(() => 'unknown' as const)
    .finally(() => {
      lnaProbePromise = null;
    });
  return lnaProbePromise;
}

function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function isWindowsBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Windows/i.test(navigator.userAgent);
}

function setPhase(next: HelperPhase) {
  if (helperPhase === next) return;
  helperPhase = next;
  for (const cb of phaseListeners) cb(next);
}

function closeDesktopPresenceStream() {
  if (desktopPresenceCtrl) {
    desktopPresenceCtrl.abort();
    desktopPresenceCtrl = null;
  }
}

/**
 * Holds a zero-CPU HTTP/SSE presence stream to Gauss Desktop while both instances are open.
 * When this browser tab closes (or enters bfcache), the OS closes the TCP socket immediately so
 * Desktop dismisses its conflict overlay in <50ms; conversely, when Desktop exits, the stream
 * ends immediately so the Web App auto-dismisses its conflict overlay too.
 */
function ensureDesktopPresenceStream() {
  if (desktopPresenceCtrl || isTauri() || typeof fetch === 'undefined') return;
  const ctrl = new AbortController();
  desktopPresenceCtrl = ctrl;
  const path = `/api/web-presence?id=${encodeURIComponent(webClientId)}`;
  void (async () => {
    let streamEstablished = false;
    try {
      const res = await helperFetch(path, {
        method: 'GET',
        signal: ctrl.signal,
        cache: 'no-store',
      });
      if (!res.ok || !res.body) {
        return;
      }
      streamEstablished = true;
      const reader = res.body.getReader();
      while (!ctrl.signal.aborted) {
        const { done } = await reader.read();
        if (done) break;
      }
    } catch {
      // Aborted on tab close/bfcache or Desktop App exited
    } finally {
      if (desktopPresenceCtrl === ctrl) {
        desktopPresenceCtrl = null;
      }
      if (streamEstablished && !ctrl.signal.aborted && desktopDetected) {
        void probeHelper(500);
      }
    }
  })();
}

function setDesktopDetected(next: boolean) {
  if (next) {
    ensureDesktopPresenceStream();
  } else {
    closeDesktopPresenceStream();
  }
  if (desktopDetected === next) return;
  desktopDetected = next;
  for (const cb of desktopListeners) cb(next);
}

function setConnected(next: boolean, version: string | null = null) {
  const changed = helperConnected !== next || helperVersion !== version;
  helperConnected = next;
  helperVersion = next ? version : null;

  if (next) {
    setPhase('connected');
    ensureEventSource();
  } else {
    closeEventSource();
    if (helperPhase === 'connected') {
      setPhase('unavailable');
    }
  }

  if (changed) {
    for (const cb of statusListeners) cb(next);
  }
}

function triggerHelperUri(): void {
  if (typeof document === 'undefined' || !isWindowsBrowser()) return;
  // Never navigate the current tab (_self) to a custom protocol URI — browsers may close
  // the tab once the external protocol handoff completes. Launch in a separate context
  // instead, falling back to a hidden iframe if popups are blocked.
  try {
    const popup = window.open(HELPER_URI, '_blank');
    if (popup) {
      try {
        popup.opener = null;
      } catch {
        // ignore
      }
      return;
    }
  } catch {
    // fall through to iframe fallback
  }
  try {
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    iframe.setAttribute('aria-hidden', 'true');
    iframe.src = HELPER_URI;
    document.body.appendChild(iframe);
    window.setTimeout(() => {
      try {
        iframe.remove();
      } catch {
        // ignore
      }
    }, 1500);
  } catch {
    // ignore
  }
}

function stopRestartReconnectWatcher() {
  expectingHelperRestart = false;
  if (restartReconnectTimer !== null) {
    window.clearTimeout(restartReconnectTimer);
    restartReconnectTimer = null;
  }
}

/**
 * Bounded reconnect watcher used ONLY when Helper explicitly announces `phase: 'restarting'`
 * after an in-app update, so the Web App reconnects within ~1s with zero idle polling afterward.
 */
function startRestartReconnectWatcher() {
  stopRestartReconnectWatcher();
  expectingHelperRestart = true;
  const deadline = Date.now() + 15_000;
  const poll = async () => {
    if (!expectingHelperRestart || Date.now() > deadline) {
      stopRestartReconnectWatcher();
      return;
    }
    const ok = await probeHelper(500);
    if (ok) {
      stopRestartReconnectWatcher();
      return;
    }
    if (expectingHelperRestart && Date.now() <= deadline) {
      restartReconnectTimer = window.setTimeout(() => {
        void poll();
      }, 500);
    } else {
      stopRestartReconnectWatcher();
    }
  };
  restartReconnectTimer = window.setTimeout(() => {
    void poll();
  }, 600);
}

function dispatchSse(eventName: string, rawData: string) {
  let parsed: unknown = rawData;
  try {
    parsed = JSON.parse(rawData);
  } catch {
    // keep raw string
  }
  if (
    eventName === 'helper-update-status' &&
    parsed &&
    typeof parsed === 'object' &&
    (parsed as { phase?: string }).phase === 'restarting'
  ) {
    startRestartReconnectWatcher();
  }
  const set = eventListeners.get(eventName);
  if (!set || set.size === 0) return;
  for (const cb of set) cb(parsed);
}

const SSE_EVENTS = [
  'hid-input-report',
  'tray-gamepad-toggle',
  'tray-knob-filter-changed',
  'tray-switch-profile',
  'gamepad-hotkey-pressed',
  'helper-update-status',
  'auto-profile-switch',
];

function ensureEventSource() {
  if (eventSource || typeof EventSource === 'undefined' || isTauri()) return;
  try {
    const es = new EventSource(`${HELPER_BASE}/events`);
    for (const evName of SSE_EVENTS) {
      es.addEventListener(evName, (ev) => {
        dispatchSse(evName, (ev as MessageEvent).data);
      });
    }
    es.onerror = () => {
      // Re-verify health if stream drops (helper may have exited)
      void probeHelper(600);
    };
    eventSource = es;
  } catch {
    eventSource = null;
  }
}

function closeEventSource() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

export function isHelperConnected(): boolean {
  return !isTauri() && helperConnected;
}

export function getHelperPhase(): HelperPhase {
  return isTauri() || !isWindowsBrowser() ? 'unavailable' : helperPhase;
}

export function getHelperVersion(): string | null {
  return helperConnected ? helperVersion : null;
}

export function isDesktopAppDetected(): boolean {
  return !isTauri() && desktopDetected;
}

export function subscribeDesktopDetected(cb: StatusCb): () => void {
  desktopListeners.add(cb);
  return () => desktopListeners.delete(cb);
}

export function subscribeHelperStatus(cb: StatusCb): () => void {
  statusListeners.add(cb);
  return () => statusListeners.delete(cb);
}

export function subscribeHelperPhase(cb: PhaseCb): () => void {
  phaseListeners.add(cb);
  return () => phaseListeners.delete(cb);
}

export function onHelperEvent<T = unknown>(eventName: string, cb: (payload: T) => void): () => void {
  let set = eventListeners.get(eventName);
  if (!set) {
    set = new Set();
    eventListeners.set(eventName, set);
  }
  const wrapped = cb as EventCb;
  set.add(wrapped);
  if (helperConnected) ensureEventSource();
  return () => {
    set?.delete(wrapped);
  };
}

export async function probeHelper(timeoutMs = 700): Promise<boolean> {
  if (isTauri() || !isWindowsBrowser() || typeof fetch === 'undefined') return false;
  if ((await getLocalNetworkAccessState()) === 'denied') {
    setDesktopDetected(false);
    setConnected(false);
    return false;
  }
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await helperFetch(
      `/api/health?client=web&id=${encodeURIComponent(webClientId)}`,
      {
        method: 'GET',
        signal: ctrl.signal,
        cache: 'no-store',
      },
    );
    if (!res.ok) {
      setDesktopDetected(false);
      setConnected(false);
      return false;
    }
    const data = (await res.json()) as Partial<HelperHealth>;
    if (data?.ok && data.name === 'gauss-desktop') {
      setDesktopDetected(true);
      setConnected(false);
      setPhase('unavailable');
      return false;
    }
    if (data?.ok && data.name === 'gauss-helper') {
      setDesktopDetected(false);
      setConnected(true, data.version ?? '2.0.6');
      return true;
    }
    setDesktopDetected(false);
    setConnected(false);
    return false;
  } catch {
    setDesktopDetected(false);
    setConnected(false);
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

function waitForNextPoll(ms: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    let timer = 0;
    const startedAt = Date.now();
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onWake);
      if (launchWake === onWake) launchWake = null;
      resolve();
    };
    const onWake = () => {
      if (settled) return;
      const elapsed = Date.now() - startedAt;
      if (elapsed >= 400) {
        finish();
      } else {
        if (timer) window.clearTimeout(timer);
        timer = window.setTimeout(finish, 400 - elapsed);
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') onWake();
    };
    launchWake = onWake;
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onWake);
    if (document.visibilityState !== 'hidden') {
      timer = window.setTimeout(finish, ms);
    }
  });
}

/**
 * Cancels an in-progress `tryLaunchHelper()` wait and returns the UI to Web-only mode.
 */
export function cancelLaunchHelper(): void {
  launchSeq++;
  launchInFlight = null;
  launchWake?.();
  if (!helperConnected) {
    setPhase('unavailable');
  }
}

/**
 * Attempts to launch an installed Gauss Helper via `gauss-helper://start` and waits
 * until `127.0.0.1:47629/api/health` responds or the user cancels.
 */
export function tryLaunchHelper(): Promise<boolean> {
  if (isTauri() || typeof window === 'undefined' || !isWindowsBrowser()) {
    return Promise.resolve(false);
  }
  if (helperConnected) {
    setPhase('connected');
    return Promise.resolve(true);
  }
  if (launchInFlight) return launchInFlight;

  const seq = ++launchSeq;
  launchInFlight = (async () => {
    if ((await getLocalNetworkAccessState()) === 'denied') {
      setPhase('unavailable');
      return false;
    }
    setPhase('checking');
    if (await probeHelper(450)) {
      return true;
    }
    if (desktopDetected || seq !== launchSeq) {
      return false;
    }

    setPhase('launching');
    triggerHelperUri();
    const deadline = Date.now() + 12_000;
    const pollDelaysMs = [750, 1000, 1250, 1500, 2000];
    let attempt = 0;
    while (seq === launchSeq && !helperConnected && !desktopDetected && Date.now() < deadline) {
      const waitMs = pollDelaysMs[Math.min(attempt, pollDelaysMs.length - 1)];
      attempt++;
      await waitForNextPoll(waitMs);
      if (seq !== launchSeq || desktopDetected) break;
      if (document.visibilityState === 'hidden') continue;
      if (await probeHelper(450)) {
        return true;
      }
    }

    if (seq === launchSeq && !helperConnected) {
      setPhase('unavailable');
    }
    return helperConnected;
  })().finally(() => {
    if (seq === launchSeq) {
      launchInFlight = null;
    }
  });

  return launchInFlight;
}

export function startHelperMonitor(): void {
  if (monitorStarted || isTauri() || typeof window === 'undefined') return;
  monitorStarted = true;
  if (!isWindowsBrowser()) {
    setPhase('unavailable');
    return;
  }
  // On initial page load, only auto-probe when loopback permission is already granted
  // (or unsupported/unknown) so Web-only visitors never trigger unsolicited LNA prompts/issues.
  void (async () => {
    const lna = await getLocalNetworkAccessState();
    if (lna === 'denied' || lna === 'prompt') {
      setPhase('unavailable');
      return;
    }
    setPhase('checking');
    const ok = await probeHelper(500);
    if (!ok && !launchInFlight && !helperConnected) {
      setPhase('unavailable');
    }
  })();
  const handleReturnToTab = () => {
    if (launchInFlight) {
      launchWake?.();
      return;
    }
    // Only re-probe on tab/window focus if a local Gauss process was already confirmed running
    // (skip when a live Desktop presence stream is already open so focusing the tab to close it
    // does not fire a redundant /api/health touch).
    if (helperConnected || (desktopDetected && !desktopPresenceCtrl)) {
      void probeHelper(700);
    }
  };
  window.addEventListener('focus', handleReturnToTab);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      handleReturnToTab();
    }
  });
  window.addEventListener('pagehide', () => {
    if (!desktopDetected) return;
    closeDesktopPresenceStream();
    const leavePath = `/api/web-leave?id=${encodeURIComponent(webClientId)}`;
    try {
      if (typeof fetch !== 'undefined') {
        void helperFetch(leavePath, { method: 'POST', keepalive: true }).catch(() => {});
      } else if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon(`${HELPER_BASE}${leavePath}`);
      }
    } catch {
      // ignore
    }
  });
  window.addEventListener('pageshow', (ev) => {
    if (ev.persisted && (helperConnected || desktopDetected)) {
      void probeHelper(700);
    }
  });
}

export async function helperGet<T>(path: string): Promise<T> {
  const res = await helperFetch(path, {
    method: 'GET',
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(json?.error || `Gauss Helper error (${res.status})`);
  }
  return json;
}

export async function helperPost<T = { ok: boolean }>(path: string, body?: unknown): Promise<T> {
  const res = await helperFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : '{}',
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(json?.error || `Gauss Helper error (${res.status})`);
  }
  return json;
}

interface HelperConnectResult {
  productName: string;
  hasTelemetry: boolean;
  vid?: number;
  pid?: number;
  devId?: number;
  connectionType?: 'usb' | '24g' | 'bt';
  battery?: number | null;
}

interface HelperInputReportPayload {
  reportId: number;
  data: number[];
}

export function createHelperHidLink(
  telemetryReportId: number,
  defaultOpts?: HidConnectOptions
): HidLink {
  let opened = false;
  let productName = '';
  let hasTelemetry = false;
  let vid: number | undefined;
  let pid: number | undefined;
  let devId: number | undefined;
  let connectionType: 'usb' | '24g' | 'bt' | undefined;
  let initialBattery: number | null | undefined;
  let reportHandler: (bytes: Uint8Array) => void = () => {};
  let rawInputHandler: ((reportId: number, bytes: Uint8Array) => void) | null = null;
  let unsub: (() => void) | null = null;

  return {
    get isOpen() {
      return opened && helperConnected;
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
      if (unsub) {
        unsub();
        unsub = null;
      }
      reportHandler = onReport5;
      ensureEventSource();
      unsub = onHelperEvent<HelperInputReportPayload>('hid-input-report', (payload) => {
        if (!payload) return;
        const bytes = new Uint8Array(payload.data);
        if (rawInputHandler) {
          rawInputHandler(payload.reportId, bytes);
        }
        if (payload.reportId === telemetryReportId) {
          reportHandler(bytes);
        }
      });

      const mergedOpts = opts ?? defaultOpts;
      try {
        const res = await helperPost<HelperConnectResult>('/api/hid/connect', {
          filters: mergedOpts?.filters ?? undefined,
          allowedDevIds: mergedOpts?.allowedDevIds ?? undefined,
          targetPath: mergedOpts?.targetPath ?? undefined,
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
        if (unsub) {
          unsub();
          unsub = null;
        }
        opened = false;
        throw err instanceof Error ? err : new Error(String(err));
      }
    },

    async ensureTelemetry() {
      // Telemetry interface is opened automatically by Gauss Helper
    },

    async sendFeatureReport(reportId, data) {
      await helperPost('/api/hid/send', {
        reportId,
        data: Array.from(data),
      });
    },

    async sendOutputReport(reportId, data) {
      await helperPost('/api/hid/output', {
        reportId,
        data: Array.from(data),
      });
    },

    async receiveFeatureReport(reportId) {
      const res = await helperPost<{ data: number[] }>('/api/hid/get', { reportId });
      return new Uint8Array(res.data);
    },

    async transactFeatureReport(reportId, data, waitMs, expectEchoCmd) {
      const res = await helperPost<{ data: number[] }>('/api/hid/transact', {
        reportId,
        data: Array.from(data),
        waitMs,
        expectEchoCmd: expectEchoCmd ?? null,
      });
      return new Uint8Array(res.data);
    },

    async transactFeatureBatch(reportId, requests: HidTransactRequest[]) {
      const res = await helperPost<{ responses: number[][] }>('/api/hid/transact-batch', {
        reportId,
        requests: requests.map((r) => ({
          data: Array.from(r.data),
          waitMs: r.waitMs,
          expectEchoCmd: r.expectEchoCmd ?? null,
        })),
      });
      return res.responses.map((b) => new Uint8Array(b));
    },

    async sendFeatureBatch(reportId, packets, interDelayMs, finalDelayMs) {
      await helperPost('/api/hid/send-batch', {
        reportId,
        packets: packets.map((p) => Array.from(p)),
        interDelayMs,
        finalDelayMs,
      });
    },

    async close() {
      if (unsub) {
        unsub();
        unsub = null;
      }
      opened = false;
      hasTelemetry = false;
      try {
        await helperPost('/api/hid/disconnect');
      } catch {
        // ignore disconnect errors
      }
    },
  };
}
