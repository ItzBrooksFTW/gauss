import React, { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import { isTauriDesktop } from '../protocol/desktopHid';
import { GaussMark } from './AboutPanel';
import { Tooltip } from './Tooltip';

interface DesktopTitlebarProps {
  subtitle?: string | null;
  connected?: boolean;
  isSimulator?: boolean;
}

export const DesktopTitlebar: React.FC<DesktopTitlebarProps> = ({
  subtitle,
  connected = false,
  isSimulator = false,
}) => {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const win = getCurrentWindow();
        const initial = await win.isMaximized();
        if (active) setMaximized(initial);
        unlisten = await win.onResized(async () => {
          const m = await win.isMaximized();
          if (active) setMaximized(m);
        });
      } catch {
        // ignore
      }
    })();

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  if (!isTauriDesktop()) return null;

  const handleMinimize = async () => {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().minimize();
  };

  const handleToggleMaximize = async () => {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    await win.toggleMaximize();
    setMaximized(await win.isMaximized());
  };

  const handleClose = async () => {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().close();
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={() => void handleToggleMaximize()}
      className="flex h-[34px] shrink-0 select-none items-center justify-between border-b border-zinc-800/80 bg-[#07090e] pl-3"
    >
      {/* Left: Brand + Live Connection Indicator */}
      <div data-tauri-drag-region className="flex items-center gap-2">
        <GaussMark className="h-4 w-4 text-amber-400" />
        <span data-tauri-drag-region className="text-[11.5px] font-bold tracking-tight text-zinc-200">
          Gauss
        </span>
        {connected && subtitle && (
          <span
            data-tauri-drag-region
            className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800/90 bg-zinc-900/80 px-2 py-0.5 font-mono text-[10px] text-zinc-400"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isSimulator ? 'bg-sky-400' : 'bg-emerald-400'
              }`}
            />
            {subtitle}
          </span>
        )}
      </div>

      {/* Center Drag Fill */}
      <div data-tauri-drag-region className="h-full flex-1" />

      {/* Right: Custom Native Window Controls */}
      <div className="flex h-full items-stretch">
        <Tooltip content="Minimize" side="bottom" className="flex h-full">
          <button
            type="button"
            onClick={() => void handleMinimize()}
            aria-label="Minimize"
            className="flex w-11 items-center justify-center text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={maximized ? 'Restore' : 'Maximize'} side="bottom" className="flex h-full">
          <button
            type="button"
            onClick={() => void handleToggleMaximize()}
            aria-label={maximized ? 'Restore' : 'Maximize'}
            className="flex w-11 items-center justify-center text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100"
          >
            {maximized ? (
              <Copy className="h-3 w-3 -scale-x-100" />
            ) : (
              <Square className="h-3 w-3" />
            )}
          </button>
        </Tooltip>
        <Tooltip content="Close" side="bottom" className="flex h-full">
          <button
            type="button"
            onClick={() => void handleClose()}
            aria-label="Close"
            className="flex w-11 items-center justify-center text-zinc-400 transition-colors hover:bg-red-500/85 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      </div>
    </header>
  );
};
