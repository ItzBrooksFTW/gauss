import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  Ban,
  Keyboard,
  Layers,
  Link2,
  Repeat,
  Timer,
  Unlink,
  X,
} from 'lucide-react';
import {
  KEY_BY_IDX,
  UK_ISO_KEYS,
  getFilteredRemapKeycodes,
  isMechanicalSwitch,
  type BoardLayoutDef,
  type RemapGroup,
} from '../data/ukIsoLayout';
import type { RongyuanMatrixSlot } from '../protocol/rongyuan/types';
import type { DeviceSettings, KeyActionMode, KeyHallConfig } from '../protocol/types';
import { CommitSlider } from './CommitSlider';
import { DksEditor } from './DksEditor';
import type { KeyboardHighlightFeature } from './KeyboardVisual';
import { getKeycodeVisual } from './KeyVisuals';
import { SlidingPill } from './SlidingPill';
import { Tooltip } from './Tooltip';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';

interface AdvancedKeysPanelProps {
  selectedKeys: Set<number>;
  subTab: AdvSubTab;
  onSubTabChange: (tab: AdvSubTab) => void;
  keys: Record<number, KeyHallConfig>;
  actionSlots: Record<0 | 1 | 2 | 3, Record<number, number>>;
  liveTravel: Record<number, number>;
  settings: DeviceSettings;
  travelStepUnits: number;
  travelShiftMultiplier: number;
  unitsPerMm?: number;
  osLayoutMap: Map<string, string>;
  boardLayout?: BoardLayoutDef;
  slots?: RongyuanMatrixSlot[];
  profileMaxTravelMm?: number;
  supportsSwitchTypes?: boolean;
  supportsFalsetouchGuard?: boolean;
  supportsSnapKey?: boolean;
  modTapTickMs?: 5 | 10;
  isYc500?: boolean;
  firmwareVersion?: string;
  busy: boolean;
  onUpdateKeys: (indices: number[], patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>) => Promise<void>;
  onWriteActionSlot: (indices: number[], slot: 0 | 1 | 2 | 3, code: number) => Promise<void>;
  onHydrateDksKey?: (keyIdx: number) => Promise<void>;
  onRestoreDefaultBaseKeys?: (indices: number[]) => Promise<void>;
  onRunHistoryGroup?: <T>(label: string, fn: () => Promise<T> | T) => Promise<T>;
  onHoverFeature?: (feature: KeyboardHighlightFeature) => void;
}

export type AdvSubTab = 'socd' | 'dks' | 'modtap' | 'toggle';

export function getFirstAdvancedTabForKey(cfg: KeyHallConfig | undefined): AdvSubTab | null {
  if (!cfg) return null;
  if (cfg.mode === 7) return 'socd';
  if (cfg.mode === 2) return 'dks';
  if (cfg.mode === 3) return 'modtap';
  if (cfg.mode === 4 || cfg.mode === 5) return 'toggle';
  return null;
}

const PICKER_GROUPS: ('All' | RemapGroup)[] = [
  'All',
  'Alphas',
  'Modifiers',
  'Numbers & Punct',
  'F1–F24',
  'Nav & System',
  'Media',
  'Mouse',
  'Numpad',
  'Keyboard & Profiles',
];

