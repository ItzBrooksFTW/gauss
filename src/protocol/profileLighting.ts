import { hasNativeBackend, nativeProfileLighting } from './desktopHid';
import {
  buildStaticPerKeyMap,
  buildUniformPerKeyMap,
  type IndicatorLayoutKey,
  type ProfileIndicatorConfig,
} from './profileIndicator';
import { encodeRgbArgs } from './rongyuan/packets';
import type { RongyuanBoardProfile } from './rongyuan/types';
import type { KeyboardSnapshot, KeyboardTransport, RgbSettings } from './types';

export type Lighting = Pick<KeyboardSnapshot, 'rgb' | 'sideRgb' | 'perKeyRgb'> & {
  ledPowerOff: boolean;
};

export interface ProfileLighting {
  enabled: boolean;
  slots: Record<number, Lighting>;
}

export function captureLighting(snap: KeyboardSnapshot, indicator?: ProfileIndicatorConfig): Lighting {
  const { rgb, sideRgb, perKeyRgb, settings } = snap;
  // The indicator can emulate Static and Off with a painted background. Save the user's intent.
  const overlay = indicator?.enabled && rgb.mode === 13 && !settings.ledPowerOff;
  const origin = overlay ? indicator.backgroundOrigin : undefined;
  return structuredClone({
    rgb: origin && origin.kind !== 'perKeyCustom' ? origin.rgb : rgb,
    ledPowerOff: origin?.kind === 'off' ? origin.ledPowerOff : settings.ledPowerOff,
    perKeyRgb: overlay && indicator.savedPerKeyCustom ? indicator.savedPerKeyCustom : perKeyRgb,
    sideRgb,
  });
}

export function indicatorForLighting(cfg: ProfileIndicatorConfig, saved: Lighting): ProfileIndicatorConfig {
  const { rgb, perKeyRgb, ledPowerOff } = saved;
  const backgroundOrigin: ProfileIndicatorConfig['backgroundOrigin'] = ledPowerOff || rgb.mode === 0
    ? { kind: 'off', rgb, ledPowerOff }
    : rgb.mode === 1 ? { kind: 'staticColor', rgb } : { kind: 'perKeyCustom' };
  return { ...cfg, backgroundOrigin, savedPerKeyCustom: perKeyRgb };
}

export function toggleLighting(store: ProfileLighting, snap: KeyboardSnapshot, base: Lighting): ProfileLighting {
  if (store.enabled) return { ...store, enabled: false };
  // Screen Sync and Music Bars need a host. Never save them as standalone effects.
  if (base.rgb.mode === 21 || base.rgb.mode === 22) return { ...store, enabled: true };
  // Seed untouched slots before the first edit changes the board's shared lighting.
  const slots = { ...store.slots };
  for (let i = 0; i < Math.min(4, snap.info.capabilities?.maxProfiles ?? 4); i++) {
    slots[i] ??= base;
  }
  return { enabled: true, slots };
}

export function rgbSettingsDiffer(a: RgbSettings, b: RgbSettings) {
  return (
    a.mode !== b.mode || a.brightness !== b.brightness || a.speed !== b.speed ||
    a.colorPreset !== b.colorPreset || a.direction !== b.direction ||
    a.r !== b.r || a.g !== b.g || a.b !== b.b
  );
}

export function colorsDiffer(a: Lighting['perKeyRgb'], b: Lighting['perKeyRgb']) {
  return Object.entries(a).some(([key, color]) => {
    const next = b[Number(key)];
    return next && (next.r !== color.r || next.g !== color.g || next.b !== color.b);
  });
}

