import type { BoardLayoutDef } from '../data/ukIsoLayout';
import { buildGamepadPreset } from '../components/GamepadPanel';
import type {
  AutoProfileConfig,
  GamepadHotkey,
  GamepadProfileSlot,
  GamepadSettingsConfig,
  GamepadStore,
} from './desktopHid';
import { captureLightingLayoutFromBoard, type LightingGalleryStore } from './lightingGallery';
import { makeDefaultProfileIndicatorConfig, type ProfileIndicatorConfig } from './profileIndicator';
import type {
  LocalProfile,
  LocalProfileLibrary,
  ProfileSlotBindings,
} from './profileLibrary';
import type { KeyHallConfig, KeyboardSnapshot, RgbColor } from './types';

export interface DemoSandboxState {
  profileLibrary: LocalProfileLibrary;
  autoProfileConfig: AutoProfileConfig;
  lightingGallery: LightingGalleryStore;
  profileIndicator: ProfileIndicatorConfig;
  gamepadStore: GamepadStore;
  knobFilter: {
    enabled: boolean;
    windowMs: number;
  };
  gamepadPrefs: {
    hotkey: GamepadHotkey | null;
    osdEnabled: boolean;
    chimeEnabled: boolean;
  };
}

const WASD_DOM_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);

function findBoardIndicesByDomCode(boardLayout: BoardLayoutDef): {
  wasd: Set<number>;
  keyA: number | null;
  keyD: number | null;
  arrows: Set<number>;
  fnRow: Set<number>;
} {
  const wasd = new Set<number>();
  const arrows = new Set<number>();
  const fnRow = new Set<number>();
  let keyA: number | null = null;
  let keyD: number | null = null;

  for (const k of boardLayout.keys) {
    if (k.domCode && WASD_DOM_CODES.has(k.domCode)) wasd.add(k.keyIdx);
    if (k.domCode === 'KeyA') keyA = k.keyIdx;
    if (k.domCode === 'KeyD') keyD = k.keyIdx;
    if (k.category === 'nav') arrows.add(k.keyIdx);
    if (k.category === 'fn') fnRow.add(k.keyIdx);
  }
  return { wasd, keyA, keyD, arrows, fnRow };
}

function makeGamepadConfigFromPreset(
  preset: 'movement' | 'racing' | 'dualstick',
  baseKeymap: Record<number, number>,
  boardLayout: BoardLayoutDef,
  slots?: KeyboardSnapshot['slots']
): { presetName: string; config: GamepadSettingsConfig } {
  const def = buildGamepadPreset(preset, baseKeymap, boardLayout, slots);
  return {
    presetName: def.label,
    config: {
      suppressKeys: true,
      deadzoneMm: 0.15,
      maxTravelMm: 3.3,
      buttonThresholdMm: 1.2,
      curveGamma: def.curveGamma,
      circularClamp: true,
      stickSocdMode: 'classic',
      bindings: def.bindings,
    },
  };
}

function cloneSnapWithOverrides(
  base: KeyboardSnapshot,
  opts: {
    profileSlot: number;
    mutateKey?: (cfg: KeyHallConfig) => KeyHallConfig;
    rgb?: Partial<KeyboardSnapshot['rgb']>;
    perKeyRgb?: Record<number, RgbColor>;
  }
): KeyboardSnapshot {
  const next = structuredClone(base);
  next.settings.profile = opts.profileSlot;
  if (opts.mutateKey) {
    const updated: Record<number, KeyHallConfig> = {};
    for (const [k, cfg] of Object.entries(next.keys)) {
      updated[Number(k)] = opts.mutateKey({ ...cfg });
    }
    next.keys = updated;
  }
  if (opts.rgb) {
    next.rgb = { ...next.rgb, ...opts.rgb };
  }
  if (opts.perKeyRgb) {
    next.perKeyRgb = opts.perKeyRgb;
  }
  return next;
}

