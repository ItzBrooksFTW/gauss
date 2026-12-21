import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Crosshair,
  Eraser,
  HelpCircle,
  Keyboard,
  Layers,
  LayoutGrid,
  Lightbulb,
  Lock,
  Paintbrush,
  Redo2,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Undo2,
} from 'lucide-react';
import {
  BOARD_DEFAULT_GATED_REMAP_CODES,
  DEFAULT_MAC_FN_LAYER,
  DEFAULT_WIN_FN_LAYER,
  KEY_BY_IDX,
  KNOB_BY_IDX,
  RGB_COLOR_PRESETS,
  RGB_EFFECTS,
  UK_ISO_KEYS,
  formatAkkoKeycode,
  getFilteredRemapKeycodes,
  type BoardLayoutDef,
  type RemapGroup,
} from '../data/ukIsoLayout';
import {
  detectProfileSwitchKeys,
  resolveBasePerKeyMap,
  resolveSlotIndicatorColor,
  type ProfileIndicatorColorSource,
  type ProfileIndicatorConfig,
  type ProfileIndicatorTargetMode,
} from '../protocol/profileIndicator';
import type { LightingGalleryStore, SavedLightingLayout } from '../protocol/lightingGallery';
import { getSlotBindingsForDevice, type LocalProfileLibrary } from '../protocol/profileLibrary';
import type { RongyuanMatrixSlot } from '../protocol/rongyuan/types';
import type { KeyHallConfig, KeymapLayerId, RgbColor, RgbSettings } from '../protocol/types';
import { CommitSlider } from './CommitSlider';
import { getKeycodeVisual, isHardlockedKeycode } from './KeyVisuals';
import { LightingGalleryPanel, type SaveLightingLayoutMeta } from './LightingGalleryPanel';
import { SlidingPill } from './SlidingPill';
import { StudioColorPicker } from './StudioColorPicker';
import { StudioSelect } from './StudioSelect';
import { StudioSwitch } from './StudioSwitch';
import { Tooltip } from './Tooltip';
import { HelperRequiredNotice } from './HelperRequiredNotice';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';

export type LightingSubTab = 'edit' | 'gallery';

interface LightingPanelProps {
  subTab: LightingSubTab;
  onSubTabChange: (tab: LightingSubTab) => void;
  rgb: RgbSettings;
  ledPowerOff: boolean;
  perKeyRgb: Record<number, RgbColor>;
  selectedKeys: Set<number>;
  brushColor: RgbColor;
  paintBrushActive: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string | null;
  redoLabel?: string | null;
  onUndo: () => Promise<void>;
  onRedo: () => Promise<void>;
  onChangeBrushColor: (c: RgbColor) => void;
  onTogglePaintBrush: () => void;
  onApplyPerKeyColors: (next: Record<number, RgbColor>, switchToPerKeyMode?: boolean) => Promise<void>;
  busy: boolean;
  onUpdateRgb: (next: RgbSettings) => Promise<void>;
  onSetLedPowerOff: (off: boolean) => Promise<void>;
  hasNative: boolean;
  activeProfile: 0 | 1 | 2 | 3;
  profileNames: [string, string, string, string];
  keymaps: Record<KeymapLayerId, Record<number, number>>;
  profileLibrary: LocalProfileLibrary;
  onToggleProfileLighting: () => void;
  profileIndicator: ProfileIndicatorConfig;
  pickingIndicatorKey: boolean;
  onTogglePickingIndicatorKey: () => void;
  onToggleProfileIndicator: (enabled: boolean) => Promise<void>;
  onUpdateProfileIndicator: (
    patch: Partial<
      Pick<
        ProfileIndicatorConfig,
        'targetMode' | 'singleKeyIdx' | 'colorSource' | 'staticColor' | 'perProfileColors'
      >
    >
  ) => Promise<void>;
  onSwitchIndicatorToPerKeyCustom: () => Promise<void>;
  onRestoreSavedPerKeyCustom: () => Promise<void>;
  osLayoutMap: Map<string, string>;
  boardLayout?: BoardLayoutDef;
  slots?: RongyuanMatrixSlot[];
  maxProfiles?: number;
  deviceId?: number;
  rgbCommonColor?: Record<number, number>;
  isYc500?: boolean;
  supportsSideLed?: boolean;
  sideRgb?: RgbSettings;
  onUpdateSideRgb?: (next: RgbSettings) => Promise<void>;
  lightingGallery: LightingGalleryStore;
  onSaveCurrentLightingLayout: (meta: SaveLightingLayoutMeta, overwriteId?: string) => void;
  onUpdateLightingLayoutMeta: (id: string, meta: SaveLightingLayoutMeta) => void;
  onOverwriteLightingLayoutColors: (id: string) => void;
  onDuplicateLightingLayout: (id: string) => void;
  onDeleteLightingLayout: (id: string) => void;
  onImportLightingLayout: (layout: SavedLightingLayout, applyImmediately: boolean) => Promise<void>;
  onExportLightingLayout: (layout: SavedLightingLayout) => Promise<void>;
  onApplyLightingLayout: (layout: SavedLightingLayout) => Promise<void>;
  onNotify: (msg: string) => void;
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'))
      .join('')
  );
}

const BRUSH_SWATCHES: { name: string; color: RgbColor }[] = [
  { name: 'Amber',   color: { r: 245, g: 158, b: 11 } },
  { name: 'Cyan',    color: { r: 0,   g: 255, b: 255 } },
  { name: 'Crimson', color: { r: 239, g: 68,  b: 68 } },
  { name: 'Emerald', color: { r: 16,  g: 185, b: 129 } },
  { name: 'Violet',  color: { r: 168, g: 85,  b: 247 } },
  { name: 'Pink',    color: { r: 236, g: 72,  b: 153 } },
  { name: 'White',   color: { r: 255, g: 255, b: 255 } },
  { name: 'Dim',     color: { r: 40,  g: 45,  b: 58 } },
  { name: 'Off',     color: { r: 0,   g: 0,   b: 0 } },
];

