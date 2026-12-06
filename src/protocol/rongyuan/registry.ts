import { AKKO_5087V5_HE_3900 } from './profiles/akko-5087v5-he-3900';
import { EXPERIMENTAL_RY5088_SUMMARY } from './profiles/experimental-summary';
import type {
  BoardFormFactor,
  BoardPhysicalStandard,
  RongyuanBoardProfile,
  RongyuanCatalogSummary,
} from './types';

export const MOD007_PROVEN_DEV_ID = 2704;
export const MOD007_VID = 0x3151;
export const MOD007_PID = 0x5029;

export const EXPERIMENTAL_RONGYUAN_STORAGE_KEY = 'gauss-experimental-rongyuan-v1';

export const STAGED_RONGYUAN_PROFILES: readonly RongyuanBoardProfile[] = [AKKO_5087V5_HE_3900];

const STAGED_BY_ID = new Map<number, RongyuanBoardProfile>(
  STAGED_RONGYUAN_PROFILES.map((p) => [p.id, p])
);

const EXPERIMENTAL_SUMMARY_BY_ID = new Map<number, RongyuanCatalogSummary>(
  EXPERIMENTAL_RY5088_SUMMARY.map((s) => [s.id, s])
);

let cachedExperimentalById: Map<number, RongyuanBoardProfile> | null = null;
const experimentalListeners = new Set<(enabled: boolean) => void>();

export function getExperimentalRongyuanEnabled(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(EXPERIMENTAL_RONGYUAN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setExperimentalRongyuanEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(EXPERIMENTAL_RONGYUAN_STORAGE_KEY, enabled ? '1' : '0');
    }
  } catch {
    // ignore storage errors
  }
  for (const cb of experimentalListeners) {
    try {
      cb(enabled);
    } catch {
      // ignore
    }
  }
}

export function subscribeExperimentalRongyuan(cb: (enabled: boolean) => void): () => void {
  experimentalListeners.add(cb);
  return () => experimentalListeners.delete(cb);
}

export function getExperimentalBoardCount(): number {
  return EXPERIMENTAL_RY5088_SUMMARY.length;
}

function inferStagedPhysicalLayout(p: RongyuanBoardProfile): BoardPhysicalStandard {
  if (/uk|iso/i.test(p.keyLayout)) return 'iso';
  if (/jp|FUN60B/i.test(p.keyLayout)) return 'jis';
  let has64 = false;
  let has31 = false;
  for (let i = 0; i + 3 < p.defaultMatrix.length; i += 4) {
    if (p.defaultMatrix[i] === 0 && p.defaultMatrix[i + 1] === 0 && p.defaultMatrix[i + 3] === 0) {
      if (p.defaultMatrix[i + 2] === 0x64) has64 = true;
      if (p.defaultMatrix[i + 2] === 0x31) has31 = true;
    }
  }
  return has64 && !has31 ? 'iso' : 'ansi';
}

function inferStagedFormFactor(keyLayout: string): BoardFormFactor {
  if (/5087|M3V5/i.test(keyLayout)) return 'TKL';
  if (/61_/i.test(keyLayout)) return '60%';
  if (/68_|69_|KF105/i.test(keyLayout)) return '65%';
  if (/98_/i.test(keyLayout)) return '98%';
  if (/102|108_/i.test(keyLayout)) return '100%';
  return '75%';
}

export function getStagedBoardSummaries(): RongyuanCatalogSummary[] {
  return STAGED_RONGYUAN_PROFILES.map((p) => ({
    id: p.id,
    vid: p.vid,
    pid: p.pid,
    company: p.company,
    displayName: p.displayName,
    tier: p.tier,
    physicalLayout: inferStagedPhysicalLayout(p),
    formFactor: inferStagedFormFactor(p.keyLayout),
    supportsMechanicalSwitch: p.capabilities.supportsMechanicalSwitch,
    supportsWireless: p.capabilities.supportsWireless,
  }));
}

export function getExperimentalBoardSummaries(): readonly RongyuanCatalogSummary[] {
  return EXPERIMENTAL_RY5088_SUMMARY;
}