function buildDemoPerKeyMap(
  boardLayout: BoardLayoutDef,
  paint: (keyIdx: number, category: string, domCode?: string) => RgbColor
): Record<number, RgbColor> {
  const out: Record<number, RgbColor> = {};
  for (const k of boardLayout.keys) {
    out[k.keyIdx] = paint(k.keyIdx, k.category, k.domCode);
  }
  return out;
}

/**
 * Builds a completely self-contained, in-memory Demo Mode sandbox tailored to the
 * active demo keyboard's layout and capabilities. Never reads or writes real user storage.
 */
export function createDemoSandboxState(
  snapshot: KeyboardSnapshot,
  boardLayout: BoardLayoutDef
): DemoSandboxState {
  const now = Date.now();
  const unitsPerMm = snapshot.info.travelMultiplier || 200;
  const maxProfiles = Math.max(1, Math.min(4, snapshot.info.capabilities?.maxProfiles ?? 4));
  const supportsSnapKey = snapshot.info.capabilities?.supportsSnapKey !== false;
  const { wasd, keyA, keyD } = findBoardIndicesByDomCode(boardLayout);

  const u = (mm: number) => Math.max(1, Math.round(mm * unitsPerMm));

  // Gamepad presets tailored to this demo board's layout
  const movementGp = makeGamepadConfigFromPreset(
    'movement',
    snapshot.keymaps.base,
    boardLayout,
    snapshot.slots
  );
  const racingGp = makeGamepadConfigFromPreset(
    'racing',
    snapshot.keymaps.base,
    boardLayout,
    snapshot.slots
  );

  const racingProfileSlot: GamepadProfileSlot = {
    presetName: racingGp.presetName,
    enabled: true,
    config: { ...racingGp.config, bindings: racingGp.config.bindings.map((b) => ({ ...b })) },
  };

  const fpsPerKey = buildDemoPerKeyMap(boardLayout, (idx, cat) => {
    if (wasd.has(idx)) return { r: 245, g: 158, b: 11 };
    if (cat === 'nav') return { r: 56, g: 189, b: 248 };
    return { r: 24, g: 28, b: 38 };
  });

  const tacPerKey = buildDemoPerKeyMap(boardLayout, (idx, cat) => {
    if (idx === keyA || idx === keyD) return { r: 244, g: 63, b: 94 };
    if (wasd.has(idx)) return { r: 251, g: 146, b: 60 };
    if (cat === 'fn') return { r: 30, g: 41, b: 59 };
    return { r: 20, g: 24, b: 34 };
  });

  const racingPerKey = buildDemoPerKeyMap(boardLayout, (idx, cat) => {
    if (wasd.has(idx)) return { r: 14, g: 165, b: 233 };
    if (cat === 'mod') return { r: 99, g: 102, b: 241 };
    return { r: 17, g: 24, b: 39 };
  });

  const typingPerKey = buildDemoPerKeyMap(boardLayout, (_idx, cat) => {
    if (cat === 'mod' || cat === 'fn') return { r: 16, g: 185, b: 129 };
    return { r: 217, g: 249, b: 157 };
  });

  const fpsSnap = cloneSnapWithOverrides(snapshot, {
    profileSlot: 0,
    mutateKey: (cfg) => {
      if (wasd.has(cfg.keyIdx)) {
        return {
          ...cfg,
          actuationUnits: u(0.3),
          releaseUnits: u(0.3),
          rtEnabled: true,
          rtPressUnits: u(0.15),
          rtReleaseUnits: u(0.15),
          mode: 0,
          socdPartnerIdx: 0xff,
        };
      }
      return {
        ...cfg,
        actuationUnits: u(1.4),
        releaseUnits: u(1.4),
        rtEnabled: false,
        mode: 0,
        socdPartnerIdx: 0xff,
      };
    },
    rgb: { mode: 13, brightness: 3, speed: 2, colorPreset: 8, r: 245, g: 158, b: 11 },
    perKeyRgb: fpsPerKey,
  });

  const tacSnap = cloneSnapWithOverrides(snapshot, {
    profileSlot: Math.min(1, maxProfiles - 1),
    mutateKey: (cfg) => {
      const isStrafe = supportsSnapKey && keyA !== null && keyD !== null && (cfg.keyIdx === keyA || cfg.keyIdx === keyD);
      if (wasd.has(cfg.keyIdx)) {
        return {
          ...cfg,
          actuationUnits: u(0.25),
          releaseUnits: u(0.25),
          rtEnabled: true,
          rtPressUnits: u(0.1),
          rtReleaseUnits: u(0.1),
          mode: isStrafe ? 7 : 0,
          socdPartnerIdx: isStrafe ? (cfg.keyIdx === keyA ? keyD! : keyA!) : 0xff,
        };
      }
      return {
        ...cfg,
        actuationUnits: u(1.2),
        releaseUnits: u(1.2),
        rtEnabled: false,
        mode: 0,
        socdPartnerIdx: 0xff,
      };
    },
    rgb: { mode: 13, brightness: 3, speed: 2, colorPreset: 8, r: 244, g: 63, b: 94 },
    perKeyRgb: tacPerKey,
  });

  const racingSnap = cloneSnapWithOverrides(snapshot, {
    profileSlot: Math.min(2, maxProfiles - 1),
    mutateKey: (cfg) => ({
      ...cfg,
      actuationUnits: wasd.has(cfg.keyIdx) ? u(0.4) : u(1.8),
      releaseUnits: wasd.has(cfg.keyIdx) ? u(0.4) : u(1.8),
      rtEnabled: false,
      mode: 0,
      socdPartnerIdx: 0xff,
    }),
    rgb: { mode: 13, brightness: 3, speed: 3, colorPreset: 8, r: 14, g: 165, b: 233 },
    perKeyRgb: racingPerKey,
  });

  const typingSnap = cloneSnapWithOverrides(snapshot, {
    profileSlot: Math.min(3, maxProfiles - 1),
    mutateKey: (cfg) => ({
      ...cfg,
      actuationUnits: u(2.0),
      releaseUnits: u(2.0),
      rtEnabled: false,
      mode: 0,
      socdPartnerIdx: 0xff,
    }),
    rgb: { mode: 2, brightness: 3, speed: 1, colorPreset: 8, r: 16, g: 185, b: 129 },
    perKeyRgb: typingPerKey,
  });

  const demoProfiles: LocalProfile[] = [
    {
      id: 'demo-prof-fps',
      name: 'FPS · Rapid Trigger',
      author: 'Gauss Demo',
      notes: 'Ultra-light 0.30 mm actuation with 0.15 mm Rapid Trigger on WASD for fast movement.',
      tags: ['FPS'],
      color: 'amber',
      createdAt: now - 3_600_000 * 4,
      updatedAt: now - 3_600_000 * 4,
      schemaVersion: 1,
      snapshot: fpsSnap,
    },
    {
      id: 'demo-prof-tac',
      name: 'Tac-Shooter · SOCD',
      author: 'Gauss Demo',
      notes: '0.25 mm actuation with Rapid Trigger and A/D Snap Key (SOCD) counter-strafing.',
      tags: ['Tac-Shooter', 'FPS'],
      color: 'rose',
      createdAt: now - 3_600_000 * 3,
      updatedAt: now - 3_600_000 * 3,
      schemaVersion: 1,
      snapshot: tacSnap,
    },
    {
      id: 'demo-prof-racing',
      name: 'Racing · Analog Gamepad',
      author: 'Gauss Demo',
      notes: 'Progressive analog throttle/brake/steering curve paired with virtual Xbox 360 Racing preset.',
      tags: ['Racing'],
      color: 'sky',
      createdAt: now - 3_600_000 * 2,
      updatedAt: now - 3_600_000 * 2,
      schemaVersion: 1,
      snapshot: racingSnap,
      gamepadProfile: racingProfileSlot,
    },
    {
      id: 'demo-prof-typing',
      name: 'Typing · Deep Actuation',
      author: 'Gauss Demo',
      notes: 'Comfortable 2.00 mm actuation with Rapid Trigger disabled to prevent accidental typos.',
      tags: ['Typing', 'Work'],
      color: 'emerald',
      createdAt: now - 3_600_000,
      updatedAt: now - 3_600_000,
      schemaVersion: 1,
      snapshot: typingSnap,
    },
  ];

  const slotBindings: ProfileSlotBindings = [
    demoProfiles[0].id,
    maxProfiles >= 2 ? demoProfiles[1].id : null,
    maxProfiles >= 3 ? demoProfiles[2].id : null,
    maxProfiles >= 4 ? demoProfiles[3].id : null,
  ];

  const profileLibrary: LocalProfileLibrary = {
    version: 1,
    profiles: demoProfiles,
    slotBindings: snapshot.info.deviceId === 2704 ? slotBindings : [null, null, null, null],
    slotBindingsByDevice: {
      [snapshot.info.deviceId]: slotBindings,
    },
  };

  const autoProfileConfig: AutoProfileConfig = {
    enabled: true,
    fallback: { mode: 'previous' },
    debounceMs: 350,
    osdEnabled: true,
    profileNames: ['FPS', 'Tac-Shooter', 'Racing', 'Typing'],
    rules: [
      {
        id: 'demo-rule-cs2',
        name: 'Counter-Strike 2',
        matchType: 'exeName',
        pattern: 'cs2.exe',
        profile: 0,
        enabled: true,
      },
      {
        id: 'demo-rule-valorant',
        name: 'VALORANT',
        matchType: 'exeName',
        pattern: 'VALORANT-Win64-Shipping.exe',
        profile: Math.min(1, maxProfiles - 1),
        enabled: true,
      },
      {
        id: 'demo-rule-forza',
        name: 'Forza Horizon 5',
        matchType: 'exeName',
        pattern: 'ForzaHorizon5.exe',
        profile: Math.min(2, maxProfiles - 1),
        enabled: true,
      },
    ],
  };

  const lightingGallery: LightingGalleryStore = {
    version: 1,
    items: [
      captureLightingLayoutFromBoard(fpsPerKey, boardLayout, {
        id: 'demo-light-amber-fps',
        name: 'Amber FPS Focus',
        author: 'Gauss Demo',
        notes: 'High-contrast amber WASD with cool sky navigation cluster.',
        tags: ['FPS', 'Minimal'],
        createdAt: now - 7_200_000,
      }),
      captureLightingLayoutFromBoard(racingPerKey, boardLayout, {
        id: 'demo-light-cyber-drift',
        name: 'Cyber Drift',
        author: 'Gauss Demo',
        notes: 'Sky-blue driving controls with indigo modifier highlights.',
        tags: ['Racing', 'Cool'],
        createdAt: now - 3_600_000,
      }),
    ],
  };

  const makeMovementSlot = (): GamepadProfileSlot => ({
    presetName: movementGp.presetName,
    enabled: false,
    config: { ...movementGp.config, bindings: movementGp.config.bindings.map((b) => ({ ...b })) },
  });

  const gamepadStore: GamepadStore = {
    version: 2,
    scope: 'perProfile',
    shared: {
      presetName: movementGp.presetName,
      config: { ...movementGp.config, bindings: movementGp.config.bindings.map((b) => ({ ...b })) },
    },
    profiles: [
      makeMovementSlot(),
      makeMovementSlot(),
      racingProfileSlot,
      makeMovementSlot(),
    ],
  };

  return {
    profileLibrary,
    autoProfileConfig,
    lightingGallery,
    profileIndicator: makeDefaultProfileIndicatorConfig(),
    gamepadStore,
    knobFilter: {
      enabled: false,
      windowMs: 30,
    },
    gamepadPrefs: {
      hotkey: null,
      osdEnabled: true,
      chimeEnabled: true,
    },
  };
}
