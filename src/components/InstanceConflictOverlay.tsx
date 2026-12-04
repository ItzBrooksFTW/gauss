import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface InstanceConflictOverlayProps {
  isDesktop: boolean;
  checking?: boolean;
  onRecheck: () => void;
}

export const InstanceConflictOverlay: React.FC<InstanceConflictOverlayProps> = ({
  isDesktop,
  checking = false,
  onRecheck,
}) => {
  const title = isDesktop ? 'Gauss Web App is Open' : 'Gauss Desktop App is Running';
  const guidance = isDesktop
    ? 'Close the Gauss Web App tab in your browser to continue using the Desktop App, or close this window.'
    : 'Close the Gauss Desktop App to use the Web App here, or close this browser tab.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gauss-instance-conflict-title"
      className="animate-modal-backdrop absolute inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
    >
      <div className="animate-modal-in w-full max-w-md rounded-2xl border border-amber-500/40 bg-[#0d1017]/95 p-6 text-center shadow-2xl shadow-black/75">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/15 text-amber-400">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h2
          id="gauss-instance-conflict-title"
          className="text-lg font-semibold text-zinc-100"
        >
          {title}
        </h2>
        <p className="mt-2 text-sm font-medium text-amber-300/95">
          Only 1 instance of Gauss should be used at a time.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-zinc-400">{guidance}</p>

        <div className="mt-5 flex items-center justify-center">
          <button
            type="button"
            onClick={onRecheck}
            disabled={checking}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900/90 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:border-amber-500/50 hover:bg-zinc-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
            {checking ? 'Checking…' : 'Re-check'}
          </button>
        </div>
      </div>
    </div>
  );
};
