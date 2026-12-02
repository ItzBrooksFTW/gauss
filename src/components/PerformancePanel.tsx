import React, { useEffect, useState } from 'react';
import {
  Link,
  RotateCcw,
  Sparkles,
  Unlink2,
  Zap,
} from 'lucide-react';
import { KEY_BY_IDX, SWITCH_TYPES, mmToUnits, normalizeSwitchTypeId, unitsToMm } from '../data/ukIsoLayout';
import type { KeyHallConfig } from '../protocol/types';
import { CommitSlider } from './CommitSlider';
import type { KeyboardHighlightFeature } from './KeyboardVisual';
import { StudioSelect } from './StudioSelect';
import { SwitchVisualizer } from './SwitchVisualizer';
import { Tooltip } from './Tooltip';

interface PerformancePanelProps {
  selectedKeys: Set<number>;
  keys: Record<number, KeyHallConfig>;
  liveTravel: Record<number, number>;
  osLayoutMap: Map<string, string>;
  busy: boolean;
  onUpdateKeys: (indices: number[], patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>) => Promise<void>;
  onHoverFeature?: (feature: KeyboardHighlightFeature) => void;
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
  onHoverFeature,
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
    } else {
      setLinkRt(true);
      setSeparateRelease(false);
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

  const hasSelection = Boolean(primaryCfg);
  const controlsDisabled = busy || !hasSelection;
  const rtEnabled = primaryCfg?.rtEnabled ?? false;
  const disabledCardClass = !hasSelection ? 'opacity-50 grayscale-[30%] select-none' : '';

  return (
    <div className="grid gap-3 lg:grid-cols-[268px_1fr]">
      {/* Left: Animated Switch Cross-Section SVG */}
      <SwitchVisualizer
        keyLabel={!hasSelection ? 'None' : selectedList.length === 1 ? primaryLabel : `${selectedList.length} Keys`}
        actuationUnits={shownAct}
        releaseUnits={shownRel}
        rtEnabled={rtEnabled}
        rtPressUnits={shownRtPress}
        rtReleaseUnits={shownRtRel}
        topDeadzoneUnits={shownTopDz}
        bottomDeadzoneUnits={shownBotDz}
        liveTravelUnits={primaryIdx !== undefined ? (liveTravel[primaryIdx] ?? 0) : 0}
        disabled={!hasSelection}
      />

      {/* Right: Clean Flagship Tuning Controls */}
      <div className="space-y-3">
        {/* Preset Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800/80 bg-[#0d1017] px-4 py-2.5">
          <div className={`text-xs font-semibold ${hasSelection ? 'text-zinc-200' : 'text-zinc-500'}`}>
            {!hasSelection
              ? 'Select a key above to configure'
              : selectedList.length === 1
                ? `Tuning ${primaryLabel}`
                : `Batch Tuning ${selectedList.length} Selected Keys`}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <Tooltip content="Actuation 0.30 mm · Rapid Trigger 0.15 mm · 0.10 mm bottom deadzone — balanced for competitive FPS">
              <button
                disabled={controlsDisabled}
                onClick={() => applyPreset('fps')}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 font-semibold text-sky-300 transition hover:bg-sky-500/20 disabled:pointer-events-none disabled:opacity-40"
              >
                <Sparkles className="h-3 w-3" /> FPS Consistent (0.3 / 0.15)
              </button>
            </Tooltip>
            <Tooltip content="Actuation 0.10 mm · Rapid Trigger 0.10 mm — fastest possible response (may require 0.10 mm travel floor)">
              <button
                disabled={controlsDisabled}
                onClick={() => applyPreset('ultra')}
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 font-semibold text-amber-300 transition hover:bg-amber-500/20 disabled:pointer-events-none disabled:opacity-40"
              >
                Hair-Trigger (0.1 / 0.1)
              </button>
            </Tooltip>
            <Tooltip content="Actuation 1.80 mm · Release 1.60 mm · Rapid Trigger OFF — comfortable for typing">
              <button
                disabled={controlsDisabled}
                onClick={() => applyPreset('typing')}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-medium text-zinc-300 hover:border-zinc-500 disabled:pointer-events-none disabled:opacity-40"
              >
                Typing (1.8)
              </button>
            </Tooltip>
            <Tooltip content="Restore default 1.60 mm actuation, disable Rapid Trigger & clear special key mode">
              <button
                disabled={controlsDisabled}
                onClick={() => applyPreset('reset')}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200 disabled:pointer-events-none disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </Tooltip>
          </div>
        </div>

        {/* Actuation + Rapid Trigger Grid */}
        <div className={`grid gap-3 transition-opacity md:grid-cols-2 ${disabledCardClass}`}>
          {/* Actuation Point Card */}
          <div
            onMouseEnter={() => onHoverFeature?.('actuation')}
            onMouseLeave={() => onHoverFeature?.(null)}
            className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-zinc-100">
                  {separateRelease && !rtEnabled ? 'Actuation Point (↓)' : 'Actuation Point'}
                </div>
                <div className="text-[11px] text-zinc-500">
                  {rtEnabled
                    ? 'Initial trigger depth (RT handles release)'
                    : separateRelease
                      ? 'Press trigger depth (↓)'
                      : 'Press & release depth'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="font-mono text-base font-bold text-amber-400">
                  {unitsToMm(shownAct).toFixed(2)} <span className="text-[11px] font-normal text-zinc-500">mm</span>
                </div>
                <Tooltip
                  content={
                    rtEnabled
                      ? 'Disable Rapid Trigger to unlink Release Point'
                      : separateRelease
                        ? 'Link Actuation & Release depths together'
                        : 'Set a separate Release Point depth'
                  }
                >
                  <button
                    type="button"
                    disabled={controlsDisabled || rtEnabled}
                    onClick={() => {
                      const nextSeparate = !separateRelease;
                      setSeparateRelease(nextSeparate);
                      if (
                        !nextSeparate &&
                        primaryCfg &&
                        primaryCfg.releaseUnits !== primaryCfg.actuationUnits
                      ) {
                        onUpdateKeys(selectedList, { releaseUnits: primaryCfg.actuationUnits });
                      }
                    }}
                    className="rounded border border-zinc-700 bg-zinc-900 p-1 text-zinc-400 hover:border-amber-400 hover:text-amber-300 disabled:pointer-events-none disabled:opacity-40"
                  >
                    {separateRelease && !rtEnabled ? <Unlink2 className="h-3 w-3" /> : <Link className="h-3 w-3" />}
                  </button>
                </Tooltip>
              </div>
            </div>

            <CommitSlider
              min={20}
              max={700}
              step={10}
              showSteppers
              disabled={controlsDisabled}
              value={primaryCfg?.actuationUnits ?? 320}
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
                const active = hasSelection && Math.abs(shownAct - u) < 5;
                return (
                  <button
                    key={mm}
                    type="button"
                    disabled={controlsDisabled}
                    onClick={() =>
                      onUpdateKeys(
                        selectedList,
                        separateRelease ? { actuationUnits: u } : { actuationUnits: u, releaseUnits: u }
                      )
                    }
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition disabled:pointer-events-none disabled:opacity-40 ${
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

            {/* Unlinked Release Point (when RT is off) */}
            {separateRelease && !rtEnabled && (
              <div className="mt-3 border-t border-zinc-800/80 pt-3">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="text-zinc-300">Release Point (↑)</span>
                  <span className="font-mono font-semibold text-emerald-300">
                    {unitsToMm(shownRel).toFixed(2)} mm
                  </span>
                </div>
                <CommitSlider
                  min={20}
                  max={700}
                  step={10}
                  accent="emerald"
                  showSteppers
                  disabled={controlsDisabled}
                  value={primaryCfg?.releaseUnits ?? shownAct}
                  onDraftChange={setDraftRel}
                  onCommit={(v) => onUpdateKeys(selectedList, { releaseUnits: v })}
                />
              </div>
            )}
          </div>

          {/* Rapid Trigger Card */}
          <div
            onMouseEnter={() => onHoverFeature?.('rt')}
            onMouseLeave={() => onHoverFeature?.(null)}
            className="rounded-2xl border border-sky-500/25 bg-gradient-to-b from-sky-500/[0.06] to-[#0d1017] p-3.5"
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-sky-400" />
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Rapid Trigger</div>
                  <div className="text-[11px] text-zinc-500">Dynamic reset &amp; re-actuation</div>
                </div>
              </div>
              <Tooltip content="Reset and re-actuate key dynamically at any depth based on travel direction">
                <button
                  type="button"
                  disabled={controlsDisabled}
                  onClick={() => onUpdateKeys(selectedList, { rtEnabled: !rtEnabled })}
                  className={`rounded-full px-3 py-1 text-[11px] font-bold tracking-wide transition disabled:pointer-events-none disabled:opacity-40 ${
                    rtEnabled
                      ? 'bg-sky-400 text-zinc-950 shadow-[0_0_12px_rgba(56,189,248,0.4)]'
                      : 'border border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {rtEnabled ? 'ON' : 'OFF'}
                </button>
              </Tooltip>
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
                    <Tooltip content={linkRt ? 'Unlink Press & Release sensitivity' : 'Link Press & Release sensitivity'}>
                      <button
                        type="button"
                        disabled={controlsDisabled}
                        onClick={() => {
                          const nextLink = !linkRt;
                          setLinkRt(nextLink);
                          if (
                            nextLink &&
                            primaryCfg &&
                            primaryCfg.rtReleaseUnits !== primaryCfg.rtPressUnits
                          ) {
                            onUpdateKeys(selectedList, { rtReleaseUnits: primaryCfg.rtPressUnits });
                          }
                        }}
                        className="rounded border border-zinc-700 bg-zinc-900 p-1 text-zinc-400 hover:border-sky-400 hover:text-sky-300 disabled:pointer-events-none disabled:opacity-40"
                      >
                        {linkRt ? <Link className="h-3 w-3" /> : <Unlink2 className="h-3 w-3" />}
                      </button>
                    </Tooltip>
                  </div>
                </div>
                <CommitSlider
                  min={10}
                  max={400}
                  step={10}
                  accent="sky"
                  showSteppers
                  disabled={controlsDisabled || !rtEnabled}
                  value={primaryCfg?.rtPressUnits ?? 30}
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
                    <span className="font-mono font-semibold text-violet-300">
                      {unitsToMm(shownRtRel).toFixed(2)} mm
                    </span>
                  </div>
                  <CommitSlider
                    min={10}
                    max={400}
                    step={10}
                    accent="violet"
                    showSteppers
                    disabled={controlsDisabled || !rtEnabled}
                    value={primaryCfg?.rtReleaseUnits ?? 30}
                    onDraftChange={setDraftRtRel}
                    onCommit={(v) => onUpdateKeys(selectedList, { rtReleaseUnits: v })}
                  />
                </div>
              )}

              {/* Quick RT pills */}
              <div className="flex flex-wrap gap-1">
                {RT_PILLS_MM.map((mm) => {
                  const u = mmToUnits(mm);
                  const active = hasSelection && rtEnabled && Math.abs(shownRtPress - u) < 5;
                  return (
                    <button
                      key={mm}
                      type="button"
                      disabled={controlsDisabled || !rtEnabled}
                      onClick={() =>
                        onUpdateKeys(selectedList, { rtPressUnits: u, rtReleaseUnits: u })
                      }
                      className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition disabled:pointer-events-none disabled:opacity-35 ${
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
        <div className={`grid gap-3 transition-opacity md:grid-cols-3 ${disabledCardClass}`}>
          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <Tooltip content="Ignore minor keycap wobble or sensor noise at the top of the keystroke">
                <span className="cursor-help font-medium text-zinc-300 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                  Top Deadzone
                </span>
              </Tooltip>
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
              disabled={controlsDisabled}
              value={primaryCfg?.topDeadzoneUnits ?? 0}
              onDraftChange={setDraftTopDz}
              onCommit={(v) => onUpdateKeys(selectedList, { topDeadzoneUnits: v })}
            />
          </div>

          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <Tooltip content="Reserve travel at full bottom-out so Rapid Trigger resets reliably before hitting the housing">
                <span className="cursor-help font-medium text-zinc-300 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                  Bottom Deadzone
                </span>
              </Tooltip>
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
              disabled={controlsDisabled}
              value={primaryCfg?.bottomDeadzoneUnits ?? 20}
              onDraftChange={setDraftBotDz}
              onCommit={(v) => onUpdateKeys(selectedList, { bottomDeadzoneUnits: v })}
            />
          </div>

          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <Tooltip content="Select the magnetic flux LUT matching your physical Hall-effect switch">
                <span className="cursor-help font-medium text-zinc-300 underline decoration-zinc-700 decoration-dotted underline-offset-2">
                  Switch Profile
                </span>
              </Tooltip>
            </div>
            <StudioSelect
              disabled={controlsDisabled}
              ariaLabel="Switch Profile"
              value={normalizeSwitchTypeId(primaryCfg?.switchTypeId ?? 0)}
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