export interface HidVidPidFilter {
  vid: number;
  pid: number;
}

/**
 * Verified Akko / MonsGeek / Rongyuan 2.4 GHz wireless receiver VID/PIDs
 * (from web.akkogear.com/js/db09bebc.js `type: "dongle"`, UsagePage 0xFFFF / Usage 0x02).
 */
export const RONGYUAN_DONGLE_FILTERS: readonly HidVidPidFilter[] = [
  { vid: 0x3151, pid: 0x4011 },
  { vid: 0x3151, pid: 0x4014 },
  { vid: 0x3151, pid: 0x4017 },
  { vid: 0x3151, pid: 0x4021 },
  { vid: 0x3151, pid: 0x4027 },
  { vid: 0x3151, pid: 0x402d },
  { vid: 0x3151, pid: 0x4038 },
  { vid: 0x3151, pid: 0x5006 },
  { vid: 0x3151, pid: 0x5007 },
  { vid: 0x3151, pid: 0x5008 },
  { vid: 0x3151, pid: 0x5020 },
  { vid: 0x3151, pid: 0x5026 },
  { vid: 0x3151, pid: 0x502b },
  { vid: 0x3151, pid: 0x5031 },
  { vid: 0x3151, pid: 0x5037 },
  { vid: 0x3151, pid: 0x5038 },
  { vid: 0x3151, pid: 0x503d },
  { vid: 0x3151, pid: 0x503f },
  { vid: 0x3151, pid: 0x5040 },
  { vid: 0x3151, pid: 0x5042 },
  { vid: 0x3151, pid: 0x5045 },
  { vid: 0x3151, pid: 0x504b },
  { vid: 0x3151, pid: 0x504e },
  { vid: 0x3151, pid: 0x5050 },
  { vid: 0x3151, pid: 0x5052 },
  { vid: 0x3151, pid: 0x5055 },
  { vid: 0x3151, pid: 0x505a },
  { vid: 0x3151, pid: 0x5072 },
];

/**
 * Verified Akko / MonsGeek / Rongyuan Bluetooth HID vendor interface VID/PIDs
 * (from web.akkogear.com/js/db09bebc.js `type: "ble"`, UsagePage 0xFF55 / 0xFF66, Usage 0x0202).
 */
export const RONGYUAN_BLE_FILTERS: readonly (HidVidPidFilter & { usagePage: number; usage: number })[] = [
  { vid: 0x3151, pid: 0x4012, usagePage: 0xff66, usage: 0x0202 },
  { vid: 0x3151, pid: 0x4013, usagePage: 0xff55, usage: 0x0202 },
  { vid: 0x3151, pid: 0x401c, usagePage: 0xff55, usage: 0x0202 },
  { vid: 0x3151, pid: 0x401d, usagePage: 0xff66, usage: 0x0202 },
  { vid: 0x3151, pid: 0x401f, usagePage: 0xff55, usage: 0x0202 },
  { vid: 0x3151, pid: 0x4020, usagePage: 0xff66, usage: 0x0202 },
  { vid: 0x3151, pid: 0x4023, usagePage: 0xff55, usage: 0x0202 },
  { vid: 0x3151, pid: 0x4024, usagePage: 0xff66, usage: 0x0202 },
  { vid: 0x3151, pid: 0x4028, usagePage: 0xff55, usage: 0x0202 },
  { vid: 0x3151, pid: 0x402c, usagePage: 0xff55, usage: 0x0202 },
  { vid: 0x3151, pid: 0x4037, usagePage: 0xff55, usage: 0x0202 },
  { vid: 0x3151, pid: 0x5004, usagePage: 0xff55, usage: 0x0202 },
  { vid: 0x3151, pid: 0x5027, usagePage: 0xff55, usage: 0x0202 },
  { vid: 0x3151, pid: 0x503c, usagePage: 0xff55, usage: 0x0202 },
  { vid: 0x3151, pid: 0x5051, usagePage: 0xff55, usage: 0x0202 },
  { vid: 0x3151, pid: 0x505c, usagePage: 0xff55, usage: 0x0202 },
];