export const AdvancedKeysPanel: React.FC<AdvancedKeysPanelProps> = ({
  selectedKeys,
  subTab,
  onSubTabChange,
  keys,
  actionSlots,
  liveTravel,
  settings,
  travelStepUnits,
  travelShiftMultiplier,
  unitsPerMm = 200,
  osLayoutMap,
  boardLayout,
  slots,
  profileMaxTravelMm,
  supportsSwitchTypes = true,
  supportsFalsetouchGuard = true,
  supportsSnapKey = true,
  modTapTickMs = 5,
  isYc500 = false,
  firmwareVersion,
  busy,
  onUpdateKeys,
  onWriteActionSlot,
  onHydrateDksKey,
  onRestoreDefaultBaseKeys,
  onRunHistoryGroup,
  onHoverFeature,
}) => {
  const [draftMtDelay, setDraftMtDelay] = useState<number | null>(null);

  // Reusable keycode picker modal state for DKS / Mod-Tap / Toggle
  const [pickerTarget, setPickerTarget] = useState<{
    slot: 0 | 1 | 2 | 3;
    title: string;
  } | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerGroup, setPickerGroup] = useState<'All' | RemapGroup>('All');
  const lastPickerTargetRef = useRef(pickerTarget);
  if (pickerTarget) lastPickerTargetRef.current = pickerTarget;
  const pickerPresence = useAnimatedPresence(Boolean(pickerTarget), 140);
  const subTabPill = useSlidingIndicator(subTab);
  const pickerGroupPill = useSlidingIndicator(pickerGroup, [pickerPresence.mounted]);

  const layoutKeys = boardLayout?.keys ?? UK_ISO_KEYS;
  const layoutKeyByIdx = boardLayout?.keyByIdx ?? KEY_BY_IDX;
  const slotByIdx = React.useMemo(
    () => (slots ? new Map(slots.map((s) => [s.keyIdx, s])) : null),
    [slots]
  );

  const selectedList = Array.from(selectedKeys);
  const primaryIdx = selectedList[0];
  const primaryCfg = primaryIdx !== undefined ? keys[primaryIdx] : undefined;
  const primaryDef = primaryIdx !== undefined ? layoutKeyByIdx.get(primaryIdx) : undefined;
  const primaryDefaultCode =
    primaryDef?.defaultCode ??
    (primaryIdx !== undefined ? slotByIdx?.get(primaryIdx)?.defaultCode : undefined) ??
    0;
  const anySelectedMechanical = selectedList.some((idx) =>
    isMechanicalSwitch(keys[idx]?.switchTypeId)
  );

  // Resolve WASD key indices dynamically by HID usage (A=0x04, D=0x07, W=0x1A, S=0x16)
  const findKeyIdxByUsage = (usageCode: number): number | null => {
    for (const k of layoutKeys) {
      if (k.defaultCode === usageCode) return k.keyIdx;
    }
    if (slots) {
      for (const s of slots) {
        if (s.defaultCode === usageCode) return s.keyIdx;
      }
    }
    return null;
  };
  const keyIdxA = findKeyIdxByUsage(0x00040000);
  const keyIdxD = findKeyIdxByUsage(0x00070000);
  const keyIdxW = findKeyIdxByUsage(0x001a0000);
  const keyIdxS = findKeyIdxByUsage(0x00160000);

  useEffect(() => {
    setDraftMtDelay(null);
  }, [primaryIdx, primaryCfg?.modTapDelay]);

  const labelFor = (idx: number) => {
    const def = layoutKeyByIdx.get(idx);
    if (def) {
      if (def.domCode && osLayoutMap.has(def.domCode)) {
        const ch = osLayoutMap.get(def.domCode);
        if (ch && ch.trim().length > 0) return ch.length === 1 ? ch.toUpperCase() : ch;
      }
      return def.label;
    }
    const slot = slotByIdx?.get(idx);
    if (slot) return slot.label;
    return `k${idx}`;
  };

  const getSlotCode = (slot: 0 | 1 | 2 | 3): number => {
    if (primaryIdx === undefined) return 0;
    const stored = actionSlots[slot]?.[primaryIdx];
    if (stored !== undefined) return stored;
    return slot === 0 ? primaryDefaultCode : 0;
  };

  // Existing SOCD pairs
  const socdPairs: [number, number][] = [];
  const seen = new Set<number>();
  const allIndices = slots && !boardLayout ? slots.map((s) => s.keyIdx) : layoutKeys.map((k) => k.keyIdx);
  for (const keyIdx of allIndices) {
    const c = keys[keyIdx];
    if (c?.mode === 7 && c.socdPartnerIdx !== 0xff && !seen.has(keyIdx)) {
      seen.add(keyIdx);
      seen.add(c.socdPartnerIdx);
      socdPairs.push([keyIdx, c.socdPartnerIdx]);
    }
  }

  const isAlreadyPaired = (a: number, b: number) =>
    keys[a]?.mode === 7 &&
    keys[a]?.socdPartnerIdx === b &&
    keys[b]?.mode === 7 &&
    keys[b]?.socdPartnerIdx === a;

  const selectedAlreadyPaired =
    selectedList.length === 2 && isAlreadyPaired(selectedList[0], selectedList[1]);

  const pairSocd = async (a: number, b: number) => {
    await onUpdateKeys([a], { mode: 7, socdPartnerIdx: b });
    await onUpdateKeys([b], { mode: 7, socdPartnerIdx: a });
  };

  const unpairSocd = async (a: number, b: number) => {
    await onUpdateKeys([a, b], { mode: 0, socdPartnerIdx: 0xff });
  };

  const setKeyMode = async (mode: KeyActionMode) => {
    if (selectedList.length === 0) return;
    await onUpdateKeys(selectedList, { mode, socdPartnerIdx: mode === 7 ? undefined : 0xff });
  };

  const runGrouped = async (label: string, fn: () => Promise<void>) => {
    if (onRunHistoryGroup) {
      await onRunHistoryGroup(label, fn);
    } else {
      await fn();
    }
  };

  const toggleModTap = async () => {
    if (!primaryCfg || selectedList.length === 0) return;
    if (primaryCfg.mode === 3) {
      await runGrouped('Disable Mod-Tap', async () => {
        const modTapIndices = selectedList.filter((idx) => keys[idx]?.mode === 3);
        await onUpdateKeys(selectedList, { mode: 0, socdPartnerIdx: 0xff });
        if (modTapIndices.length > 0 && onRestoreDefaultBaseKeys) {
          await onRestoreDefaultBaseKeys(modTapIndices);
        }
      });
    } else {
      await runGrouped('Enable Mod-Tap', async () => {
        for (const idx of selectedList) {
          const existingTap = actionSlots[1]?.[idx] ?? 0;
          if (existingTap === 0) {
            const baseCode = actionSlots[0]?.[idx] ?? layoutKeyByIdx.get(idx)?.defaultCode ?? 0;
            if (baseCode !== 0) {
              await onWriteActionSlot([idx], 1, baseCode);
            }
          }
        }
        await onUpdateKeys(selectedList, { mode: 3, socdPartnerIdx: 0xff });
      });
    }
  };

  const openKeyPicker = (slot: 0 | 1 | 2 | 3, title: string) => {
    setPickerSearch('');
    setPickerGroup('All');
    setPickerTarget({ slot, title });
  };

  const filteredPickerKeys = getFilteredRemapKeycodes(pickerGroup, pickerSearch, osLayoutMap);

  useEffect(() => {
    if (!supportsSnapKey && subTab === 'socd') {
      onSubTabChange('dks');
    }
  }, [supportsSnapKey, subTab, onSubTabChange]);

  const renderSlotButton = (
    slot: 0 | 1 | 2 | 3,
    title: string,
    accent: 'violet' | 'sky' | 'amber' = 'violet',
    forceDisabled = false
  ) => {
    const code = getSlotCode(slot);
    const meta = getKeycodeVisual(code, osLayoutMap);
    const Icon = meta.icon;
    const borderCls =
      code === 0
        ? 'border-dashed border-zinc-700 bg-zinc-950/70 text-zinc-400 hover:border-amber-400 hover:text-zinc-200'
        : accent === 'sky'
          ? 'border-sky-400/50 bg-sky-500/10 text-sky-200 hover:border-sky-300'
          : accent === 'amber'
            ? 'border-amber-400/50 bg-amber-500/10 text-amber-200 hover:border-amber-300'
            : 'border-violet-400/50 bg-violet-500/10 text-violet-200 hover:border-violet-300';

    return (
      <button
        type="button"
        disabled={busy || selectedList.length === 0 || forceDisabled}
        onClick={() => {
          setPickerSearch('');
          setPickerGroup('All');
          setPickerTarget({ slot, title });
        }}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-40 ${borderCls}`}
      >
        {Icon ? <Icon className="h-3.5 w-3.5 shrink-0" /> : <Keyboard className="h-3.5 w-3.5 shrink-0 opacity-60" />}
        <span className="truncate">{code === 0 ? 'Pick Key…' : meta.fullName}</span>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      {/* Sub-mode switcher */}
      <div ref={subTabPill.containerRef} className="relative flex flex-wrap gap-2">
        <SlidingPill
          above
          rect={subTabPill.rect}
          className="rounded-xl border border-amber-400/70 bg-amber-500/15"
        />
        {(
          [
            ...(supportsSnapKey
              ? [
                  {
                    id: 'socd' as const,
                    label: 'SOCD Snap Key',
                    icon: Link2,
                    badge: `${socdPairs.length}`,
                    tip: 'Pair two opposing keys with last-input priority (zero counter-strafe overlap)',
                  },
                ]
              : []),
            {
              id: 'dks',
              label: 'DKS (Dynamic Keystroke)',
              icon: Layers,
              tip: 'Trigger up to 4 different actions at light press, bottom-out, and release stages',
            },
            {
              id: 'modtap',
              label: 'Mod-Tap (MT)',
              icon: Timer,
              tip: 'Send one key on a quick tap and a different key/modifier when held',
            },
            {
              id: 'toggle',
              label: 'Toggle Key (TGL)',
              icon: Repeat,
              tip: 'Press once to latch a key held down; press again to release',
            },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <Tooltip key={t.id} content={t.tip}>
              <button
                data-sliding-active={active ? 'true' : undefined}
                onClick={() => onSubTabChange(t.id)}
                onMouseEnter={() => onHoverFeature?.(t.id)}
                onMouseLeave={() => onHoverFeature?.(null)}
                className={`relative z-10 inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition active:scale-[0.98] ${
                  active
                    ? 'border-transparent text-amber-200'
                    : 'border-zinc-800 bg-[#0d1017]/80 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-900/70 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
                {'badge' in t && (
                  <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                    {t.badge}
                  </span>
                )}
              </button>
            </Tooltip>
          );
        })}
      </div>

      {!supportsSnapKey && (
        <div className="animate-panel-in flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3.5 py-2 text-[11px] text-amber-200/90">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            <strong>SOCD / Snap Key</strong> is hidden on this keyboard&apos;s current firmware
            {firmwareVersion ? ` (${firmwareVersion})` : ''} — requires firmware <span className="font-mono">V300+</span> on legacy YC3121 boards.
          </span>
        </div>
      )}

      {/* SOCD */}
      {subTab === 'socd' && (
        <div
          key="socd"
          onMouseEnter={() => onHoverFeature?.('socd')}
          onMouseLeave={() => onHoverFeature?.(null)}
          className="animate-panel-in grid gap-4 lg:grid-cols-2"
        >
          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
            <h3 className="mb-2 text-sm font-semibold text-zinc-100">
              Pair Opposing Keys (Last-Input Priority)
            </h3>
            <p className="mb-4 text-xs leading-relaxed text-zinc-400">
              Click <strong>2 keys</strong> on the keyboard above to bind them into a zero-overlap Snap-Key pair.
            </p>
            <div className="mb-4 flex flex-wrap gap-2">
              <button
                disabled={selectedList.length !== 2 || selectedAlreadyPaired || busy}
                onClick={() =>
                  selectedList.length === 2 && pairSocd(selectedList[0], selectedList[1])
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-35"
              >
                <Link2 className="h-3.5 w-3.5" />
                {selectedList.length === 2
                  ? selectedAlreadyPaired
                    ? `Already Paired (${labelFor(selectedList[0])} ↔ ${labelFor(selectedList[1])})`
                    : `Pair ${labelFor(selectedList[0])} ↔ ${labelFor(selectedList[1])}`
                  : `Select 2 Keys (${selectedList.length} selected)`}
              </button>
              {keyIdxA !== null && keyIdxD !== null && (
                <button
                  disabled={busy || isAlreadyPaired(keyIdxA, keyIdxD)}
                  onClick={() => pairSocd(keyIdxA, keyIdxD)}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-emerald-400 hover:bg-zinc-800/80 active:scale-95 disabled:opacity-35 disabled:hover:border-zinc-700"
                >
                  Quick {labelFor(keyIdxA)} ↔ {labelFor(keyIdxD)}
                </button>
              )}
              {keyIdxW !== null && keyIdxS !== null && (
                <button
                  disabled={busy || isAlreadyPaired(keyIdxW, keyIdxS)}
                  onClick={() => pairSocd(keyIdxW, keyIdxS)}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-emerald-400 hover:bg-zinc-800/80 active:scale-95 disabled:opacity-35 disabled:hover:border-zinc-700"
                >
                  Quick {labelFor(keyIdxW)} ↔ {labelFor(keyIdxS)}
                </button>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
            <h3 className="mb-3 text-sm font-semibold text-zinc-100">
              Active SOCD Pairs ({socdPairs.length})
            </h3>
            {socdPairs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-xs text-zinc-500">
                No SOCD pairs active on this profile.
              </div>
            ) : (
              <div className="space-y-2">
                {socdPairs.map(([a, b]) => (
                  <div
                    key={`${a}-${b}`}
                    className="flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span className="rounded bg-zinc-800 px-2.5 py-1 text-emerald-300">{labelFor(a)}</span>
                      <span className="text-zinc-500">↔</span>
                      <span className="rounded bg-zinc-800 px-2.5 py-1 text-emerald-300">{labelFor(b)}</span>
                      <span className="ml-1 text-[11px] font-normal text-zinc-400">
                        RT {keys[a]?.rtEnabled && keys[b]?.rtEnabled ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <button
                      disabled={busy}
                      onClick={() => unpairSocd(a, b)}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300 transition hover:border-red-500/60 hover:bg-red-500/10 hover:text-red-300 active:scale-95"
                    >
                      <Unlink className="h-3 w-3" /> Unpair
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* DKS (Dynamic Keystroke · Mode 2) */}
      {subTab === 'dks' && (
        <div className="space-y-3">
          {anySelectedMechanical && (
            <div className="animate-panel-in rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              <strong>Mechanical Switch detected:</strong> Dynamic Keystroke (DKS) requires continuous analog travel from a magnetic switch. Switch {selectedList.length > 1 ? 'these keys' : 'this key'} back to a magnetic profile in the <strong>Performance</strong> tab to use DKS.
            </div>
          )}
          <DksEditor
            selectedList={selectedList}
            primaryIdx={primaryIdx}
            primaryCfg={primaryCfg}
            primaryDefaultCode={primaryDefaultCode}
            disabledByMechanical={anySelectedMechanical}
            keys={keys}
            liveTravel={liveTravel}
            settings={settings}
            travelStepUnits={travelStepUnits}
            travelShiftMultiplier={travelShiftMultiplier}
            unitsPerMm={unitsPerMm}
            profileMaxTravelMm={profileMaxTravelMm}
            supportsSwitchTypes={supportsSwitchTypes}
            supportsFalsetouchGuard={supportsFalsetouchGuard}
            isYc500={isYc500}
            osLayoutMap={osLayoutMap}
            busy={busy}
            labelFor={labelFor}
            getSlotCode={getSlotCode}
            onOpenPicker={openKeyPicker}
            onUpdateKeys={onUpdateKeys}
            onWriteActionSlot={onWriteActionSlot}
            onHydrateDksKey={onHydrateDksKey}
            onRestoreDefaultBaseKeys={onRestoreDefaultBaseKeys}
            onRunHistoryGroup={onRunHistoryGroup}
            onHoverFeature={onHoverFeature}
          />
        </div>
      )}

      {/* Mod-Tap (Mode 3) */}
      {subTab === 'modtap' && (
        <div
          key="modtap"
          onMouseEnter={() => onHoverFeature?.('modtap')}
          onMouseLeave={() => onHoverFeature?.(null)}
          className="animate-panel-in rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Mod-Tap (MT)
                {primaryIdx !== undefined && (
                  <span className="ml-2 rounded bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-amber-300">
                    {labelFor(primaryIdx)}
                  </span>
                )}
              </h3>
              <p className="text-xs text-zinc-400">
                Sends the <strong>Tap Key</strong> on a quick tap, or holds the <strong>Hold Key</strong> when pressed
                longer than the threshold.
              </p>
            </div>
            {primaryCfg && (
              <button
                disabled={busy}
                onClick={toggleModTap}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                  primaryCfg.mode === 3
                    ? 'bg-fuchsia-400 text-zinc-950 hover:bg-fuchsia-300'
                    : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-fuchsia-400 hover:text-fuchsia-200'
                }`}
              >
                {primaryCfg.mode === 3 ? 'Mod-Tap Active — Disable' : 'Enable Mod-Tap'}
              </button>
            )}
          </div>

          {primaryCfg ? (
            <div className={`space-y-4 transition-opacity ${primaryCfg.mode === 3 ? '' : 'opacity-50'}`}>
              {/* Tap Key (Slot 1) & Hold Key (Slot 0) Selectors — verified from FUN_0800f2f4 */}
              <div className="grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
                  <div>
                    <div className="text-xs font-semibold text-sky-300">Quick Tap Key</div>
                    <div className="text-[10px] text-zinc-500">
                      Fired if released &lt; {(draftMtDelay ?? primaryCfg.modTapDelay) * modTapTickMs} ms
                    </div>
                  </div>
                  {renderSlotButton(1, 'Mod-Tap Quick Tap Key', 'sky', primaryCfg.mode !== 3)}
                </div>

                <Tooltip content="Swap Tap & Hold keys">
                  <button
                    type="button"
                    disabled={busy || primaryCfg.mode !== 3}
                    onClick={async () => {
                      const holdCode = getSlotCode(0);
                      const tapCode = getSlotCode(1);
                      await runGrouped('Swap Mod-Tap Tap/Hold bindings', async () => {
                        await onWriteActionSlot(selectedList, 0, tapCode);
                        await onWriteActionSlot(selectedList, 1, holdCode);
                      });
                    }}
                    className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-300 transition hover:border-amber-400 hover:bg-zinc-800 hover:text-amber-300 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>

                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
                  <div>
                    <div className="text-xs font-semibold text-violet-300">Hold Key</div>
                    <div className="text-[10px] text-zinc-500">
                      Held if pressed ≥ {(draftMtDelay ?? primaryCfg.modTapDelay) * modTapTickMs} ms
                    </div>
                  </div>
                  {renderSlotButton(0, 'Mod-Tap Hold Key', 'violet', primaryCfg.mode !== 3)}
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="text-zinc-300">Hold Threshold</span>
                  <span className="font-mono font-semibold text-violet-300">
                    {(draftMtDelay ?? primaryCfg.modTapDelay) * modTapTickMs} ms
                  </span>
                </div>
                <CommitSlider
                  min={modTapTickMs === 10 ? 5 : 10}
                  max={modTapTickMs === 10 ? 60 : 120}
                  step={modTapTickMs === 10 ? 1 : 2}
                  accent="violet"
                  showSteppers
                  disabled={busy || primaryCfg.mode !== 3}
                  value={primaryCfg.modTapDelay}
                  onDraftChange={setDraftMtDelay}
                  onCommit={(v) => onUpdateKeys(selectedList, { modTapDelay: v })}
                />
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
              Select a key above to configure Mod-Tap.
            </div>
          )}
        </div>
      )}

      {/* Toggle Key (Mode 4 / 5) */}
      {subTab === 'toggle' && (
        <div
          key="toggle"
          onMouseEnter={() => onHoverFeature?.('toggle')}
          onMouseLeave={() => onHoverFeature?.(null)}
          className="animate-panel-in rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Toggle Key (TGL)
                {primaryIdx !== undefined && (
                  <span className="ml-2 rounded bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-amber-300">
                    {labelFor(primaryIdx)}
                  </span>
                )}
              </h3>
              <p className="text-xs text-zinc-400">
                Press once to latch the chosen key held down (e.g. sprint, crouch, push-to-talk); press again to
                release.
              </p>
            </div>
            {primaryCfg && (
              <div className="flex flex-wrap gap-2">
                <Tooltip content="Press once to latch the key down; press again to release">
                  <button
                    disabled={busy}
                    onClick={() => setKeyMode(primaryCfg.mode === 4 ? 0 : 4)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                      primaryCfg.mode === 4
                        ? 'bg-indigo-400 text-zinc-950 hover:bg-indigo-300'
                        : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-indigo-400 hover:text-indigo-200'
                    }`}
                  >
                    {primaryCfg.mode === 4 ? 'Toggle ON' : 'Enable Toggle'}
                  </button>
                </Tooltip>
                <Tooltip content="Continuously repeat-tap the key while toggled ON until pressed again">
                  <button
                    disabled={busy}
                    onClick={() => setKeyMode(primaryCfg.mode === 5 ? 0 : 5)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                      primaryCfg.mode === 5
                        ? 'bg-indigo-400 text-zinc-950 hover:bg-indigo-300'
                        : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-indigo-400 hover:text-indigo-200'
                    }`}
                  >
                    {primaryCfg.mode === 5 ? 'Continuous Toggle ON' : 'Continuous Toggle'}
                  </button>
                </Tooltip>
              </div>
            )}
          </div>

          {primaryCfg ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <div>
                <div className="text-xs font-semibold text-zinc-200">Key Sent When Toggled</div>
                <div className="text-[11px] text-zinc-400">
                  Choose which keycode gets latched down (updates this key&apos;s Base slot).
                </div>
              </div>
              <div className="flex items-center gap-2">
                {renderSlotButton(0, 'Toggle Output Key', 'amber')}
                {primaryDefaultCode !== 0 && getSlotCode(0) !== primaryDefaultCode && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onWriteActionSlot(selectedList, 0, primaryDefaultCode)}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:border-amber-400"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
              Select a key above to enable Toggle mode.
            </div>
          )}
        </div>
      )}

      {/* Searchable Key Picker Modal for DKS / Mod-Tap / Toggle */}
      {pickerPresence.mounted &&
        lastPickerTargetRef.current &&
        createPortal(
          <div
            className={`${
              pickerPresence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
            } fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm`}
            onClick={() => setPickerTarget(null)}
          >
            <div
              className={`${
                pickerPresence.exiting ? 'animate-modal-out' : 'animate-modal-in'
              } w-full max-w-2xl rounded-2xl border border-zinc-700 bg-[#0d1017] p-5 shadow-2xl`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-zinc-800 pb-3">
                <div className="flex items-center gap-2">
                  <Keyboard className="h-4 w-4 text-amber-400" />
                  <h4 className="text-sm font-semibold text-zinc-100">
                    Select {lastPickerTargetRef.current.title}
                  </h4>
                </div>
                <div className="flex items-center gap-2">
                  <Tooltip content="Clear this key binding">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        const targetSlot = lastPickerTargetRef.current!.slot;
                        setPickerTarget(null);
                        await onWriteActionSlot(selectedList, targetSlot, 0);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-red-400/60 hover:bg-red-500/10 hover:text-red-200 active:scale-95"
                    >
                      <Ban className="h-3.5 w-3.5" /> Unassign
                    </button>
                  </Tooltip>
                  <input
                    type="text"
                    autoFocus
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder="Search key (Shift, F13, Mouse…)"
                    className="w-52 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 outline-none transition focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={() => setPickerTarget(null)}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100 active:scale-95"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div ref={pickerGroupPill.containerRef} className="relative mb-3 flex flex-wrap gap-1.5">
                <SlidingPill
                  above
                  rect={pickerGroupPill.rect}
                  className="rounded-md border border-amber-400/70 bg-amber-500/15"
                />
                {PICKER_GROUPS.map((g) => {
                  const active = pickerGroup === g;
                  return (
                    <button
                      key={g}
                      type="button"
                      data-sliding-active={active ? 'true' : undefined}
                      onClick={() => setPickerGroup(g)}
                      className={`relative z-10 rounded-md border px-2 py-1 text-[11px] font-medium transition active:scale-95 ${
                        active
                          ? 'border-transparent text-amber-200'
                          : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>

              <div className="grid max-h-64 grid-cols-3 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-6">
                {filteredPickerKeys.map((item, i) => {
                  const meta = getKeycodeVisual(item.code, osLayoutMap);
                  const ItemIcon = meta.icon;
                  const current = getSlotCode(lastPickerTargetRef.current!.slot);
                  return (
                    <button
                      key={`${item.code}-${i}`}
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        const targetSlot = lastPickerTargetRef.current!.slot;
                        setPickerTarget(null);
                        await onWriteActionSlot(selectedList, targetSlot, item.code);
                      }}
                      title={meta.fullName}
                      className={`inline-flex items-center justify-center gap-1.5 truncate rounded-lg border px-2 py-2 text-xs font-medium transition active:scale-95 ${
                        current === item.code
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600 hover:bg-zinc-900 hover:text-zinc-100'
                      }`}
                    >
                      {ItemIcon && <ItemIcon className="h-3.5 w-3.5 shrink-0 text-sky-400" />}
                      <span className="truncate">{ItemIcon ? item.label : meta.short}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
