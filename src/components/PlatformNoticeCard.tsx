import { useState } from 'react';
import { Check, Copy, Info, Terminal } from 'lucide-react';
import {
  LINUX_UDEV_COMMAND,
  getHostOsLabel,
  type HostOs,
} from '../utils/platformSupport';

interface PlatformNoticeCardProps {
  os: HostOs;
  compact?: boolean;
}

export function PlatformNoticeCard({ os, compact = false }: PlatformNoticeCardProps) {
  const [copied, setCopied] = useState(false);

  if (os === 'windows') return null;

  const osLabel = getHostOsLabel(os);
  const isLinux = os === 'linux';
  const isMac = os === 'macos';
  const isChromeOs = os === 'chromeos';

  const copyUdev = () => {
    void navigator.clipboard?.writeText(LINUX_UDEV_COMMAND).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div
      className={`rounded-2xl border border-zinc-800/90 bg-zinc-950/75 text-left ${
        compact ? 'space-y-3 p-4' : 'mx-auto mt-6 max-w-xl space-y-3 p-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
          <Info className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <span>Using Gauss on {osLabel}</span>
        </div>
        <span className="rounded-full border border-sky-500/35 bg-sky-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
          WebHID Mode
        </span>
      </div>

      <p className="text-[11px] leading-relaxed text-zinc-400">
        All onboard keyboard features (Hall-effect actuation, Rapid Trigger, DKS/MT/TGL/SOCD,
        keymaps, macros, RGB, calibration, and live travel) work directly in{' '}
        <strong className="text-zinc-200">Chrome, Edge, or Opera</strong> over WebHID.
      </p>

      <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2.5 text-[11px] leading-relaxed text-amber-100/85">
        <strong className="text-amber-300">Windows-only features:</strong>{' '}
        <strong>Gauss Desktop</strong>, <strong>Gauss Helper</strong> (5× batched native HID &amp;
        tray), <strong>Rotary Knob 2:1 Filter</strong>, and{' '}
        <strong>Analog Gamepad Mode</strong> (ViGEmBus) rely on Windows-only drivers/hooks and are
        not available on {osLabel}.
      </div>

      {isLinux && (
        <div className="space-y-2 rounded-xl border border-zinc-800 bg-black/35 p-3 text-[11px] leading-relaxed text-zinc-300">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
              <Terminal className="h-3.5 w-3.5 text-amber-400" />
              <span>Linux Setup Required: Grant WebHID access via udev</span>
            </div>
            <button
              type="button"
              onClick={copyUdev}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10.5px] font-semibold text-zinc-200 transition hover:border-amber-500/60 hover:text-amber-200"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" /> Copy command
                </>
              )}
            </button>
          </div>
          <p className="text-zinc-400">
            Linux blocks browser access to{' '}
            <code className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[10.5px] text-zinc-200">
              /dev/hidraw*
            </code>{' '}
            by default. Run this once in a terminal (covers USB wired, 2.4 GHz dongle, and
            Bluetooth across all supported VIDs), then reconnect your keyboard:
          </p>
          <pre className="overflow-x-auto rounded-lg border border-zinc-800/90 bg-[#07090e] p-2.5 font-mono text-[10.5px] leading-snug text-emerald-300/95">
            {LINUX_UDEV_COMMAND}
          </pre>
          <p className="text-[10.5px] text-zinc-500">
            Tip: Use a native Chromium/Chrome/Edge package (<code className="font-mono">.deb</code> /{' '}
            <code className="font-mono">.rpm</code> / distro repo). Snap &amp; Flatpak browsers
            often sandbox raw HID devices even after adding a <code className="font-mono">udev</code>{' '}
            rule.
          </p>
        </div>
      )}

      {isMac && (
        <div className="rounded-xl border border-zinc-800 bg-black/30 px-3 py-2 text-[11px] leading-relaxed text-zinc-400">
          <strong className="text-zinc-200">macOS tip:</strong> If your browser cannot open the
          keyboard, enable your browser under{' '}
          <span className="text-zinc-200">
            System Settings → Privacy &amp; Security → Input Monitoring
          </span>{' '}
          and restart the browser. Safari and Firefox do not support WebHID.
        </div>
      )}

      {isChromeOs && (
        <div className="rounded-xl border border-zinc-800 bg-black/30 px-3 py-2 text-[11px] leading-relaxed text-zinc-400">
          <strong className="text-zinc-200">ChromeOS tip:</strong> Connect the keyboard directly via
          USB and grant access in Chrome&apos;s WebHID prompt.
        </div>
      )}
    </div>
  );
}
