import React, { useState } from 'react';
import {
  Bug,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  Globe,
  HardDrive,
  Keyboard,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { POLLING_RATES } from '../data/ukIsoLayout';
import {
  GAUSS_INSTALLER_URL,
  GAUSS_RELEASES_URL,
  getHelperVersion,
  isHelperConnected,
  isTauriDesktop,
  type AppUpdateSnapshot,
} from '../protocol/desktopHid';
import type { KeyboardSnapshot } from '../protocol/types';
import { buildGitHubIssueUrl } from '../utils/githubIssue';
import {
  formatBinaryCheckErrorBadge,
  formatBinaryCheckErrorDetail,
  refreshToUpdateWebApp,
  type AllUpdatesStatus,
} from '../protocol/updateChecker';

declare const __APP_VERSION__: string;

export function GaussMark({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <path
        d="M23.5 10.8A9.5 9.5 0 1 0 25.5 16.5H16.5"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="16.5" r="2.2" fill="currentColor" opacity="0.9" />
      <path
        d="M16 4.5V7M16 25.5V28"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        opacity="0.45"
      />
    </svg>
  );
}

interface AboutPanelProps {
  snapshot: KeyboardSnapshot;
  isSimulator: boolean;
  osLayoutLabel: string;
  webHidSupported: boolean;
  updateStatus: AllUpdatesStatus | null;
  checkingUpdate: boolean;
  onCheckUpdates: (force?: boolean) => Promise<void>;
  binaryUpdateProgress: AppUpdateSnapshot | null;
  onInstallDesktopUpdate: () => Promise<void>;
  onOpenChangelog: () => void;
}

const FEATURES = [
  'Per-Key Actuation (0.10–4.00 mm)',
  'Continuous Rapid Trigger',
  'SOCD (Opposing Key Priority)',
  'DKS · Mod-Tap · Toggle',
  'Analog Gamepad Mode (Xbox 360)',
  'Snappy Joystick & Analog SOCD',
  'Rotary Knob 2:1 Click Filter',
  'Base / Fn1 / Fn2 + Rotary Knob',
  '16 Onboard Hardware Macros',
  'Per-Key RGB Painter',
  'Guided Hall Calibration',
  'Performance Health Diagnostics',
  'Batched Native HID (Gauss Helper)',
  'Custom Dark Tray Popup & OSD',
];

export const AboutPanel: React.FC<AboutPanelProps> = ({
  snapshot,
  isSimulator,
  osLayoutLabel,
  webHidSupported,
  updateStatus,
  checkingUpdate,
  onCheckUpdates,
  binaryUpdateProgress,
  onInstallDesktopUpdate,
  onOpenChangelog,
}) => {
  const [copied, setCopied] = useState(false);

  const appVersion = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '2.0.3';
  const isDesktop = isTauriDesktop();
  const helperActive = !isDesktop && isHelperConnected();
  const helperVer = helperActive ? getHelperVersion() : null;
  const pollDef = POLLING_RATES.find((p) => p.code === snapshot.settings.pollingRateCode);
  const supportsPollingRate = snapshot.info.capabilities?.supportsPollingRate !== false;
  const connType = snapshot.info.connectionType ?? 'usb';
  const connTypeLabel = connType === 'bt' ? 'Bluetooth' : connType === '24g' ? '2.4 GHz' : 'USB';
  const pollingDisplay = !supportsPollingRate
    ? 'Fixed'
    : connType === 'bt'
      ? 'Bluetooth'
      : pollDef?.short ?? '—';
  const isBinaryUpdating =
    binaryUpdateProgress?.phase === 'checking' ||
    binaryUpdateProgress?.phase === 'downloading' ||
    binaryUpdateProgress?.phase === 'verifying' ||
    binaryUpdateProgress?.phase === 'installing' ||
    binaryUpdateProgress?.phase === 'restarting';
  const binaryUpdateErr =
    binaryUpdateProgress?.phase === 'error' ? binaryUpdateProgress.error : null;

  const handleCopyInfo = async () => {
    const lines = [
      `Gauss v${appVersion} (${
        isDesktop
          ? 'Desktop App'
          : helperActive
            ? `Web + Gauss Helper v${helperVer ?? '?'}`
            : 'Web App'
      })`,
      `Device: ${snapshot.info.productName} (ID ${snapshot.info.deviceId})`,
      `Protocol: ${snapshot.info.protocolType} | Link: ${connTypeLabel}`,
      `Connection: ${
        isSimulator
          ? 'Demo Mode'
          : isDesktop
            ? 'Native HID (Desktop)'
            : helperActive
              ? 'Native HID (Gauss Helper)'
              : 'WebHID Direct'
      }`,
      `Firmware: ${snapshot.info.firmwareVersion}`,
      `Profile: P${snapshot.settings.profile + 1} | OS Mode: ${snapshot.settings.osMode.toUpperCase()}`,
      `Polling Rate: ${!supportsPollingRate ? 'Fixed' : pollDef ? `${pollDef.label} (${pollDef.ms})` : 'Unknown'}`,
      `Keyboard Layout: ${osLayoutLabel}`,
      `Runtime: ${typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown'}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Brand Header */}
      <div className="rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="animate-hero-glow flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-amber-500/40 bg-gradient-to-br from-amber-500/20 to-amber-700/5">
              <GaussMark className="h-8 w-8 text-amber-400" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight text-zinc-100">Gauss</h2>
                <span className="rounded-full border border-amber-500/35 bg-amber-500/12 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                  v{appVersion}
                </span>
                {helperActive && helperVer && (
                  <span className="rounded-full border border-teal-500/35 bg-teal-500/12 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-teal-300">
                    Helper v{helperVer}
                  </span>
                )}
              </div>
              <p className="mt-1 max-w-md text-xs text-zinc-400">
                Unofficial, independent open-source Hall-effect keyboard configurator for supported
                Akko &amp; MonsGeek HE keyboards — available as a zero-install WebHID app, with an
                optional lightweight Windows Helper companion or standalone Desktop App.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://github.com/ItzBrooksFTW/gauss"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-semibold text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
            >
              GitHub <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href={buildGitHubIssueUrl({
                info: snapshot.info,
                isSimulator,
                isDesktop,
                helperActive,
              })}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:border-amber-400/70 hover:bg-amber-500/20 hover:text-amber-100"
            >
              <Bug className="h-3.5 w-3.5" /> Report Issue <ExternalLink className="h-3 w-3 opacity-75" />
            </a>
            <button
              type="button"
              onClick={handleCopyInfo}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition hover:border-amber-400/70 hover:text-amber-200 active:scale-[0.98]"
            >
              {copied ? (
                <>
                  <ClipboardCheck className="h-3.5 w-3.5 text-emerald-400" /> Copied Info
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy System Info
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Updates & Companion Version Card */}
      <div className="space-y-3 rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">
                {isDesktop
                  ? 'Desktop App Updates'
                  : helperActive
                    ? 'Web App & Gauss Helper Updates'
                    : 'Web App Updates & Windows Installer'}
              </h3>
              {updateStatus?.web?.hasUpdate && (
                <span className="rounded-full border border-sky-500/45 bg-sky-500/15 px-2.5 py-0.5 font-mono text-[10.5px] font-bold text-sky-300">
                  Web Update Ready
                </span>
              )}
              {updateStatus?.binary?.hasUpdate ? (
                <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[10.5px] font-bold text-amber-300">
                  {updateStatus.binary.target === 'desktop' ? 'Desktop' : 'Helper'} v
                  {updateStatus.binary.currentVersion} → v{updateStatus.binary.latestVersion}
                </span>
              ) : updateStatus?.binaryCheckFailed ? (
                <span
                  title={formatBinaryCheckErrorDetail(updateStatus.binaryCheckError)}
                  className="rounded-full border border-zinc-700/80 bg-zinc-900 px-2.5 py-0.5 font-mono text-[10.5px] text-zinc-400"
                >
                  {formatBinaryCheckErrorBadge(updateStatus.binaryCheckError)}
                </span>
              ) : updateStatus && !updateStatus.web?.hasUpdate && !updateStatus.webCheckFailed ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> Up to date
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              {updateStatus?.web?.hasUpdate ? (
                <>
                  A new <strong>Gauss Web App</strong> build has been pushed
                  {updateStatus.web.latestVersion !== updateStatus.web.currentVersion
                    ? ` (v${updateStatus.web.currentVersion} → v${updateStatus.web.latestVersion})`
                    : ''}
                  . Click <strong>Update</strong> to refresh and load it.
                </>
              ) : isDesktop ? (
                binaryUpdateErr ? (
                  <span className="text-red-300">{binaryUpdateErr}</span>
                ) : isBinaryUpdating ? (
                  <span className="text-amber-200">
                    {binaryUpdateProgress?.phase === 'downloading'
                      ? `Downloading Gauss Desktop v${updateStatus?.binary?.latestVersion ?? binaryUpdateProgress.latestVersion ?? ''}… ${binaryUpdateProgress.percent}%`
                      : binaryUpdateProgress?.message || 'Updating Gauss Desktop…'}
                  </span>
                ) : updateStatus?.binary?.hasUpdate ? (
                  <>
                    A newer version of <strong>Gauss Desktop</strong> (v
                    {updateStatus.binary.latestVersion}) is ready. Click{' '}
                    <strong>Update Now</strong> to download, verify, and restart automatically
                    without losing your settings.
                  </>
                ) : (
                  <>
                    Running <strong>Gauss Desktop v{appVersion}</strong>. Check GitHub Releases
                    anytime for newer Windows builds.
                  </>
                )
              ) : helperActive ? (
                isBinaryUpdating ? (
                  <span className="text-amber-200">
                    {binaryUpdateProgress?.phase === 'downloading'
                      ? `Gauss Helper is downloading v${updateStatus?.binary?.latestVersion ?? binaryUpdateProgress.latestVersion ?? ''}… ${binaryUpdateProgress.percent}%`
                      : binaryUpdateProgress?.message || 'Updating Gauss Helper…'}
                  </span>
                ) : updateStatus?.binary?.hasUpdate ? (
                  <>
                    A newer version of <strong>Gauss Helper</strong> (v
                    {updateStatus.binary.latestVersion}) is available. Right-click the{' '}
                    <strong>Gauss Helper</strong> icon in your Windows system tray and click{' '}
                    <strong>Update Available</strong> to download and restart automatically.
                  </>
                ) : (
                  <>
                    Running <strong>Web App v{appVersion}</strong> with{' '}
                    <strong>Gauss Helper v{helperVer ?? appVersion}</strong>. Checks both live web
                    deploys and GitHub Releases for new Helper builds.
                  </>
                )
              ) : (
                <>
                  Running <strong>Gauss Web App v{appVersion}</strong>. Want Rotary Knob 2:1 Filter,
                  Analog Gamepad Mode, global hotkeys, and 5× faster batched HID? Install{' '}
                  <span className="font-mono text-zinc-200">Gauss-Setup.exe</span>.
                </>
              )}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {updateStatus?.web?.hasUpdate && (
              <button
                type="button"
                onClick={() => void refreshToUpdateWebApp()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-zinc-950 shadow shadow-sky-500/20 transition hover:bg-sky-400"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Update Web App
              </button>
            )}
            {isDesktop && (updateStatus?.binary?.hasUpdate || isBinaryUpdating || binaryUpdateErr) && (
              <button
                type="button"
                disabled={isBinaryUpdating}
                onClick={() => void onInstallDesktopUpdate()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400 disabled:opacity-65"
              >
                {isBinaryUpdating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {binaryUpdateProgress?.phase === 'downloading'
                      ? `Updating ${binaryUpdateProgress.percent}%`
                      : binaryUpdateProgress?.phase === 'restarting'
                        ? 'Restarting…'
                        : 'Installing…'}
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    {binaryUpdateErr ? 'Retry Update' : 'Update Now'}
                  </>
                )}
              </button>
            )}
            {helperActive && (updateStatus?.binary?.hasUpdate || isBinaryUpdating) && (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 font-mono text-[11px] font-semibold text-amber-200">
                {isBinaryUpdating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {binaryUpdateProgress?.phase === 'downloading'
                      ? `Updating ${binaryUpdateProgress.percent}%`
                      : binaryUpdateProgress?.phase === 'restarting'
                        ? 'Restarting…'
                        : 'Updating…'}
                  </>
                ) : (
                  <>Update in Tray Menu</>
                )}
              </span>
            )}
            {!isDesktop && !helperActive && (
              <a
                href={GAUSS_INSTALLER_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400"
              >
                <Download className="h-3.5 w-3.5" />
                Download Gauss Setup
              </a>
            )}
            <button
              type="button"
              onClick={onOpenChangelog}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-amber-400/60 hover:text-amber-200 active:scale-[0.98]"
            >
              <FileText className="h-3.5 w-3.5" />
              Changelog
            </button>
            <a
              href={updateStatus?.binary?.releaseUrl ?? GAUSS_RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
            >
              Releases <ExternalLink className="h-3 w-3" />
            </a>
            <button
              type="button"
              disabled={checkingUpdate}
              onClick={() => void onCheckUpdates(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/80 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-teal-400/70 hover:text-teal-200 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
              {checkingUpdate ? 'Checking…' : 'Check for Updates'}
            </button>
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

      {/* Connected Hardware + Environment Grid */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* Connected Device */}
        <div className="rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
          <div className="mb-3 flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Connected Keyboard</h3>
          </div>
          <dl className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
              <dt className="text-zinc-500">Model</dt>
              <dd className="truncate font-semibold text-zinc-200">{snapshot.info.productName}</dd>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
              <dt className="text-zinc-500">Connection</dt>
              <dd>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    isSimulator
                      ? 'border border-sky-500/35 bg-sky-500/10 text-sky-300'
                      : 'border border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isSimulator ? 'bg-sky-400' : 'bg-emerald-400'
                    }`}
                  />
                  {isSimulator
                    ? 'Demo Simulator'
                    : isDesktop
                      ? 'Native HID (Desktop)'
                      : helperActive
                        ? 'Native HID (Gauss Helper)'
                        : 'WebHID Direct'}
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
              <dt className="text-zinc-500">Firmware</dt>
              <dd className="font-mono font-semibold text-emerald-300">
                {snapshot.info.firmwareVersion}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
              <dt className="text-zinc-500">Device ID &amp; Protocol</dt>
              <dd className="font-mono text-zinc-300">
                {snapshot.info.deviceId} · {snapshot.info.protocolType} · {connTypeLabel}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-zinc-500">Active Profile &amp; Polling</dt>
              <dd className="font-mono text-zinc-200">
                P{snapshot.settings.profile + 1} · {snapshot.settings.osMode.toUpperCase()} ·{' '}
                {pollingDisplay}
              </dd>
            </div>
          </dl>
        </div>

        {/* Supported Hardware & Runtime */}
        <div className="rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
          <div className="mb-3 flex items-center gap-2">
            <Cpu className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Compatibility &amp; Runtime</h3>
          </div>
          <dl className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
              <dt className="text-zinc-500">Supported Boards</dt>
              <dd className="text-right font-medium text-zinc-200">
                Akko &amp; MonsGeek Hall-Effect Boards
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
              <dt className="text-zinc-500">Layouts</dt>
              <dd className="font-medium text-zinc-200">ISO / ANSI / JIS · Auto OS Legends</dd>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
              <dt className="text-zinc-500">Detected Layout</dt>
              <dd className="inline-flex items-center gap-1 font-medium text-sky-300">
                <Globe className="h-3 w-3" /> {osLayoutLabel}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
              <dt className="text-zinc-500">HID Transport</dt>
              <dd
                className={`inline-flex items-center gap-1 font-semibold ${
                  isDesktop || helperActive || webHidSupported ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                <CheckCircle2 className="h-3 w-3" />
                {isDesktop
                  ? 'Native Windows HID (Batched)'
                  : helperActive
                    ? 'Native HID via Gauss Helper'
                    : webHidSupported
                      ? 'WebHID Supported'
                      : 'Unavailable (Demo Only)'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-zinc-500">Storage</dt>
              <dd className="inline-flex items-center gap-1 text-zinc-300">
                <HardDrive className="h-3 w-3 text-zinc-500" />
                {isDesktop
                  ? 'Onboard Flash + Local AppData'
                  : helperActive
                    ? 'Onboard Flash + Helper Config'
                    : 'Onboard Flash + Local Browser'}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Capabilities */}
      <div className="rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
        <div className="mb-3 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Included Features</h3>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FEATURES.map((feat) => (
            <span
              key={feat}
              className="rounded-lg border border-zinc-800 bg-zinc-950/90 px-2.5 py-1 text-[11px] font-medium text-zinc-300"
            >
              {feat}
            </span>
          ))}
        </div>
      </div>

      {/* Privacy & Legal Notice Footer (AGPL-3.0 §5(d)) */}
      <div className="space-y-1.5 rounded-2xl border border-zinc-800/70 bg-zinc-950/60 px-4 py-3 text-[11px] text-zinc-500">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400/80" />
            100% local HID — no accounts, no analytics, no telemetry (only checks GitHub Releases for updates).
          </span>
          <span>
            © ItzBrooksFTW ·{' '}
            <a
              href="https://github.com/ItzBrooksFTW/gauss/blob/main/LICENSE"
              target="_blank"
              rel="noreferrer"
              className="text-zinc-400 underline decoration-zinc-700 underline-offset-2 hover:text-zinc-200"
            >
              GNU AGPL-3.0
            </a>{' '}
            · Provided with no warranty.
          </span>
        </div>
        <p className="text-[10.5px] text-zinc-500/90">
          Unofficial third-party open-source project — not affiliated with, endorsed by, or sponsored by Akko, MonsGeek, Veekos, or Rongyuan. All trademarks belong to their respective owners.
        </p>
      </div>
    </div>
  );
};
