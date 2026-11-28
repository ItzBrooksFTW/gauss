import React, { useEffect, useState } from 'react';
import { Ban, Eraser, Keyboard, Lightbulb, Paintbrush, Redo2, Sparkles, Undo2, ZapOff } from 'lucide-react';
import {
  DEFAULT_MAC_FN_LAYER,
  DEFAULT_WIN_FN_LAYER,
  FPS_CLUSTER_INDICES,
  KEY_BY_IDX,
  KNOB_BY_IDX,
  REMAP_KEYCODES,
  RGB_COLOR_PRESETS,
  RGB_EFFECTS,
  UK_ISO_KEYS,
  WASD_INDICES,
  formatAkkoKeycode,
  type RemapGroup,
} from '../data/ukIsoLayout';
import type { KeyHallConfig, KeymapLayerId, RgbColor, RgbSettings } from '../protocol/types';
import { CommitSlider } from './CommitSlider';
import { getKeycodeVisual } from './KeyVisuals';
import { StudioSelect } from './StudioSelect';

interface LightingPanelProps {
  rgb: RgbSettings;
  perKeyRgb: Record<number, RgbColor>;
  selectedKeys: Set<number>;
  brushColor: RgbColor;
  paintBrushActive: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => Promise<void>;
  onRedo: () => Promise<void>;
  onChangeBrushColor: (c: RgbColor) => void;
  onTogglePaintBrush: () => void;
  onApplyPerKeyColors: (next: Record<number, RgbColor>, switchToPerKeyMode?: boolean) => Promise<void>;
  busy: boolean;
  onUpdateRgb: (next: RgbSettings) => Promise<void>;
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'))
      .join('')
  );
}

function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16) || 0,
    g: parseInt(clean.slice(2, 4), 16) || 0,
    b: parseInt(clean.slice(4, 6), 16) || 0,
  };
}

const BRUSH_SWATCHES: { name: string; color: RgbColor }[] = [
  { name: 'Amber',   color: { r: 245, g: 158, b: 11 } },
  { name: 'Cyan',    color: { r: 56,  g: 189, b: 248 } },
  { name: 'Crimson', color: { r: 239, g: 68,  b: 68 } },
  { name: 'Emerald', color: { r: 16,  g: 185, b: 129 } },
  { name: 'Violet',  color: { r: 168, g: 85,  b: 247 } },
  { name: 'Pink',    color: { r: 236, g: 72,  b: 153 } },
  { name: 'White',   color: { r: 255, g: 255, b: 255 } },
  { name: 'Dim',     color: { r: 40,  g: 45,  b: 58 } },
  { name: 'Off',     color: { r: 0,   g: 0,   b: 0 } },
];

