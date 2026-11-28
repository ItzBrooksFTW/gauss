import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Ban,
  Keyboard,
  Layers,
  Link2,
  Repeat,
  Sparkles,
  Timer,
  Unlink,
  X,
} from 'lucide-react';
import {
  KEY_BY_IDX,
  REMAP_KEYCODES,
  UK_ISO_KEYS,
  formatAkkoKeycode,
  unitsToMm,
  type RemapGroup,
} from '../data/ukIsoLayout';
import type { KeyActionMode, KeyHallConfig } from '../protocol/types';
import { CommitSlider } from './CommitSlider';
import { getKeycodeVisual } from './KeyVisuals';

interface AdvancedKeysPanelProps {
  selectedKeys: Set<number>;
  keys: Record<number, KeyHallConfig>;
  actionSlots: Record<0 | 1 | 2 | 3, Record<number, number>>;
  osLayoutMap: Map<string, string>;
  busy: boolean;
  onUpdateKeys: (indices: number[], patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>) => Promise<void>;
  onWriteActionSlot: (indices: number[], slot: 0 | 1 | 2 | 3, code: number) => Promise<void>;
}

type AdvSubTab = 'socd' | 'dks' | 'modtap' | 'toggle';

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

const DKS_STAGES = [
  { shift: 0, short: '↓ Light', title: 'Stage 1: Light Press (Actuation)' },
  { shift: 2, short: '↓↓ Bottom', title: 'Stage 2: Deep Press (Bottom-Out)' },
  { shift: 4, short: '↑ Up', title: 'Stage 3: Partial Release (Above Stage 2)' },
  { shift: 6, short: '↑↑ Release', title: 'Stage 4: Full Release (Above Actuation)' },
] as const;

const DKS_ACTION_META = [
  { val: 0, label: '—', cls: 'border-zinc-800 bg-zinc-950 text-zinc-600 hover:border-zinc-600' },
  { val: 1, label: 'Tap', cls: 'border-sky-400/60 bg-sky-500/20 text-sky-200' },
  { val: 2, label: 'Hold', cls: 'border-violet-400/70 bg-violet-500/25 text-violet-200' },
  { val: 3, label: 'Rel', cls: 'border-amber-400/60 bg-amber-500/20 text-amber-200' },
] as const;

