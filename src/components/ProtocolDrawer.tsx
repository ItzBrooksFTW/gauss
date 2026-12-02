import React from 'react';
import { Terminal, Trash2, X } from 'lucide-react';
import type { PacketLogEntry } from '../protocol/types';
import { Tooltip } from './Tooltip';

interface ProtocolDrawerProps {
  open: boolean;
  entries: PacketLogEntry[];
  onClose: () => void;
  onClear: () => void;
}

export const ProtocolDrawer: React.FC<ProtocolDrawerProps> = ({
  open,
  entries,
  onClose,
  onClear,
}) => {
  if (!open) return null;

  return (
    <div className="animate-panel-in mt-4 rounded-2xl border border-zinc-800 bg-[#0b0d12] p-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
          <Terminal className="h-4 w-4 text-amber-400" />
          WebHID Packet Inspector (64B Feature Reports · IF2 0xFFFF:0x02)
        </div>
        <div className="flex items-center gap-2">
          <Tooltip content="Clear recorded HID packet log">
            <button
              onClick={onClear}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              <Trash2 className="h-3 w-3" /> Clear
            </button>
          </Tooltip>
          <Tooltip content="Close packet inspector">
            <button
              onClick={onClose}
              className="rounded border border-zinc-800 p-1 text-zinc-400 hover:text-zinc-200"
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
            <div key={e.id} className="flex items-baseline gap-2 border-b border-zinc-900/80 py-1">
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
