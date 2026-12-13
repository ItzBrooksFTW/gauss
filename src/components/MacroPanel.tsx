import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Circle,
  Copy,
  Download,
  Keyboard,
  Link2,
  Lock,
  MousePointerClick,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  Search,
  Square,
  Trash2,
  Type,
  Undo2,
  Unlink,
  X,
} from 'lucide-react';
import { KEY_BY_IDX, KNOB_BY_IDX, REMAP_KEYCODES, type BoardLayoutDef } from '../data/ukIsoLayout';
import type { RongyuanMatrixSlot } from '../protocol/rongyuan/types';
import { isHardlockedKeycode } from './KeyVisuals';
import { Tooltip } from './Tooltip';
import {
  DOM_CODE_TO_HID_USAGE,
  MACRO_MAX_PAYLOAD_BYTES,
  MACRO_REPEAT_LABELS,
  MACRO_SLOT_COUNT,
  MOUSE_MACRO_USAGES,
  formatMacroUsage,
  measureMacroBytes,
  nextMacroEventId,
  parseMacroKeycode,
  textToMacroEvents,
} from '../protocol/macroCodec';
import type {
  KeymapLayerId,
  MacroEvent,
  MacroRepeatMode,
  MacroSlot,
} from '../protocol/types';
import { SlidingPill } from './SlidingPill';
import { StudioNumberInput } from './StudioNumberInput';
import { StudioSelect } from './StudioSelect';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';

const LEGACY_MACRO_NAMES_STORAGE_KEY = 'mod007-macro-names';

function getMacroNamesStorageKey(deviceId?: number): string {
  return deviceId !== undefined ? `gauss-macro-names-${deviceId}` : LEGACY_MACRO_NAMES_STORAGE_KEY;
}

function loadSavedMacroNames(deviceId?: number): Record<number, string> {
  try {
    const key = getMacroNamesStorageKey(deviceId);
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as Record<number, string>;
    // Migrate legacy MOD007 storage key when deviceId === 2704
    if (deviceId === 2704) {
      const legacy = localStorage.getItem(LEGACY_MACRO_NAMES_STORAGE_KEY);
      if (legacy) {
        localStorage.setItem(key, legacy);
        return JSON.parse(legacy) as Record<number, string>;
      }
    }
    return {};
  } catch {
    return {};
  }
}

