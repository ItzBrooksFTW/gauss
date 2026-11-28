import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Cpu,
  Download,
  Gauge,
  Globe,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import { POLLING_RATES } from '../data/ukIsoLayout';
import type { LayoutOverride } from '../hooks/useOsKeyboardLayout';
import type { DeviceSettings } from '../protocol/types';
import { CommitSlider } from './CommitSlider';
import { StudioSelect } from './StudioSelect';

interface SettingsPanelProps {
  settings: DeviceSettings;
  osLayoutOverride: LayoutOverride;
  osLayoutLabel: string;
  onSetOsLayoutOverride: (o: LayoutOverride) => void;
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
  osLayoutOverride,
  osLayoutLabel,
  onSetOsLayoutOverride,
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
  const [draftStab, setDraftStab] = useState(settings.stabilizerLevel);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmBoot, setConfirmBoot] = useState(false);

  useEffect(() => {
    setDraftStab(settings.stabilizerLevel);
  }, [settings.stabilizerLevel]);

  const effectiveFloorMm = 0.1 + 0.05 * draftStab;

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {/* Column 1: Polling Rate & Performance Tuning */}
      <div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-zinc-100">USB Polling &amp; Performance</h3>
          </div>
          <button
            disabled={busy}
            onClick={onOptimizeV509}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
            title="Sets 8000 Hz, Minimum Step 0.10 mm, Anti-Jitter OFF, RGB OFF"
          >
            <Sparkles className="h-3 w-3" /> Max Competitive
          </button>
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

        {/* Minimum Travel Step */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-200">Minimum Travel Step</span>
            <span
              className={`font-mono font-semibold ${
                draftStab === 0 ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              Lv {draftStab} ({effectiveFloorMm.toFixed(2)} mm)
            </span>
          </div>
          <CommitSlider
            min={0}
            max={5}
            step={1}
            showSteppers
            value={settings.stabilizerLevel}
            onDraftChange={setDraftStab}
            onCommit={(v) => onUpdateSettings({ ...settings, stabilizerLevel: v })}
          />
          <p className="mt-1.5 text-[11px] text-zinc-400">
            Keep at <strong className="text-emerald-400">0</strong> for the finest actuation step (0.10 mm).
            Higher levels add +0.05 mm each.
          </p>
        </div>

        {/* Anti-Jitter */}
        <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
          <div>
            <div className="text-xs font-medium text-zinc-200">Global Anti-Jitter Clamp</div>
            <div className="text-[11px] text-zinc-400">Clamps actuation ≥ 0.30 mm when ON.</div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => onUpdateSettings({ ...settings, antiJitter: !settings.antiJitter })}
            className={`rounded-full px-3 py-1 text-[11px] font-bold ${
              settings.antiJitter
                ? 'bg-amber-500 text-zinc-950'
                : 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {settings.antiJitter ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* Column 2: System, Locks & OS Layout Display */}
      <div className="space-y-3 rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-zinc-100">System &amp; Keycap Legends</h3>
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

        <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
          <div>
            <div className="text-xs font-medium text-zinc-200">Active Fn Layer</div>
            <div className="text-[11px] text-zinc-500">Selects Fn Layer 1 or Fn Layer 2 (also Fn + AltGr)</div>
          </div>
          <div className="flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-[11px]">
            {([0, 1] as const).map((fnIdx) => (
              <button
                key={fnIdx}
                disabled={busy}
                onClick={() => onUpdateSettings({ ...settings, activeFnLayer: fnIdx })}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  settings.activeFnLayer === fnIdx ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400'
                }`}
              >
                Fn {fnIdx + 1}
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

        {/* OS Layout & Physical Geometry Selector */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
              <Globe className="h-3.5 w-3.5 text-sky-400" /> Keyboard Layout
            </span>
            <span className="font-mono text-[10px] text-sky-300">{osLayoutLabel}</span>
          </div>
          <StudioSelect<LayoutOverride>
            ariaLabel="Keyboard Layout"
            value={osLayoutOverride}
            options={[
              { value: 'auto', label: 'Auto — Follow Active OS Layout', hint: 'OS' },
              { value: 'uk', label: 'UK ISO', hint: 'ISO' },
              { value: 'us', label: 'US ANSI / International', hint: 'ANSI' },
              { value: 'de', label: 'German', hint: 'QWERTZ' },
              { value: 'fr', label: 'French', hint: 'AZERTY' },
              { value: 'nordic', label: 'Nordic', hint: 'ISO' },
            ]}
            onChange={(val) => onSetOsLayoutOverride(val)}
          />
        </div>
      </div>

      {/* Column 3: Backup, Reset & Bootloader */}
      <div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Profiles &amp; Firmware Recovery</h3>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={onExportJson}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-xs font-semibold text-zinc-200 hover:border-amber-400"
          >
            <Download className="h-3.5 w-3.5" /> Export JSON
          </button>
          <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-xs font-semibold text-zinc-200 hover:border-amber-400">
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
