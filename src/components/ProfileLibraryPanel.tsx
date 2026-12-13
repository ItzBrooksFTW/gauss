import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  Copy,
  Download,
  Edit3,
  FolderKanban,
  FolderPlus,
  Gamepad2,
  HardDrive,
  Info,
  Keyboard,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  User,
  X,
  Zap,
} from 'lucide-react';
import type { AutoProfileConfig } from '../protocol/desktopHid';
import {
  PRESET_PROFILE_TAGS,
  PROFILE_ACCENT_COLORS,
  analyzeProfileCompatibility,
  decodeProfileShareCode,
  encodeProfileShareCode,
  getProfileHexColor,
  getProfileRgbColor,
  getSlotBindingsForDevice,
  parseImportedLocalProfile,
  rgbColorToHex,
  sanitizeProfileAuthor,
  sanitizeProfileName,
  sanitizeProfileTags,
  summarizeLocalProfile,
  type FnLayerMapping,
  type FnSourceChoice,
  type KeymapApplyScope,
  type LocalProfile,
  type LocalProfileLibrary,
  type PerformanceApplyScope,
  type ProfileAccentColor,
  type RgbApplyScope,
  type SettingsApplyScope,
} from '../protocol/profileLibrary';
import type { KeyboardSnapshot } from '../protocol/types';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';
import { AutoProfilePanel } from './AutoProfilePanel';
import { SlidingPill } from './SlidingPill';
import { StudioColorPicker } from './StudioColorPicker';
import { StudioSelect, type StudioSelectOption } from './StudioSelect';
import { StudioSwitch } from './StudioSwitch';
import { Tooltip } from './Tooltip';

export interface SaveProfileMetaInput {
  name: string;
  author: string;
  notes: string;
  tags: string[];
  color: ProfileAccentColor;
  customColor?: string;
  includeGamepad: boolean;
}

export interface ApplyProfileOptions {
  targetSlot: 0 | 1 | 2 | 3;
  syncNickname: boolean;
  syncGamepad: boolean;
  includePerformance: boolean;
  performanceScope: PerformanceApplyScope;
  includeRgb: boolean;
  rgbScope: RgbApplyScope;
  includeKeymaps: boolean;
  keymapScope: KeymapApplyScope;
  includeSettings: boolean;
  settingsScope: SettingsApplyScope;
  fnLayerMapping: FnLayerMapping;
}

interface ProfileLibraryPanelProps {
  library: LocalProfileLibrary;
  currentSnapshot: KeyboardSnapshot;
  activeProfile: 0 | 1 | 2 | 3;
  autoProfileConfig: AutoProfileConfig;
  hasNative: boolean;
  isDesktop: boolean;
  isSimulator?: boolean;
  busy: boolean;
  busyTask: string | null;
  onSwitchOnboardProfile: (slot: 0 | 1 | 2 | 3) => Promise<void>;
  onSaveCurrentProfile: (meta: SaveProfileMetaInput) => void;
  onOverwriteProfileFromCurrent: (id: string) => void;
  onUpdateProfileMeta: (
    id: string,
    patch: Pick<LocalProfile, 'name' | 'author' | 'notes' | 'tags' | 'color' | 'customColor'>
  ) => void;
  onDuplicateProfile: (id: string) => void;
  onDeleteProfile: (id: string) => void;
  onExportProfile: (id: string) => Promise<void>;
  onImportProfile: (profile: LocalProfile) => LocalProfile;
  onApplyProfileToSlot: (profile: LocalProfile, opts: ApplyProfileOptions) => Promise<void>;
  onChangeAutoProfileConfig: (next: AutoProfileConfig) => void;
  onNotify: (msg: string) => void;
}

const PERFORMANCE_SCOPE_OPTIONS: readonly StudioSelectOption<PerformanceApplyScope>[] = [
  { value: 'all', label: 'All Hall & RT', description: 'Actuation, RT, Deadzones, DKS/MT/Toggle/SOCD' },
  { value: 'actuation-rt', label: 'Actuation & RT Only', description: 'Keeps target DKS, Mod-Tap, Toggle & SOCD' },
  { value: 'advanced-only', label: 'Advanced Keys Only', description: 'DKS, Mod-Tap, Toggle & SOCD only' },
];

const RGB_SCOPE_OPTIONS: readonly StudioSelectOption<RgbApplyScope>[] = [
  { value: 'all', label: 'All Lighting', description: 'Main FX, Per-Key custom & Side LED' },
  { value: 'main-side', label: 'Main FX & Side LED', description: 'Keeps target Per-Key custom colors' },
  { value: 'per-key', label: 'Per-Key Colors Only', description: 'Keeps target main & side lighting FX' },
];

const KEYMAP_SCOPE_OPTIONS: readonly StudioSelectOption<KeymapApplyScope>[] = [
  { value: 'all', label: 'All Base Keys', description: 'Writes all mapped base-layer bindings' },
  { value: 'remaps-only', label: 'Custom Remaps Only', description: 'Only transfers non-default remaps (great cross-board)' },
];

const SETTINGS_SCOPE_OPTIONS: readonly StudioSelectOption<SettingsApplyScope>[] = [
  { value: 'all', label: 'All Settings', description: 'Polling rate, guards, OS mode, Win Lock & WASD' },
  { value: 'performance', label: 'Polling & Guards Only', description: 'Keeps target OS mode & Win Lock' },
  { value: 'behavior', label: 'OS & Toggles Only', description: 'OS mode, Win Lock & WASD swap only' },
];

type SortMode = 'recent' | 'name';
type BoardFilterMode = 'all' | 'current';

const ACCENT_STYLES: Record<
  ProfileAccentColor,
  {
    dot: string;
    bar: string;
    pill: string;
    ring: string;
  }