const DONGLE_VID_PID_SET = new Set(RONGYUAN_DONGLE_FILTERS.map((f) => `${f.vid}:${f.pid}`));
const BLE_VID_PID_SET = new Set(RONGYUAN_BLE_FILTERS.map((f) => `${f.vid}:${f.pid}`));

export function isDongleVidPid(vid?: number, pid?: number): boolean {
  if (vid === undefined || pid === undefined) return false;
  return DONGLE_VID_PID_SET.has(`${vid}:${pid}`);
}

export function isBleVidPid(vid?: number, pid?: number): boolean {
  if (vid === undefined || pid === undefined) return false;
  return BLE_VID_PID_SET.has(`${vid}:${pid}`);
}

/** Deduplicated USB VID/PID filter list covering proven MOD007 + staged + wireless dongles/BLE + optional experimental boards */
export function getActiveHidFilters(includeExperimental: boolean): HidVidPidFilter[] {
  const seen = new Set<string>();
  const out: HidVidPidFilter[] = [];
  const add = (vid: number, pid: number) => {
    const key = `${vid}:${pid}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ vid, pid });
  };
  add(MOD007_VID, MOD007_PID);
  for (const p of STAGED_RONGYUAN_PROFILES) {
    add(p.vid, p.pid);
  }
  for (const d of RONGYUAN_DONGLE_FILTERS) {
    add(d.vid, d.pid);
  }
  for (const b of RONGYUAN_BLE_FILTERS) {
    add(b.vid, b.pid);
  }
  if (includeExperimental) {
    for (const s of EXPERIMENTAL_RY5088_SUMMARY) {
      add(s.vid, s.pid);
    }
  }
  return out;
}

/** Allowed firmware dev_id values for strict GET_USB_VERSION (0x8F) device matching */
export function getAllowedDevIds(includeExperimental: boolean): number[] {
  const ids = [MOD007_PROVEN_DEV_ID, ...STAGED_RONGYUAN_PROFILES.map((p) => p.id)];
  if (includeExperimental) {
    for (const s of EXPERIMENTAL_RY5088_SUMMARY) {
      ids.push(s.id);
    }
  }
  return ids;
}

/** Instant metadata lookup across staged + experimental catalogs (used for clear mismatch diagnostics) */
export function findCatalogSummaryByDevId(devId: number): RongyuanCatalogSummary | null {
  const staged = STAGED_BY_ID.get(devId);
  if (staged) {
    return {
      id: staged.id,
      vid: staged.vid,
      pid: staged.pid,
      company: staged.company,
      displayName: staged.displayName,
      tier: staged.tier,
      physicalLayout: inferStagedPhysicalLayout(staged),
      formFactor: inferStagedFormFactor(staged.keyLayout),
      supportsMechanicalSwitch: staged.capabilities.supportsMechanicalSwitch,
      supportsWireless: staged.capabilities.supportsWireless,
    };
  }
  return EXPERIMENTAL_SUMMARY_BY_ID.get(devId) ?? null;
}

/** Lazy-load full Tier 2 Akko/MonsGeek ry5088 HE profiles on demand */
export async function loadExperimentalRongyuanProfiles(): Promise<readonly RongyuanBoardProfile[]> {
  if (!cachedExperimentalById) {
    const mod = await import('./profiles/experimental-ry5088-he');
    cachedExperimentalById = new Map(mod.EXPERIMENTAL_RY5088_HE_PROFILES.map((p) => [p.id, p]));
    return mod.EXPERIMENTAL_RY5088_HE_PROFILES;
  }
  return [...cachedExperimentalById.values()];
}

/** Resolve a Rongyuan board profile strictly by firmware dev_id */
export async function resolveRongyuanProfileByDevId(
  devId: number,
  includeExperimental: boolean
): Promise<RongyuanBoardProfile | null> {
  const staged = STAGED_BY_ID.get(devId);
  if (staged) return staged;
  if (!includeExperimental) return null;
  if (!EXPERIMENTAL_SUMMARY_BY_ID.has(devId)) return null;
  if (!cachedExperimentalById) {
    await loadExperimentalRongyuanProfiles();
  }
  return cachedExperimentalById?.get(devId) ?? null;
}