export const LightingPanel: React.FC<LightingPanelProps> = ({
  subTab: lightingSubTab,
  onSubTabChange: setLightingSubTab,
  rgb,
  ledPowerOff,
  perKeyRgb,
  selectedKeys,
  brushColor,
  paintBrushActive,
  canUndo,
  canRedo,
  undoLabel,
  redoLabel,
  onUndo,
  onRedo,
  onChangeBrushColor,
  onTogglePaintBrush,
  onApplyPerKeyColors,
  busy,
  onUpdateRgb,
  onSetLedPowerOff,
  hasNative,
  activeProfile,
  profileNames,
  keymaps,
  profileLibrary,
  onToggleProfileLighting,
  profileIndicator,
  pickingIndicatorKey,
  onTogglePickingIndicatorKey,
  onToggleProfileIndicator,
  onUpdateProfileIndicator,
  onSwitchIndicatorToPerKeyCustom,
  onRestoreSavedPerKeyCustom,
  osLayoutMap,
  boardLayout,
  slots,
  maxProfiles = 4,
  deviceId,
  rgbCommonColor,
  isYc500 = false,
  supportsSideLed = false,
  sideRgb,
  onUpdateSideRgb,
  lightingGallery,
  onSaveCurrentLightingLayout,
  onUpdateLightingLayoutMeta,
  onOverwriteLightingLayoutColors,
  onDuplicateLightingLayout,
  onDeleteLightingLayout,
  onImportLightingLayout,
  onExportLightingLayout,
  onApplyLightingLayout,
  onNotify,
}) => {
  const layoutKeys = boardLayout?.keys ?? UK_ISO_KEYS;
  const layoutKeyByIdx = boardLayout?.keyByIdx ?? KEY_BY_IDX;
  const profileCount = Math.max(1, Math.min(4, maxProfiles));
  const profileSlots = useMemo(
    () => [0, 1, 2, 3].slice(0, profileCount),
    [profileCount]
  );
  const availableEffects = useMemo(
    () => (isYc500 ? RGB_EFFECTS.filter((fx) => fx.id !== 23 && fx.id !== 24) : RGB_EFFECTS),
    [isYc500]
  );
  const colorPresets = useMemo(() => {
    const base = RGB_COLOR_PRESETS.filter((p) => p.id !== 8);
    if (!rgbCommonColor) return base;
    return base.map((p) => {
      if (p.hex === 'rainbow') return p;
      const packed = rgbCommonColor[p.id];
      if (packed === undefined) return p;
      const r = (packed >>> 16) & 0xff;
      const g = (packed >>> 8) & 0xff;
      const b = packed & 0xff;
      return { ...p, hex: rgbToHex(r, g, b), _fromPalette: true as const };
    });
  }, [rgbCommonColor]);
  const [autoOpenSaveModal, setAutoOpenSaveModal] = useState(false);
  const lightingSubTabPill = useSlidingIndicator(lightingSubTab, [lightingGallery.items.length]);
  // Stock V509 speed byte is a delay divisor: 0 = fastest (delay 1), 4 = slowest (delay 5).
  // Map to intuitive UI scale where 0/4 = slowest and 4/4 = fastest.
  const uiSpeedFromHw = (hw: number) => Math.max(0, Math.min(4, 4 - Math.round(hw)));
  const [draftBr, setDraftBr] = useState(rgb.brightness);
  const [draftSpd, setDraftSpd] = useState(() => uiSpeedFromHw(rgb.speed));
  const [draftSideBr, setDraftSideBr] = useState(sideRgb?.brightness ?? 3);
  const [draftSideSpd, setDraftSideSpd] = useState(() => uiSpeedFromHw(sideRgb?.speed ?? 2));
  const lastBrightnessRef = useRef(rgb.brightness > 0 ? rgb.brightness : 3);
  const dirPill = useSlidingIndicator(
    lightingSubTab === 'edit' && !ledPowerOff ? (rgb.direction ?? 0) : null,
    [rgb.mode, ledPowerOff, lightingSubTab]
  );
  const sideColorPill = useSlidingIndicator(
    lightingSubTab === 'edit' && sideRgb && sideRgb.mode !== 0
      ? sideRgb.colorPreset === 7
        ? 'rainbow'
        : 'custom'
      : null,
    [sideRgb?.mode, sideRgb?.colorPreset, lightingSubTab]
  );
  const targetModePill = useSlidingIndicator(profileIndicator.targetMode, [
    profileIndicator.enabled,
    lightingSubTab,
  ]);
  const colorSourcePill = useSlidingIndicator(profileIndicator.colorSource, [
    profileIndicator.enabled,
    lightingSubTab,
    profileIndicator.targetMode,
  ]);

  useEffect(() => {
    if (sideRgb) {
      setDraftSideBr(sideRgb.brightness);
      setDraftSideSpd(uiSpeedFromHw(sideRgb.speed));
    }
  }, [sideRgb?.brightness, sideRgb?.speed]);

  const detectedProfileKeys = useMemo(
    () => detectProfileSwitchKeys(keymaps, layoutKeys),
    [keymaps, layoutKeys]
  );

  const formatKeyIdxLabel = (keyIdx: number) => {
    const def = layoutKeyByIdx.get(keyIdx);
    return def ? formatAkkoKeycode(def.defaultCode, osLayoutMap) : `k${keyIdx}`;
  };

  useEffect(() => {
    setDraftBr(rgb.brightness);
    setDraftSpd(uiSpeedFromHw(rgb.speed));
    if (rgb.brightness > 0) {
      lastBrightnessRef.current = rgb.brightness;
    }
  }, [rgb.brightness, rgb.speed]);

  const paintSelected = async (color: RgbColor) => {
    if (selectedKeys.size === 0) return;
    const base = profileIndicator.enabled
      ? resolveBasePerKeyMap(profileIndicator, perKeyRgb, layoutKeys, rgbCommonColor)
      : perKeyRgb;
    const next = { ...base };
    for (const idx of selectedKeys) next[idx] = { ...color };
    await onApplyPerKeyColors(next, true);
  };

  const fillAll = async (color: RgbColor) => {
    const next: Record<number, RgbColor> = {};
    for (const k of layoutKeys) next[k.keyIdx] = { ...color };
    await onApplyPerKeyColors(next, true);
  };

  const basePerKeyRgb = useMemo(
    () =>
      profileIndicator.enabled
        ? resolveBasePerKeyMap(profileIndicator, perKeyRgb, layoutKeys, rgbCommonColor)
        : perKeyRgb,
    [profileIndicator, perKeyRgb, layoutKeys, rgbCommonColor]
  );

  const isIndicatorStaticBackdrop =
    profileIndicator.enabled &&
    !ledPowerOff &&
    rgb.mode === 13 &&
    profileIndicator.backgroundOrigin?.kind === 'staticColor';
  const isIndicatorOffBackdrop =
    profileIndicator.enabled &&
    !ledPowerOff &&
    rgb.mode === 13 &&
    profileIndicator.backgroundOrigin?.kind === 'off';
  const isIndicatorVirtualBackdrop = isIndicatorStaticBackdrop || isIndicatorOffBackdrop;

  const displayMode = isIndicatorStaticBackdrop
    ? 1
    : isIndicatorOffBackdrop
      ? 0
      : ledPowerOff
        ? 0
        : rgb.mode;
  const displayColorRgb =
    isIndicatorStaticBackdrop && profileIndicator.backgroundOrigin?.kind === 'staticColor'
      ? profileIndicator.backgroundOrigin.rgb
      : rgb;

  const activeEffect = RGB_EFFECTS.find((fx) => fx.id === displayMode);
  const isPerKeyMode = !ledPowerOff && rgb.mode === 13 && !isIndicatorVirtualBackdrop;
  const globalColorDisabled =
    isIndicatorOffBackdrop ||
    (!isIndicatorStaticBackdrop && (ledPowerOff || rgb.mode === 3 || rgb.mode === 13));
  const speedDisabled =
    isIndicatorVirtualBackdrop || ledPowerOff || rgb.mode === 1 || rgb.mode === 13;
  const brightnessDisabled = ledPowerOff && !isIndicatorOffBackdrop;
  const directionOptions = activeEffect?.directions;
  const directionDisabled = isIndicatorVirtualBackdrop || ledPowerOff || !directionOptions;
  const profileLighting = deviceId !== undefined && !!profileLibrary.profileLightingDevices?.includes(deviceId);
  const boundId = getSlotBindingsForDevice(profileLibrary, deviceId)[activeProfile];
  const lightingSource = profileLibrary.profiles.find(
    (p) => p.id === boundId && p.snapshot.info.deviceId === deviceId
  );

  return (
    <div className="space-y-4">
      {/* Lighting Sub-Tab Switcher (Edit / Gallery) */}
      <div ref={lightingSubTabPill.containerRef} className="relative flex flex-wrap gap-2">
        <SlidingPill
          above
          rect={lightingSubTabPill.rect}
          className="rounded-xl border border-amber-400/70 bg-amber-500/15"
        />
        {(
          [
            {
              id: 'edit' as const,
              label: 'Edit Lighting',
              icon: SlidersHorizontal,
              badge: undefined,
              tip: 'Configure lighting modes, brightness, speed, per-key painter, and indicator LED',
            },
            {
              id: 'gallery' as const,
              label: 'Gallery',
              icon: LayoutGrid,
              badge: lightingGallery.items.length > 0 ? `${lightingGallery.items.length}` : undefined,
              tip: 'Browse, save, apply, and share per-key custom RGB lighting layouts',
            },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = lightingSubTab === t.id;
          return (
            <Tooltip key={t.id} content={t.tip}>
              <button
                type="button"
                data-sliding-active={active ? 'true' : undefined}
                onClick={() => setLightingSubTab(t.id)}
                className={`relative z-10 inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition active:scale-[0.98] ${
                  active
                    ? 'border-transparent text-amber-200'
                    : 'border-zinc-800 bg-[#0d1017]/80 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-900/70 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
                {t.badge && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] ${
                      active
                        ? 'bg-amber-500/25 text-amber-200'
                        : 'bg-zinc-800/90 text-zinc-400'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            </Tooltip>
          );
        })}
      </div>

      {lightingSubTab === 'gallery' ? (
        <div className="animate-panel-in">
          <LightingGalleryPanel
            gallery={lightingGallery}
            currentPerKeyRgb={basePerKeyRgb}
            boardLayout={boardLayout}
            slots={slots}
            busy={busy}
            autoOpenSaveModal={autoOpenSaveModal}
            onConsumeAutoOpenSaveModal={() => setAutoOpenSaveModal(false)}
            onSaveCurrentLayout={onSaveCurrentLightingLayout}
            onUpdateLayoutMeta={onUpdateLightingLayoutMeta}
            onOverwriteLayoutColors={onOverwriteLightingLayoutColors}
            onDuplicateLayout={onDuplicateLightingLayout}
            onDeleteLayout={onDeleteLightingLayout}
            onImportLayout={onImportLightingLayout}
            onExportLayout={onExportLightingLayout}
            onApplyLayout={onApplyLightingLayout}
            onNotify={onNotify}
          />
        </div>
      ) : (
        <div className="animate-panel-in space-y-4">
      {/* Global Effects + Brightness/Speed */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
          <div className="mb-4 flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Lighting Mode</h3>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {availableEffects.map((fx) => {
              const isSelected = fx.id === displayMode;
              const showIndicatorBackdropHint = isSelected && isIndicatorVirtualBackdrop;
              const backdropHintText = isIndicatorStaticBackdrop
                ? 'Hardware is temporarily using Per-Key Custom mode to display the Profile Indicator LED over Static Color. Your saved Per-Key Custom layout is backed up and will be restored when you disable the indicator or switch to Per-Key Custom.'
                : 'Hardware is temporarily using Per-Key Custom mode to light only the Profile Indicator LED while keeping all other keys off. Your saved Per-Key Custom layout is backed up and will be restored when you disable the indicator or switch to Per-Key Custom.';
              return (
                <button
                  key={fx.id}
                  disabled={busy}
                  onClick={() => {
                    if (isSelected && isIndicatorVirtualBackdrop) return;
                    if (fx.id === 13 && isIndicatorVirtualBackdrop) {
                      void onRestoreSavedPerKeyCustom();
                      return;
                    }
                    if (fx.id === 0) {
                      void onSetLedPowerOff(true);
                    } else {
                      void onUpdateRgb({
                        ...rgb,
                        mode: fx.id,
                        direction: fx.id === rgb.mode ? (rgb.direction ?? 0) : 0,
                        brightness: rgb.brightness === 0 ? lastBrightnessRef.current : rgb.brightness,
                      });
                    }
                  }}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                    isSelected
                      ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950/90 text-zinc-300 hover:border-zinc-600'
                  }`}
                >
                  <span className="truncate">{fx.name}</span>
                  <span className="ml-1 inline-flex shrink-0 items-center gap-1">
                    {showIndicatorBackdropHint && (
                      <Tooltip content={backdropHintText}>
                        <span
                          className="inline-flex text-amber-300/85 hover:text-amber-200"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <HelpCircle className="h-3.5 w-3.5" />
                        </span>
                      </Tooltip>
                    )}
                    {fx.tag && (
                      <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[9px] text-zinc-400">
                        {fx.tag}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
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
                value={uiSpeedFromHw(rgb.speed)}
                onDraftChange={setDraftSpd}
                onCommit={(v) => onUpdateRgb({ ...rgb, speed: 4 - v })}
              />
            </div>
          </div>

          <div className={`transition ${directionDisabled ? 'pointer-events-none opacity-40' : ''}`}>
            <div className="mb-2.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-300">Effect Direction</span>
              {directionDisabled && (
                <span className="text-[10px] text-zinc-500">
                  {ledPowerOff ? 'Lighting is Off' : 'Fixed for this mode'}
                </span>
              )}
            </div>
            <div ref={dirPill.containerRef} className="relative flex flex-wrap items-center gap-2">
              <SlidingPill
                above
                rect={dirPill.rect}
                className="rounded-lg border border-amber-400 bg-amber-500/15"
              />
              {(
                directionOptions ?? [
                  { value: 0, label: '→ Right' },
                  { value: 1, label: '← Left' },
                ]
              ).map((opt) => {
                const isDirActive = !directionDisabled && (rgb.direction ?? 0) === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    data-sliding-active={isDirActive ? 'true' : undefined}
                    disabled={busy || directionDisabled}
                    onClick={() => onUpdateRgb({ ...rgb, direction: opt.value })}
                    className={`relative z-10 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:scale-95 ${
                      isDirActive
                        ? 'border-transparent text-amber-200'
                        : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-600 hover:bg-zinc-900/70 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`transition ${globalColorDisabled ? 'pointer-events-none opacity-40' : ''}`}>
            <div className="mb-2.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-300">Global Effect Color</span>
              {globalColorDisabled && (
                <span className="text-[10px] text-zinc-500">
                  {ledPowerOff || isIndicatorOffBackdrop
                    ? 'Lighting is Off'
                    : rgb.mode === 3
                      ? 'Automatic in Color Cycle'
                      : 'Controlled by Per-Key Painter'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {colorPresets.map((p) => {
                const useV509CyanWorkaround = !rgbCommonColor && p.id === 5;
                const isActive = useV509CyanWorkaround
                  ? displayColorRgb.colorPreset === 5 ||
                    (displayColorRgb.colorPreset === 8 &&
                      displayColorRgb.r === 0 &&
                      displayColorRgb.g === 255 &&
                      displayColorRgb.b === 255)
                  : displayColorRgb.colorPreset === p.id;
                return (
                <button
                  key={p.id}
                  disabled={busy || globalColorDisabled}
                  onClick={() =>
                    onUpdateRgb(
                      useV509CyanWorkaround
                        ? { ...rgb, colorPreset: 8, r: 0, g: 255, b: 255 }
                        : { ...rgb, colorPreset: p.id }
                    )
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition active:scale-95 ${
                    isActive
                      ? 'border-amber-400 bg-zinc-800 text-zinc-100'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-full"
                    style={
                      p.hex === 'rainbow'
                        ? {
                            background:
                              'conic-gradient(from 0deg, #ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)',
                          }
                        : { backgroundColor: p.hex }
                    }
                  />
                  {p.name}
                </button>
                );
              })}

              {/* Merged Custom + Color Picker Button */}
              <StudioColorPicker
                value={{ r: displayColorRgb.r, g: displayColorRgb.g, b: displayColorRgb.b }}
                disabled={busy || globalColorDisabled}
                active={
                  displayColorRgb.colorPreset === 8 &&
                  (Boolean(rgbCommonColor) ||
                    !(displayColorRgb.r === 0 && displayColorRgb.g === 255 && displayColorRgb.b === 255))
                }
                label="Custom"
                ariaLabel="Custom RGB color"
                onOpen={() => {
                  if (!globalColorDisabled && displayColorRgb.colorPreset !== 8) {
                    void onUpdateRgb({
                      ...rgb,
                      colorPreset: 8,
                      r: displayColorRgb.r,
                      g: displayColorRgb.g,
                      b: displayColorRgb.b,
                    });
                  }
                }}
                onCommit={(c) => {
                  void onUpdateRgb({ ...rgb, colorPreset: 8, r: c.r, g: c.g, b: c.b });
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Per-Key RGB Painter Card — only shown when Per-Key Custom (Mode 13) is chosen */}
      {isPerKeyMode && (
        <div className="animate-panel-in rounded-2xl border border-amber-500/25 bg-gradient-to-b from-amber-500/[0.05] to-[#0d1017] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Paintbrush className="h-4 w-4 text-amber-400" />
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Per-Key RGB Painter</h3>
                <p className="text-[11px] text-zinc-400">
                  Pick a color and either <strong>paint directly across keys</strong> with the brush (right-click to
                  clear), or select keys above and click <strong>Paint Selected</strong>.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
                <Tooltip content={canUndo && undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Undo (Ctrl+Z)'}>
                  <button
                    type="button"
                    disabled={busy || !canUndo}
                    onClick={onUndo}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                  >
                    <Undo2 className="h-3.5 w-3.5" /> Undo
                  </button>
                </Tooltip>
                <Tooltip content={canRedo && redoLabel ? `Redo: ${redoLabel} (Ctrl+Y)` : 'Redo (Ctrl+Y)'}>
                  <button
                    type="button"
                    disabled={busy || !canRedo}
                    onClick={onRedo}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                  >
                    <Redo2 className="h-3.5 w-3.5" /> Redo
                  </button>
                </Tooltip>
              </div>

              <Tooltip content="Left-click and drag across keys to paint them live; right-click and drag to clear colors">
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
              </Tooltip>

              <Tooltip content="Save this custom per-key RGB paint to your Lighting Gallery">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setAutoOpenSaveModal(true);
                    setLightingSubTab('gallery');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-300 transition hover:border-sky-400/70 hover:bg-sky-500/20 active:scale-95 disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" /> Save to Gallery
                </button>
              </Tooltip>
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
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition active:scale-95 ${
                      active
                        ? 'border-amber-400 bg-zinc-800 text-zinc-100'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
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

              <StudioColorPicker
                value={brushColor}
                onChange={onChangeBrushColor}
                ariaLabel="Per-key brush color"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Tooltip content="Apply the current brush color to all selected keys">
                <button
                  type="button"
                  disabled={busy || selectedKeys.size === 0}
                  onClick={() => paintSelected(brushColor)}
                  className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95 disabled:opacity-35"
                >
                  Paint Selected ({selectedKeys.size})
                </button>
              </Tooltip>
              <Tooltip content="Fill every key on the keyboard with the current brush color">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fillAll(brushColor)}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-amber-400 hover:bg-zinc-800 active:scale-95 disabled:opacity-35"
                >
                  Fill All
                </button>
              </Tooltip>
              <Tooltip content="Turn off all per-key LEDs (set to black)">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fillAll({ r: 0, g: 0, b: 0 })}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-400 transition hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-300 active:scale-95 disabled:opacity-35"
                >
                  <Eraser className="h-3.5 w-3.5" /> Clear All
                </button>
              </Tooltip>
            </div>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <Lightbulb className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-zinc-100">Per-profile lighting</h3>
            <p className="text-xs text-zinc-400">
              Write saved lighting to the keyboard when switching profiles while Gauss is running.
            </p>
            {profileLighting && (
              <p className="mt-1 truncate text-xs text-amber-300">
                {hasNative && profileIndicator.enabled
                  ? 'Paused while Profile Indicator LED is enabled.'
                  : lightingSource
                    ? `P${activeProfile + 1} · ${lightingSource.name}`
                    : `No lighting linked. Use “Save P${activeProfile + 1} to Library” in Profiles.`}
              </p>
            )}
          </div>
        </div>
        <StudioSwitch
          checked={profileLighting}
          disabled={busy}
          onChange={onToggleProfileLighting}
          label="Toggle per-profile lighting"
        />
      </div>

      {/* Profile Indicator LED Card */}
      <div
        className={`rounded-2xl border p-5 transition ${
          hasNative && profileIndicator.enabled
            ? 'border-amber-500/30 bg-gradient-to-b from-amber-500/[0.04] to-[#0d1017]'
            : 'border-zinc-800/80 bg-[#0d1017]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-zinc-100">Profile Indicator LED</h3>
                {!hasNative ? (
                  <span className="animate-badge-in rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-zinc-400">
                    Helper
                  </span>
                ) : profileIndicator.enabled ? (
                  <span className="animate-badge-in rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                    P{activeProfile + 1} ·{' '}
                    {formatKeyIdxLabel(
                      profileIndicator.targetMode === 'singleKey'
                        ? profileIndicator.singleKeyIdx
                        : detectedProfileKeys[activeProfile]
                    )}
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] text-zinc-400">
                Highlight the active profile key (e.g. F9–F12) or a dedicated key in a per-profile color.
              </p>
            </div>
          </div>

          {hasNative && (
            <div className="flex items-center gap-2.5">
              {profileIndicator.enabled &&
                (profileIndicator.backgroundOrigin?.kind === 'staticColor' ||
                  profileIndicator.backgroundOrigin?.kind === 'off') &&
                profileIndicator.savedPerKeyCustom && (
                  <Tooltip content="Restore your backed-up Per-Key Custom paint as the background layer (keeps the Profile Indicator LED active)">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onRestoreSavedPerKeyCustom()}
                      className="animate-badge-in inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-medium text-sky-300 transition hover:border-sky-400/70 hover:bg-sky-500/20 active:scale-95 disabled:opacity-40"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Use Saved Per-Key Paint
                    </button>
                  </Tooltip>
                )}

              <StudioSwitch
                checked={profileIndicator.enabled}
                disabled={busy}
                onChange={() => void onToggleProfileIndicator(!profileIndicator.enabled)}
                label="Toggle Profile Indicator LED"
              />
            </div>
          )}
        </div>

        {!hasNative ? (
          <HelperRequiredNotice
            className="mt-4"
            onNotify={onNotify}
            description={
              <>
                Profile Indicator LED requires{' '}
                <strong className="text-zinc-200">Gauss Helper</strong> or{' '}
                <strong className="text-zinc-200">Gauss Desktop</strong> because the keyboard
                firmware has no onboard indicator LED and needs the background service to update
                per-key lighting when you switch profiles.
              </>
            }
            nonWindowsDescription={
              <>
                Profile Indicator LED requires{' '}
                <strong className="text-zinc-200">Gauss Helper</strong> or{' '}
                <strong className="text-zinc-200">Gauss Desktop</strong> (Windows-only) because the
                keyboard firmware has no onboard indicator LED and browsers cannot run background
                profile-switch sync.
              </>
            }
          />
        ) : (
          <>

        {/* V509 Hardware Mode Notice when an animated effect is active */}
        {!ledPowerOff && rgb.mode !== 13 && rgb.mode !== 1 && rgb.mode !== 0 && (
          <div className="animate-panel-in mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-3.5 py-2.5 text-xs text-amber-200/90">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                Keyboard firmware only supports individual key LEDs in{' '}
                <strong>Per-Key Custom</strong> mode (not over animated effects like{' '}
                <strong>{activeEffect?.name ?? `Mode ${rgb.mode}`}</strong>).
              </span>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onSwitchIndicatorToPerKeyCustom()}
              className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95 disabled:opacity-40"
            >
              Switch to Per-Key Custom &amp; Apply
            </button>
          </div>
        )}

        {/* Info note when using Static Color / Off with saved Per-Key Custom backup */}
        {profileIndicator.enabled &&
          (profileIndicator.backgroundOrigin?.kind === 'staticColor' ||
            profileIndicator.backgroundOrigin?.kind === 'off') && (
            <div className="animate-panel-in mt-3 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2 text-[11px] text-zinc-400">
              Running on a{' '}
              <strong className="text-zinc-200">
                {profileIndicator.backgroundOrigin.kind === 'staticColor' ? 'Static Color' : 'Lights Off'}
              </strong>{' '}
              backdrop via Per-Key Custom. Your previous Per-Key Custom layout is safely backed up and will
              be restored if you disable this indicator or click <strong>Use Saved Per-Key Paint</strong>.
            </div>
          )}

        {/* Controls Grid */}
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {/* Target Key Mode */}
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5">
            <div className="mb-2.5 text-xs font-semibold text-zinc-300">Indicator Key</div>
            <div
              ref={targetModePill.containerRef}
              className="relative inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5"
            >
              <SlidingPill
                above
                rect={targetModePill.rect}
                className="rounded-md border border-amber-400/70 bg-amber-500/15"
              />
              {(
                [
                  { id: 'profileKeys', label: 'Active Profile Key' },
                  { id: 'singleKey', label: 'Specific Key' },
                ] as { id: ProfileIndicatorTargetMode; label: string }[]
              ).map((opt) => {
                const active = profileIndicator.targetMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-sliding-active={active ? 'true' : undefined}
                    disabled={busy}
                    onClick={() => void onUpdateProfileIndicator({ targetMode: opt.id })}
                    className={`relative z-10 rounded-md px-3 py-1.5 text-xs font-medium transition active:scale-95 ${
                      active ? 'text-amber-200' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {profileIndicator.targetMode === 'profileKeys' ? (
              <div className="animate-panel-in mt-3">
                <div className="mb-1.5 text-[11px] text-zinc-400">
                  Auto-detected profile switch keys (lights up the active profile only):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {profileSlots.map((slot) => {
                    const isCurrent = slot === activeProfile;
                    const resolved = resolveSlotIndicatorColor(slot, profileIndicator, profileLibrary, deviceId);
                    const hex = rgbToHex(resolved.color.r, resolved.color.g, resolved.color.b);
                    return (
                      <div
                        key={slot}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                          isCurrent && profileIndicator.enabled
                            ? 'border-amber-400/70 bg-zinc-900 text-zinc-100'
                            : 'border-zinc-800 bg-zinc-950/80 text-zinc-400'
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-white/20"
                          style={{ backgroundColor: hex }}
                        />
                        <span className="font-mono text-[10px] text-zinc-500">P{slot + 1}</span>
                        <span>{formatKeyIdxLabel(detectedProfileKeys[slot])}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="animate-panel-in mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-zinc-300">
                  <span className="text-zinc-500">Selected key:</span>
                  <span className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-amber-200">
                    {formatKeyIdxLabel(profileIndicator.singleKeyIdx)}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={onTogglePickingIndicatorKey}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                    pickingIndicatorKey
                      ? 'bg-amber-500 text-zinc-950 shadow-[0_0_12px_rgba(245,158,11,0.4)]'
                      : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-amber-400'
                  }`}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  {pickingIndicatorKey ? 'Click a Key Above…' : 'Pick on Keyboard'}
                </button>
              </div>
            )}
          </div>

          {/* Color Source */}
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5">
            <div className="mb-2.5 text-xs font-semibold text-zinc-300">Indicator Color Source</div>
            <div
              ref={colorSourcePill.containerRef}
              className="relative inline-flex flex-wrap rounded-lg border border-zinc-800 bg-zinc-950 p-0.5"
            >
              <SlidingPill
                above
                rect={colorSourcePill.rect}
                className="rounded-md border border-amber-400/70 bg-amber-500/15"
              />
              {(
                [
                  { id: 'savedProfiles', label: 'Saved Profile Colors' },
                  { id: 'perProfile', label: 'Custom Per-Profile' },
                  ...(profileIndicator.targetMode === 'profileKeys'
                    ? [{ id: 'static', label: 'Static Color' }]
                    : []),
                ] as { id: ProfileIndicatorColorSource; label: string }[]
              ).map((opt) => {
                const active = profileIndicator.colorSource === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-sliding-active={active ? 'true' : undefined}
                    disabled={busy}
                    onClick={() => void onUpdateProfileIndicator({ colorSource: opt.id })}
                    className={`relative z-10 rounded-md px-2.5 py-1.5 text-xs font-medium transition active:scale-95 ${
                      active ? 'text-amber-200' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {profileIndicator.colorSource === 'savedProfiles' && (
              <div className="animate-panel-in mt-3 space-y-2">
                <div className="text-[11px] text-zinc-400">
                  Uses each linked saved profile&apos;s accent or custom hex color (unlinked slots use fallback):
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {profileSlots.map((slot) => {
                    const resolved = resolveSlotIndicatorColor(slot, profileIndicator, profileLibrary, deviceId);
                    const hex = rgbToHex(resolved.color.r, resolved.color.g, resolved.color.b);
                    return (
                      <div
                        key={slot}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                          slot === activeProfile && profileIndicator.enabled
                            ? 'border-amber-400/60 bg-zinc-900'
                            : 'border-zinc-800 bg-zinc-950/80'
                        }`}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-full border border-white/20"
                          style={{ backgroundColor: hex }}
                        />
                        <div className="min-w-0">
                          <div className="font-mono text-[10px] font-semibold text-zinc-300">
                            P{slot + 1}
                          </div>
                          <div className="truncate text-[10px] text-zinc-500">
                            {resolved.fromSavedProfile
                              ? resolved.profileName
                              : profileNames[slot]?.trim() || 'Fallback'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {profileIndicator.colorSource === 'perProfile' && (
              <div className="animate-panel-in mt-3 space-y-2">
                <div className="text-[11px] text-zinc-400">
                  Choose a dedicated LED color for each onboard profile:
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {profileSlots.map((slot) => {
                    const col = profileIndicator.perProfileColors[slot];
                    const nick = profileNames[slot]?.trim();
                    return (
                      <div
                        key={slot}
                        className="flex flex-col gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/80 p-2"
                      >
                        <div className="flex items-center justify-between text-[10.5px]">
                          <span className="font-mono font-bold text-zinc-200">P{slot + 1}</span>
                          {nick && <span className="truncate text-zinc-500">{nick}</span>}
                        </div>
                        <StudioColorPicker
                          value={col}
                          disabled={busy}
                          className="w-full justify-between px-2"
                          ariaLabel={`Profile ${slot + 1} indicator color`}
                          onCommit={(c) => {
                            const nextColors = [...profileIndicator.perProfileColors] as [
                              RgbColor,
                              RgbColor,
                              RgbColor,
                              RgbColor,
                            ];
                            nextColors[slot] = c;
                            void onUpdateProfileIndicator({ perProfileColors: nextColors });
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {profileIndicator.colorSource === 'static' && (() => {
              const staticSwatches = BRUSH_SWATCHES.filter((s) => s.name !== 'Dim' && s.name !== 'Off');
              const staticMatchesSwatch = staticSwatches.some(
                (s) =>
                  profileIndicator.staticColor.r === s.color.r &&
                  profileIndicator.staticColor.g === s.color.g &&
                  profileIndicator.staticColor.b === s.color.b
              );
              return (
                <div className="animate-panel-in mt-3 space-y-2">
                  <div className="text-[11px] text-zinc-400">
                    Single static LED color shown on whichever profile key is currently active:
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {staticSwatches.map((s) => {
                      const hex = rgbToHex(s.color.r, s.color.g, s.color.b);
                      const active =
                        profileIndicator.staticColor.r === s.color.r &&
                        profileIndicator.staticColor.g === s.color.g &&
                        profileIndicator.staticColor.b === s.color.b;
                      return (
                        <button
                          key={s.name}
                          type="button"
                          disabled={busy}
                          onClick={() => void onUpdateProfileIndicator({ staticColor: { ...s.color } })}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition active:scale-95 ${
                            active
                              ? 'border-amber-400 bg-zinc-800 text-zinc-100'
                              : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full border border-white/20"
                            style={{ backgroundColor: hex }}
                          />
                          {s.name}
                        </button>
                      );
                    })}
                    <StudioColorPicker
                      value={profileIndicator.staticColor}
                      disabled={busy}
                      active={!staticMatchesSwatch}
                      label="Custom"
                      ariaLabel="Static profile indicator color"
                      onCommit={(c) => void onUpdateProfileIndicator({ staticColor: c })}
                    />
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
          </>
        )}
      </div>

      {/* Dedicated Side LED Strip Card (matches LightingPanel design) */}
      {supportsSideLed && sideRgb && onUpdateSideRgb && (
        <div className="animate-panel-in grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
            <div className="mb-4 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-zinc-100">Side LED Strip</h3>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(
                [
                  { mode: 0, label: 'Off' },
                  { mode: 1, label: 'Always On' },
                  { mode: 2, label: 'Breath' },
                  { mode: 3, label: 'Neon' },
                  { mode: 4, label: 'Wave' },
                  { mode: 5, label: 'Snake' },
                ] as const
              ).map((item) => {
                const isSelected = sideRgb.mode === item.mode;
                return (
                  <button
                    key={item.mode}
                    type="button"
                    disabled={busy}
                    onClick={() => void onUpdateSideRgb({ ...sideRgb, mode: item.mode })}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-medium transition active:scale-[0.98] disabled:opacity-40 ${
                      isSelected
                        ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                        : 'border-zinc-800 bg-zinc-950/90 text-zinc-300 hover:border-zinc-600'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-5 rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div
                className={`rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 transition ${
                  sideRgb.mode === 0 ? 'pointer-events-none opacity-40' : ''
                }`}
              >
                <div className="mb-2 flex justify-between text-xs">
                  <span className="text-zinc-300">Brightness</span>
                  <span className="font-mono font-semibold text-amber-300">{draftSideBr} / 4</span>
                </div>
                <CommitSlider
                  min={0}
                  max={4}
                  step={1}
                  showSteppers
                  disabled={busy || sideRgb.mode === 0}
                  value={sideRgb.brightness}
                  onDraftChange={setDraftSideBr}
                  onCommit={(v) => onUpdateSideRgb({ ...sideRgb, brightness: v })}
                />
              </div>

              <div
                className={`rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 transition ${
                  sideRgb.mode === 0 || sideRgb.mode === 1 ? 'pointer-events-none opacity-40' : ''
                }`}
              >
                <div className="mb-2 flex justify-between text-xs">
                  <span className="text-zinc-300">Effect Speed</span>
                  <span className="font-mono font-semibold text-sky-300">{draftSideSpd} / 4</span>
                </div>
                <CommitSlider
                  min={0}
                  max={4}
                  step={1}
                  accent="sky"
                  showSteppers
                  disabled={busy || sideRgb.mode === 0 || sideRgb.mode === 1}
                  value={uiSpeedFromHw(sideRgb.speed)}
                  onDraftChange={setDraftSideSpd}
                  onCommit={(v) => onUpdateSideRgb({ ...sideRgb, speed: 4 - v })}
                />
              </div>
            </div>

            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 transition ${
                sideRgb.mode === 0 || sideRgb.mode === 3 ? 'pointer-events-none opacity-40' : ''
              }`}
            >
              <div>
                <div className="text-xs font-medium text-zinc-200">Side Strip Color</div>
                <div className="text-[11px] text-zinc-500">Rainbow cycle or custom solid color</div>
              </div>
              <div className="flex items-center gap-2">
                <div
                  ref={sideColorPill.containerRef}
                  className="relative grid grid-cols-2 rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-[11px]"
                >
                  <SlidingPill
                    rect={sideColorPill.rect}
                    className="rounded-md bg-amber-500 shadow shadow-amber-500/20"
                  />
                  {(
                    [
                      { id: 'rainbow', label: 'Rainbow', preset: 7 },
                      { id: 'custom', label: 'Custom', preset: 8 },
                    ] as const
                  ).map((opt) => {
                    const active =
                      sideRgb.mode !== 0 &&
                      (opt.id === 'rainbow' ? sideRgb.colorPreset === 7 : sideRgb.colorPreset !== 7);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-sliding-active={active ? 'true' : undefined}
                        disabled={busy || sideRgb.mode === 0}
                        onClick={() => void onUpdateSideRgb({ ...sideRgb, colorPreset: opt.preset })}
                        className={`relative z-10 rounded-md px-2.5 py-1 font-semibold transition-colors active:scale-95 ${
                          active ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <StudioColorPicker
                  value={{ r: sideRgb.r, g: sideRgb.g, b: sideRgb.b }}
                  disabled={busy || sideRgb.mode === 0}
                  label="Color"
                  ariaLabel="Side LED color"
                  onCommit={(c) =>
                    void onUpdateSideRgb({
                      ...sideRgb,
                      colorPreset: 8,
                      r: c.r,
                      g: c.g,
                      b: c.b,
                    })
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}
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
  boardLayout?: BoardLayoutDef;
  slots?: RongyuanMatrixSlot[];
  defaultFnKeymaps?: { win: Record<number, number>; mac: Record<number, number> };
  fnLayerCount?: number;
  maxProfiles?: number;
  isYc500?: boolean;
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
  boardLayout,
  slots,
  defaultFnKeymaps,
  fnLayerCount = 2,
  maxProfiles = 4,
  isYc500 = false,
  busy,
  onRemapKey,
}) => {
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<'All' | RemapGroup>('All');
  const [mod1, setMod1] = useState<number>(0);
  const [mod2, setMod2] = useState<number>(0);

  const slotByIdx = useMemo(
    () => (slots ? new Map(slots.map((s) => [s.keyIdx, s])) : null),
    [slots]
  );
  const primaryIdx = Array.from(selectedKeys)[0];
  const keyDef =
    primaryIdx !== undefined
      ? boardLayout
        ? boardLayout.keyByIdx.get(primaryIdx)
        : !slotByIdx
          ? KEY_BY_IDX.get(primaryIdx)
          : undefined
      : undefined;
  const slotDef = primaryIdx !== undefined ? slotByIdx?.get(primaryIdx) : undefined;
  const knobDef =
    primaryIdx !== undefined
      ? boardLayout
        ? boardLayout.knob?.actions.find((a) => a.keyIdx === primaryIdx)
        : !slotByIdx
          ? KNOB_BY_IDX.get(primaryIdx)
          : undefined
      : undefined;
  const targetIdx = keyDef?.keyIdx ?? knobDef?.keyIdx ?? slotDef?.keyIdx;
  const targetDefaultCode = keyDef?.defaultCode ?? knobDef?.defaultCode ?? slotDef?.defaultCode ?? 0;
  const targetName = keyDef
    ? formatAkkoKeycode(keyDef.defaultCode, osLayoutMap)
    : knobDef
      ? knobDef.label
      : slotDef
        ? slotDef.label
        : null;

  const currentCode =
    targetIdx !== undefined
      ? keymap[targetIdx] ?? (activeLayer === 'base' ? targetDefaultCode : 0)
      : 0;
  const isTargetHardlocked = targetIdx !== undefined && isHardlockedKeycode(currentCode);
  const assignedCount = Object.values(keymap).filter((c) => c !== 0).length;
  const viewingFnIdx: 0 | 1 | null = activeLayer === 'fn1' ? 0 : activeLayer === 'fn2' ? 1 : null;
  const defaultFnTable =
    osMode === 'mac'
      ? defaultFnKeymaps?.mac ?? DEFAULT_MAC_FN_LAYER
      : defaultFnKeymaps?.win ?? DEFAULT_WIN_FN_LAYER;

  const boardDefaultCodes = useMemo(() => {
    const set = new Set<number>();
    if (slots) {
      for (const s of slots) {
        if (s.defaultCode) set.add(s.defaultCode >>> 0);
      }
    }
    if (boardLayout?.knob) {
      for (const a of boardLayout.knob.actions) {
        if (a.defaultCode) set.add(a.defaultCode >>> 0);
      }
    }
    const fnWin = defaultFnKeymaps?.win ?? DEFAULT_WIN_FN_LAYER;
    const fnMac = defaultFnKeymaps?.mac ?? DEFAULT_MAC_FN_LAYER;
    for (const c of Object.values(fnWin)) if (c) set.add(c >>> 0);
    for (const c of Object.values(fnMac)) if (c) set.add(c >>> 0);
    return set;
  }, [slots, boardLayout, defaultFnKeymaps]);

  const profileCount = Math.max(1, Math.min(4, maxProfiles));
  const filtered = getFilteredRemapKeycodes(group, search, osLayoutMap).filter((item) => {
    if (fnLayerCount < 2 && item.code === 0x00000b0a) return false;
    if (profileCount < 4 && item.code === 0x03040008) return false;
    if (profileCount < 3 && item.code === 0x02040008) return false;
    if (profileCount < 2 && item.code === 0x01040008) return false;
    if (BOARD_DEFAULT_GATED_REMAP_CODES.has(item.code) && !boardDefaultCodes.has(item.code)) {
      return false;
    }
    return true;
  });

  const handleBindWithModifiers = (baseCode: number) => {
    if (targetIdx === undefined || isTargetHardlocked) return;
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

  const layerPill = useSlidingIndicator(activeLayer);
  const groupPill = useSlidingIndicator(group);

  React.useEffect(() => {
    if (fnLayerCount < 2 && activeLayer === 'fn2') {
      onSelectLayer('base');
    }
  }, [fnLayerCount, activeLayer, onSelectLayer]);

  return (
    <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
      {/* Row 1: Fixed-position Layer Switcher (left) + Actions & Search (right) */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            ref={layerPill.containerRef}
            className={`relative grid ${fnLayerCount >= 2 ? 'grid-cols-3' : 'grid-cols-2'} rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]`}
          >
            <SlidingPill
              rect={layerPill.rect}
              className="rounded-md bg-amber-500 shadow shadow-amber-500/20"
            />
            {(
              [
                { id: 'base' as const, label: 'Base' },
                { id: 'fn1' as const, label: 'Fn Layer 1', fnIdx: 0 as const },
                ...(fnLayerCount >= 2 ? [{ id: 'fn2' as const, label: 'Fn Layer 2', fnIdx: 1 as const }] : []),
              ] as const
            ).map((l) => {
              const isLiveFn = 'fnIdx' in l && activeFnLayer === l.fnIdx;
              const active = activeLayer === l.id;
              return (
                <button
                  key={l.id}
                  data-sliding-active={active ? 'true' : undefined}
                  disabled={busy}
                  onClick={() => onSelectLayer(l.id)}
                  className={`relative z-10 inline-flex items-center justify-center rounded-md px-4 py-1 font-semibold whitespace-nowrap transition-colors active:scale-95 ${
                    active ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {l.label}
                  {isLiveFn && (
                    <span
                      className={`absolute right-1.5 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-emerald-400 ${
                        active ? 'ring-1 ring-zinc-950/35' : ''
                      }`}
                      title="Currently active Fn layer on keyboard"
                    />
                  )}
                </button>
              );
            })}
          </div>
          {viewingFnIdx !== null && (
            <div className="animate-badge-in flex items-center gap-2">
              <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-sky-300">
                {isYc500 ? `${assignedCount} assigned` : `${osMode.toUpperCase()} · ${assignedCount} assigned`}
              </span>
              {activeFnLayer !== viewingFnIdx && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSetActiveFnLayer(viewingFnIdx)}
                  className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 transition hover:border-emerald-400/70 hover:bg-emerald-500/20 active:scale-95 disabled:opacity-40"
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
              <Tooltip
                content={
                  isTargetHardlocked
                    ? 'Locked keyboard function — cannot be unassigned'
                    : activeLayer === 'base'
                      ? 'Disable this key (sends nothing when pressed)'
                      : 'Unassign this key on the Fn layer'
                }
              >
                <button
                  type="button"
                  disabled={busy || currentCode === 0 || isTargetHardlocked}
                  onClick={() => onRemapKey(targetIdx, 0)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:cursor-default ${
                    busy || isTargetHardlocked ? 'disabled:opacity-40 ' : ''
                  }${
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
              </Tooltip>
              <Tooltip
                content={
                  isTargetHardlocked
                    ? 'Locked keyboard function — cannot be reset or remapped'
                    : 'Restore default factory binding on this layer'
                }
              >
                <button
                  type="button"
                  disabled={busy || isTargetHardlocked}
                  onClick={() =>
                    onRemapKey(
                      targetIdx,
                      activeLayer === 'base'
                        ? targetDefaultCode
                        : defaultFnTable[targetIdx] ?? 0
                    )
                  }
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-amber-400 hover:bg-zinc-800 hover:text-amber-200 active:scale-95 disabled:cursor-default disabled:opacity-40"
                >
                  Reset Key
                </button>
              </Tooltip>
            </>
          )}
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search F13, Numpad, Vol…"
            className="w-48 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 outline-none transition focus:border-amber-400"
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
              boardLayout?.knob ? 'Select a Key or Knob Action to Remap' : 'Select a Key to Remap'
            )}
          </h3>
        </div>
        {targetIdx !== undefined && activeLayer === 'base' && keys[targetIdx]?.mode === 3 && (
          <span className="rounded-md border border-fuchsia-500/35 bg-fuchsia-500/10 px-2 py-0.5 text-[10.5px] text-fuchsia-300">
            Base edits Hold key · Edit Tap &amp; Hold in Advanced Keys → Mod-Tap
          </span>
        )}
      </div>

      <div ref={groupPill.containerRef} className="relative mb-3 flex flex-wrap gap-1.5">
        <SlidingPill
          above
          rect={groupPill.rect}
          className="rounded-md border border-amber-400/70 bg-amber-500/15"
        />
        {GROUPS.map((g) => {
          const active = group === g;
          return (
            <button
              key={g}
              data-sliding-active={active ? 'true' : undefined}
              onClick={() => setGroup(g)}
              className={`relative z-10 rounded-md border px-2.5 py-1 text-[11px] font-medium transition active:scale-95 ${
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

      {targetIdx === undefined ? (
        <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-xs text-zinc-500">
          Click any keycap{boardLayout?.knob ? ' or Rotary Knob action' : ''} above to bind a keycode on{' '}
          {activeLayer === 'base' ? 'Base' : activeLayer === 'fn1' ? 'Fn Layer 1' : 'Fn Layer 2'}.
        </div>
      ) : (
        <>
          {isTargetHardlocked && (
            <div className="animate-panel-in mb-3 flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>
                <span className="font-semibold">
                  {getKeycodeVisual(currentCode, osLayoutMap).fullName}
                </span>{' '}
                is hardlocked and cannot be unassigned or remapped.
              </span>
            </div>
          )}
          <div className="grid max-h-60 grid-cols-3 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-6 md:grid-cols-8">
            {filtered.map((item, i) => {
              const meta = getKeycodeVisual(item.code, osLayoutMap);
              const ItemIcon = meta.icon;
              return (
                <button
                  key={`${item.code}-${i}`}
                  disabled={busy || isTargetHardlocked}
                  onClick={() => handleBindWithModifiers(item.code)}
                  className={`inline-flex items-center justify-center gap-1.5 truncate rounded-lg border px-2 py-2 text-center text-xs font-medium transition active:scale-95 disabled:cursor-default disabled:opacity-45 ${
                    currentCode === item.code
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600 hover:bg-zinc-900 hover:text-zinc-100'
                  }`}
                  title={meta.fullName}
                >
                  {ItemIcon && <ItemIcon className="h-3.5 w-3.5 shrink-0 text-sky-400" />}
                  <span className="truncate leading-[1.35]">{ItemIcon ? item.label : meta.short}</span>
                </button>
              );
            })}
          </div>

          {/* Modifier Combo Prefix */}
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-3 py-2.5 text-[11px]">
            <span className="font-semibold text-zinc-400">Combo Prefix:</span>
            <StudioSelect
              compact
              ariaLabel="Combo Prefix Modifier 1"
              value={mod1}
              disabled={busy || isTargetHardlocked}
              options={CHORD_MODIFIERS.map((m) => ({
                value: m.usage,
                label: m.label,
                disabled: m.usage !== 0 && m.usage === mod2,
              }))}
              onChange={setMod1}
            />
            <span className="text-zinc-600">+</span>
            <StudioSelect
              compact
              ariaLabel="Combo Prefix Modifier 2"
              value={mod2}
              disabled={busy || isTargetHardlocked}
              options={CHORD_MODIFIERS.map((m) => ({
                value: m.usage,
                label: m.label,
                disabled: m.usage !== 0 && m.usage === mod1,
              }))}
              onChange={setMod2}
            />
            <span className="text-zinc-500">
              {mod1 || mod2 ? 'Click any key above to bind chord' : 'Optional (e.g. Ctrl + F13)'}
            </span>
          </div>
        </>
      )}
    </div>
  );
};
