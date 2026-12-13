import {
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  BatteryWarning,
  Bluetooth,
  Leaf,
  Moon,
  Wifi,
} from 'lucide-react';
import { useState } from 'react';
import type { BatteryStatus } from '../protocol/types';
import { Tooltip } from './Tooltip';

interface BatteryBadgeProps {
  status: BatteryStatus;
  onRefresh?: () => Promise<void> | void;
  compact?: boolean;
}

export function BatteryBadge({ status, onRefresh, compact = false }: BatteryBadgeProps) {
  const [refreshing, setRefreshing] = useState(false);

  const level = status.level;
  const isAsleep = !status.online;
  const isEco = Boolean(status.powerSave);
  const connLabel = status.connectionType === 'bt' ? 'Bluetooth' : '2.4 GHz Wireless';
  const ConnIcon = status.connectionType === 'bt' ? Bluetooth : Wifi;

  let toneClasses = 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300';
  let BatIcon = BatteryFull;

  if (isAsleep) {
    toneClasses = 'border-zinc-700/80 bg-zinc-900/90 text-zinc-400';
    BatIcon = Moon;
  } else if (level === null) {
    toneClasses = 'border-zinc-700/80 bg-zinc-900/90 text-zinc-400';
    BatIcon = BatteryMedium;
  } else if (level < 20) {
    toneClasses = 'border-red-500/45 bg-red-500/15 text-red-300';
    BatIcon = BatteryWarning;
  } else if (level < 50) {
    toneClasses = 'border-amber-500/45 bg-amber-500/12 text-amber-300';
    BatIcon = BatteryLow;
  } else if (level < 80) {
    toneClasses = 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300';
    BatIcon = BatteryMedium;
  }

  const label = isAsleep
    ? level !== null
      ? `Asleep · ${level}%`
      : 'Asleep'
    : level !== null
      ? `${level}%`
      : '—';

  const updatedAgoSec = Math.max(0, Math.round((Date.now() - status.updatedAt) / 1000));
  const updatedText =
    updatedAgoSec < 5
      ? 'just now'
      : updatedAgoSec < 60
        ? `${updatedAgoSec}s ago`
        : `${Math.round(updatedAgoSec / 60)}m ago`;

  const tooltipText = isAsleep
    ? `${connLabel} · Keyboard is asleep (last known: ${level !== null ? `${level}%` : 'unknown'}) — press any key to wake`
    : `${connLabel} · Battery ${level !== null ? `${level}%` : 'reading…'}${isEco ? ' · Power-Save Mode active' : ''} · Updated ${updatedText}${!compact && onRefresh ? ' (click to refresh)' : ''}`;

  const handleClick = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  if (compact) {
    return (
      <Tooltip content={tooltipText}>
        <span
          className={`animate-badge-in inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${toneClasses}`}
        >
          <ConnIcon className="h-2.5 w-2.5 shrink-0 opacity-80" />
          <BatIcon className="h-3 w-3 shrink-0" />
          <span>{label}</span>
          {isEco && <Leaf className="h-2.5 w-2.5 shrink-0 text-emerald-300" />}
        </span>
      </Tooltip>
    );
  }

  return (
    <Tooltip content={tooltipText}>
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={!onRefresh || refreshing}
        className={`animate-badge-in inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition active:scale-95 ${toneClasses} ${
          onRefresh ? 'hover:brightness-110' : 'cursor-default'
        } ${refreshing ? 'opacity-70' : ''}`}
      >
        <ConnIcon className="h-3 w-3 shrink-0 opacity-80" />
        <BatIcon className="h-3.5 w-3.5 shrink-0" />
        <span>{label}</span>
        {isEco && (
          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1 py-0.5 text-[9.5px] text-emerald-200">
            <Leaf className="h-2.5 w-2.5" />
            Eco
          </span>
        )}
      </button>
    </Tooltip>
  );
}
