import React, { useState } from 'react';
import { Download, Loader2, RefreshCw } from 'lucide-react';
import { GAUSS_INSTALLER_URL, tryLaunchHelper } from '../protocol/desktopHid';
import { detectHostOs, getHostOsLabel } from '../utils/platformSupport';

interface HelperRequiredNoticeProps {
  description: React.ReactNode;
  nonWindowsDescription?: React.ReactNode;
  onNotify?: (msg: string) => void;
  className?: string;
}

export const HelperRequiredNotice: React.FC<HelperRequiredNoticeProps> = ({
  description,
  nonWindowsDescription,
  onNotify,
  className = '',
}) => {
  const [launching, setLaunching] = useState(false);
  const hostOs = detectHostOs();

  const handleLaunchHelper = () => {
    if (launching) return;
    setLaunching(true);
    void tryLaunchHelper()
      .then((ok) => {
        onNotify?.(
          ok
            ? 'Connected to Gauss Helper!'
            : 'Gauss Helper did not respond — install Gauss Setup if not installed yet.'
        );
      })
      .finally(() => setLaunching(false));
  };

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3.5 text-xs text-zinc-400 ${className}`}
    >
      <div className="min-w-0 flex-1">
        {hostOs === 'windows'
          ? description
          : (nonWindowsDescription ?? (
              <>
                {description} (Windows-only — {getHostOsLabel(hostOs)} detected.)
              </>
            ))}
      </div>

      {hostOs === 'windows' && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={launching}
            onClick={handleLaunchHelper}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-zinc-200 transition hover:border-teal-400/70 hover:text-teal-200 disabled:opacity-50"
          >
            {launching ? (
              <Loader2 className="h-3 w-3 animate-spin text-teal-400" />
            ) : (
              <RefreshCw className="h-3 w-3 text-teal-400" />
            )}
            {launching ? 'Launching…' : 'Launch Helper'}
          </button>
          <a
            href={GAUSS_INSTALLER_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-400/15 px-3 py-1.5 text-[11px] font-semibold text-teal-300 ring-1 ring-inset ring-teal-500/40 transition hover:bg-teal-400/25"
          >
            <Download className="h-3 w-3" />
            Download Setup
          </a>
        </div>
      )}
    </div>
  );
};
