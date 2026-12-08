import React, { useEffect, useState } from 'react';
import { BatteryLow, Gamepad2, Layers } from 'lucide-react';
import { isTauriDesktop } from '../protocol/desktopHid';

interface OsdToastPayload {
  title: string;
  subtitle: string;
  active: boolean;
  seq: number;
  kind?: 'gamepad' | 'profile' | 'battery';
  badgeText?: string;
}

export const OsdToast: React.FC = () => {
  const [payload, setPayload] = useState<OsdToastPayload>({
    title: 'Gamepad Mode',
    subtitle: 'Xbox 360 Analog',
    active: true,
    seq: 0,
  });
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let unlisten: (() => void) | null = null;
    let fadeTimer: number | null = null;

    void import('@tauri-apps/api/event').then(async ({ listen }) => {
      unlisten = await listen<OsdToastPayload>('osd-toast-show', (ev) => {
        if (!ev.payload) return;
        setPayload(ev.payload);
        setFadingOut(false);
        if (fadeTimer !== null) window.clearTimeout(fadeTimer);
        fadeTimer = window.setTimeout(() => setFadingOut(true), 1600);
      });
    });

    return () => {
      unlisten?.();
      if (fadeTimer !== null) window.clearTimeout(fadeTimer);
    };
  }, []);

  return (
    <div className="pointer-events-none flex h-screen w-screen select-none items-center justify-center p-2">
      <div
        key={payload.seq}
        className={`flex h-full w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 shadow-[0_14px_34px_-8px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.06)] transition-all duration-300 ${
          fadingOut ? 'translate-y-1.5 opacity-0' : 'animate-toast-in translate-y-0 opacity-100'
        } ${
          payload.active
            ? 'border-emerald-500/45 bg-[#0b1014]/[0.96]'
            : 'border-zinc-700/90 bg-[#0b0e15]/[0.96]'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
              payload.kind === 'battery'
                ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                : payload.kind === 'profile'
                  ? 'border-sky-500/45 bg-sky-500/15 text-sky-300'
                  : payload.active
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-700/80 bg-zinc-900 text-zinc-400'
            }`}
          >
            {payload.kind === 'battery' ? (
              <BatteryLow className="h-4 w-4" />
            ) : payload.kind === 'profile' ? (
              <Layers className="h-4 w-4" />
            ) : (
              <Gamepad2 className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="truncate text-[12.5px] font-bold leading-tight text-zinc-100">
              {payload.title}
            </div>
            <div className="mt-0.5 truncate font-mono text-[10.5px] text-zinc-400">
              {payload.subtitle}
            </div>
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-bold ${
            payload.kind === 'battery'
              ? 'bg-amber-400 text-zinc-950 shadow shadow-amber-500/25'
              : payload.kind === 'profile'
                ? 'bg-sky-400 text-zinc-950 shadow shadow-sky-500/25'
                : payload.active
                  ? 'bg-emerald-400 text-zinc-950 shadow shadow-emerald-500/25'
                  : 'border border-zinc-700 bg-zinc-900 text-zinc-400'
          }`}
        >
          {payload.badgeText ?? (payload.active ? 'ON' : 'OFF')}
        </span>
      </div>
    </div>
  );
};
