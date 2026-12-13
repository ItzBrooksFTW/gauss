import { ExternalLink, Monitor, Smartphone } from 'lucide-react';
import { GAUSS_RELEASES_URL } from '../protocol/desktopHid';
import type { UnsupportedPlatformReason } from '../utils/platformSupport';
import { GaussMark } from './AboutPanel';

interface UnsupportedPlatformScreenProps {
  reason: UnsupportedPlatformReason;
  detectedLabel: string;
}

export function UnsupportedPlatformScreen({
  detectedLabel,
}: UnsupportedPlatformScreenProps) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center overflow-y-auto px-4 py-8">
      <div className="animate-panel-in w-full max-w-xl rounded-3xl border border-zinc-800/90 bg-[#0d1017]/95 p-6 text-center shadow-2xl sm:p-8">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-500/40 bg-gradient-to-br from-amber-500/20 to-amber-700/5">
          <GaussMark className="h-9 w-9 text-amber-400" />
        </div>

        <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/35 bg-red-500/10 px-3 py-1 font-mono text-[11px] font-semibold text-red-300">
            <Smartphone className="h-3.5 w-3.5" />
            PC Required · {detectedLabel}
          </span>
        </div>

        <h1 className="mb-2 text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
          Gauss Requires a PC
        </h1>

        <p className="mx-auto mb-6 max-w-md text-sm text-zinc-400">
          Gauss is a desktop hardware configurator for{' '}
          <strong className="text-zinc-200">Akko &amp; MonsGeek Hall-Effect keyboards</strong> and cannot be
          used on phones, tablets, or other non-PC devices.
        </p>

        <div className="mx-auto mb-6 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4 text-left text-xs leading-relaxed text-zinc-300">
          <div className="mb-1.5 flex items-center gap-2 font-semibold text-zinc-100">
            <Monitor className="h-4 w-4 shrink-0 text-amber-400" />
            How to use Gauss
          </div>
          <p className="text-zinc-400">
            Open this page on a <strong className="text-zinc-200">Windows</strong>,{' '}
            <strong className="text-zinc-200">macOS</strong>,{' '}
            <strong className="text-zinc-200">Linux</strong>, or{' '}
            <strong className="text-zinc-200">ChromeOS</strong> PC using{' '}
            <strong className="text-zinc-200">Chrome</strong>,{' '}
            <strong className="text-zinc-200">Edge</strong>, or{' '}
            <strong className="text-zinc-200">Opera</strong>, or install{' '}
            <strong className="text-zinc-200">Gauss Desktop</strong> on Windows.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <a
            href={GAUSS_RELEASES_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition hover:border-amber-500/50 hover:text-amber-300"
          >
            Windows Releases on GitHub
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