function saveMacroName(slot: number, name: string, deviceId?: number) {
  try {
    const key = getMacroNamesStorageKey(deviceId);
    const map = loadSavedMacroNames(deviceId);
    const trimmed = name.trim();
    if (!trimmed || trimmed === `Macro ${slot + 1}`) {
      delete map[slot];
    } else {
      map[slot] = trimmed;
    }
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

/** Standard HID keyboard keys eligible for macro steps (usage 0x04..0xE7) */
const MACRO_KEY_OPTIONS = REMAP_KEYCODES.filter((k) => {
  const u = k.code >>> 0;
  if ((u & 0xff) !== 0) return false;
  const usage = (u >>> 16) & 0xff;
  return usage >= 0x04 && usage <= 0xe7;
}).map((k) => ({
  usage: (k.code >>> 16) & 0xff,
  label: k.label,
  group: k.group,
}));

interface MacroPanelProps {
  selectedKeys: Set<number>;
  activeLayer: KeymapLayerId;
  onSelectLayer: (layer: KeymapLayerId) => Promise<void>;
  keymap: Record<number, number>;
  allKeymaps: Record<KeymapLayerId, Record<number, number> | undefined>;
  macroSlots: Record<number, MacroSlot>;
  osLayoutMap: Map<string, string>;
  boardLayout?: BoardLayoutDef;
  slots?: RongyuanMatrixSlot[];
  fnLayerCount?: number;
  deviceId?: number;
  isSimulator?: boolean;
  busy: boolean;
  onReadMacroSlot: (slot: number) => Promise<MacroSlot | null>;
  onSaveMacroSlot: (slot: number, repeatCount: number, events: MacroEvent[]) => Promise<void>;
  onBindMacroToKey: (keyIdx: number, slot: number, repeatMode: MacroRepeatMode) => Promise<void>;
  onUnbindKey: (keyIdx: number) => Promise<void>;
  onRecordingChange?: (recording: boolean) => void;
  onDraftHistoryChange?: (
    api: { canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void } | null
  ) => void;
}

const REPEAT_MODE_OPTIONS: {
  value: MacroRepeatMode;
  label: string;
  description: string;
}[] = [
  {
    value: 0,
    label: 'Play N×',
    description: 'Runs the slot repeat count once per press',
  },
  {
    value: 1,
    label: 'Toggle Loop',
    description: 'Press once to loop, press again to stop',
  },
  {
    value: 2,
    label: 'Hold to Loop',
    description: 'Loops continuously while key is held down',
  },
];

export const MacroPanel: React.FC<MacroPanelProps> = ({
  selectedKeys,
  activeLayer,
  onSelectLayer,
  keymap,
  allKeymaps,
  macroSlots,
  osLayoutMap,
  boardLayout,
  slots,
  fnLayerCount = 2,
  deviceId,
  isSimulator = false,
  busy,
  onReadMacroSlot,
  onSaveMacroSlot,
  onBindMacroToKey,
  onUnbindKey,
  onRecordingChange,
  onDraftHistoryChange,
}) => {
  const [activeSlot, setActiveSlot] = useState<number>(0);
  const [customNames, setCustomNames] = useState<Record<number, string>>(() =>
    isSimulator ? { 0: 'GG Quick Chat' } : loadSavedMacroNames(deviceId)
  );

  useEffect(() => {
    setCustomNames(isSimulator ? { 0: 'GG Quick Chat' } : loadSavedMacroNames(deviceId));
  }, [deviceId, isSimulator]);

  useEffect(() => {
    if (fnLayerCount < 2 && activeLayer === 'fn2') {
      void onSelectLayer('base');
    }
  }, [fnLayerCount, activeLayer, onSelectLayer]);

  // Draft editing state for active slot
  const [draftRepeatCount, setDraftRepeatCount] = useState<number>(1);
  const [draftEvents, setDraftEvents] = useState<MacroEvent[]>([]);
  const [dirty, setDirty] = useState<boolean>(false);
  const [draftUndoStack, setDraftUndoStack] = useState<
    { events: MacroEvent[]; repeatCount: number }[]
  >([]);
  const [draftRedoStack, setDraftRedoStack] = useState<
    { events: MacroEvent[]; repeatCount: number }[]
  >([]);
  const draftStateRef = useRef({ events: draftEvents, repeatCount: draftRepeatCount });
  draftStateRef.current = { events: draftEvents, repeatCount: draftRepeatCount };
  const recordingStartDraftRef = useRef<{ events: MacroEvent[]; repeatCount: number } | null>(null);

  // Recorder state
  const [recording, setRecording] = useState<boolean>(false);
  const [useFixedDelay, setUseFixedDelay] = useState<boolean>(false);
  const [fixedDelayMs, setFixedDelayMs] = useState<number>(15);
  const lastRecordTimeRef = useRef<number | null>(null);
  const delayModePill = useSlidingIndicator(useFixedDelay);
  const assignLayerPill = useSlidingIndicator(activeLayer);

  // Quick-insert tools
  const [keyPickerOpen, setKeyPickerOpen] = useState<boolean>(false);
  const [keySearch, setKeySearch] = useState<string>('');
  const [mousePickerOpen, setMousePickerOpen] = useState<boolean>(false);
  const [textInsertOpen, setTextInsertOpen] = useState<boolean>(false);
  const [textInput, setTextInput] = useState<string>('');
  const [textDelayMs, setTextDelayMs] = useState<number>(15);

  // Binding controls
  const [bindMode, setBindMode] = useState<MacroRepeatMode>(0);

  const slotByIdx = useMemo(
    () => (slots ? new Map(slots.map((s) => [s.keyIdx, s])) : null),
    [slots]
  );
  const loadedSlot = macroSlots[activeSlot];
  const primaryKeyIdx = Array.from(selectedKeys)[0];
  const primaryKeyDef =
    primaryKeyIdx !== undefined
      ? boardLayout
        ? boardLayout.keyByIdx.get(primaryKeyIdx)
        : !slotByIdx
          ? KEY_BY_IDX.get(primaryKeyIdx)
          : undefined
      : undefined;
  const primarySlotDef = primaryKeyIdx !== undefined ? slotByIdx?.get(primaryKeyIdx) : undefined;
  const primaryKnobDef =
    primaryKeyIdx !== undefined
      ? boardLayout
        ? boardLayout.knob?.actions.find((a) => a.keyIdx === primaryKeyIdx)
        : !slotByIdx
          ? KNOB_BY_IDX.get(primaryKeyIdx)
          : undefined
      : undefined;

  const primaryKeyLabel = useMemo(() => {
    if (primaryKnobDef) return primaryKnobDef.label;
    if (primaryKeyDef) {
      if (primaryKeyDef.domCode && osLayoutMap.has(primaryKeyDef.domCode)) {
        const ch = osLayoutMap.get(primaryKeyDef.domCode);
        if (ch && ch.trim().length > 0) return ch.length === 1 ? ch.toUpperCase() : ch;
      }
      return primaryKeyDef.label;
    }
    if (primarySlotDef) return primarySlotDef.label;
    return primaryKeyIdx !== undefined ? `Key ${primaryKeyIdx}` : null;
  }, [primaryKeyDef, primaryKnobDef, primarySlotDef, primaryKeyIdx, osLayoutMap]);

  const primaryBoundCode =
    primaryKeyIdx !== undefined
      ? keymap[primaryKeyIdx] ??
        (activeLayer === 'base'
          ? primaryKeyDef?.defaultCode ??
            primaryKnobDef?.defaultCode ??
            primarySlotDef?.defaultCode ??
            0
          : 0)
      : 0;
  const primaryBoundMacro = parseMacroKeycode(primaryBoundCode);
  const isPrimaryHardlocked = primaryKeyIdx !== undefined && isHardlockedKeycode(primaryBoundCode);

  // Map each slot -> list of bound key labels across Base / Fn1 (/ Fn2)
  const bindingsBySlot = useMemo(() => {
    const map: Record<number, string[]> = {};
    const layers: { id: KeymapLayerId; prefix: string }[] = [
      { id: 'base', prefix: '' },
      { id: 'fn1', prefix: 'Fn1+' },
      ...(fnLayerCount >= 2 ? [{ id: 'fn2' as const, prefix: 'Fn2+' }] : []),
    ];
    for (const l of layers) {
      const lm = allKeymaps[l.id];
      if (!lm) continue;
      for (const [kStr, code] of Object.entries(lm)) {
        const parsed = parseMacroKeycode(code);
        if (!parsed) continue;
        const idx = Number(kStr);
        const kd = boardLayout
          ? boardLayout.keyByIdx.get(idx)
          : !slotByIdx
            ? KEY_BY_IDX.get(idx)
            : undefined;
        const knob = boardLayout
          ? boardLayout.knob?.actions.find((a) => a.keyIdx === idx)
          : !slotByIdx
            ? KNOB_BY_IDX.get(idx)
            : undefined;
        const sd = slotByIdx?.get(idx);
        const lbl = knob
          ? knob.shortLabel
          : kd
            ? (kd.domCode && osLayoutMap.get(kd.domCode)?.toUpperCase()) || kd.label
            : sd
              ? sd.label
              : `Key ${idx}`;
        if (!map[parsed.slot]) map[parsed.slot] = [];
        map[parsed.slot].push(`${l.prefix}${lbl}`);
      }
    }
    return map;
  }, [allKeymaps, osLayoutMap, boardLayout, slotByIdx, fnLayerCount]);

  // Automatically read active slot from keyboard if not yet cached
  useEffect(() => {
    if (!macroSlots[activeSlot] && !busy) {
      void onReadMacroSlot(activeSlot);
    }
  }, [activeSlot, macroSlots, busy, onReadMacroSlot]);

  // Sync draft state whenever activeSlot changes or slot finishes loading
  useEffect(() => {
    if (loadedSlot) {
      setDraftRepeatCount(loadedSlot.repeatCount);
      setDraftEvents(loadedSlot.events);
      setDirty(false);
    } else {
      setDraftRepeatCount(1);
      setDraftEvents([]);
      setDirty(false);
    }
    setDraftUndoStack([]);
    setDraftRedoStack([]);
    recordingStartDraftRef.current = null;
    setRecording(false);
  }, [activeSlot, loadedSlot]);

  useEffect(() => {
    onRecordingChange?.(recording);
    if (recording) {
      recordingStartDraftRef.current = {
        events: structuredClone(draftStateRef.current.events),
        repeatCount: draftStateRef.current.repeatCount,
      };
    } else if (recordingStartDraftRef.current) {
      const before = recordingStartDraftRef.current;
      recordingStartDraftRef.current = null;
      if (before.events.length !== draftStateRef.current.events.length) {
        setDraftUndoStack((prev) => [...prev.slice(-49), before]);
        setDraftRedoStack([]);
      }
    }
    return () => {
      onRecordingChange?.(false);
    };
  }, [recording, onRecordingChange]);

  const pushDraftUndo = () => {
    const snap = {
      events: structuredClone(draftStateRef.current.events),
      repeatCount: draftStateRef.current.repeatCount,
    };
    setDraftUndoStack((prev) => [...prev.slice(-49), snap]);
    setDraftRedoStack([]);
  };

  const handleDraftUndo = () => {
    if (draftUndoStack.length === 0 || recording) return;
    const prevSnap = draftUndoStack[draftUndoStack.length - 1];
    const currentSnap = {
      events: structuredClone(draftStateRef.current.events),
      repeatCount: draftStateRef.current.repeatCount,
    };
    setDraftUndoStack((s) => s.slice(0, -1));
    setDraftRedoStack((s) => [...s.slice(-49), currentSnap]);
    setDraftEvents(prevSnap.events);
    setDraftRepeatCount(prevSnap.repeatCount);
    setDirty(true);
  };

  const handleDraftRedo = () => {
    if (draftRedoStack.length === 0 || recording) return;
    const nextSnap = draftRedoStack[draftRedoStack.length - 1];
    const currentSnap = {
      events: structuredClone(draftStateRef.current.events),
      repeatCount: draftStateRef.current.repeatCount,
    };
    setDraftRedoStack((s) => s.slice(0, -1));
    setDraftUndoStack((s) => [...s.slice(-49), currentSnap]);
    setDraftEvents(nextSnap.events);
    setDraftRepeatCount(nextSnap.repeatCount);
    setDirty(true);
  };

  useEffect(() => {
    onDraftHistoryChange?.({
      canUndo: draftUndoStack.length > 0 && !recording,
      canRedo: draftRedoStack.length > 0 && !recording,
      undo: handleDraftUndo,
      redo: handleDraftRedo,
    });
    return () => {
      onDraftHistoryChange?.(null);
    };
  }, [draftUndoStack, draftRedoStack, recording, onDraftHistoryChange]);

  // If user selects a key that already has a macro bound, match its repeatMode in dropdown
  useEffect(() => {
    if (primaryBoundMacro) {
      setBindMode(primaryBoundMacro.repeatMode);
    }
  }, [primaryKeyIdx, primaryBoundCode]);

  const usedBytes = useMemo(() => measureMacroBytes(draftEvents), [draftEvents]);
  const totalDurationMs = useMemo(
    () => draftEvents.reduce((sum, ev) => sum + (ev.delayMs || 1), 0),
    [draftEvents]
  );
  const capacityPct = Math.min(100, Math.round((usedBytes / MACRO_MAX_PAYLOAD_BYTES) * 100));
  const isNearFull = usedBytes > MACRO_MAX_PAYLOAD_BYTES - 16;
  const isOverLimit = usedBytes > MACRO_MAX_PAYLOAD_BYTES;

  // Live Keyboard Recorder listener
  useEffect(() => {
    if (!recording) {
      lastRecordTimeRef.current = null;
      return;
    }

    const handleEvent = (e: KeyboardEvent, isDown: boolean) => {
      if (isDown && e.repeat) {
        e.preventDefault();
        return;
      }
      const usage = DOM_CODE_TO_HID_USAGE[e.code];
      if (usage === undefined) return;
      e.preventDefault();
      e.stopPropagation();

      const now = performance.now();
      const prevTs = lastRecordTimeRef.current;
      lastRecordTimeRef.current = now;

      const deltaMs =
        useFixedDelay || prevTs === null
          ? Math.max(1, Math.min(10000, Math.round(fixedDelayMs || 15)))
          : Math.max(1, Math.min(10000, Math.round(now - prevTs)));

      setDraftEvents((prev) => {
        // Assign measured delta to the PREVIOUS event's delay so timing reproduces exact gaps
        const next = prev.map((x) => ({ ...x }));
        if (!useFixedDelay && next.length > 0 && prevTs !== null) {
          next[next.length - 1].delayMs = deltaMs;
        }
        const candidate: MacroEvent = {
          id: nextMacroEventId(),
          kind: 'key',
          usage,
          isDown,
          delayMs: Math.max(1, Math.min(10000, Math.round(fixedDelayMs || 15))),
        };
        const withNew = [...next, candidate];
        if (measureMacroBytes(withNew) > MACRO_MAX_PAYLOAD_BYTES) {
          return prev;
        }
        return withNew;
      });
      setDirty(true);
    };

    const onDown = (e: KeyboardEvent) => handleEvent(e, true);
    const onUp = (e: KeyboardEvent) => handleEvent(e, false);
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
    };
  }, [recording, useFixedDelay, fixedDelayMs]);

  const appendEvents = (newEvents: MacroEvent[]) => {
    if (newEvents.length === 0) return;
    pushDraftUndo();
    setDraftEvents((prev) => {
      const merged = [...prev];
      for (const ev of newEvents) {
        if (measureMacroBytes([...merged, ev]) > MACRO_MAX_PAYLOAD_BYTES) break;
        merged.push(ev);
      }
      return merged;
    });
    setDirty(true);
  };

  const handleAddKeyPair = (usage: number) => {
    const d = Math.max(1, Math.min(10000, Math.round(fixedDelayMs || 15)));
    appendEvents([
      { id: nextMacroEventId(), kind: 'key', usage, isDown: true, delayMs: d },
      { id: nextMacroEventId(), kind: 'key', usage, isDown: false, delayMs: d },
    ]);
    setKeyPickerOpen(false);
    setKeySearch('');
  };

  const handleAddMousePair = (usage: number) => {
    const d = Math.max(1, Math.min(10000, Math.round(fixedDelayMs || 15)));
    appendEvents([
      { id: nextMacroEventId(), kind: 'mouse', usage, isDown: true, delayMs: d },
      { id: nextMacroEventId(), kind: 'mouse', usage, isDown: false, delayMs: d },
    ]);
    setMousePickerOpen(false);
  };

  const handleInsertText = () => {
    if (!textInput) return;
    const generated = textToMacroEvents(textInput, textDelayMs);
    appendEvents(generated);
    setTextInput('');
    setTextInsertOpen(false);
  };

  const updateEvent = (id: string, patch: Partial<MacroEvent>) => {
    pushDraftUndo();
    setDraftEvents((prev) => prev.map((ev) => (ev.id === id ? { ...ev, ...patch } : ev)));
    setDirty(true);
  };

  const moveEvent = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draftEvents.length) return;
    pushDraftUndo();
    setDraftEvents((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
    setDirty(true);
  };

  const duplicateEvent = (idx: number) => {
    const ev = draftEvents[idx];
    if (!ev) return;
    const copy: MacroEvent = { ...ev, id: nextMacroEventId() };
    if (measureMacroBytes([...draftEvents, copy]) > MACRO_MAX_PAYLOAD_BYTES) return;
    pushDraftUndo();
    setDraftEvents((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    setDirty(true);
  };

  const deleteEvent = (id: string) => {
    pushDraftUndo();
    setDraftEvents((prev) => prev.filter((ev) => ev.id !== id));
    setDirty(true);
  };

  const handleSave = async () => {
    setRecording(false);
    await onSaveMacroSlot(activeSlot, draftRepeatCount, draftEvents);
    setDirty(false);
  };

  const handleSaveAndBind = async () => {
    if (primaryKeyIdx === undefined || isPrimaryHardlocked) return;
    setRecording(false);
    if (dirty) {
      await onSaveMacroSlot(activeSlot, draftRepeatCount, draftEvents);
      setDirty(false);
    }
    await onBindMacroToKey(primaryKeyIdx, activeSlot, bindMode);
  };

  const handleReadAllSlots = async () => {
    setRecording(false);
    for (let s = 0; s < MACRO_SLOT_COUNT; s++) {
      await onReadMacroSlot(s);
    }
  };

  const getSlotDisplayName = (slot: number) => customNames[slot] || `Macro ${slot + 1}`;

  const filteredKeys = useMemo(() => {
    const q = keySearch.trim().toLowerCase();
    if (!q) return MACRO_KEY_OPTIONS;
    return MACRO_KEY_OPTIONS.filter(
      (k) =>
        k.label.toLowerCase().includes(q) ||
        k.group.toLowerCase().includes(q)
    );
  }, [keySearch]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left Column: 16 Onboard Hardware Macro Slots */}
      <div className="flex flex-col rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-4 lg:col-span-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Macro Slots</h3>
            <p className="text-[11px] text-zinc-400">16 onboard slots stored in keyboard memory</p>
          </div>
          <Tooltip content="Read all 16 macro slots from keyboard">
            <button
              type="button"
              disabled={busy || recording}
              onClick={handleReadAllSlots}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-teal-400/60 hover:text-teal-200 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> Read All
            </button>
          </Tooltip>
        </div>

        <div className="max-h-[540px] space-y-1.5 overflow-y-auto pr-1">
          {Array.from({ length: MACRO_SLOT_COUNT }, (_, slot) => {
            const cached = macroSlots[slot];
            const isSelected = activeSlot === slot;
            const boundKeys = bindingsBySlot[slot] ?? [];
            return (
              <button
                key={slot}
                type="button"
                disabled={busy}
                onClick={() => setActiveSlot(slot)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                  isSelected
                    ? 'border-teal-400/70 bg-teal-500/12 text-teal-100'
                    : 'border-zinc-800/80 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900/70'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        isSelected
                          ? 'bg-teal-400 text-zinc-950'
                          : cached && cached.events.length > 0
                            ? 'bg-teal-500/20 text-teal-300'
                            : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      M{slot + 1}
                    </span>
                    <span className="truncate text-xs font-semibold">
                      {getSlotDisplayName(slot)}
                    </span>
                  </div>
                  {boundKeys.length > 0 && (
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <Link2 className="h-2.5 w-2.5 shrink-0 text-amber-400" />
                      <span className="truncate text-[10px] text-amber-300/90">
                        {boundKeys.slice(0, 4).join(', ')}
                        {boundKeys.length > 4 ? ` +${boundKeys.length - 4}` : ''}
                      </span>
                    </div>
                  )}
                </div>

                <div className="shrink-0 text-right font-mono text-[10px]">
                  {cached ? (
                    cached.events.length > 0 ? (
                      <span className="text-teal-300">{cached.events.length} steps</span>
                    ) : (
                      <span className="text-zinc-500">Empty</span>
                    )
                  ) : (
                    <span className="text-zinc-600">Read…</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Column: Macro Editor + Bind to Key */}
      <div className="flex flex-col gap-4 lg:col-span-8">
        {/* Editor Card */}
        <div className="rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
          {/* Slot Name + Capacity + Save Bar */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="inline-flex h-8 w-10 shrink-0 items-center justify-center rounded-lg border border-teal-400/40 bg-teal-500/15 font-mono text-xs font-bold text-teal-300">
                M{activeSlot + 1}
              </span>
              <input
                type="text"
                value={customNames[activeSlot] ?? `Macro ${activeSlot + 1}`}
                maxLength={28}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomNames((prev) => ({ ...prev, [activeSlot]: val }));
                  if (!isSimulator) {
                    saveMacroName(activeSlot, val, deviceId);
                  }
                }}
                placeholder={`Macro ${activeSlot + 1}`}
                className="w-full max-w-[240px] rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-sm font-semibold text-zinc-100 outline-none transition focus:border-teal-400/70"
              />
              {dirty && (
                <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  Unsaved
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div className="mr-1 text-right">
                <div className="font-mono text-[10px] text-zinc-400">
                  Memory:{' '}
                  <span
                    className={
                      isOverLimit
                        ? 'font-bold text-red-400'
                        : isNearFull
                          ? 'font-bold text-amber-300'
                          : 'text-zinc-200'
                    }
                  >
                    {usedBytes}/{MACRO_MAX_PAYLOAD_BYTES} B
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className={`h-full transition-all ${
                      isOverLimit
                        ? 'bg-red-500'
                        : isNearFull
                          ? 'bg-amber-400'
                          : 'bg-teal-400'
                    }`}
                    style={{ width: `${capacityPct}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={busy || recording || draftUndoStack.length === 0}
                  onClick={handleDraftUndo}
                  title="Undo macro draft edit (Ctrl+Z)"
                  className="rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-zinc-400 transition hover:border-amber-400/60 hover:text-amber-300 active:scale-95 disabled:opacity-40"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={busy || recording || draftRedoStack.length === 0}
                  onClick={handleDraftRedo}
                  title="Redo macro draft edit (Ctrl+Y)"
                  className="rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-zinc-400 transition hover:border-amber-400/60 hover:text-amber-300 active:scale-95 disabled:opacity-40"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={busy || recording}
                onClick={() => void onReadMacroSlot(activeSlot)}
                title="Reload macro from keyboard"
                className="rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100 disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                disabled={busy || isOverLimit}
                onClick={() => void handleSave()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-40 ${
                  dirty
                    ? 'bg-amber-500 text-zinc-950 shadow-lg shadow-amber-500/20 hover:bg-amber-400'
                    : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-teal-400/60 hover:text-teal-200'
                }`}
              >
                <Save className="h-3.5 w-3.5" />
                Save to Keyboard
              </button>
            </div>
          </div>

          {/* Recording & Quick Insert Toolbar */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setKeyPickerOpen(false);
                  setMousePickerOpen(false);
                  setTextInsertOpen(false);
                  setRecording((r) => !r);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  recording
                    ? 'border border-red-400 bg-red-500/20 text-red-200 shadow-[0_0_16px_-4px_rgba(239,68,68,0.65)]'
                    : 'border border-red-500/40 bg-red-500/10 text-red-300 hover:border-red-400 hover:bg-red-500/20'
                }`}
              >
                {recording ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" /> Stop Recording
                  </>
                ) : (
                  <>
                    <Circle className="h-3.5 w-3.5 fill-current" /> Record
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={busy || recording}
                onClick={() => {
                  setMousePickerOpen(false);
                  setTextInsertOpen(false);
                  setKeyPickerOpen((o) => !o);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:opacity-40 ${
                  keyPickerOpen
                    ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                    : 'border-zinc-700/80 bg-zinc-900 text-zinc-200 hover:border-zinc-500'
                }`}
              >
                <Plus className="h-3.5 w-3.5" /> Add Key
              </button>

              <div className="relative">
                <button
                  type="button"
                  disabled={busy || recording}
                  onClick={() => {
                    setKeyPickerOpen(false);
                    setTextInsertOpen(false);
                    setMousePickerOpen((o) => !o);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:opacity-40 ${
                    mousePickerOpen
                      ? 'border-violet-400/70 bg-violet-500/15 text-violet-200'
                      : 'border-zinc-700/80 bg-zinc-900 text-zinc-200 hover:border-zinc-500'
                  }`}
                >
                  <MousePointerClick className="h-3.5 w-3.5" /> Mouse
                </button>
                {mousePickerOpen && (
                  <div className="animate-menu-in absolute left-0 top-full z-30 mt-1.5 w-44 rounded-xl border border-zinc-700 bg-[#0d1017] p-1.5 shadow-2xl">
                    {MOUSE_MACRO_USAGES.map((m) => (
                      <button
                        key={m.usage}
                        type="button"
                        onClick={() => handleAddMousePair(m.usage)}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-200 transition hover:bg-violet-500/20 hover:text-violet-200"
                      >
                        <span>{m.label}</span>
                        <span className="text-[10px] text-zinc-500">Click</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={busy || recording}
                onClick={() => {
                  setKeyPickerOpen(false);
                  setMousePickerOpen(false);
                  setTextInsertOpen((o) => !o);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:opacity-40 ${
                  textInsertOpen
                    ? 'border-sky-400/70 bg-sky-500/15 text-sky-200'
                    : 'border-zinc-700/80 bg-zinc-900 text-zinc-200 hover:border-zinc-500'
                }`}
              >
                <Type className="h-3.5 w-3.5" /> Insert Text
              </button>

              {draftEvents.length > 0 && (
                <button
                  type="button"
                  disabled={busy || recording}
                  onClick={() => {
                    pushDraftUndo();
                    setDraftEvents([]);
                    setDirty(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs font-medium text-zinc-400 transition hover:border-red-500/50 hover:text-red-300 disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </button>
              )}
            </div>

            {/* Recording Delay Strategy */}
            <div className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/90 px-2 py-1 text-[11px]">
              <div ref={delayModePill.containerRef} className="relative flex items-center gap-0.5">
                <SlidingPill rect={delayModePill.rect} className="rounded-md bg-zinc-800" />
                <button
                  type="button"
                  data-sliding-active={!useFixedDelay ? 'true' : undefined}
                  onClick={() => setUseFixedDelay(false)}
                  className={`relative z-10 rounded-md px-2 py-0.5 font-medium transition-colors active:scale-95 ${
                    !useFixedDelay ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  Real Delay
                </button>
                <button
                  type="button"
                  data-sliding-active={useFixedDelay ? 'true' : undefined}
                  onClick={() => setUseFixedDelay(true)}
                  className={`relative z-10 rounded-md px-2 py-0.5 font-medium transition-colors active:scale-95 ${
                    useFixedDelay ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  Fixed
                </button>
              </div>
              <StudioNumberInput
                compact
                min={1}
                max={10000}
                step={5}
                suffix="ms"
                accent="amber"
                value={fixedDelayMs}
                onChange={setFixedDelayMs}
                title="Default / fixed step delay in milliseconds (hold Shift for 10×)"
                ariaLabel="Fixed delay in milliseconds"
                className="w-[82px]"
              />
            </div>
          </div>

          {/* Live Recording Banner */}
          {recording && (
            <div className="animate-menu-in mb-3 flex items-center justify-between gap-2 rounded-xl border border-red-500/45 bg-red-500/12 px-3.5 py-2 text-xs text-red-200 shadow-[0_0_20px_-6px_rgba(239,68,68,0.45)]">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 animate-pulse rounded-full bg-red-400" />
                <span>
                  <strong>Recording keystrokes…</strong> Type the keys you want to capture, then
                  click <strong>Stop Recording</strong>.
                </span>
              </div>
              <span className="font-mono text-[11px] text-red-300">
                {draftEvents.length} steps
              </span>
            </div>
          )}

          {/* Inline Text Inserter */}
          {textInsertOpen && (
            <div className="animate-menu-in mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-sky-500/35 bg-sky-500/8 p-3">
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleInsertText();
                }}
                placeholder="Type text to convert into keystrokes (e.g. gg wp)"
                className="min-w-[200px] flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-sky-400"
              />
              <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                <span>Delay:</span>
                <StudioNumberInput
                  compact
                  min={1}
                  max={1000}
                  step={5}
                  suffix="ms"
                  accent="sky"
                  value={textDelayMs}
                  onChange={setTextDelayMs}
                  ariaLabel="Text keystroke delay in milliseconds"
                  className="w-[82px]"
                />
              </div>
              <button
                type="button"
                onClick={handleInsertText}
                disabled={!textInput}
                className="rounded-lg bg-sky-400 px-3 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-sky-300 disabled:opacity-40"
              >
                Insert
              </button>
              <button
                type="button"
                onClick={() => setTextInsertOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Inline Searchable Key Picker */}
          {keyPickerOpen && (
            <div className="animate-menu-in mb-3 rounded-xl border border-amber-500/35 bg-zinc-950/95 p-3">
              <div className="mb-2 flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    autoFocus
                    value={keySearch}
                    onChange={(e) => setKeySearch(e.target.value)}
                    placeholder="Search keys (e.g. Enter, Ctrl, F1, Space, Shift)…"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-1.5 pl-8 pr-3 text-xs text-zinc-100 outline-none focus:border-amber-400/70"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setKeyPickerOpen(false)}
                  className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid max-h-40 grid-cols-3 gap-1 overflow-y-auto pr-1 sm:grid-cols-5 md:grid-cols-6">
                {filteredKeys.map((k) => (
                  <button
                    key={k.usage}
                    type="button"
                    onClick={() => handleAddKeyPair(k.usage)}
                    className="truncate rounded-lg border border-zinc-800 bg-zinc-900/90 px-2 py-1.5 text-center text-[11px] font-medium text-zinc-200 transition hover:border-amber-400/70 hover:bg-amber-500/15 hover:text-amber-200"
                    title={k.label}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Timeline Stats & Default Repeat Count */}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
            <div className="flex items-center gap-3">
              <span>
                Steps: <strong className="font-mono text-zinc-200">{draftEvents.length}</strong>
              </span>
              <span>
                Duration:{' '}
                <strong className="font-mono text-zinc-200">
                  {totalDurationMs >= 1000
                    ? `${(totalDurationMs / 1000).toFixed(2)} s`
                    : `${totalDurationMs} ms`}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-zinc-400">Default Repeat Count (Play N×):</span>
              <StudioNumberInput
                compact
                min={1}
                max={999}
                step={1}
                suffix="×"
                accent="amber"
                value={draftRepeatCount}
                onChange={(n) => {
                  pushDraftUndo();
                  setDraftRepeatCount(n);
                  setDirty(true);
                }}
                ariaLabel="Default repeat count"
                className="w-[74px]"
              />
            </div>
          </div>

          {/* Scrollable Event Timeline */}
          {draftEvents.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 px-4 py-10 text-center">
              <Keyboard className="mb-2 h-6 w-6 text-zinc-600" />
              <div className="text-xs font-semibold text-zinc-300">No macro steps yet</div>
              <p className="mt-1 max-w-md text-[11px] text-zinc-500">
                Click <strong className="text-red-300">Record</strong> to capture live keystrokes,
                or use <strong className="text-zinc-300">Add Key</strong>,{' '}
                <strong className="text-zinc-300">Mouse</strong>, or{' '}
                <strong className="text-zinc-300">Insert Text</strong> to build a custom sequence.
              </p>
            </div>
          ) : (
            <div className="max-h-[270px] space-y-1.5 overflow-y-auto pr-1">
              {draftEvents.map((ev, idx) => (
                <div
                  key={ev.id}
                  className="animate-step-in flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/85 px-3 py-1.5 text-xs transition hover:border-zinc-700"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 font-mono text-[10px] text-zinc-500">#{idx + 1}</span>
                    <Tooltip content="Click to toggle Key Down / Key Up">
                      <button
                        type="button"
                        onClick={() => updateEvent(ev.id, { isDown: !ev.isDown })}
                        className={`inline-flex w-16 items-center justify-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold transition ${
                          ev.isDown
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:border-emerald-400'
                            : 'border-sky-500/40 bg-sky-500/15 text-sky-300 hover:border-sky-400'
                        }`}
                      >
                        {ev.isDown ? '↓ Down' : '↑ Up'}
                      </button>
                    </Tooltip>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-semibold ${
                        ev.kind === 'mouse'
                          ? 'border-violet-500/35 bg-violet-500/12 text-violet-200'
                          : 'border-zinc-700/80 bg-zinc-900 text-zinc-100'
                      }`}
                    >
                      {ev.kind === 'mouse' && <MousePointerClick className="h-3 w-3 text-violet-400" />}
                      {formatMacroUsage(ev.kind, ev.usage)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                      <span>Delay</span>
                      <StudioNumberInput
                        compact
                        min={1}
                        max={65535}
                        step={5}
                        suffix="ms"
                        accent="teal"
                        value={ev.delayMs}
                        onChange={(v) => updateEvent(ev.id, { delayMs: v })}
                        ariaLabel={`Step ${idx + 1} delay in milliseconds`}
                        className="w-[88px]"
                      />
                    </div>

                    <div className="flex items-center gap-0.5">
                      <Tooltip content="Move step up">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveEvent(idx, -1)}
                          className="rounded p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200 active:scale-90 disabled:opacity-25"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                      </Tooltip>
                      <Tooltip content="Move step down">
                        <button
                          type="button"
                          disabled={idx === draftEvents.length - 1}
                          onClick={() => moveEvent(idx, 1)}
                          className="rounded p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200 active:scale-90 disabled:opacity-25"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </Tooltip>
                      <Tooltip content="Duplicate step">
                        <button
                          type="button"
                          onClick={() => duplicateEvent(idx)}
                          className="rounded p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200 active:scale-90"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </Tooltip>
                      <Tooltip content="Delete step">
                        <button
                          type="button"
                          onClick={() => deleteEvent(ev.id)}
                          className="rounded p-1 text-zinc-500 transition hover:bg-red-500/20 hover:text-red-300 active:scale-90"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </Tooltip>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Assign Macro to Selected Key Card */}
        <div className="rounded-2xl border border-zinc-800/90 bg-[#0d1017]/95 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Play className="h-4 w-4 text-teal-400" />
                Assign {getSlotDisplayName(activeSlot)} (M{activeSlot + 1}) to Key
              </h3>
              <p className="text-[11px] text-zinc-400">
                Select any key{boardLayout?.knob ? ' or rotary knob action' : ''} on the keyboard above, choose a layer and
                playback mode, then bind.
              </p>
            </div>

            {/* Layer Switcher (Fixed, matches Remapper) */}
            <div
              ref={assignLayerPill.containerRef}
              className="relative flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1"
            >
              <SlidingPill
                rect={assignLayerPill.rect}
                className="rounded-lg bg-amber-500 shadow shadow-amber-500/20"
              />
              {(
                [
                  { id: 'base' as const, label: 'Base' },
                  { id: 'fn1' as const, label: 'Fn Layer 1' },
                  ...(fnLayerCount >= 2 ? [{ id: 'fn2' as const, label: 'Fn Layer 2' }] : []),
                ] as const
              ).map((l) => {
                const active = activeLayer === l.id;
                return (
                  <button
                    key={l.id}
                    type="button"
                    data-sliding-active={active ? 'true' : undefined}
                    disabled={busy}
                    onClick={() => void onSelectLayer(l.id)}
                    className={`relative z-10 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors active:scale-95 ${
                      active ? 'text-zinc-950' : 'text-zinc-400 hover:bg-zinc-900/70 hover:text-zinc-200'
                    }`}
                  >
                    {l.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-12 sm:items-end">
            {/* Selected Key Info */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 sm:col-span-4">
              <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                Selected Key
              </div>
              {primaryKeyLabel ? (
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-bold text-amber-300">
                    {primaryKeyLabel}
                  </span>
                  {primaryBoundMacro && (
                    <span className="shrink-0 rounded-md border border-teal-500/40 bg-teal-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-300">
                      M{primaryBoundMacro.slot + 1} · {MACRO_REPEAT_LABELS[primaryBoundMacro.repeatMode]}
                    </span>
                  )}
                  {isPrimaryHardlocked && (
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300"
                      title="Factory Reset and Fn Layer Switching are hardlocked and cannot be remapped"
                    >
                      <Lock className="h-2.5 w-2.5" />
                      Locked
                    </span>
                  )}
                </div>
              ) : (
                <div className="mt-1 text-xs text-zinc-500">Click a key above</div>
              )}
            </div>

            {/* Playback Mode */}
            <div className="sm:col-span-4">
              <div className="mb-1 text-[11px] font-medium text-zinc-400">Playback Mode</div>
              <StudioSelect<MacroRepeatMode>
                value={bindMode}
                options={REPEAT_MODE_OPTIONS}
                onChange={setBindMode}
                disabled={busy}
                ariaLabel="Macro playback mode"
              />
            </div>

            {/* Bind & Unbind Buttons */}
            <div className="flex items-center gap-2 sm:col-span-4">
              <button
                type="button"
                disabled={busy || primaryKeyIdx === undefined || isOverLimit || isPrimaryHardlocked}
                onClick={() => void handleSaveAndBind()}
                title={
                  isPrimaryHardlocked
                    ? 'Locked keyboard function — cannot bind macro'
                    : undefined
                }
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-400 px-3.5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-teal-300 disabled:opacity-40"
              >
                <Link2 className="h-3.5 w-3.5" />
                {dirty ? 'Save & Bind' : `Bind M${activeSlot + 1}`}
              </button>

              {primaryBoundMacro && primaryKeyIdx !== undefined && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onUnbindKey(primaryKeyIdx)}
                  title="Remove macro from this key"
                  className="inline-flex items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 p-2.5 text-zinc-300 transition hover:border-red-400/60 hover:text-red-300 disabled:opacity-40"
                >
                  <Unlink className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