export async function restoreProfileLighting(
  transport: KeyboardTransport,
  current: KeyboardSnapshot,
  saved: Lighting
): Promise<KeyboardSnapshot> {
  const { capabilities } = current.info;
  const { ledPowerOff, rgb } = saved;
  let { perKeyRgb, sideRgb } = current;
  if (rgb.mode === 13 && capabilities?.supportsPerKeyRgb === false) return current;
  if (current.settings.ledPowerOff !== ledPowerOff) {
    await transport.setPowerFlags(ledPowerOff, current.settings.winLock);
  }
  // Gauss reads picture 0. Leave the other onboard pictures intact.
  if (rgb.mode === 13 && rgb.direction === 0 && colorsDiffer(perKeyRgb, saved.perKeyRgb)) {
    perKeyRgb = { ...current.perKeyRgb };
    for (const key of Object.keys(perKeyRgb).map(Number)) {
      if (saved.perKeyRgb[key]) perKeyRgb[key] = saved.perKeyRgb[key];
    }
    await transport.writePerKeyRgb(perKeyRgb, 0);
  }
  if (rgbSettingsDiffer(current.rgb, rgb)) await transport.setRgb(rgb);
  if (capabilities?.supportsSideLed && transport.setSideRgb && sideRgb && saved.sideRgb &&
      rgbSettingsDiffer(sideRgb, saved.sideRgb)) {
    sideRgb = saved.sideRgb;
    await transport.setSideRgb(sideRgb);
  }
  return { ...current, rgb, perKeyRgb, sideRgb, settings: { ...current.settings, ledPowerOff } };
}

const storageKey = (id: number) => `gauss-profile-lighting-v1:${id}`;

// Reuse the board's RGB encoder so background switching uses the same palette and white limit.
export function nativeLightingData(
  store: ProfileLighting,
  transport: KeyboardTransport,
  snap: KeyboardSnapshot,
  keys: readonly IndicatorLayoutKey[]
) {
  const board = (transport as { profile?: RongyuanBoardProfile }).profile;
  const encode = (rgb: RgbSettings) => board
    ? encodeRgbArgs(rgb, board.rgbConstants)
    : [rgb.mode, rgb.speed, rgb.brightness, (rgb.direction << 4) | rgb.colorPreset, rgb.r, rgb.g, rgb.b];
  const slots = Object.fromEntries(Object.entries(store.slots).map(([id, slot]) => {
    const { rgb, sideRgb, ledPowerOff } = slot;
    const indicatorBase = ledPowerOff || rgb.mode === 0
      ? buildUniformPerKeyMap({ r: 0, g: 0, b: 0 }, keys)
      : rgb.mode === 1 ? buildStaticPerKeyMap(rgb, keys, snap.info.capabilities?.rgbCommonColor) : undefined;
    return [id, {
      ...slot, wire: encode(rgb), sideWire: sideRgb && encode(sideRgb), indicatorBase,
      indicatorWire: encode({ ...rgb, mode: 13, direction: 0, brightness: rgb.mode === 13 ? rgb.brightness : rgb.brightness || 3 }),
    }];
  }));
  return { enabled: store.enabled, slots, classO8: !!board?.capabilities.classO8 };
}

let pending = Promise.resolve();
export async function loadLighting(id: number, demo: boolean): Promise<ProfileLighting> {
  const empty = { enabled: false, slots: {} };
  if (demo) return empty;
  await pending;
  let raw: unknown;
  if (hasNativeBackend()) raw = await nativeProfileLighting(id).catch(() => null);
  raw ??= JSON.parse(localStorage.getItem(storageKey(id)) ?? 'null');
  const data = raw as ProfileLighting | null;
  if (!data?.slots || typeof data.enabled !== 'boolean') return empty;
  const slots: ProfileLighting['slots'] = {};
  for (const [index, slot] of Object.entries(data.slots)) {
    if (!/^[0-3]$/.test(index) || !slot?.rgb || !slot.perKeyRgb || typeof slot.ledPowerOff !== 'boolean') continue;
    const { rgb, sideRgb, perKeyRgb, ledPowerOff } = slot;
    if (rgb.mode === 21 || rgb.mode === 22) continue;
    slots[Number(index)] = { rgb, sideRgb, perKeyRgb, ledPowerOff };
  }
  return { enabled: data.enabled, slots };
}

export function saveLighting(
  store: ProfileLighting,
  transport: KeyboardTransport,
  snap: KeyboardSnapshot,
  keys: readonly IndicatorLayoutKey[]
) {
  if (transport.isSimulator) return Promise.resolve();
  const id = snap.info.deviceId;
  const native = hasNativeBackend() && nativeLightingData(store, transport, snap, keys);
  const write = pending.then(async () => {
    if (native) await nativeProfileLighting(id, native);
    localStorage.setItem(storageKey(id), JSON.stringify(store));
  });
  pending = write.catch(() => {});
  return write;
}
