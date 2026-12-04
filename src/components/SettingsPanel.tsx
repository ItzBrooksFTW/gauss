import React, { useState } from 'react';
import {
  AlertOctagon,
  Cpu,
  Download,
  Gauge,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import { POLLING_RATES } from '../data/ukIsoLayout';
import type { DeviceSettings } from '../protocol/types';
import { Tooltip } from './Tooltip';

const RT_STABILIZER_LEVELS = [
  { level: 0, label: 'OFF', floorMm: '0.10' },
  { level: 1, label: '25%', floorMm: '0.15' },
  { level: 2, label: '50%', floorMm: '0.20' },
  { level: 3, label: '75%', floorMm: '0.25' },
  { level: 4, label: '100%', floorMm: '0.30' },
] as const;

interface SettingsPanelProps {
  settings: DeviceSettings;
  busy: boolean;
  onUpdateSettings: (next: DeviceSettings) => Promise<void>;
  onUpdatePowerFlags: (ledPowerOff: boolean, winLock: boolean) => Promise<void>;
  onUpdatePollingRate: (code: number) => Promise<void>;
  onOptimizeV509: () => Promise<void>;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onFactoryReset: () => Promise<void>;
  onRebootBootloader: () => Promise<void>;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  busy,
  onUpdateSettings,
  onUpdatePowerFlags,
  onUpdatePollingRate,
  onOptimizeV509,
  onExportJson,
  onImportJson,
  onFactoryReset,
  onRebootBootloader,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmBoot, setConfirmBoot] = useState(false);

  const stabLevel = settings.stabilizerLevel;
  const effectiveFloorMm = 0.1 + 0.05 * stabLevel;
  const stabOption = RT_STABILIZER_LEVELS.find((o) => o.level === stabLevel);
  const stabBadgeLabel = stabOption ? stabOption.label : `Lv ${stabLevel}`;

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {/* Column 1: Polling Rate & Performance Tuning */}
      <div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-zinc-100">USB Polling &amp; Performance</h3>
          </div>
          <Tooltip content="Sets 8000 Hz, RT Stabilizer OFF (0.10 mm floor), Falsetouch Guard OFF & RGB OFF for lowest latency">
            <button
              disabled={busy}
              onClick={onOptimizeV509}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              <Sparkles className="h-3 w-3" /> Max Competitive
            </button>
          </Tooltip>
        </div>

        {/* Polling Rate Pills */}
        <div>
          <div className="mb-2 text-xs font-medium text-zinc-400">USB Polling Rate</div>
          <div className="grid grid-cols-3 gap-1.5">
            {POLLING_RATES.map((p) => {
              const active = settings.pollingRateCode === p.code;
              return (
                <button
                  key={p.code}
                  disabled={busy}
                  onClick={() => onUpdatePollingRate(p.code)}
                  className={`rounded-xl border px-2 py-2 text-center transition ${
                    active
                      ? 'border-sky-400 bg-sky-500/15 text-sky-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                  }`}
                >
                  <div className="font-mono text-xs font-bold">{p.label}</div>
                  <div className="font-mono text-[9px] text-zinc-500">{p.ms}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* RT Stabilizer Filter */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-200">RT Stabilizer Filter</span>
            <span
              className={`font-mono font-semibold ${
                stabLevel === 0 ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {stabBadgeLabel} ({effectiveFloorMm.toFixed(2)} mm floor)
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {RT_STABILIZER_LEVELS.map((opt) => {
              const active = stabLevel === opt.level;
              return (
                <button
                  key={opt.level}
                  type="button"
                  disabled={busy}
                  onClick={() => onUpdateSettings({ ...settings, stabilizerLevel: opt.level })}
                  className={`rounded-xl border px-1.5 py-2 text-center transition ${
                    active
                      ? opt.level === 0
                        ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                        : 'border-amber-400 bg-amber-500/15 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                  }`}
                >
                  <div className="font-mono text-[11px] font-bold">{opt.label}</div>
                  <div className="font-mono text-[9px] text-zinc-500">{opt.floorMm} mm</div>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-zinc-400">
            Keep <strong className="text-emerald-400">OFF</strong> for stock V509&apos;s finest{' '}
            <span className="font-mono text-zinc-300">0.10 mm</span> live travel-delta floor
            (thresholds remain stored in <span className="font-mono text-zinc-300">0.005 mm</span> units).
            Each filter step adds <span className="font-mono text-zinc-300">+0.05 mm</span> hysteresis.
          </p>
        </div>

        {/* Falsetouch Guard */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
          <div>
            <div className="text-xs font-medium text-zinc-200">Falsetouch Guard</div>
            <div className="text-[11px] text-zinc-400">
              Clamps actuation ≥ 0.30 mm and RT / bottom deadzone ≥ RT Stabilizer floor when ON.
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => onUpdateSettings({ ...settings, antiJitter: !settings.antiJitter })}
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold ${
              settings.antiJitter
                ? 'bg-amber-500 text-zinc-950'
                : 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {settings.antiJitter ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* Column 2: System & Hardware Flags */}
      <div className="space-y-3 rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-zinc-100">System &amp; Hardware Flags</h3>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
          <div>
            <div className="text-xs font-medium text-zinc-200">OS Mode</div>
            <div className="text-[11px] text-zinc-500">Windows or macOS modifier mapping</div>
          </div>
          <div className="flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-[11px]">
            {(['win', 'mac'] as const).map((m) => (
              <button
                key={m}
                disabled={busy}
                onClick={() => onUpdateSettings({ ...settings, osMode: m })}
                className={`rounded-md px-2.5 py-1 font-semibold uppercase ${
                  settings.osMode === m ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {(
          [
            {
              title: 'WASD ↔ Arrow Keys Swap',
              desc: 'Swaps WASD with arrow cluster',
              val: settings.wasdArrowSwap,
              toggle: () => onUpdateSettings({ ...settings, wasdArrowSwap: !settings.wasdArrowSwap }),
            },
            {
              title: 'LED Power Cut',
              desc: 'Cuts LED power for zero RGB draw',
              val: settings.ledPowerOff,
              toggle: () => onUpdatePowerFlags(!settings.ledPowerOff, settings.winLock),
            },
          ] as const
        ).map((row) => (
          <div
            key={row.title}
            className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 p-3"
          >
            <div>
              <div className="text-xs font-medium text-zinc-200">{row.title}</div>
              <div className="text-[11px] text-zinc-500">{row.desc}</div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={row.toggle}
              className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                row.val
                  ? 'bg-amber-500 text-zinc-950'
                  : 'border border-zinc-700 bg-zinc-900 text-zinc-400'
              }`}
            >
              {row.val ? 'ON' : 'OFF'}
            </button>
          </div>
        ))}
      </div>

      {/* Column 3: Backup, Reset & Bootloader */}
      <div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Profiles &amp; Firmware Recovery</h3>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Tooltip content="Save all 4 onboard profiles, keymaps, macros & RGB settings to a JSON file">
            <button
              onClick={onExportJson}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-xs font-semibold text-zinc-200 hover:border-amber-400"
            >
              <Download className="h-3.5 w-3.5" /> Export JSON
            </button>
          </Tooltip>
          <Tooltip content="Restore profiles & settings from a previously exported Gauss JSON backup">
            <label className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-xs font-semibold text-zinc-200 hover:border-amber-400">
              <Upload className="h-3.5 w-3.5" /> Import JSON
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportJson(f);
                  e.target.value = '';
                }}
              />
            </label>
          </Tooltip>
        </div>

        <div className="space-y-2.5 border-t border-zinc-800 pt-3">
          {!confirmReset ? (
            <button
              disabled={busy}
              onClick={() => setConfirmReset(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs font-medium text-zinc-300 hover:border-amber-500/50 hover:text-amber-300"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Factory Reset Profile
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                onClick={async () => {
                  setConfirmReset(false);
                  await onFactoryReset();
                }}
                className="flex-1 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-zinc-950"
              >
                Confirm Reset
              </button>
              <button
                onClick={() => setConfirmReset(false)}
                className="rounded-xl border border-zinc-700 px-3 py-2 text-xs text-zinc-300"
              >
                Cancel
              </button>
            </div>
          )}

          {!confirmBoot ? (
            <button
              disabled={busy}
              onClick={() => setConfirmBoot(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs font-medium text-red-300 hover:bg-red-500/15"
            >
              <AlertOctagon className="h-3.5 w-3.5" /> Enter Bootloader Mode
            </button>
          ) : (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-[11px] text-red-200">
              <p className="mb-2">
                Reboots the keyboard into firmware bootloader mode. This clears saved profiles and requires a
                firmware updater to restore.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    setConfirmBoot(false);
                    await onRebootBootloader();
                  }}
                  className="flex-1 rounded-lg bg-red-500 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Enter Bootloader
                </button>
                <button
                  onClick={() => setConfirmBoot(false)}
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