export const AdvancedKeysPanel: React.FC<AdvancedKeysPanelProps> = ({
  selectedKeys,
  keys,
  actionSlots,
  osLayoutMap,
  busy,
  onUpdateKeys,
  onWriteActionSlot,
}) => {
  const [subTab, setSubTab] = useState<AdvSubTab>('socd');
  const [draftDks2, setDraftDks2] = useState<number | null>(null);
  const [draftMtDelay, setDraftMtDelay] = useState<number | null>(null);

  // Reusable keycode picker modal state for DKS / Mod-Tap / Toggle
  const [pickerTarget, setPickerTarget] = useState<{
    slot: 0 | 1 | 2 | 3;
    title: string;
  } | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerGroup, setPickerGroup] = useState<'All' | RemapGroup>('All');

  const selectedList = Array.from(selectedKeys);
  const primaryIdx = selectedList[0];
  const primaryCfg = primaryIdx !== undefined ? keys[primaryIdx] : undefined;
  const primaryDef = primaryIdx !== undefined ? KEY_BY_IDX.get(primaryIdx) : undefined;

  const labelFor = (idx: number) => {
    const def = KEY_BY_IDX.get(idx);
    if (!def) return `k${idx}`;
    if (def.domCode && osLayoutMap.has(def.domCode)) {
      const ch = osLayoutMap.get(def.domCode);
      if (ch && ch.trim().length > 0) return ch.length === 1 ? ch.toUpperCase() : ch;
    }
    return def.label;
  };

  const getSlotCode = (slot: 0 | 1 | 2 | 3): number => {
    if (primaryIdx === undefined) return 0;
    const stored = actionSlots[slot]?.[primaryIdx];
    if (stored !== undefined) return stored;
    return slot === 0 ? primaryDef?.defaultCode ?? 0 : 0;
  };

  // Existing SOCD pairs
  const socdPairs: [number, number][] = [];
  const seen = new Set<number>();
  for (const k of UK_ISO_KEYS) {
    const c = keys[k.keyIdx];
    if (c?.mode === 7 && c.socdPartnerIdx !== 0xff && !seen.has(k.keyIdx)) {
      seen.add(k.keyIdx);
      seen.add(c.socdPartnerIdx);
      socdPairs.push([k.keyIdx, c.socdPartnerIdx]);
    }
  }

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

  const cycleDksStage = async (row: 0 | 1 | 2 | 3, shift: number) => {
    if (!primaryCfg || selectedList.length === 0) return;
    const nextActions: [number, number, number, number] = [...primaryCfg.dksActions];
    const curVal = (nextActions[row] >> shift) & 0x03;
    const nextVal = (curVal + 1) & 0x03;
    nextActions[row] = (nextActions[row] & ~(0x03 << shift)) | (nextVal << shift);
    await onUpdateKeys(selectedList, { dksActions: nextActions });
  };

  const applyWalkSprintPreset = async () => {
    if (selectedList.length === 0 || !primaryDef) return;
    // Slot 0 (key itself): Hold on Stage 1 Down (0b10 << 0), Release on Stage 4 Up (0b11 << 6) -> 0xC2
    // Slot 1 (LShift 0x00E10000): Hold on Stage 2 Bottom (0b10 << 2), Release on Stage 3 Up (0b11 << 4) -> 0x38
    await onWriteActionSlot(selectedList, 0, getSlotCode(0) || primaryDef.defaultCode);
    await onWriteActionSlot(selectedList, 1, 0x00e10000); // LShift
    await onUpdateKeys(selectedList, {
      mode: 2,
      dksPoint2Units: 560, // 2.80 mm
      dksActions: [0xc2, 0x38, 0x00, 0x00],
    });
  };

  const filteredPickerKeys = REMAP_KEYCODES.filter((k) => {
    if (pickerGroup !== 'All' && k.group !== pickerGroup) return false;
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return true;
    const disp = formatAkkoKeycode(k.code, osLayoutMap).toLowerCase();
    return (
      disp.includes(q) ||
      k.label.toLowerCase().includes(q) ||
      (k.keywords?.toLowerCase().includes(q) ?? false)
    );
  });

  const renderSlotButton = (slot: 0 | 1 | 2 | 3, title: string, accent: 'violet' | 'sky' | 'amber' = 'violet') => {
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
        disabled={busy || selectedList.length === 0}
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
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'socd', label: 'SOCD Snap Key', icon: Link2, badge: `${socdPairs.length}` },
            { id: 'dks', label: 'DKS (Dynamic Keystroke)', icon: Layers },
            { id: 'modtap', label: 'Mod-Tap (MT)', icon: Timer },
            { id: 'toggle', label: 'Toggle Key (TGL)', icon: Repeat },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                  : 'border-zinc-800 bg-[#0d1017] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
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
          );
        })}
      </div>

      {/* SOCD */}
      {subTab === 'socd' && (
        <div key="socd" className="animate-panel-in grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
            <h3 className="mb-2 text-sm font-semibold text-zinc-100">
              Pair Opposing Keys (Last-Input Priority)
            </h3>
            <p className="mb-4 text-xs leading-relaxed text-zinc-400">
              Click <strong>2 keys</strong> on the keyboard above (hit <strong>Clear</strong> first if more are
              selected) to bind them into a zero-overlap Snap-Key pair.
            </p>
            <div className="mb-4 flex flex-wrap gap-2">
              <button
                disabled={selectedList.length !== 2 || busy}
                onClick={() =>
                  selectedList.length === 2 && pairSocd(selectedList[0], selectedList[1])
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-35"
              >
                <Link2 className="h-3.5 w-3.5" />
                {selectedList.length === 2
                  ? `Pair ${labelFor(selectedList[0])} ↔ ${labelFor(selectedList[1])}`
                  : `Select 2 Keys (${selectedList.length} selected)`}
              </button>
              <button
                disabled={busy}
                onClick={() => pairSocd(9, 21)}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-emerald-400"
              >
                Quick {labelFor(9)} ↔ {labelFor(21)}
              </button>
              <button
                disabled={busy}
                onClick={() => pairSocd(14, 15)}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-emerald-400"
              >
                Quick {labelFor(14)} ↔ {labelFor(15)}
              </button>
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
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300 hover:border-red-500/60 hover:text-red-300"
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
        <div key="dks" className="animate-panel-in rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Dynamic Keystroke (DKS)
                {primaryIdx !== undefined && (
                  <span className="ml-2 rounded bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-amber-300">
                    {labelFor(primaryIdx)}
                  </span>
                )}
              </h3>
              <p className="text-xs text-zinc-400">
                Bind up to 4 keys and click any stage cell to cycle <strong>Off → Tap → Hold → Rel</strong>.
              </p>
            </div>
            {primaryCfg && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={applyWalkSprintPreset}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Walk → Sprint Preset
                </button>
                <button
                  disabled={busy}
                  onClick={() => setKeyMode(primaryCfg.mode === 2 ? 0 : 2)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                    primaryCfg.mode === 2
                      ? 'bg-violet-400 text-zinc-950'
                      : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-violet-400'
                  }`}
                >
                  {primaryCfg.mode === 2
                    ? `DKS Active (${selectedList.length}) — Disable`
                    : `Enable DKS (${selectedList.length})`}
                </button>
              </div>
            )}
          </div>

          {primaryCfg ? (
            <div className="space-y-4">
              {/* 4x4 DKS Binding + Trigger Matrix */}
              <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
                <div className="grid min-w-[540px] grid-cols-[190px_repeat(4,1fr)] items-center gap-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Action Key (Slots 1–4)
                  </div>
                  {DKS_STAGES.map((st) => (
                    <div
                      key={st.shift}
                      title={st.title}
                      className="text-center font-mono text-[10px] font-semibold text-zinc-400"
                    >
                      {st.short}
                    </div>
                  ))}

                  {([0, 1, 2, 3] as const).map((slot) => (
                    <React.Fragment key={slot}>
                      <div className="flex items-center gap-2">
                        <span className="w-4 font-mono text-[10px] text-zinc-500">{slot + 1}.</span>
                        {renderSlotButton(slot, `DKS Action ${slot + 1} Key`, 'violet')}
                      </div>
                      {DKS_STAGES.map((st) => {
                        const val = (primaryCfg.dksActions[slot] >> st.shift) & 0x03;
                        const meta = DKS_ACTION_META[val];
                        return (
                          <button
                            key={st.shift}
                            type="button"
                            disabled={busy}
                            onClick={() => cycleDksStage(slot, st.shift)}
                            title={`${st.title} — Click to cycle Off / Tap / Hold / Release`}
                            className={`rounded-lg border py-1.5 font-mono text-[11px] font-semibold transition ${meta.cls}`}
                          >
                            {meta.label}
                          </button>
                        );
                      })}
                    </React.Fragment>
                  ))}
                </div>
              </div>

              {/* Stage 2 Depth Slider */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="text-zinc-300">
                    Deep Actuation Point (Stage 2)
                  </span>
                  <span className="font-mono font-semibold text-violet-300">
                    {unitsToMm(draftDks2 ?? primaryCfg.dksPoint2Units).toFixed(2)} mm
                  </span>
                </div>
                <CommitSlider
                  min={40}
                  max={700}
                  step={10}
                  accent="violet"
                  showSteppers
                  value={primaryCfg.dksPoint2Units}
                  onDraftChange={setDraftDks2}
                  onCommit={(v) => onUpdateKeys(selectedList, { dksPoint2Units: v })}
                />
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
              Select a key above to configure DKS.
            </div>
          )}
        </div>
      )}

      {/* Mod-Tap (Mode 3) */}
      {subTab === 'modtap' && (
        <div key="modtap" className="animate-panel-in rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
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
                onClick={() => setKeyMode(primaryCfg.mode === 3 ? 0 : 3)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                  primaryCfg.mode === 3
                    ? 'bg-fuchsia-400 text-zinc-950'
                    : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-fuchsia-400'
                }`}
              >
                {primaryCfg.mode === 3 ? 'Mod-Tap Active — Disable' : 'Enable Mod-Tap'}
              </button>
            )}
          </div>

          {primaryCfg ? (
            <div className="space-y-4">
              {/* Tap Key (Slot 1) & Hold Key (Slot 0) Selectors — verified from FUN_0800f2f4 */}
              <div className="grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
                  <div>
                    <div className="text-xs font-semibold text-sky-300">Quick Tap Key</div>
                    <div className="text-[10px] text-zinc-500">
                      Fired if released &lt; {(draftMtDelay ?? primaryCfg.modTapDelay) * 5} ms
                    </div>
                  </div>
                  {renderSlotButton(1, 'Mod-Tap Quick Tap Key', 'sky')}
                </div>

                <button
                  type="button"
                  disabled={busy}
                  title="Swap Tap & Hold keys"
                  onClick={async () => {
                    const holdCode = getSlotCode(0);
                    const tapCode = getSlotCode(1);
                    await onWriteActionSlot(selectedList, 0, tapCode);
                    await onWriteActionSlot(selectedList, 1, holdCode);
                  }}
                  className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-amber-400 hover:text-amber-300 disabled:opacity-40"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </button>

                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
                  <div>
                    <div className="text-xs font-semibold text-violet-300">Hold Key</div>
                    <div className="text-[10px] text-zinc-500">
                      Held if pressed ≥ {(draftMtDelay ?? primaryCfg.modTapDelay) * 5} ms
                    </div>
                  </div>
                  {renderSlotButton(0, 'Mod-Tap Hold Key', 'violet')}
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="text-zinc-300">Hold Threshold</span>
                  <span className="font-mono font-semibold text-violet-300">
                    {(draftMtDelay ?? primaryCfg.modTapDelay) * 5} ms
                  </span>
                </div>
                <CommitSlider
                  min={10}
                  max={120}
                  step={2}
                  accent="violet"
                  showSteppers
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
        <div key="toggle" className="animate-panel-in rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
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
                <button
                  disabled={busy}
                  onClick={() => setKeyMode(primaryCfg.mode === 4 ? 0 : 4)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                    primaryCfg.mode === 4
                      ? 'bg-indigo-400 text-zinc-950'
                      : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-indigo-400'
                  }`}
                >
                  {primaryCfg.mode === 4 ? 'Toggle ON' : 'Enable Toggle'}
                </button>
                <button
                  disabled={busy}
                  onClick={() => setKeyMode(primaryCfg.mode === 5 ? 0 : 5)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                    primaryCfg.mode === 5
                      ? 'bg-indigo-400 text-zinc-950'
                      : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-indigo-400'
                  }`}
                >
                  {primaryCfg.mode === 5 ? 'Continuous Toggle ON' : 'Continuous Toggle'}
                </button>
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
                {primaryDef && getSlotCode(0) !== primaryDef.defaultCode && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onWriteActionSlot(selectedList, 0, primaryDef.defaultCode)}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:border-amber-400"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
              Select one or more keys above to enable Toggle mode.
            </div>
          )}
        </div>
      )}

      {/* Searchable Key Picker Modal for DKS / Mod-Tap / Toggle */}
      {pickerTarget && (
        <div
          className="animate-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setPickerTarget(null)}
        >
          <div
            className="animate-modal-in w-full max-w-2xl rounded-2xl border border-zinc-700 bg-[#0d1017] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <Keyboard className="h-4 w-4 text-amber-400" />
                <h4 className="text-sm font-semibold text-zinc-100">Select {pickerTarget.title}</h4>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const targetSlot = pickerTarget.slot;
                    setPickerTarget(null);
                    await onWriteActionSlot(selectedList, targetSlot, 0);
                  }}
                  title="Clear this key binding"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-red-400/60 hover:text-red-200"
                >
                  <Ban className="h-3.5 w-3.5" /> Unassign
                </button>
                <input
                  type="text"
                  autoFocus
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Search key (Shift, F13, Mouse…)"
                  className="w-52 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  onClick={() => setPickerTarget(null)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mb-3 flex flex-wrap gap-1.5">
              {PICKER_GROUPS.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setPickerGroup(g)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    pickerGroup === g
                      ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>

            <div className="grid max-h-64 grid-cols-3 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-6">
              {filteredPickerKeys.map((item, i) => {
                const meta = getKeycodeVisual(item.code, osLayoutMap);
                const ItemIcon = meta.icon;
                const current = getSlotCode(pickerTarget.slot);
                return (
                  <button
                    key={`${item.code}-${i}`}
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const targetSlot = pickerTarget.slot;
                      setPickerTarget(null);
                      await onWriteActionSlot(selectedList, targetSlot, item.code);
                    }}
                    title={meta.fullName}
                    className={`inline-flex items-center justify-center gap-1.5 truncate rounded-lg border px-2 py-2 text-xs font-medium transition ${
                      current === item.code
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                    }`}
                  >
                    {ItemIcon && <ItemIcon className="h-3.5 w-3.5 shrink-0 text-sky-400" />}
                    <span className="truncate">{ItemIcon ? item.label : meta.short}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