export const LightingPanel: React.FC<LightingPanelProps> = ({
  rgb,
  perKeyRgb,
  selectedKeys,
  brushColor,
  paintBrushActive,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onChangeBrushColor,
  onTogglePaintBrush,
  onApplyPerKeyColors,
  busy,
  onUpdateRgb,
}) => {
  const [draftBr, setDraftBr] = useState(rgb.brightness);
  const [draftSpd, setDraftSpd] = useState(rgb.speed);

  useEffect(() => {
    setDraftBr(rgb.brightness);
    setDraftSpd(rgb.speed);
  }, [rgb.brightness, rgb.speed]);

  const paintSelected = async (color: RgbColor) => {
    if (selectedKeys.size === 0) return;
    const next = { ...perKeyRgb };
    for (const idx of selectedKeys) next[idx] = { ...color };
    await onApplyPerKeyColors(next, true);
  };

  const fillAll = async (color: RgbColor) => {
    const next: Record<number, RgbColor> = {};
    for (const k of UK_ISO_KEYS) next[k.keyIdx] = { ...color };
    await onApplyPerKeyColors(next, true);
  };

  const applyFpsZones = async () => {
    const next: Record<number, RgbColor> = {};
    for (const k of UK_ISO_KEYS) {
      if (WASD_INDICES.includes(k.keyIdx)) {
        next[k.keyIdx] = { r: 245, g: 158, b: 11 }; // Amber WASD
      } else if (FPS_CLUSTER_INDICES.includes(k.keyIdx)) {
        next[k.keyIdx] = { r: 56, g: 189, b: 248 }; // Cyan FPS keys
      } else if (k.keyIdx === 0) {
        next[k.keyIdx] = { r: 239, g: 68, b: 68 }; // Red Esc
      } else if (k.category === 'nav') {
        next[k.keyIdx] = { r: 168, g: 85, b: 247 }; // Violet Arrows/Nav
      } else {
        next[k.keyIdx] = { r: 18, g: 22, b: 30 }; // Subtle neutral
      }
    }
    await onApplyPerKeyColors(next, true);
  };

  const isPerKeyMode = rgb.mode === 13;
  const globalColorDisabled = rgb.mode === 0 || rgb.mode === 3 || rgb.mode === 13;
  const speedDisabled = rgb.mode === 0 || rgb.mode === 1 || rgb.mode === 13;
  const brightnessDisabled = rgb.mode === 0;

  return (
    <div className="space-y-4">
      {/* Global Effects + Brightness/Speed */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lightbulb className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-zinc-100">Lighting Mode</h3>
            </div>
            <button
              disabled={busy}
              onClick={() => onUpdateRgb({ ...rgb, mode: 0, brightness: 0 })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              <ZapOff className="h-3.5 w-3.5" /> Turn Off
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {RGB_EFFECTS.map((fx) => (
              <button
                key={fx.id}
                disabled={busy}
                onClick={() => onUpdateRgb({ ...rgb, mode: fx.id })}
                className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                  rgb.mode === fx.id
                    ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                    : 'border-zinc-800 bg-zinc-950/90 text-zinc-300 hover:border-zinc-600'
                }`}
              >
                <span className="truncate">{fx.name}</span>
                {'tag' in fx && (
                  <span className="ml-1 rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[9px] text-zinc-400">
                    {fx.tag}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-5 rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div
              className={`rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 transition ${
                brightnessDisabled ? 'pointer-events-none opacity-40' : ''
              }`}
            >
              <div className="mb-2 flex justify-between text-xs">
                <span className="text-zinc-300">Brightness</span>
                <span className="font-mono font-semibold text-amber-300">{draftBr} / 4</span>
              </div>
              <CommitSlider
                min={0}
                max={4}
                step={1}
                showSteppers
                disabled={brightnessDisabled}
                value={rgb.brightness}
                onDraftChange={setDraftBr}
                onCommit={(v) => onUpdateRgb({ ...rgb, brightness: v })}
              />
            </div>
            <div
              className={`rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 transition ${
                speedDisabled ? 'pointer-events-none opacity-40' : ''
              }`}
            >
              <div className="mb-2 flex justify-between text-xs">
                <span className="text-zinc-300">Effect Speed</span>
                <span className="font-mono font-semibold text-sky-300">{draftSpd} / 4</span>
              </div>
              <CommitSlider
                min={0}
                max={4}
                step={1}
                accent="sky"
                showSteppers
                disabled={speedDisabled}
                value={rgb.speed}
                onDraftChange={setDraftSpd}
                onCommit={(v) => onUpdateRgb({ ...rgb, speed: v })}
              />
            </div>
          </div>

          <div className={`transition ${globalColorDisabled ? 'pointer-events-none opacity-40' : ''}`}>
            <div className="mb-2.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-300">Global Effect Color</span>
              {globalColorDisabled && (
                <span className="text-[10px] text-zinc-500">
                  {rgb.mode === 0
                    ? 'Lighting is Off'
                    : rgb.mode === 3
                      ? 'Automatic in Color Cycle'
                      : 'Controlled by Per-Key Painter'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {RGB_COLOR_PRESETS.filter((p) => p.id !== 8).map((p) => (
                <button
                  key={p.id}
                  disabled={busy || globalColorDisabled}
                  onClick={() => onUpdateRgb({ ...rgb, colorPreset: p.id })}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                    rgb.colorPreset === p.id
                      ? 'border-amber-400 bg-zinc-800 text-zinc-100'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600'
                  }`}
                >
                  {p.hex !== 'rainbow' && (
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: p.hex }} />
                  )}
                  {p.name}
                </button>
              ))}

              {/* Merged Custom + Color Picker Button */}
              <label
                onClick={() => {
                  if (!globalColorDisabled && rgb.colorPreset !== 8) {
                    void onUpdateRgb({ ...rgb, colorPreset: 8 });
                  }
                }}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs transition ${
                  rgb.colorPreset === 8
                    ? 'border-amber-400 bg-zinc-800 text-zinc-100'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600'
                }`}
              >
                <input
                  type="color"
                  disabled={busy || globalColorDisabled}
                  value={rgbToHex(rgb.r, rgb.g, rgb.b)}
                  onChange={(e) => {
                    const c = hexToRgb(e.target.value);
                    void onUpdateRgb({ ...rgb, colorPreset: 8, r: c.r, g: c.g, b: c.b });
                  }}
                  className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                />
                <span>Custom</span>
                <span className="font-mono text-[10px] opacity-80">{rgbToHex(rgb.r, rgb.g, rgb.b)}</span>
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Per-Key RGB Painter Card — only shown when Per-Key Custom (Mode 13) is chosen */}
      {isPerKeyMode && (
        <div className="rounded-2xl border border-amber-500/25 bg-gradient-to-b from-amber-500/[0.05] to-[#0d1017] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Paintbrush className="h-4 w-4 text-amber-400" />
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Per-Key RGB Painter</h3>
                <p className="text-[11px] text-zinc-400">
                  Pick a color and either <strong>paint directly across keys</strong> with the brush, or select keys
                  above and click <strong>Paint Selected</strong>.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
                <button
                  type="button"
                  disabled={busy || !canUndo}
                  onClick={onUndo}
                  title="Undo (Ctrl+Z)"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                >
                  <Undo2 className="h-3.5 w-3.5" /> Undo
                </button>
                <button
                  type="button"
                  disabled={busy || !canRedo}
                  onClick={onRedo}
                  title="Redo (Ctrl+Y)"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                >
                  <Redo2 className="h-3.5 w-3.5" /> Redo
                </button>
              </div>

              <button
                type="button"
                onClick={onTogglePaintBrush}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  paintBrushActive
                    ? 'bg-amber-500 text-zinc-950 shadow-[0_0_12px_rgba(245,158,11,0.4)]'
                    : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-amber-400'
                }`}
              >
                <Paintbrush className="h-3.5 w-3.5" />
                {paintBrushActive ? 'Brush ON (Drag Keys)' : 'Enable Paint Brush'}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={applyFpsZones}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" /> FPS Zones Preset
              </button>
            </div>
          </div>

          {/* Swatches + Color Picker + Batch Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {BRUSH_SWATCHES.map((s) => {
                const hex = rgbToHex(s.color.r, s.color.g, s.color.b);
                const active =
                  brushColor.r === s.color.r &&
                  brushColor.g === s.color.g &&
                  brushColor.b === s.color.b;
                return (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => onChangeBrushColor(s.color)}
                    title={s.name}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                      active
                        ? 'border-amber-400 bg-zinc-800 text-zinc-100'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-600'
                    }`}
                  >
                    <span
                      className="h-3 w-3 rounded-full border border-white/20"
                      style={{ backgroundColor: hex }}
                    />
                    {s.name}
                  </button>
                );
              })}

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200">
                <input
                  type="color"
                  value={rgbToHex(brushColor.r, brushColor.g, brushColor.b)}
                  onChange={(e) => onChangeBrushColor(hexToRgb(e.target.value))}
                  className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                />
                <span className="font-mono text-[11px]">
                  {rgbToHex(brushColor.r, brushColor.g, brushColor.b)}
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={busy || selectedKeys.size === 0}
                onClick={() => paintSelected(brushColor)}
                className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-35"
              >
                Paint Selected ({selectedKeys.size})
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => fillAll(brushColor)}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-amber-400 disabled:opacity-35"
              >
                Fill All
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => fillAll({ r: 0, g: 0, b: 0 })}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-400 hover:border-red-500/50 hover:text-red-300 disabled:opacity-35"
              >
                <Eraser className="h-3.5 w-3.5" /> Clear All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface KeymapPanelProps {
  selectedKeys: Set<number>;
  activeLayer: KeymapLayerId;
  activeFnLayer: 0 | 1;
  osMode: 'win' | 'mac';
  onSelectLayer: (layer: KeymapLayerId) => void;
  onSetActiveFnLayer: (fnLayer: 0 | 1) => Promise<void>;
  keymap: Record<number, number>;
  keys: Record<number, KeyHallConfig>;
  actionSlots: Record<0 | 1 | 2 | 3, Record<number, number>>;
  osLayoutMap: Map<string, string>;
  busy: boolean;
  onRemapKey: (keyIdx: number, code: number) => Promise<void>;
}

const GROUPS: ('All' | RemapGroup)[] = [
  'All',
  'F1–F24',
  'Numpad',
  'Media',
  'Mouse',
  'Nav & System',
  'Alphas',
  'Numbers & Punct',
  'Modifiers',
  'Keyboard & Profiles',
];

const CHORD_MODIFIERS = [
  { usage: 0x00, label: 'None' },
  { usage: 0xe0, label: 'LCtrl' },
  { usage: 0xe1, label: 'LShift' },
  { usage: 0xe2, label: 'LAlt' },
  { usage: 0xe3, label: 'Win' },
];

export const KeymapPanel: React.FC<KeymapPanelProps> = ({
  selectedKeys,
  activeLayer,
  activeFnLayer,
  osMode,
  onSelectLayer,
  onSetActiveFnLayer,
  keymap,
  keys,
  actionSlots,
  osLayoutMap,
  busy,
  onRemapKey,
}) => {
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<'All' | RemapGroup>('All');
  const [mod1, setMod1] = useState<number>(0);
  const [mod2, setMod2] = useState<number>(0);
  const [customHex, setCustomHex] = useState<string>('');

  const primaryIdx = Array.from(selectedKeys)[0];
  const keyDef = primaryIdx !== undefined ? KEY_BY_IDX.get(primaryIdx) : undefined;
  const knobDef = primaryIdx !== undefined ? KNOB_BY_IDX.get(primaryIdx) : undefined;
  const targetIdx = keyDef?.keyIdx ?? knobDef?.keyIdx;
  const targetDefaultCode = keyDef?.defaultCode ?? knobDef?.defaultCode ?? 0;
  const targetName = keyDef
    ? formatAkkoKeycode(keyDef.defaultCode, osLayoutMap)
    : knobDef
      ? knobDef.label
      : null;

  const currentCode =
    targetIdx !== undefined
      ? keymap[targetIdx] ?? (activeLayer === 'base' ? targetDefaultCode : 0)
      : 0;
  const assignedCount = Object.values(keymap).filter((c) => c !== 0).length;
  const viewingFnIdx: 0 | 1 | null = activeLayer === 'fn1' ? 0 : activeLayer === 'fn2' ? 1 : null;
  const defaultFnTable = osMode === 'mac' ? DEFAULT_MAC_FN_LAYER : DEFAULT_WIN_FN_LAYER;

  const filtered = REMAP_KEYCODES.filter((k) => {
    if (group !== 'All' && k.group !== group) return false;
    const disp = formatAkkoKeycode(k.code, osLayoutMap).toLowerCase();
    const q = search.trim().toLowerCase();
    return (
      q === '' ||
      disp.includes(q) ||
      k.label.toLowerCase().includes(q) ||
      (k.keywords?.toLowerCase().includes(q) ?? false)
    );
  });

  const handleBindWithModifiers = (baseCode: number) => {
    if (targetIdx === undefined) return;
    // Apply optional modifier chord only to standard HID Page 0x07 single keys (byte0 === 0)
    if ((baseCode & 0xff) === 0 && baseCode !== 0 && (mod1 !== 0 || mod2 !== 0)) {
      const keyUsage = (baseCode >>> 16) & 0xff;
      const m1 = mod1 || mod2;
      const m2 = mod1 && mod2 && mod2 !== mod1 ? mod2 : 0;
      const chordCode = ((m2 << 24) | (keyUsage << 16) | (m1 << 8)) >>> 0;
      void onRemapKey(targetIdx, chordCode);
      return;
    }
    void onRemapKey(targetIdx, baseCode);
  };

  const handleBindCustomHex = () => {
    if (targetIdx === undefined) return;
    const cleaned = customHex.trim().replace(/^0x/i, '');
    if (!/^[0-9a-f]{1,8}$/i.test(cleaned)) return;
    const parsed = parseInt(cleaned, 16) >>> 0;
    // 1..2 hex digits -> treat as standard USB HID Usage ID (Page 0x07)
    const finalCode = cleaned.length <= 2 ? ((parsed & 0xff) << 16) >>> 0 : parsed;
    void onRemapKey(targetIdx, finalCode);
    setCustomHex('');
  };

  return (
    <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
      {/* Row 1: Fixed-position Layer Switcher (left) + Actions & Search (right) */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
            {(
              [
                { id: 'base', label: 'Base' },
                { id: 'fn1', label: 'Fn Layer 1', fnIdx: 0 as const },
                { id: 'fn2', label: 'Fn Layer 2', fnIdx: 1 as const },
              ] as const
            ).map((l) => {
              const isLiveFn = 'fnIdx' in l && activeFnLayer === l.fnIdx;
              return (
                <button
                  key={l.id}
                  disabled={busy}
                  onClick={() => onSelectLayer(l.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-semibold transition ${
                    activeLayer === l.id
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {l.label}
                  {isLiveFn && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        activeLayer === l.id ? 'bg-zinc-950' : 'bg-emerald-400'
                      }`}
                      title="Currently active Fn layer on keyboard"
                    />
                  )}
                </button>
              );
            })}
          </div>
          {viewingFnIdx !== null && (
            <div className="flex items-center gap-2">
              <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-sky-300">
                {osMode.toUpperCase()} · {assignedCount} assigned
              </span>
              {activeFnLayer !== viewingFnIdx && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSetActiveFnLayer(viewingFnIdx)}
                  className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
                >
                  Activate Fn {viewingFnIdx + 1}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {targetIdx !== undefined && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => onRemapKey(targetIdx, 0)}
                title={
                  activeLayer === 'base'
                    ? 'Disable this key (sends nothing when pressed)'
                    : 'Unassign this key on the Fn layer'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  currentCode === 0
                    ? 'border-red-400/60 bg-red-500/15 text-red-200'
                    : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-red-400/60 hover:text-red-200'
                }`}
              >
                <Ban className="h-3.5 w-3.5" />
                {activeLayer === 'base'
                  ? currentCode === 0
                    ? 'Disabled'
                    : 'Disable Key'
                  : currentCode === 0
                    ? 'Unassigned'
                    : 'Unassign'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onRemapKey(
                    targetIdx,
                    activeLayer === 'base'
                      ? targetDefaultCode
                      : defaultFnTable[targetIdx] ?? 0
                  )
                }
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:border-amber-400"
              >
                Reset Key
              </button>
            </>
          )}
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search F13, Numpad, Vol…"
            className="w-48 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-amber-400"
          />
        </div>
      </div>

      {/* Row 2: Selected Key Binding Summary (independent of fixed layer switcher) */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Keyboard className="h-4 w-4 shrink-0 text-amber-400" />
          <h3 className="truncate text-sm font-semibold text-zinc-100">
            {targetIdx !== undefined && activeLayer === 'base' && keys[targetIdx]?.mode === 3 ? (
              <>
                Mod-Tap on {targetName} · Tap:{' '}
                <span className="text-sky-300">
                  {getKeycodeVisual(actionSlots[1]?.[targetIdx] ?? 0, osLayoutMap).fullName}
                </span>{' '}
                · Hold:{' '}
                <span className="text-fuchsia-300">
                  {getKeycodeVisual(currentCode, osLayoutMap).fullName}
                </span>
              </>
            ) : targetName ? (
              `Remap ${targetName} → ${getKeycodeVisual(currentCode, osLayoutMap).fullName}`
            ) : (
              'Select a Key or Knob Action to Remap'
            )}
          </h3>
        </div>
        {targetIdx !== undefined && activeLayer === 'base' && keys[targetIdx]?.mode === 3 && (
          <span className="rounded-md border border-fuchsia-500/35 bg-fuchsia-500/10 px-2 py-0.5 text-[10.5px] text-fuchsia-300">
            Base edits Hold key · Edit Tap &amp; Hold in Advanced Keys → Mod-Tap
          </span>
        )}
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {GROUPS.map((g) => (
          <button
            key={g}
            onClick={() => setGroup(g)}
            className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
              group === g
                ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
            }`}
          >
            {g}
          </button>
        ))}
      </div>

      {targetIdx === undefined ? (
        <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-xs text-zinc-500">
          Click any keycap or Rotary Knob action above to bind a keycode on{' '}
          {activeLayer === 'base' ? 'Base' : activeLayer === 'fn1' ? 'Fn Layer 1' : 'Fn Layer 2'}.
        </div>
      ) : (
        <>
          <div className="grid max-h-60 grid-cols-3 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-6 md:grid-cols-8">
            {filtered.map((item, i) => {
              const meta = getKeycodeVisual(item.code, osLayoutMap);
              const ItemIcon = meta.icon;
              return (
                <button
                  key={`${item.code}-${i}`}
                  disabled={busy}
                  onClick={() => handleBindWithModifiers(item.code)}
                  className={`inline-flex items-center justify-center gap-1.5 truncate rounded-lg border px-2 py-2 text-center text-xs font-medium transition ${
                    currentCode === item.code
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                  }`}
                  title={meta.fullName}
                >
                  {ItemIcon && <ItemIcon className="h-3.5 w-3.5 shrink-0 text-sky-400" />}
                  <span className="truncate leading-[1.35]">{ItemIcon ? item.label : meta.short}</span>
                </button>
              );
            })}
          </div>

          {/* Modifier Combo Prefix + Raw USB HID Usage Input */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-3 py-2.5 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-zinc-400">Combo Prefix:</span>
              <StudioSelect
                compact
                ariaLabel="Combo Prefix Modifier 1"
                value={mod1}
                options={CHORD_MODIFIERS.map((m) => ({ value: m.usage, label: m.label }))}
                onChange={setMod1}
              />
              <span className="text-zinc-600">+</span>
              <StudioSelect
                compact
                ariaLabel="Combo Prefix Modifier 2"
                value={mod2}
                options={CHORD_MODIFIERS.map((m) => ({ value: m.usage, label: m.label }))}
                onChange={setMod2}
              />
              <span className="text-zinc-500">
                {mod1 || mod2 ? 'Click any key above to bind chord' : 'Optional (e.g. Ctrl + F13)'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-zinc-400">Custom HID Hex:</span>
              <input
                type="text"
                value={customHex}
                onChange={(e) => setCustomHex(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleBindCustomHex();
                }}
                placeholder="0x68 or 0x00680000"
                className="w-36 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-400"
              />
              <button
                type="button"
                disabled={busy || !customHex.trim()}
                onClick={handleBindCustomHex}
                className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-40"
              >
                Bind
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
