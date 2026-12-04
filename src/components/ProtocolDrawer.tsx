import React, { useState } from 'react';
import { Check, Copy, Terminal, Trash2, X } from 'lucide-react';
import type { PacketLogEntry } from '../protocol/types';
import { Tooltip } from './Tooltip';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';

interface ProtocolDrawerProps {
  open: boolean;
  entries: PacketLogEntry[];
  onClose: () => void;
  onClear: () => void;
}

function formatTs(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

export const ProtocolDrawer: React.FC<ProtocolDrawerProps> = ({
  open,
  entries,
  onClose,
  onClear,
}) => {
  const [copied, setCopied] = useState(false);
  const { mounted, exiting } = useAnimatedPresence(open, 140);

  if (!mounted) return null;

  const handleCopy = async () => {
    // Copy chronologically (oldest -> newest) so write/verify/sync order is easy to read
    const lines = [...entries]
      .reverse()
      .map((e) => `${formatTs(e.ts)} ${e.dir.padEnd(2)} ${e.cmd} ${e.note ? `[${e.note}] ` : ''}${e.hex}`);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className={`${
        exiting ? 'animate-drawer-out' : 'animate-drawer-in'
      } mt-4 rounded-2xl border border-zinc-800 bg-[#0b0d12] p-4`}
    >
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
          <Terminal className="h-4 w-4 text-amber-400" />
          WebHID Packet Inspector (64B Feature Reports · IF2 0xFFFF:0x02)
          <span className="font-mono text-[10px] font-normal text-zinc-500">
            ({entries.length} entries)
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Tooltip content="Copy full chronological HID log to clipboard">
            <button
              onClick={handleCopy}
              disabled={entries.length === 0}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 transition hover:border-amber-400/60 hover:bg-zinc-900 hover:text-amber-200 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </Tooltip>
          <Tooltip content="Clear recorded HID packet log">
            <button
              onClick={onClear}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 transition hover:border-zinc-600 hover:bg-zinc-900 hover:text-zinc-200 active:scale-95"
            >
              <Trash2 className="h-3 w-3" /> Clear
            </button>
          </Tooltip>
          <Tooltip content="Close packet inspector">
            <button
              onClick={onClose}
              className="rounded border border-zinc-800 p-1 text-zinc-400 transition hover:border-zinc-600 hover:bg-zinc-900 hover:text-zinc-200 active:scale-95"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="max-h-48 overflow-y-auto rounded-lg border border-zinc-800/80 bg-black/50 p-2 font-mono text-[11px]">
        {entries.length === 0 ? (
          <div className="p-3 text-center text-zinc-600">No HID traffic recorded yet.</div>
        ) : (
          entries.map((e) => (
            <div
              key={e.id}
              className="flex items-baseline gap-2 rounded px-1.5 border-b border-zinc-900/80 py-1 transition-colors hover:bg-zinc-900/60"
            >
              <span className="shrink-0 text-[10px] text-zinc-600">{formatTs(e.ts)}</span>
              <span
                className={`w-6 shrink-0 font-bold ${
                  e.dir === 'TX'
                    ? 'text-amber-400'
                    : e.dir === 'RX'
                      ? 'text-emerald-400'
                      : 'text-sky-400'
                }`}
              >
                {e.dir}
              </span>
              <span className="w-10 shrink-0 text-zinc-300">{e.cmd}</span>
              <span className="truncate text-zinc-500">{e.hex}</span>
              {e.note && <span className="ml-auto shrink-0 text-zinc-400">{e.note}</span>}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
