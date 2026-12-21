import type { KeyboardSnapshot, KeyboardTransport, RgbSettings } from './types';

export function rgbSettingsDiffer(a: RgbSettings, b: RgbSettings) {
  return (
    a.mode !== b.mode || a.brightness !== b.brightness || a.speed !== b.speed ||
    a.colorPreset !== b.colorPreset || a.direction !== b.direction ||
    a.r !== b.r || a.g !== b.g || a.b !== b.b
  );
}

/** Restore only lighting. Never flash the rest of the library profile on a slot change. */
export async function restoreProfileLighting(
  transport: KeyboardTransport,
  current: KeyboardSnapshot,
  saved: KeyboardSnapshot
): Promise<KeyboardSnapshot> {
  if (saved.info.deviceId !== current.info.deviceId) return current;
  const { capabilities } = current.info;
  const { ledPowerOff } = saved.settings;
  const rgb = saved.rgb;
  let { perKeyRgb, sideRgb } = current;

  if (rgb.mode === 13 && capabilities?.supportsPerKeyRgb === false) return current;
  if (current.settings.ledPowerOff !== ledPowerOff) {
    await transport.setPowerFlags(ledPowerOff, current.settings.winLock);
  }

  // Full snapshots read user picture 0. Only compare and update mapped LEDs in that slot.
  if (rgb.mode === 13 && rgb.direction === 0) {
    for (const [key, color] of Object.entries(current.perKeyRgb)) {
      const next = saved.perKeyRgb[Number(key)];
      if (!next || (next.r === color.r && next.g === color.g && next.b === color.b)) continue;
      if (perKeyRgb === current.perKeyRgb) perKeyRgb = { ...perKeyRgb };
      perKeyRgb[Number(key)] = next;
    }
    if (perKeyRgb !== current.perKeyRgb) await transport.writePerKeyRgb(perKeyRgb, 0);
  }
  if (rgbSettingsDiffer(current.rgb, rgb)) await transport.setRgb(rgb);
  if (
    capabilities?.supportsSideLed && transport.setSideRgb && sideRgb && saved.sideRgb &&
    rgbSettingsDiffer(sideRgb, saved.sideRgb)
  ) {
    sideRgb = saved.sideRgb;
    await transport.setSideRgb(sideRgb);
  }
  return { ...current, rgb, perKeyRgb, sideRgb, settings: { ...current.settings, ledPowerOff } };
}
