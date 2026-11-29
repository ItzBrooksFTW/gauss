import React, { useEffect, useState } from 'react';
import {
  Link,
  RotateCcw,
  Sliders,
  Sparkles,
  Unlink2,
  Zap,
} from 'lucide-react';
import { KEY_BY_IDX, SWITCH_TYPES, mmToUnits, normalizeSwitchTypeId, unitsToMm } from '../data/ukIsoLayout';
import type { KeyHallConfig } from '../protocol/types';
import { CommitSlider } from './CommitSlider';
import { StudioSelect } from './StudioSelect';
import { SwitchVisualizer } from './SwitchVisualizer';

interface PerformancePanelProps {
  selectedKeys: Set<number>;
  keys: Record<number, KeyHallConfig>;
  liveTravel: Record<number, number>;
  osLayoutMap: Map<string, string>;
  busy: boolean;
  onUpdateKeys: (indices: number[], patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>) => Promise<void>;
}

const ACTUATION_PILLS_MM = [0.1, 0.2, 0.3, 0.5, 1.0, 1.5, 2.0];
const RT_PILLS_MM = [0.1, 0.15, 0.2, 0.3, 0.5];

export const PerformancePanel: React.FC<PerformancePanelProps> = ({
  selectedKeys,
  keys,
  liveTravel,
  osLayoutMap,
  busy,
  onUpdateKeys,
}) => {
  const selectedList = Array.from(selectedKeys);
  const primaryIdx = selectedList[0];
  const primaryCfg = primaryIdx !== undefined ? keys[primaryIdx] : undefined;
  const primaryDef = primaryIdx !== undefined ? KEY_BY_IDX.get(primaryIdx) : undefined;

  const [linkRt, setLinkRt] = useState(true);
  const [separateRelease, setSeparateRelease] = useState(false);

  const [draftAct, setDraftAct] = useState<number | null>(null);
  const [draftRel, setDraftRel] = useState<number | null>(null);
  const [draftRtPress, setDraftRtPress] = useState<number | null>(null);
  const [draftRtRel, setDraftRtRel] = useState<number | null>(null);
  const [draftTopDz, setDraftTopDz] = useState<number | null>(null);
  const [draftBotDz, setDraftBotDz] = useState<number | null>(null);

  useEffect(() => {
    setDraftAct(null);
    setDraftRel(null);
    setDraftRtPress(null);
    setDraftRtRel(null);
    setDraftTopDz(null);
    setDraftBotDz(null);
    if (primaryCfg) {
      setLinkRt(primaryCfg.rtPressUnits === primaryCfg.rtReleaseUnits);
      setSeparateRelease(primaryCfg.actuationUnits !== primaryCfg.releaseUnits);
    }
  }, [
    primaryIdx,
    primaryCfg?.actuationUnits,
    primaryCfg?.releaseUnits,
    primaryCfg?.rtPressUnits,
    primaryCfg?.rtReleaseUnits,
    primaryCfg?.topDeadzoneUnits,
    primaryCfg?.bottomDeadzoneUnits,
  ]);

  const shownAct = draftAct ?? primaryCfg?.actuationUnits ?? 320;
  const shownRel = draftRel ?? primaryCfg?.releaseUnits ?? shownAct;
  const shownRtPress = draftRtPress ?? primaryCfg?.rtPressUnits ?? 30;
  const shownRtRel = draftRtRel ?? primaryCfg?.rtReleaseUnits ?? 30;
  const shownTopDz = draftTopDz ?? primaryCfg?.topDeadzoneUnits ?? 0;
  const shownBotDz = draftBotDz ?? primaryCfg?.bottomDeadzoneUnits ?? 20;

  const primaryLabel = (() => {
    if (!primaryDef) return '—';
    if (primaryDef.domCode && osLayoutMap.has(primaryDef.domCode)) {
      const ch = osLayoutMap.get(primaryDef.domCode);
      if (ch && ch.trim().length > 0) return ch.length === 1 ? ch.toUpperCase() : ch;
    }
    return primaryDef.label;
  })();

  const applyPreset = async (preset: 'fps' | 'ultra' | 'typing' | 'reset') => {
    if (selectedList.length === 0) return;
    if (preset === 'fps') {
      await onUpdateKeys(selectedList, {
        actuationUnits: mmToUnits(0.3),
        releaseUnits: mmToUnits(0.3),
        rtEnabled: true,
        rtPressUnits: mmToUnits(0.15),
        rtReleaseUnits: mmToUnits(0.15),
        topDeadzoneUnits: 0,
        bottomDeadzoneUnits: mmToUnits(0.1),
      });
    } else if (preset === 'ultra') {
      await onUpdateKeys(selectedList, {
        actuationUnits: mmToUnits(0.1),
        releaseUnits: mmToUnits(0.1),
        rtEnabled: true,
        rtPressUnits: mmToUnits(0.1),
        rtReleaseUnits: mmToUnits(0.1),
        topDeadzoneUnits: 0,
        bottomDeadzoneUnits: mmToUnits(0.05),
      });
    } else if (preset === 'typing') {
      await onUpdateKeys(selectedList, {
        actuationUnits: mmToUnits(1.8),
        releaseUnits: mmToUnits(1.6),
        rtEnabled: false,
        topDeadzoneUnits: mmToUnits(0.1),
        bottomDeadzoneUnits: mmToUnits(0.1),
      });
    } else {
      await onUpdateKeys(selectedList, {
        actuationUnits: mmToUnits(1.6),
        releaseUnits: mmToUnits(1.6),
        rtEnabled: false,
        rtPressUnits: mmToUnits(0.3),
        rtReleaseUnits: mmToUnits(0.3),
        mode: 0,
        socdPartnerIdx: 0xff,
        topDeadzoneUnits: 0,
        bottomDeadzoneUnits: mmToUnits(0.1),
      });
    }
  };

  if (!primaryCfg) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#0d1017]/80 p-10 text-center">
        <Sliders className="mx-auto mb-2.5 h-6 w-6 text-zinc-600" />
        <div className="text-sm font-semibold text-zinc-300">No Keys Selected</div>
        <p className="mt-1 text-xs text-zinc-500">
          Click or drag across any keys on the keyboard above — or pick a quick group like <strong>WASD</strong> or{' '}
          <strong>FPS</strong> — to configure actuation, Rapid Trigger, and deadzones.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-3 lg:grid-cols-[268px_1fr]">
      {/* Left: Animated Switch Cross-Section SVG */}
      <SwitchVisualizer
        keyLabel={selectedList.length === 1 ? primaryLabel : `${selectedList.length} Keys`}
        actuationUnits={shownAct}
        releaseUnits={shownRel}
        rtEnabled={primaryCfg.rtEnabled}
        rtPressUnits={shownRtPress}
        rtReleaseUnits={shownRtRel}
        topDeadzoneUnits={shownTopDz}
        bottomDeadzoneUnits={shownBotDz}
        liveTravelUnits={liveTravel[primaryIdx] ?? 0}
      />

      {/* Right: Clean Flagship Tuning Controls */}
      <div className="space-y-3">
        {/* Preset Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800/80 bg-[#0d1017] px-4 py-2.5">
          <div className="text-xs font-semibold text-zinc-200">
            {selectedList.length === 1
              ? `Tuning ${primaryLabel}`
              : `Batch Tuning ${selectedList.length} Selected Keys`}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              disabled={busy}
              onClick={() => applyPreset('fps')}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 font-semibold text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-40"
            >
              <Sparkles className="h-3 w-3" /> FPS Consistent (0.3 / 0.15)
            </button>
            <button
              disabled={busy}
              onClick={() => applyPreset('ultra')}
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 font-semibold text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-40"
            >
              Hair-Trigger (0.1 / 0.1)
            </button>
            <button
              disabled={busy}
              onClick={() => applyPreset('typing')}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-medium text-zinc-300 hover:border-zinc-500 disabled:opacity-40"
            >
              Typing (1.8)
            </button>
            <button
              disabled={busy}
              onClick={() => applyPreset('reset')}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200 disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          </div>
        </div>

        {/* Actuation + Rapid Trigger Grid */}
        <div className="grid gap-3 md:grid-cols-2">
          {/* Actuation Point Card */}
          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-zinc-100">Actuation Point</div>
                <div className="text-[11px] text-zinc-500">Initial trigger depth</div>
              </div>
              <div className="font-mono text-base font-bold text-amber-400">
                {unitsToMm(shownAct).toFixed(2)} <span className="text-[11px] font-normal text-zinc-500">mm</span>
              </div>
            </div>

            <CommitSlider
              min={20}
              max={700}
              step={10}
              showSteppers
              value={primaryCfg.actuationUnits}
              onDraftChange={setDraftAct}
              onCommit={(v) =>
                onUpdateKeys(
                  selectedList,
                  separateRelease ? { actuationUnits: v } : { actuationUnits: v, releaseUnits: v }
                )
              }
            />

            {/* Quick mm pills */}
            <div className="mt-3 flex flex-wrap gap-1">
              {ACTUATION_PILLS_MM.map((mm) => {
                const u = mmToUnits(mm);
                const active = Math.abs(shownAct - u) < 5;
                return (
                  <button
                    key={mm}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onUpdateKeys(
                        selectedList,
                        separateRelease ? { actuationUnits: u } : { actuationUnits: u, releaseUnits: u }
                      )
                    }
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition ${
                      active
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                    }`}
                  >
                    {mm.toFixed(1)}
                  </button>
                );
              })}
            </div>

            {/* Optional separate release point (when RT is off) */}
            {!primaryCfg.rtEnabled && (
              <div className="mt-3 border-t border-zinc-800/80 pt-3">
                <div className="mb-2 flex items-center justify-between text-[11px]">
                  <label className="flex cursor-pointer items-center gap-1.5 text-zinc-400">
                    <input
                      type="checkbox"
                      checked={separateRelease}
                      onChange={(e) => {
                        setSeparateRelease(e.target.checked);
                        if (!e.target.checked) {
                          onUpdateKeys(selectedList, { releaseUnits: primaryCfg.actuationUnits });
                        }
                      }}
                      className="accent-violet-400"
                    />
                    Separate Release Point (Hysteresis)
                  </label>
                  {separateRelease && (
                    <span className="font-mono font-semibold text-violet-300">
                      {unitsToMm(shownRel).toFixed(2)} mm
                    </span>
                  )}
                </div>
                {separateRelease && (
                  <CommitSlider
                    min={20}
                    max={700}
                    step={10}
                    accent="violet"
                    showSteppers
                    value={primaryCfg.releaseUnits}
                    onDraftChange={setDraftRel}
                    onCommit={(v) => onUpdateKeys(selectedList, { releaseUnits: v })}
                  />
                )}
              </div>
            )}
          </div>

          {/* Rapid Trigger Card */}
          <div className="rounded-2xl border border-sky-500/25 bg-gradient-to-b from-sky-500/[0.06] to-[#0d1017] p-3.5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-sky-400" />
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Rapid Trigger</div>
                  <div className="text-[11px] text-zinc-500">Dynamic reset &amp; re-actuation</div>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => onUpdateKeys(selectedList, { rtEnabled: !primaryCfg.rtEnabled })}
                className={`rounded-full px-3 py-1 text-[11px] font-bold tracking-wide transition ${
                  primaryCfg.rtEnabled
                    ? 'bg-sky-400 text-zinc-950 shadow-[0_0_12px_rgba(56,189,248,0.4)]'
                    : 'border border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {primaryCfg.rtEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="text-zinc-300">
                    {linkRt ? 'Press & Release Sensitivity' : 'Press Sensitivity (↓)'}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-sky-300">
                      {unitsToMm(shownRtPress).toFixed(2)} mm
                    </span>
                    <button
                      type="button"
                      onClick={() => setLinkRt((l) => !l)}
                      title={linkRt ? 'Unlink Press & Release' : 'Link Press & Release'}
                      className="rounded border border-zinc-700 bg-zinc-900 p-1 text-zinc-400 hover:border-sky-400 hover:text-sky-300"
                    >
                      {linkRt ? <Link className="h-3 w-3" /> : <Unlink2 className="h-3 w-3" />}
                    </button>
                  </div>
                </div>
                <CommitSlider
                  min={10}
                  max={400}
                  step={10}
                  accent="sky"
                  showSteppers
                  disabled={!primaryCfg.rtEnabled}
                  value={primaryCfg.rtPressUnits}
                  onDraftChange={(v) => {
                    setDraftRtPress(v);
                    if (linkRt) setDraftRtRel(v);
                  }}
                  onCommit={(v) =>
                    onUpdateKeys(
                      selectedList,
                      linkRt ? { rtPressUnits: v, rtReleaseUnits: v } : { rtPressUnits: v }
                    )
                  }
                />
              </div>

              {!linkRt && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="text-zinc-300">Release Sensitivity (↑)</span>
                    <span className="font-mono font-semibold text-sky-300">
                      {unitsToMm(shownRtRel).toFixed(2)} mm
                    </span>
                  </div>
                  <CommitSlider
                    min={10}
                    max={400}
                    step={10}
                    accent="sky"
                    showSteppers
                    disabled={!primaryCfg.rtEnabled}
                    value={primaryCfg.rtReleaseUnits}
                    onDraftChange={setDraftRtRel}
                    onCommit={(v) => onUpdateKeys(selectedList, { rtReleaseUnits: v })}
                  />
                </div>
              )}

              {/* Quick RT pills */}
              <div className="flex flex-wrap gap-1">
                {RT_PILLS_MM.map((mm) => {
                  const u = mmToUnits(mm);
                  const active = primaryCfg.rtEnabled && Math.abs(shownRtPress - u) < 5;
                  return (
                    <button
                      key={mm}
                      type="button"
                      disabled={busy || !primaryCfg.rtEnabled}
                      onClick={() =>
                        onUpdateKeys(selectedList, { rtPressUnits: u, rtReleaseUnits: u })
                      }
                      className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition disabled:opacity-35 ${
                        active
                          ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-sky-500/60 hover:text-zinc-200'
                      }`}
                    >
                      {mm.toFixed(2)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Deadzones & Switch LUT Row */}
        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-300">Top Deadzone</span>
              <span className="font-mono font-semibold text-emerald-300">
                {unitsToMm(shownTopDz).toFixed(2)} mm
              </span>
            </div>
            <CommitSlider
              min={0}
              max={200}
              step={10}
              accent="emerald"
              showSteppers
              value={primaryCfg.topDeadzoneUnits}
              onDraftChange={setDraftTopDz}
              onCommit={(v) => onUpdateKeys(selectedList, { topDeadzoneUnits: v })}
            />
          </div>

          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-300">Bottom Deadzone</span>
              <span className="font-mono font-semibold text-emerald-300">
                {unitsToMm(shownBotDz).toFixed(2)} mm
              </span>
            </div>
            <CommitSlider
              min={0}
              max={200}
              step={10}
              accent="emerald"
              showSteppers
              value={primaryCfg.bottomDeadzoneUnits}
              onDraftChange={setDraftBotDz}
              onCommit={(v) => onUpdateKeys(selectedList, { bottomDeadzoneUnits: v })}
            />
          </div>

          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-300">Switch Profile</span>
            </div>
            <StudioSelect
              disabled={busy}
              ariaLabel="Switch Profile"
              value={normalizeSwitchTypeId(primaryCfg.switchTypeId)}
              options={SWITCH_TYPES.map((sw) => ({
                value: sw.id,
                label: sw.name,
                hint: `${sw.maxTravelMm.toFixed(2)} mm`,
              }))}
              onChange={(id) => onUpdateKeys(selectedList, { switchTypeId: id })}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