> = {
  amber: {
    dot: 'bg-amber-400',
    bar: 'from-amber-400/90 to-amber-600/40',
    pill: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    ring: 'ring-amber-400',
  },
  sky: {
    dot: 'bg-sky-400',
    bar: 'from-sky-400/90 to-sky-600/40',
    pill: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
    ring: 'ring-sky-400',
  },
  emerald: {
    dot: 'bg-emerald-400',
    bar: 'from-emerald-400/90 to-emerald-600/40',
    pill: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
    ring: 'ring-emerald-400',
  },
  rose: {
    dot: 'bg-rose-400',
    bar: 'from-rose-400/90 to-rose-600/40',
    pill: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
    ring: 'ring-rose-400',
  },
  violet: {
    dot: 'bg-violet-400',
    bar: 'from-violet-400/90 to-violet-600/40',
    pill: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
    ring: 'ring-violet-400',
  },
  teal: {
    dot: 'bg-teal-400',
    bar: 'from-teal-400/90 to-teal-600/40',
    pill: 'border-teal-500/40 bg-teal-500/15 text-teal-300',
    ring: 'ring-teal-400',
  },
};

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export const ProfileLibraryPanel: React.FC<ProfileLibraryPanelProps> = ({
  library,
  currentSnapshot,
  activeProfile,
  autoProfileConfig,
  hasNative,
  isDesktop,
  isSimulator = false,
  busy,
  busyTask,
  onSwitchOnboardProfile,
  onSaveCurrentProfile,
  onOverwriteProfileFromCurrent,
  onUpdateProfileMeta,
  onDuplicateProfile,
  onDeleteProfile,
  onExportProfile,
  onImportProfile,
  onApplyProfileToSlot,
  onChangeAutoProfileConfig,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [boardFilter, setBoardFilter] = useState<BoardFilterMode>('all');

  const currentDeviceId = currentSnapshot.info.deviceId;
  const maxProfiles = Math.max(1, Math.min(4, currentSnapshot.info.capabilities?.maxProfiles ?? 4));
  const availableSlots = useMemo(
    () => ([0, 1, 2, 3] as const).slice(0, maxProfiles),
    [maxProfiles]
  );
  const fnLayerCount = Math.max(1, Math.min(2, currentSnapshot.info.capabilities?.fnLayerCount ?? 2));
  const activeSlotBindings = useMemo(
    () => getSlotBindingsForDevice(library, currentDeviceId),
    [library, currentDeviceId]
  );
  const hasOtherBoardProfiles = useMemo(
    () => library.profiles.some((p) => (p.snapshot.info?.deviceId ?? 2704) !== currentDeviceId),
    [library.profiles, currentDeviceId]
  );

  // Inline card confirmations
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmOverwriteId, setConfirmOverwriteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Save / Edit Modal state
  const [metaModalMode, setMetaModalMode] = useState<'save' | 'edit' | null>(null);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftAuthor, setDraftAuthor] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [customTagInput, setCustomTagInput] = useState('');
  const [draftColor, setDraftColor] = useState<ProfileAccentColor>('amber');
  const [draftCustomColor, setDraftCustomColor] = useState<string | undefined>(undefined);
  const [draftIncludeGamepad, setDraftIncludeGamepad] = useState(true);
  const metaModalPresence = useAnimatedPresence(metaModalMode !== null, 150);
  const backdropPointerDownRef = useRef(false);

  // Share Modal state (fallback when clipboard isn't available directly)
  const [shareProfile, setShareProfile] = useState<LocalProfile | null>(null);
  const lastShareProfileRef = useRef<LocalProfile | null>(null);
  if (shareProfile) lastShareProfileRef.current = shareProfile;
  const displayedShareProfile = shareProfile ?? lastShareProfileRef.current;
  const [shareCode, setShareCode] = useState('');
  const [shareCodeCopied, setShareCodeCopied] = useState(false);
  const shareModalPresence = useAnimatedPresence(shareProfile !== null, 150);

  // Import Modal state (Share Code OR JSON File)
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<LocalProfile | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importDragActive, setImportDragActive] = useState(false);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const importModalPresence = useAnimatedPresence(importOpen, 150);

  // Apply to Slot Modal state
  const [applyTargetProfile, setApplyTargetProfile] = useState<LocalProfile | null>(null);
  const lastApplyProfileRef = useRef<LocalProfile | null>(null);
  if (applyTargetProfile) lastApplyProfileRef.current = applyTargetProfile;
  const displayedApplyProfile = applyTargetProfile ?? lastApplyProfileRef.current;

  const [applySlot, setApplySlot] = useState<0 | 1 | 2 | 3>(activeProfile);
  const [syncNickname, setSyncNickname] = useState(true);
  const [syncGamepad, setSyncGamepad] = useState(true);
  const [includePerformance, setIncludePerformance] = useState(true);
  const [performanceScope, setPerformanceScope] = useState<PerformanceApplyScope>('all');
  const [includeRgb, setIncludeRgb] = useState(true);
  const [rgbScope, setRgbScope] = useState<RgbApplyScope>('all');
  const [includeKeymaps, setIncludeKeymaps] = useState(true);
  const [keymapScope, setKeymapScope] = useState<KeymapApplyScope>('all');
  const [includeSettings, setIncludeSettings] = useState(true);
  const [settingsScope, setSettingsScope] = useState<SettingsApplyScope>('all');
  const [fn1TargetSource, setFn1TargetSource] = useState<FnSourceChoice>('none');
  const [fn2TargetSource, setFn2TargetSource] = useState<FnSourceChoice>('none');
  const applyModalPresence = useAnimatedPresence(applyTargetProfile !== null, 150);

  // Sliding indicators
  const allTags = useMemo(() => {
    const tagSet = new Map<string, string>();
    for (const p of library.profiles) {
      for (const t of p.tags) {
        const key = t.toLowerCase();
        if (!tagSet.has(key)) tagSet.set(key, t);
      }
    }
    return Array.from(tagSet.values()).sort((a, b) => a.localeCompare(b));
  }, [library.profiles]);

  useEffect(() => {
    if (selectedTag !== 'ALL' && !allTags.some((t) => t.toLowerCase() === selectedTag.toLowerCase())) {
      setSelectedTag('ALL');
    }
  }, [allTags, selectedTag]);

  const tagPill = useSlidingIndicator(selectedTag);
  const sortPill = useSlidingIndicator(sortMode);
  const boardFilterPill = useSlidingIndicator(hasOtherBoardProfiles ? boardFilter : null);
  const applySlotPill = useSlidingIndicator(applyTargetProfile ? applySlot : null);

  useEffect(() => {
    if (!hasOtherBoardProfiles && boardFilter !== 'all') {
      setBoardFilter('all');
    }
  }, [hasOtherBoardProfiles, boardFilter]);

  const applyCompat = useMemo(() => {
    if (!displayedApplyProfile) return null;
    return analyzeProfileCompatibility(displayedApplyProfile.snapshot, currentSnapshot, {
      includePerformance,
      performanceScope,
      includeRgb,
      rgbScope,
      includeKeymaps,
      keymapScope,
      includeSettings,
      settingsScope,
      fnLayerMapping: {
        fn1Target: fn1TargetSource,
        fn2Target: fnLayerCount >= 2 ? fn2TargetSource : 'none',
      },
    });
  }, [
    displayedApplyProfile,
    currentSnapshot,
    includePerformance,
    performanceScope,
    includeRgb,
    rgbScope,
    includeKeymaps,
    keymapScope,
    includeSettings,
    settingsScope,
    fn1TargetSource,
    fn2TargetSource,
    fnLayerCount,
  ]);

  // Map profileId -> onboard slots it was last flashed to on the current keyboard
  const boundSlotsByProfile = useMemo(() => {
    const map = new Map<string, number[]>();
    activeSlotBindings.forEach((id, slot) => {
      if (!id || slot >= maxProfiles) return;
      const arr = map.get(id) ?? [];
      arr.push(slot);
      map.set(id, arr);
    });
    return map;
  }, [activeSlotBindings, maxProfiles]);

  const profileById = useMemo(() => {
    const map = new Map<string, LocalProfile>();
    for (const p of library.profiles) map.set(p.id, p);
    return map;
  }, [library.profiles]);

  const autoRulesPerSlot = useMemo(() => {
    const counts = [0, 0, 0, 0];
    for (const r of autoProfileConfig.rules) {
      if (r.enabled) counts[r.profile & 3] += 1;
    }
    return counts;
  }, [autoProfileConfig.rules]);

  // Generate share code whenever Share modal opens
  useEffect(() => {
    if (!shareProfile) {
      setShareCode('');
      setShareCodeCopied(false);
      return;
    }
    let cancelled = false;
    setShareCode('');
    setShareCodeCopied(false);
    void encodeProfileShareCode(shareProfile).then((code) => {
      if (!cancelled) setShareCode(code);
    });
    return () => {
      cancelled = true;
    };
  }, [shareProfile]);

  // Live-decode pasted share code / JSON inside Import modal
  useEffect(() => {
    if (!importOpen) return;
    const raw = importText.trim();
    if (!raw) {
      setImportPreview(null);
      setImportError(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void decodeProfileShareCode(raw)
        .then((decoded) => {
          if (!cancelled) {
            setImportPreview(decoded);
            setImportError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setImportPreview(null);
            setImportError(err instanceof Error ? err.message : 'Invalid Gauss profile');
          }
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [importText, importOpen]);

  const importPreviewSummary = useMemo(
    () => (importPreview ? summarizeLocalProfile(importPreview) : null),
    [importPreview]
  );

  const importPreviewCompat = useMemo(
    () => (importPreview ? analyzeProfileCompatibility(importPreview.snapshot, currentSnapshot) : null),
    [importPreview, currentSnapshot]
  );

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = library.profiles.filter((p) => {
      if (boardFilter === 'current' && (p.snapshot.info?.deviceId ?? 2704) !== currentDeviceId) {
        return false;
      }
      if (selectedTag !== 'ALL') {
        const hasTag = p.tags.some((t) => t.toLowerCase() === selectedTag.toLowerCase());
        if (!hasTag) return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.author ?? '').toLowerCase().includes(q) ||
        p.notes.toLowerCase().includes(q) ||
        (p.snapshot.info?.productName ?? '').toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
    return [...list].sort((a, b) => {
      if (sortMode === 'name') return a.name.localeCompare(b.name);
      return b.updatedAt - a.updatedAt;
    });
  }, [library.profiles, search, selectedTag, sortMode, boardFilter, currentDeviceId]);

  const openImportModal = () => {
    setImportOpen(true);
    setImportText('');
    setImportPreview(null);
    setImportError(null);
  };

  const handleQuickCopyShareCode = async (prof: LocalProfile) => {
    try {
      const code = await encodeProfileShareCode(prof);
      await navigator.clipboard.writeText(code);
      setCopiedId(prof.id);
      onNotify(`Copied share code for "${prof.name}"`);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === prof.id ? null : cur));
      }, 1800);
    } catch {
      setShareProfile(prof);
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseImportedLocalProfile(text, file.name);
      setImportPreview(parsed);
      setImportError(null);
      setImportText(text);
    } catch (err) {
      setImportPreview(null);
      setImportError(err instanceof Error ? err.message : 'Failed to parse profile JSON file');
    }
  };

  const openSaveModal = () => {
    const activeNick = autoProfileConfig.profileNames[activeProfile]?.trim();
    setEditingProfileId(null);
    setDraftName(activeNick || `Profile P${activeProfile + 1}`);
    setDraftAuthor('');
    setDraftNotes('');
    setDraftTags([]);
    setCustomTagInput('');
    setDraftColor('amber');
    setDraftCustomColor(undefined);
    setDraftIncludeGamepad(true);
    setMetaModalMode('save');
  };

  const openEditModal = (prof: LocalProfile) => {
    setEditingProfileId(prof.id);
    setDraftName(prof.name);
    setDraftAuthor(prof.author ?? '');
    setDraftNotes(prof.notes);
    setDraftTags([...prof.tags]);
    setCustomTagInput('');
    setDraftColor(prof.color);
    setDraftCustomColor(prof.customColor);
    setDraftIncludeGamepad(Boolean(prof.gamepadProfile));
    setMetaModalMode('edit');
  };

  const closeMetaModal = () => {
    setMetaModalMode(null);
  };

  const toggleDraftTag = (tag: string) => {
    const key = tag.toLowerCase();
    if (draftTags.some((t) => t.toLowerCase() === key)) {
      setDraftTags((prev) => prev.filter((t) => t.toLowerCase() !== key));
    } else if (draftTags.length < 6) {
      setDraftTags((prev) => sanitizeProfileTags([...prev, tag]));
    }
  };

  const addCustomTag = () => {
    const clean = customTagInput.trim();
    if (!clean) return;
    setDraftTags((prev) => sanitizeProfileTags([...prev, clean]));
    setCustomTagInput('');
  };

  const handleSubmitMetaModal = (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = sanitizeProfileName(draftName, `Profile P${activeProfile + 1}`);
    const finalAuthor = sanitizeProfileAuthor(draftAuthor);
    const finalTags = customTagInput.trim()
      ? sanitizeProfileTags([...draftTags, customTagInput.trim()])
      : sanitizeProfileTags(draftTags);
    const finalNotes = draftNotes.trim().slice(0, 240);

    if (metaModalMode === 'save') {
      onSaveCurrentProfile({
        name: finalName,
        author: finalAuthor,
        notes: finalNotes,
        tags: finalTags,
        color: draftColor,
        customColor: draftCustomColor,
        includeGamepad: draftIncludeGamepad,
      });
    } else if (metaModalMode === 'edit' && editingProfileId) {
      onUpdateProfileMeta(editingProfileId, {
        name: finalName,
        author: finalAuthor || undefined,
        notes: finalNotes,
        tags: finalTags,
        color: draftColor,
        customColor: draftCustomColor,
      });
    }
    setMetaModalMode(null);
  };

  const openApplyModal = (prof: LocalProfile) => {
    // Default target slot: if this profile is already bound to a slot on this board, select it; else current active slot
    const bound = boundSlotsByProfile.get(prof.id);
    const rawInitial = bound && bound.length > 0 ? bound[0] : activeProfile;
    const initialSlot = Math.max(0, Math.min(maxProfiles - 1, rawInitial)) as 0 | 1 | 2 | 3;
    setApplySlot(initialSlot);
    setSyncNickname(true);
    setSyncGamepad(Boolean(prof.gamepadProfile));
    setIncludePerformance(true);
    setPerformanceScope('all');
    setIncludeRgb(true);
    setRgbScope('all');
    setIncludeKeymaps(true);
    setKeymapScope('all');
    setIncludeSettings(true);
    setSettingsScope('all');
    setFn1TargetSource('none');
    setFn2TargetSource('none');
    setApplyTargetProfile(prof);
  };

  const hasAnyApplySelection =
    includePerformance ||
    includeRgb ||
    includeKeymaps ||
    includeSettings ||
    fn1TargetSource !== 'none' ||
    (fnLayerCount >= 2 && fn2TargetSource !== 'none') ||
    (Boolean(displayedApplyProfile?.gamepadProfile) && syncGamepad);

  const handleConfirmApply = async () => {
    if (!applyTargetProfile || busy || !hasAnyApplySelection) return;
    const prof = applyTargetProfile;
    setApplyTargetProfile(null);
    await onApplyProfileToSlot(prof, {
      targetSlot: applySlot,
      syncNickname,
      syncGamepad: Boolean(prof.gamepadProfile) && syncGamepad,
      includePerformance,
      performanceScope,
      includeRgb,
      rgbScope,
      includeKeymaps,
      keymapScope,
      includeSettings,
      settingsScope,
      fnLayerMapping: {
        fn1Target: fn1TargetSource,
        fn2Target: fnLayerCount >= 2 ? fn2TargetSource : 'none',
      },
    });
  };

  const activeNickname = autoProfileConfig.profileNames[activeProfile]?.trim();

  return (
    <div className="space-y-4">
      {/* Section 1: Onboard Keyboard Slots (P1-P4) */}
      <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/15">
              <HardDrive className="h-4 w-4 text-amber-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Onboard Hardware Slots ({maxProfiles === 1 ? 'P1' : `P1–P${maxProfiles}`})
              </h2>
              <p className="text-[11px] text-zinc-400">
                Stored directly in keyboard flash for instant ~70 ms switching &amp; Automatic Game Switching.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Tooltip content="Jump to Automatic Profile Switching per Game below">
              <button
                type="button"
                onClick={() => {
                  document
                    .getElementById('auto-profile-section')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                  autoProfileConfig.enabled
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-amber-500/50 hover:text-amber-200'
                }`}
              >
                <Zap className="h-3.5 w-3.5" />
                {autoProfileConfig.enabled ? 'Auto-Switch ON' : 'Auto-Switch'}
              </button>
            </Tooltip>
            <Tooltip
              content={`Snapshot active slot P${activeProfile + 1}${activeNickname ? ` (${activeNickname})` : ''} into your local PC library`}
            >
              <button
                type="button"
                disabled={busy}
                onClick={openSaveModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400 active:scale-95 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                Save P{activeProfile + 1} to Library
              </button>
            </Tooltip>
          </div>
        </div>

        <div
          className={`grid gap-2.5 ${
            maxProfiles === 1
              ? 'grid-cols-1 max-w-sm'
              : maxProfiles === 2
                ? 'sm:grid-cols-2'
                : maxProfiles === 3
                  ? 'sm:grid-cols-3'
                  : 'sm:grid-cols-2 xl:grid-cols-4'
          }`}
        >
          {availableSlots.map((slot) => {
            const isActive = activeProfile === slot;
            const nickname = autoProfileConfig.profileNames[slot]?.trim();
            const boundId = activeSlotBindings[slot];
            const boundProfile = boundId ? profileById.get(boundId) ?? null : null;
            const ruleCount = autoRulesPerSlot[slot];

            return (
              <button
                key={slot}
                type="button"
                disabled={busy || isActive}
                onClick={() => void onSwitchOnboardProfile(slot)}
                className={`group relative flex flex-col justify-between rounded-xl border p-3.5 text-left transition ${
                  isActive
                    ? 'cursor-default border-amber-500/55 bg-amber-500/[0.08] shadow-[inset_0_1px_0_0_rgba(245,158,11,0.2)]'
                    : 'border-zinc-800/90 bg-zinc-950/75 hover:border-amber-500/45 hover:bg-zinc-900/70 active:scale-[0.98] disabled:opacity-50'
                }`}
              >
                <div className="flex w-full items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span
                      className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold transition ${
                        isActive
                          ? 'bg-amber-500 text-zinc-950'
                          : 'bg-zinc-900 text-zinc-300 group-hover:bg-zinc-800'
                      }`}
                    >
                      P{slot + 1}
                    </span>
                    <span className="truncate text-xs font-semibold text-zinc-100">
                      {nickname || `Onboard Slot ${slot + 1}`}
                    </span>
                  </div>

                  {isActive && (
                    <span className="animate-badge-in shrink-0 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-amber-300">
                      Active
                    </span>
                  )}
                </div>

                <div className="mt-2.5 flex w-full flex-wrap items-center justify-between gap-1.5 text-[10.5px]">
                  {boundProfile ? (
                    <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-zinc-400">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${boundProfile.customColor ? '' : ACCENT_STYLES[boundProfile.color].dot}`}
                        style={boundProfile.customColor ? { backgroundColor: boundProfile.customColor } : undefined}
                      />
                      <span className="truncate" title={`Last flashed from "${boundProfile.name}"`}>
                        {boundProfile.name}
                      </span>
                    </span>
                  ) : (
                    <span className="text-zinc-600">Not linked to library</span>
                  )}

                  {ruleCount > 0 && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9.5px] text-emerald-300">
                      <Zap className="h-2.5 w-2.5" />
                      {ruleCount} {ruleCount === 1 ? 'game' : 'games'}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 2: Local Profile Library */}
      <div className="rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-sky-500/35 bg-sky-500/15">
              <FolderKanban className="h-4 w-4 text-sky-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-100">Local Profile Library</h2>
                <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-400">
                  {library.profiles.length} saved
                </span>
                <span
                  className={`hidden rounded-full border px-2 py-0.5 font-mono text-[9.5px] sm:inline-block ${
                    isSimulator
                      ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                      : 'border-zinc-800/80 bg-zinc-950/70 text-zinc-500'
                  }`}
                >
                  {isSimulator
                    ? 'Demo Sandbox (In-Memory)'
                    : hasNative
                      ? '%APPDATA%\\Gauss'
                      : 'Browser Storage'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">
                Save unlimited full-keyboard snapshots (Hall actuation, RT, DKS/SOCD, keymaps, RGB &amp; Gamepad) and flash any profile to {maxProfiles === 1 ? 'P1' : `P1–P${maxProfiles}`} on demand.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Tooltip content="Import a Gauss profile via Share Code (GAUSS-PROF1:...) or .json file">
              <button
                type="button"
                disabled={busy}
                onClick={openImportModal}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-sky-400 hover:bg-zinc-800 hover:text-sky-200 active:scale-95 disabled:opacity-40"
              >
                <Upload className="h-3.5 w-3.5" />
                Import / Code
              </button>
            </Tooltip>
            <button
              type="button"
              disabled={busy}
              onClick={openSaveModal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 active:scale-95 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              New from Current
            </button>
          </div>
        </div>

        {/* Search, Tag Filter & Sort Toolbar */}
        {library.profiles.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative min-w-[210px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search profiles, author, tags, or notes…"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-8 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-amber-500/60"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 transition hover:text-zinc-200"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {allTags.length > 0 && (
                <div
                  ref={tagPill.containerRef}
                  className="relative flex flex-wrap items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1"
                >
                  <SlidingPill
                    above
                    rect={tagPill.rect}
                    className="rounded-lg bg-amber-500/20 ring-1 ring-inset ring-amber-500/45"
                  />
                  <button
                    type="button"
                    data-sliding-active={selectedTag === 'ALL' ? 'true' : undefined}
                    onClick={() => setSelectedTag('ALL')}
                    className={`relative z-10 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 ${
                      selectedTag === 'ALL' ? 'text-amber-200' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    All
                  </button>
                  {allTags.map((tag) => {
                    const active = selectedTag.toLowerCase() === tag.toLowerCase();
                    return (
                      <button
                        key={tag}
                        type="button"
                        data-sliding-active={active ? 'true' : undefined}
                        onClick={() => setSelectedTag(tag)}
                        className={`relative z-10 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 ${
                          active ? 'text-amber-200' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              )}

              {hasOtherBoardProfiles && (
                <div
                  ref={boardFilterPill.containerRef}
                  className="relative flex items-center gap-0.5 rounded-xl border border-zinc-800 bg-zinc-950 p-1"
                >
                  <SlidingPill
                    rect={boardFilterPill.rect}
                    className="rounded-lg bg-sky-500/20 ring-1 ring-inset ring-sky-500/40"
                  />
                  {(
                    [
                      { id: 'all', label: 'All Boards' },
                      { id: 'current', label: 'This Board' },
                    ] as const
                  ).map((b) => {
                    const active = boardFilter === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        data-sliding-active={active ? 'true' : undefined}
                        onClick={() => setBoardFilter(b.id)}
                        className={`relative z-10 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 ${
                          active ? 'text-sky-200' : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        {b.label}
                      </button>
                    );
                  })}
                </div>
              )}

              <div
                ref={sortPill.containerRef}
                className="relative flex items-center gap-0.5 rounded-xl border border-zinc-800 bg-zinc-950 p-1"
              >
                <SlidingPill
                  rect={sortPill.rect}
                  className="rounded-lg bg-zinc-800/90"
                />
                {(
                  [
                    { id: 'recent', label: 'Recent' },
                    { id: 'name', label: 'A–Z' },
                  ] as const
                ).map((s) => {
                  const active = sortMode === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      data-sliding-active={active ? 'true' : undefined}
                      onClick={() => setSortMode(s.id)}
                      className={`relative z-10 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 ${
                        active ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Empty State */}
        {library.profiles.length === 0 ? (
          <div className="animate-panel-in flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/60 px-6 py-12 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/35 bg-amber-500/10">
              <Sparkles className="h-6 w-6 text-amber-400" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-100">Your Local Profile Library is empty</h3>
            <p className="mt-1.5 max-w-md text-xs text-zinc-400">
              Save your current keyboard setup from <span className="font-mono text-zinc-200">P{activeProfile + 1}</span>{' '}
              to keep unlimited game, typing, and lighting profiles on your PC—then flash any of them into{' '}
              <span className="font-mono text-zinc-200">{maxProfiles === 1 ? 'P1' : `P1–P${maxProfiles}`}</span> whenever you want.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={openSaveModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400 active:scale-95 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                Save Current Profile (P{activeProfile + 1})
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={openImportModal}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-200 transition hover:border-sky-400 hover:text-sky-200 active:scale-95 disabled:opacity-40"
              >
                <Upload className="h-3.5 w-3.5" />
                Import / Share Code
              </button>
            </div>
          </div>
        ) : filteredProfiles.length === 0 ? (
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-4 py-8 text-center text-xs text-zinc-400">
            No profiles match your current filter.{' '}
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSelectedTag('ALL');
                setBoardFilter('all');
              }}
              className="font-semibold text-amber-300 underline-offset-2 hover:underline"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filteredProfiles.map((prof) => {
              const summary = summarizeLocalProfile(prof);
              const accent = ACCENT_STYLES[prof.color] ?? ACCENT_STYLES.amber;
              const boundSlots = boundSlotsByProfile.get(prof.id) ?? [];
              const isDeleting = confirmDeleteId === prof.id;
              const isOverwriting = confirmOverwriteId === prof.id;

              return (
                <div
                  key={prof.id}
                  className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-950/85 transition hover:border-zinc-700"
                >
                  {/* Top Accent Strip */}
                  <div
                    className={`h-1 w-full ${prof.customColor ? '' : `bg-gradient-to-r ${accent.bar}`}`}
                    style={
                      prof.customColor
                        ? { background: `linear-gradient(to right, ${prof.customColor}, ${prof.customColor}66)` }
                        : undefined
                    }
                  />

                  <div className="flex flex-1 flex-col p-4">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${prof.customColor ? '' : accent.dot}`}
                            style={prof.customColor ? { backgroundColor: prof.customColor } : undefined}
                          />
                          <h3 className="truncate text-sm font-bold text-zinc-100" title={prof.name}>
                            {prof.name}
                          </h3>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-zinc-500">
                          {prof.author && (
                            <span className="inline-flex max-w-[140px] items-center gap-1 font-sans text-[10.5px] text-zinc-400">
                              <User className="h-2.5 w-2.5 shrink-0 text-zinc-500" />
                              <span className="truncate">{prof.author}</span>
                            </span>
                          )}
                          <span>Updated {formatRelativeTime(prof.updatedAt)}</span>
                          {(hasOtherBoardProfiles ||
                            (prof.snapshot.info?.deviceId ?? 2704) !== currentDeviceId) && (
                            <span
                              title={
                                (prof.snapshot.info?.deviceId ?? 2704) !== currentDeviceId
                                  ? `Saved on ${prof.snapshot.info?.productName || 'another board'} — can be cross-loaded to this keyboard`
                                  : `Saved on ${prof.snapshot.info?.productName || 'this board'}`
                              }
                              className={`inline-flex max-w-[170px] items-center gap-1 rounded-md border px-1.5 py-0.5 text-[9.5px] font-medium ${
                                (prof.snapshot.info?.deviceId ?? 2704) !== currentDeviceId
                                  ? 'border-sky-500/35 bg-sky-500/10 text-sky-300'
                                  : 'border-zinc-800 bg-zinc-900/80 text-zinc-400'
                              }`}
                            >
                              {(prof.snapshot.info?.deviceId ?? 2704) !== currentDeviceId ? (
                                <ArrowRightLeft className="h-2.5 w-2.5 shrink-0" />
                              ) : (
                                <Keyboard className="h-2.5 w-2.5 shrink-0" />
                              )}
                              <span className="truncate">
                                {prof.snapshot.info?.productName || 'Unknown Board'}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>

                      {boundSlots.length > 0 && (
                        <div className="flex shrink-0 flex-wrap justify-end gap-1">
                          {boundSlots.map((s) => (
                            <span
                              key={s}
                              className="animate-badge-in rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[9.5px] font-bold text-amber-300"
                            >
                              On P{s + 1}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Tags */}
                    {prof.tags.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {prof.tags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setSelectedTag(tag)}
                            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition hover:brightness-110 ${accent.pill}`}
                          >
                            <Tag className="h-2.5 w-2.5" />
                            {tag}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Notes */}
                    {prof.notes && (
                      <p className="mt-2 line-clamp-2 text-[11.5px] leading-relaxed text-zinc-400">
                        {prof.notes}
                      </p>
                    )}

                    {/* Bottom-aligned Summary & Actions */}
                    <div className="mt-auto pt-3">
                      {/* Hardware Summary Pills */}
                      <div className="flex flex-wrap gap-1.5 border-t border-zinc-800/80 pt-3 font-mono text-[10px]">
                      <span className="rounded-lg border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 text-zinc-300">
                        Act {summary.actuationLabel}
                      </span>
                      <span className="rounded-lg border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 text-sky-300">
                        {summary.pollingShort}
                      </span>
                      {summary.rtCount > 0 && (
                        <span className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                          RT {summary.rtCount === summary.totalKeys ? 'All' : `${summary.rtCount}k`}
                        </span>
                      )}
                      {summary.socdCount > 0 && (
                        <span className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-amber-300">
                          SOCD {summary.socdCount}
                        </span>
                      )}
                      {summary.dksCount > 0 && (
                        <span className="rounded-lg border border-violet-500/35 bg-violet-500/10 px-2 py-0.5 text-violet-300">
                          DKS {summary.dksCount}
                        </span>
                      )}
                      {summary.modTapCount > 0 && (
                        <span className="rounded-lg border border-teal-500/35 bg-teal-500/10 px-2 py-0.5 text-teal-300">
                          MT {summary.modTapCount}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 text-zinc-400">
                        {!summary.ledOff && (
                          <span
                            className="h-2 w-2 rounded-full border border-white/25"
                            style={{ backgroundColor: summary.rgbHex }}
                          />
                        )}
                        {summary.rgbLabel}
                      </span>
                      {summary.hasGamepad && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 ${
                            summary.gamepadEnabled
                              ? 'border-purple-500/40 bg-purple-500/15 text-purple-300'
                              : 'border-zinc-800 bg-zinc-900/80 text-zinc-400'
                          }`}
                        >
                          <Gamepad2 className="h-2.5 w-2.5" />
                          Gamepad
                        </span>
                      )}
                    </div>

                    {/* Inline Confirmations */}
                    {isDeleting && (
                      <div className="animate-menu-in mt-3 flex items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
                        <span>Delete this profile?</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDeleteProfile(prof.id);
                            }}
                            className="rounded-lg bg-red-500 px-2.5 py-1 font-semibold text-white transition hover:bg-red-400 active:scale-95"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-300 transition hover:text-white active:scale-95"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {isOverwriting && (
                      <div className="animate-menu-in mt-3 flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                        <span>Update from active P{activeProfile + 1}?</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmOverwriteId(null);
                              onOverwriteProfileFromCurrent(prof.id);
                            }}
                            className="rounded-lg bg-amber-500 px-2.5 py-1 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95"
                          >
                            Overwrite
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmOverwriteId(null)}
                            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-300 transition hover:text-white active:scale-95"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Action Footer */}
                    <div className="mt-3.5 flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openApplyModal(prof)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-zinc-950 shadow shadow-amber-500/15 transition hover:bg-amber-400 active:scale-[0.98] disabled:opacity-40"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Layers className="h-3.5 w-3.5" />
                        )}
                        Apply to {maxProfiles === 1 ? 'P1' : `P1–P${maxProfiles}`}
                      </button>

                      <div className="flex items-center gap-1">
                        <Tooltip content={`Overwrite "${prof.name}" with current keyboard state (P${activeProfile + 1})`}>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              setConfirmOverwriteId(isOverwriting ? null : prof.id);
                            }}
                            className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-amber-500/45 hover:text-amber-300 active:scale-95 disabled:opacity-40"
                            aria-label="Overwrite from current"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                        <Tooltip content="Edit name, notes, tags & color">
                          <button
                            type="button"
                            onClick={() => openEditModal(prof)}
                            className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100 active:scale-95"
                            aria-label="Edit profile"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                        <Tooltip content="Duplicate profile">
                          <button
                            type="button"
                            onClick={() => onDuplicateProfile(prof.id)}
                            className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100 active:scale-95"
                            aria-label="Duplicate profile"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                        <Tooltip content="Copy compact share code (for Discord, Reddit, chat)">
                          <button
                            type="button"
                            onClick={() => void handleQuickCopyShareCode(prof)}
                            className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-sky-500/45 hover:text-sky-300 active:scale-95"
                            aria-label="Copy share code"
                          >
                            {copiedId === prof.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Share2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </Tooltip>
                        <Tooltip content="Export profile as .json">
                          <button
                            type="button"
                            onClick={() => void onExportProfile(prof.id)}
                            className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100 active:scale-95"
                            aria-label="Export JSON"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                          <Tooltip content="Delete from library">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmOverwriteId(null);
                                setConfirmDeleteId(isDeleting ? null : prof.id);
                              }}
                              className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-red-500/45 hover:text-red-300 active:scale-95"
                              aria-label="Delete profile"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </Tooltip>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 3: Automatic Profile Switching per Game & Custom Nicknames */}
      <AutoProfilePanel
        config={autoProfileConfig}
        hasNative={hasNative}
        isDesktop={isDesktop}
        isSimulator={isSimulator}
        maxProfiles={maxProfiles}
        onChangeConfig={onChangeAutoProfileConfig}
        onNotify={onNotify}
      />

      {/* Save / Edit Profile Modal */}
      {metaModalPresence.mounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm ${
              metaModalPresence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
            }`}
          onPointerDown={(e) => {
            backdropPointerDownRef.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            if (backdropPointerDownRef.current && e.target === e.currentTarget) {
              closeMetaModal();
            }
            backdropPointerDownRef.current = false;
          }}
        >
          <form
            onSubmit={handleSubmitMetaModal}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-2xl border border-zinc-800 bg-[#0d1017] p-5 shadow-2xl ${
              metaModalPresence.exiting ? 'animate-modal-out' : 'animate-modal-in'
            }`}
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Save className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-bold text-zinc-100">
                  {metaModalMode === 'edit'
                    ? 'Edit Profile Details'
                    : `Save Active Profile (P${activeProfile + 1})`}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeMetaModal}
                className="rounded-lg p-1 text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              {/* Name */}
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Profile Name</label>
                <input
                  type="text"
                  autoFocus
                  maxLength={40}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="e.g. Valorant Competitive"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-amber-500/60"
                />
              </div>

              {/* Author */}
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Author / Creator <span className="text-zinc-500">(optional, shown when shared)</span>
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={draftAuthor}
                  onChange={(e) => setDraftAuthor(e.target.value)}
                  placeholder="Your name or handle"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-amber-500/60"
                />
              </div>

              {/* Notes */}
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Notes <span className="text-zinc-500">(optional)</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  placeholder="0.20mm WASD + SOCD + 8K polling…"
                  className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-amber-500/60"
                />
              </div>

              {/* Accent Color */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-zinc-300">Accent Color</label>
                  <span className="font-mono text-[10px] text-zinc-500">
                    {getProfileHexColor({ color: draftColor, customColor: draftCustomColor }).toUpperCase()}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {PROFILE_ACCENT_COLORS.map((col) => {
                    const selected = !draftCustomColor && draftColor === col;
                    return (
                      <button
                        key={col}
                        type="button"
                        onClick={() => {
                          setDraftColor(col);
                          setDraftCustomColor(undefined);
                        }}
                        aria-label={`Color ${col}`}
                        className={`flex h-7 w-7 items-center justify-center rounded-full border border-zinc-800 bg-zinc-950 transition active:scale-90 ${
                          selected ? `ring-2 ${ACCENT_STYLES[col].ring}` : 'hover:border-zinc-600'
                        }`}
                      >
                        <span className={`h-4 w-4 rounded-full ${ACCENT_STYLES[col].dot}`} />
                      </button>
                    );
                  })}

                  <StudioColorPicker
                    value={getProfileRgbColor({ color: draftColor, customColor: draftCustomColor })}
                    active={Boolean(draftCustomColor)}
                    label="Custom"
                    ariaLabel="Custom profile accent hex color"
                    onChange={(rgb) => setDraftCustomColor(rgbColorToHex(rgb))}
                    onCommit={(rgb) => setDraftCustomColor(rgbColorToHex(rgb))}
                  />
                </div>
              </div>

              {/* Tags */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-300">Tags</span>
                  <span className="font-mono text-[10px] text-zinc-500">{draftTags.length}/6</span>
                </div>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {PRESET_PROFILE_TAGS.map((tag) => {
                    const active = draftTags.some((t) => t.toLowerCase() === tag.toLowerCase());
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleDraftTag(tag)}
                        className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition active:scale-95 ${
                          active
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>

                {draftTags.filter(
                  (t) => !PRESET_PROFILE_TAGS.some((p) => p.toLowerCase() === t.toLowerCase())
                ).length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1">
                    {draftTags
                      .filter(
                        (t) => !PRESET_PROFILE_TAGS.some((p) => p.toLowerCase() === t.toLowerCase())
                      )
                      .map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10.5px] text-sky-200"
                        >
                          {tag}
                          <button
                            type="button"
                            onClick={() => toggleDraftTag(tag)}
                            className="text-sky-300/80 hover:text-white"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </span>
                      ))}
                  </div>
                )}

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={18}
                    value={customTagInput}
                    onChange={(e) => setCustomTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomTag();
                      }
                    }}
                    placeholder="Add custom tag (e.g. CS2, Apex)…"
                    className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-amber-500/60"
                  />
                  <button
                    type="button"
                    disabled={!customTagInput.trim() || draftTags.length >= 6}
                    onClick={addCustomTag}
                    className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-amber-400 hover:text-amber-200 active:scale-95 disabled:opacity-40"
                  >
                    Add
                  </button>
                </div>
              </div>

              {/* Include Gamepad toggle (save mode only) */}
              {metaModalMode === 'save' && (
                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/75 px-3 py-2.5">
                  <div>
                    <div className="text-xs font-medium text-zinc-200">Include Gamepad Mode config</div>
                    <div className="text-[10.5px] text-zinc-500">
                      Stores P{activeProfile + 1}&apos;s analog stick, trigger &amp; button bindings
                    </div>
                  </div>
                  <StudioSwitch
                    checked={draftIncludeGamepad}
                    accent="violet"
                    label="Include Gamepad Mode config"
                    onChange={() => setDraftIncludeGamepad((v) => !v)}
                  />
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeMetaModal}
                className="rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100 active:scale-95"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400 active:scale-95"
              >
                <Check className="h-3.5 w-3.5" />
                {metaModalMode === 'edit' ? 'Save Changes' : 'Save to Library'}
              </button>
            </div>
          </form>
        </div>,
          document.body
        )}

      {/* Apply to Onboard Slot Modal */}
      {applyModalPresence.mounted &&
        displayedApplyProfile &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm ${
              applyModalPresence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
            }`}
          onPointerDown={(e) => {
            backdropPointerDownRef.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            if (backdropPointerDownRef.current && e.target === e.currentTarget) {
              setApplyTargetProfile(null);
            }
            backdropPointerDownRef.current = false;
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-800 bg-[#0d1017] p-5 shadow-2xl ${
              applyModalPresence.exiting ? 'animate-modal-out' : 'animate-modal-in'
            }`}
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-bold text-zinc-100">Flash Profile to Onboard Slot</h3>
              </div>
              <button
                type="button"
                onClick={() => setApplyTargetProfile(null)}
                className="rounded-lg p-1 text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Selected Profile Preview */}
            <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  displayedApplyProfile.customColor
                    ? ''
                    : (ACCENT_STYLES[displayedApplyProfile.color] ?? ACCENT_STYLES.amber).dot
                }`}
                style={
                  displayedApplyProfile.customColor
                    ? { backgroundColor: displayedApplyProfile.customColor }
                    : undefined
                }
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-bold text-zinc-100">
                  {displayedApplyProfile.name}
                </div>
                <div className="truncate font-mono text-[10px] text-zinc-500">
                  {summarizeLocalProfile(displayedApplyProfile).actuationLabel} ·{' '}
                  {summarizeLocalProfile(displayedApplyProfile).pollingShort} ·{' '}
                  {summarizeLocalProfile(displayedApplyProfile).rgbLabel}
                </div>
              </div>
            </div>

            {/* Cross-Board / Capability Compatibility Breakdown */}
            {applyCompat &&
              (!applyCompat.isSameBoard ||
                applyCompat.cannotTransfer.length > 0 ||
                applyCompat.adaptations.length > 0) && (
                <div
                  className={`animate-panel-in mb-4 rounded-xl border p-3 text-[11px] ${
                    applyCompat.cannotTransfer.length > 0
                      ? 'border-amber-500/35 bg-amber-500/[0.06]'
                      : 'border-sky-500/35 bg-sky-500/[0.06]'
                  }`}
                >
                  <div className="mb-2 flex items-center gap-2 font-semibold text-zinc-100">
                    {applyCompat.cannotTransfer.length > 0 ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : (
                      <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                    )}
                    <span className="truncate">
                      {applyCompat.isSameBoard
                        ? 'Hardware Compatibility Notes'
                        : `Cross-Board Load: ${applyCompat.sourceBoardName} → ${applyCompat.targetBoardName}`}
                    </span>
                  </div>

                  <div className="space-y-1.5 leading-relaxed">
                    {applyCompat.canTransfer.length > 0 && (
                      <div className="space-y-0.5">
                        {applyCompat.canTransfer.map((item) => (
                          <div key={item} className="flex items-start gap-1.5 text-emerald-300/95">
                            <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />
                            <span>{item}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {applyCompat.adaptations.length > 0 && (
                      <div className="space-y-0.5">
                        {applyCompat.adaptations.map((item) => (
                          <div key={item} className="flex items-start gap-1.5 text-sky-200/90">
                            <Info className="mt-0.5 h-3 w-3 shrink-0 text-sky-400" />
                            <span>{item}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {applyCompat.cannotTransfer.length > 0 && (
                      <div className="space-y-0.5 border-t border-amber-500/20 pt-1.5">
                        {applyCompat.cannotTransfer.map((item) => (
                          <div key={item} className="flex items-start gap-1.5 text-amber-200/95">
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
                            <span>{item}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

            {/* Target Slot Picker */}
            <div className="mb-4">
              <div className="mb-1.5 text-xs font-medium text-zinc-300">Target Onboard Slot</div>
              <div
                ref={applySlotPill.containerRef}
                className={`relative grid gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 p-1 ${
                  maxProfiles === 1
                    ? 'grid-cols-1'
                    : maxProfiles === 2
                      ? 'grid-cols-2'
                      : maxProfiles === 3
                        ? 'grid-cols-3'
                        : 'grid-cols-4'
                }`}
              >
                <SlidingPill
                  rect={applySlotPill.rect}
                  className="rounded-lg bg-amber-500 shadow shadow-amber-500/25"
                />
                {availableSlots.map((slot) => {
                  const selected = applySlot === slot;
                  const nick = autoProfileConfig.profileNames[slot]?.trim();
                  return (
                    <button
                      key={slot}
                      type="button"
                      data-sliding-active={selected ? 'true' : undefined}
                      onClick={() => setApplySlot(slot)}
                      className={`relative z-10 flex flex-col items-center rounded-lg px-1.5 py-2 transition active:scale-95 ${
                        selected ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <span className="font-mono text-xs font-bold">P{slot + 1}</span>
                      <span
                        className={`mt-0.5 max-w-full truncate text-[9.5px] ${
                          selected ? 'font-semibold text-zinc-900/80' : 'text-zinc-500'
                        }`}
                      >
                        {nick || (activeProfile === slot ? 'Active' : `Slot ${slot + 1}`)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* What to Apply */}
            <div className="mb-4">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-300">What to Apply</span>
                <div className="flex items-center gap-2 text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      setIncludePerformance(true);
                      setIncludeRgb(true);
                      setIncludeKeymaps(true);
                      setIncludeSettings(true);
                    }}
                    className="font-medium text-amber-400/90 transition hover:text-amber-300"
                  >
                    Select All
                  </button>
                  <span className="text-zinc-700">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setIncludePerformance(false);
                      setIncludeRgb(false);
                      setIncludeKeymaps(false);
                      setIncludeSettings(false);
                      setFn1TargetSource('none');
                      setFn2TargetSource('none');
                      setSyncGamepad(false);
                    }}
                    className="font-medium text-zinc-400 transition hover:text-zinc-200"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {/* Hall & RT */}
                <div
                  className={`flex flex-col gap-2 rounded-xl border p-2.5 transition ${
                    includePerformance
                      ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950/75 text-zinc-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setIncludePerformance((v) => !v)}
                    className="flex items-start gap-2 text-left"
                  >
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                        includePerformance
                          ? 'border-amber-400 bg-amber-500 text-zinc-950'
                          : 'border-zinc-700 bg-zinc-900'
                      }`}
                    >
                      {includePerformance && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold leading-tight">Hall &amp; RT</div>
                      <div className="mt-0.5 text-[10px] text-zinc-400/90">Actuation, RT, DKS, SOCD</div>
                    </div>
                  </button>
                  {includePerformance && (
                    <StudioSelect
                      compact
                      value={performanceScope}
                      options={PERFORMANCE_SCOPE_OPTIONS}
                      onChange={setPerformanceScope}
                      ariaLabel="Hall & RT apply scope"
                      className="w-full"
                    />
                  )}
                </div>

                {/* RGB Lighting */}
                <div
                  className={`flex flex-col gap-2 rounded-xl border p-2.5 transition ${
                    includeRgb
                      ? 'border-sky-500/45 bg-sky-500/10 text-sky-200'
                      : 'border-zinc-800 bg-zinc-950/75 text-zinc-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setIncludeRgb((v) => !v)}
                    className="flex items-start gap-2 text-left"
                  >
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                        includeRgb
                          ? 'border-sky-400 bg-sky-500 text-zinc-950'
                          : 'border-zinc-700 bg-zinc-900'
                      }`}
                    >
                      {includeRgb && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold leading-tight">RGB Lighting</div>
                      <div className="mt-0.5 text-[10px] text-zinc-400/90">FX, Per-Key &amp; Side LED</div>
                    </div>
                  </button>
                  {includeRgb && (
                    <StudioSelect
                      compact
                      value={rgbScope}
                      options={RGB_SCOPE_OPTIONS}
                      onChange={setRgbScope}
                      ariaLabel="RGB Lighting apply scope"
                      className="w-full"
                    />
                  )}
                </div>

                {/* Base Keymap */}
                <div
                  className={`flex flex-col gap-2 rounded-xl border p-2.5 transition ${
                    includeKeymaps
                      ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-200'
                      : 'border-zinc-800 bg-zinc-950/75 text-zinc-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setIncludeKeymaps((v) => !v)}
                    className="flex items-start gap-2 text-left"
                  >
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                        includeKeymaps
                          ? 'border-emerald-400 bg-emerald-500 text-zinc-950'
                          : 'border-zinc-700 bg-zinc-900'
                      }`}
                    >
                      {includeKeymaps && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold leading-tight">Base Keymap</div>
                      <div className="mt-0.5 text-[10px] text-zinc-400/90">Base layer key bindings</div>
                    </div>
                  </button>
                  {includeKeymaps && (
                    <StudioSelect
                      compact
                      value={keymapScope}
                      options={KEYMAP_SCOPE_OPTIONS}
                      onChange={setKeymapScope}
                      ariaLabel="Base Keymap apply scope"
                      className="w-full"
                    />
                  )}
                </div>

                {/* Device Settings */}
                <div
                  className={`flex flex-col gap-2 rounded-xl border p-2.5 transition ${
                    includeSettings
                      ? 'border-violet-500/45 bg-violet-500/10 text-violet-200'
                      : 'border-zinc-800 bg-zinc-950/75 text-zinc-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setIncludeSettings((v) => !v)}
                    className="flex items-start gap-2 text-left"
                  >
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                        includeSettings
                          ? 'border-violet-400 bg-violet-500 text-zinc-950'
                          : 'border-zinc-700 bg-zinc-900'
                      }`}
                    >
                      {includeSettings && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold leading-tight">Device Settings</div>
                      <div className="mt-0.5 text-[10px] text-zinc-400/90">Polling, OS, Win Lock</div>
                    </div>
                  </button>
                  {includeSettings && (
                    <StudioSelect
                      compact
                      value={settingsScope}
                      options={SETTINGS_SCOPE_OPTIONS}
                      onChange={setSettingsScope}
                      ariaLabel="Device Settings apply scope"
                      className="w-full"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Options */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/75 px-3 py-2.5">
                <div>
                  <div className="text-xs font-medium text-zinc-200">
                    Sync P{applySlot + 1} nickname
                  </div>
                  <div className="text-[10.5px] text-zinc-500">
                    Sets label to &ldquo;{displayedApplyProfile.name.slice(0, 20)}&rdquo; in sidebar, tray &amp; Auto-Switch
                  </div>
                </div>
                <StudioSwitch
                  checked={syncNickname}
                  accent="amber"
                  label="Sync slot nickname"
                  onChange={() => setSyncNickname((v) => !v)}
                />
              </div>

              {displayedApplyProfile.gamepadProfile && (
                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/75 px-3 py-2.5">
                  <div>
                    <div className="text-xs font-medium text-zinc-200">
                      Sync Gamepad Mode slot
                    </div>
                    <div className="text-[10.5px] text-zinc-500">
                      Restores &ldquo;{displayedApplyProfile.gamepadProfile.presetName}&rdquo; to P{applySlot + 1}
                    </div>
                  </div>
                  <StudioSwitch
                    checked={syncGamepad}
                    accent="violet"
                    label="Sync Gamepad Mode slot"
                    onChange={() => setSyncGamepad((v) => !v)}
                  />
                </div>
              )}

              {/* Fn Layer Mapping (Source -> Target) */}
              {(() => {
                const hasFn1 = Object.keys(displayedApplyProfile.snapshot.keymaps?.fn1 ?? {}).length > 0;
                const hasFn2 = Object.keys(displayedApplyProfile.snapshot.keymaps?.fn2 ?? {}).length > 0;
                const fn1Options: StudioSelectOption<FnSourceChoice>[] = [
                  { value: 'none', label: "Don't overwrite", description: 'Keep target Fn1 layer unchanged' },
                  {
                    value: 'fn1',
                    label: 'Profile Fn1',
                    hint: hasFn1 ? undefined : 'Empty',
                    disabled: !hasFn1,
                  },
                  {
                    value: 'fn2',
                    label: 'Profile Fn2',
                    hint: hasFn2 ? undefined : 'Empty',
                    disabled: !hasFn2,
                  },
                ];
                const fn2Options: StudioSelectOption<FnSourceChoice>[] = [
                  { value: 'none', label: "Don't overwrite", description: 'Keep target Fn2 layer unchanged' },
                  {
                    value: 'fn2',
                    label: 'Profile Fn2',
                    hint: hasFn2 ? undefined : 'Empty',
                    disabled: !hasFn2,
                  },
                  {
                    value: 'fn1',
                    label: 'Profile Fn1',
                    hint: hasFn1 ? undefined : 'Empty',
                    disabled: !hasFn1,
                  },
                ];
                return (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/75 px-3 py-2.5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-medium text-zinc-200">Fn Layer Mapping</div>
                        <div className="text-[10.5px] text-zinc-500">
                          Route profile Fn layers to target {fnLayerCount === 1 ? 'Fn1' : 'Fn1 / Fn2'} (shared across slots)
                        </div>
                      </div>
                    </div>
                    <div className={`grid gap-2 ${fnLayerCount >= 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                      <div>
                        <div className="mb-1 font-mono text-[10px] font-semibold text-zinc-400">
                          Target Fn1 ←
                        </div>
                        <StudioSelect
                          compact
                          value={fn1TargetSource}
                          options={fn1Options}
                          onChange={setFn1TargetSource}
                          ariaLabel="Source layer for Target Fn1"
                          className="w-full"
                        />
                      </div>
                      {fnLayerCount >= 2 ? (
                        <div>
                          <div className="mb-1 font-mono text-[10px] font-semibold text-zinc-400">
                            Target Fn2 ←
                          </div>
                          <StudioSelect
                            compact
                            value={fn2TargetSource}
                            options={fn2Options}
                            onChange={setFn2TargetSource}
                            ariaLabel="Source layer for Target Fn2"
                            className="w-full"
                          />
                        </div>
                      ) : (
                        <div className="text-[10px] text-zinc-500">
                          Target keyboard only supports a single Fn1 layer.
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            <p className="mt-3.5 text-[10.5px] leading-relaxed text-zinc-500">
              Only changed Hall, keymap &amp; RGB fields are written to flash (~1–2 s). Automatic Game Switching stays on instant onboard {maxProfiles === 1 ? 'P1' : `P1–P${maxProfiles}`} switching.
            </p>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApplyTargetProfile(null)}
                className="rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100 active:scale-95"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !hasAnyApplySelection}
                onClick={() => void handleConfirmApply()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400 active:scale-95 disabled:opacity-40"
              >
                {busy ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {busyTask || 'Flashing…'}
                  </>
                ) : (
                  <>
                    <Layers className="h-3.5 w-3.5" />
                    Flash to P{applySlot + 1}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* Share Modal (fallback when clipboard isn't available directly) */}
      {shareModalPresence.mounted &&
        displayedShareProfile &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm ${
              shareModalPresence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
            }`}
            onPointerDown={(e) => {
              backdropPointerDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget && backdropPointerDownRef.current) {
                setShareProfile(null);
              }
              backdropPointerDownRef.current = false;
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-md rounded-2xl border border-zinc-800 bg-[#0d1017] p-5 shadow-2xl ${
                shareModalPresence.exiting ? 'animate-modal-out' : 'animate-modal-in'
              }`}
            >
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Share2 className="h-4 w-4 text-sky-400" />
                  <h3 className="truncate text-sm font-semibold text-zinc-100">
                    Share "{displayedShareProfile.name}"
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShareProfile(null)}
                  className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <textarea
                readOnly
                rows={4}
                value={shareCode}
                onFocus={(e) => e.currentTarget.select()}
                className="mb-3 w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] text-zinc-300 outline-none"
              />

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void onExportProfile(displayedShareProfile.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 active:scale-95"
                >
                  <Download className="h-3.5 w-3.5" /> Download JSON
                </button>

                <button
                  type="button"
                  disabled={!shareCode}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(shareCode);
                      setShareCodeCopied(true);
                      onNotify(`Copied share code for "${displayedShareProfile.name}"`);
                    } catch {
                      // user can still copy from selected textarea
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95 disabled:opacity-40"
                >
                  {shareCodeCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {shareCodeCopied ? 'Copied!' : 'Copy Share Code'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Import Profile Modal (Share Code OR JSON File) */}
      {importModalPresence.mounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm ${
              importModalPresence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
            }`}
            onPointerDown={(e) => {
              backdropPointerDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget && backdropPointerDownRef.current) {
                setImportOpen(false);
              }
              backdropPointerDownRef.current = false;
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-800 bg-[#0d1017] p-5 shadow-2xl ${
                importModalPresence.exiting ? 'animate-modal-out' : 'animate-modal-in'
              }`}
            >
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FolderPlus className="h-4 w-4 text-sky-400" />
                  <h3 className="text-sm font-semibold text-zinc-100">Import Profile</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* File Drop Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setImportDragActive(true);
                }}
                onDragLeave={() => setImportDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setImportDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleImportFile(file);
                }}
                className={`mb-3 flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-4 text-center transition ${
                  importDragActive
                    ? 'border-sky-400 bg-sky-500/10'
                    : 'border-zinc-700/80 bg-zinc-950/60 hover:border-zinc-600'
                }`}
              >
                <input
                  ref={importFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleImportFile(file);
                    e.target.value = '';
                  }}
                />
                <p className="text-xs text-zinc-300">
                  Drop a Gauss profile <span className="font-mono text-sky-300">.json</span> file here, or{' '}
                  <button
                    type="button"
                    onClick={() => importFileInputRef.current?.click()}
                    className="font-semibold text-amber-400 underline-offset-2 hover:underline"
                  >
                    browse files
                  </button>
                </p>
              </div>

              {/* Or Paste Share Code */}
              <div className="mb-3">
                <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                  Or paste a Share Code (<span className="font-mono">GAUSS-PROF1:...</span>) or JSON
                </label>
                <textarea
                  rows={3}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="GAUSS-PROF1:..."
                  className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] text-zinc-200 placeholder-zinc-600 outline-none focus:border-sky-400/70"
                />
              </div>

              {importError && (
                <div className="animate-panel-in mb-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {importError}
                </div>
              )}

              {/* Live Preview of Decoded Profile */}
              {importPreview && importPreviewSummary && importPreviewCompat && (
                <div className="animate-panel-in mb-4 rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5">
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            importPreview.customColor
                              ? ''
                              : (ACCENT_STYLES[importPreview.color] ?? ACCENT_STYLES.amber).dot
                          }`}
                          style={
                            importPreview.customColor
                              ? { backgroundColor: importPreview.customColor }
                              : undefined
                          }
                        />
                        <div className="truncate text-xs font-semibold text-zinc-100">
                          {importPreview.name}
                        </div>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-zinc-400">
                        {importPreview.author && <span>by {importPreview.author}</span>}
                        <span className="font-mono text-zinc-500">
                          {importPreviewCompat.sourceBoardName}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium ${
                        importPreviewCompat.isSameBoard
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                          : 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                      }`}
                    >
                      {importPreviewCompat.isSameBoard
                        ? 'Same Board'
                        : `Cross-Board · ${importPreviewCompat.matchedCount}/${importPreviewCompat.targetTotalKeys} keys`}
                    </span>
                  </div>

                  {importPreview.notes && (
                    <p className="mb-2 line-clamp-2 text-[11px] leading-relaxed text-zinc-400">
                      {importPreview.notes}
                    </p>
                  )}

                  {importPreview.tags.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1">
                      {importPreview.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 text-[10px] text-zinc-300"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5 border-t border-zinc-800/70 pt-2 font-mono text-[10px]">
                    <span className="rounded-lg border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 text-zinc-300">
                      Act {importPreviewSummary.actuationLabel}
                    </span>
                    <span className="rounded-lg border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 text-sky-300">
                      {importPreviewSummary.pollingShort}
                    </span>
                    {importPreviewSummary.rtCount > 0 && (
                      <span className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                        RT {importPreviewSummary.rtCount === importPreviewSummary.totalKeys ? 'All' : `${importPreviewSummary.rtCount}k`}
                      </span>
                    )}
                    {importPreviewSummary.socdCount > 0 && (
                      <span className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-amber-300">
                        SOCD {importPreviewSummary.socdCount}
                      </span>
                    )}
                    {importPreviewSummary.dksCount > 0 && (
                      <span className="rounded-lg border border-violet-500/35 bg-violet-500/10 px-2 py-0.5 text-violet-300">
                        DKS {importPreviewSummary.dksCount}
                      </span>
                    )}
                    {importPreviewSummary.modTapCount > 0 && (
                      <span className="rounded-lg border border-teal-500/35 bg-teal-500/10 px-2 py-0.5 text-teal-300">
                        MT {importPreviewSummary.modTapCount}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 text-zinc-400">
                      {!importPreviewSummary.ledOff && (
                        <span
                          className="h-2 w-2 rounded-full border border-white/25"
                          style={{ backgroundColor: importPreviewSummary.rgbHex }}
                        />
                      )}
                      {importPreviewSummary.rgbLabel}
                    </span>
                    {importPreviewSummary.hasGamepad && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-purple-500/40 bg-purple-500/15 px-2 py-0.5 text-purple-300">
                        <Gamepad2 className="h-2.5 w-2.5" />
                        Gamepad
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-600"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!importPreview || busy}
                  onClick={() => {
                    if (!importPreview) return;
                    onImportProfile(importPreview);
                    setImportOpen(false);
                  }}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-100 transition hover:border-amber-400 active:scale-95 disabled:opacity-40"
                >
                  Save to Library
                </button>
                <button
                  type="button"
                  disabled={!importPreview || busy}
                  onClick={() => {
                    if (!importPreview) return;
                    const saved = onImportProfile(importPreview);
                    setImportOpen(false);
                    openApplyModal(saved);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95 disabled:opacity-40"
                >
                  <Layers className="h-3.5 w-3.5" /> Save &amp; Flash…
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
