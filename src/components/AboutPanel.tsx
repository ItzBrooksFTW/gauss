import React, { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Cpu,
  Globe,
  HardDrive,
  Keyboard,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { POLLING_RATES } from '../data/ukIsoLayout';
import { isHelperConnected, isTauriDesktop } from '../protocol/desktopHid';
import type { KeyboardSnapshot } from '../protocol/types';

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
}

const FEATURES = [
  'Per-Key Actuation (0.10–3.60 mm)',
  'Continuous Rapid Trigger',
  'SOCD Snap Key',
  'DKS · Mod-Tap · Toggle',
  'Base / Fn1 / Fn2 + Rotary Knob',
  '16 Onboard Hardware Macros',
  'Per-Key RGB Painter',
  'Guided Hall Calibration',
  'Performance Health Diagnostics',
];

export const AboutPanel: React.FC<AboutPanelProps> = ({
  snapshot,
  isSimulator,
  osLayoutLabel,
  webHidSupported,
}) => {
  const [copied, setCopied] = useState(false);

  const appVersion = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0.0';
  const isDesktop = isTauriDesktop();
  const helperActive = !isDesktop && isHelperConnected();
  const pollDef = POLLING_RATES.find((p) => p.code === snapshot.settings.pollingRateCode);

  const handleCopyInfo = async () => {
    const lines = [
      `Gauss v${appVersion} (${isDesktop ? 'Desktop' : helperActive ? 'Web + Gauss Helper' : 'Web'})`,
      `Device: ${snapshot.info.productName} (ID ${snapshot.info.deviceId})`,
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
      `Polling Rate: ${pollDef ? `${pollDef.label} (${pollDef.ms})` : 'Unknown'}`,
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
              <div className="flex items-center gap-2.5">
                <h2 className="text-xl font-bold tracking-tight text-zinc-100">Gauss</h2>
                <span className="rounded-full border border-amber-500/35 bg-amber-500/12 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                  v{appVersion}
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Open-source WebHID Hall-effect keyboard configurator — 100% local in your browser with
                zero cloud account or background driver required.
              </p>
            </div>
          </div>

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
              <dt className="text-zinc-500">Device ID</dt>
              <dd className="font-mono text-zinc-300">{snapshot.info.deviceId}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-zinc-500">Active Profile &amp; Polling</dt>
              <dd className="font-mono text-zinc-200">
                P{snapshot.settings.profile + 1} · {snapshot.settings.osMode.toUpperCase()} ·{' '}
                {pollDef?.short ?? '—'}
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
                Akko MOD007S V3 HE / YOTD V2
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
              <dt className="text-zinc-500">Layouts</dt>
              <dd className="font-medium text-zinc-200">ISO &amp; ANSI · Auto OS Legends</dd>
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
                  ? 'Native Windows HID'
                  : helperActive
                    ? 'Native HID (Gauss Helper)'
                    : webHidSupported
                      ? 'WebHID Supported'
                      : 'Unavailable (Demo Only)'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-zinc-500">Storage</dt>
              <dd className="inline-flex items-center gap-1 text-zinc-300">
                <HardDrive className="h-3 w-3 text-zinc-500" /> Onboard Flash + Local Browser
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

      {/* Privacy & Disclaimer Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800/70 bg-zinc-950/60 px-4 py-3 text-[11px] text-zinc-500">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400/80" />
          Runs locally via WebHID — no analytics, no telemetry, no external servers.
        </span>
        <span>Licensed under AGPL-3.0 · Not affiliated with Akko.</span>
      </div>
    </div>
  );
};
