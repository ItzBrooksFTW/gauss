import { GAUSS_RELEASES_URL } from './desktopHid';

const LATEST_RELEASE_API = 'https://api.github.com/repos/ItzBrooksFTW/gauss/releases/latest';
const RELEASES_LIST_API = 'https://api.github.com/repos/ItzBrooksFTW/gauss/releases?per_page=5';
const CACHE_KEY = 'gauss-latest-release-cache-v2';
const CACHE_TTL_MS = 15 * 60 * 1000;

export interface LatestReleaseInfo {
  version: string;
  tag: string;
  releaseUrl: string;
  downloadUrl: string;
  publishedAt: string | null;
  fetchedAt: number;
}

export interface UpdateCheckResult {
  target: 'desktop' | 'helper';
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  downloadUrl: string;
  publishedAt: string | null;
  checkedAt: number;
}

export interface WebUpdateResult {
  currentVersion: string;
  currentBuildId: string;
  latestVersion: string;
  latestBuildId: string;
  hasUpdate: boolean;
  checkedAt: number;
}

export interface AllUpdatesStatus {
  /** Desktop App update (in Desktop mode) or Gauss Helper update (in Web mode when Helper is connected). */
  binary: UpdateCheckResult | null;
  /** Web App update (in Web mode, comparing deployed version.json against the currently loaded bundle). */
  web: WebUpdateResult | null;
  /** Whether the GitHub release check failed (e.g. offline or rate-limited). */
  binaryCheckFailed?: boolean;
  /** Whether the Web App version.json check failed. */
  webCheckFailed?: boolean;
  checkedAt: number;
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '').split(/[-+]/)[0] || '0.0.0';
}

/** Returns > 0 if `a > b`, < 0 if `a < b`, 0 if equal. */
export function compareSemver(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = normalizeVersion(b)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

function readCache(): LatestReleaseInfo | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LatestReleaseInfo>;
    if (
      typeof parsed.version === 'string' &&
      typeof parsed.downloadUrl === 'string' &&
      parsed.downloadUrl.length > 0 &&
      typeof parsed.fetchedAt === 'number' &&
      Date.now() - parsed.fetchedAt < CACHE_TTL_MS
    ) {
      return {
        version: parsed.version,
        tag: parsed.tag ?? `v${parsed.version}`,
        releaseUrl: parsed.releaseUrl ?? GAUSS_RELEASES_URL,
        downloadUrl: parsed.downloadUrl,
        publishedAt: parsed.publishedAt ?? null,
        fetchedAt: parsed.fetchedAt,
      };
    }
  } catch {
    // ignore cache errors
  }
  return null;
}

function writeCache(info: LatestReleaseInfo) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(info));
  } catch {
    // ignore storage quota errors
  }
}

interface GithubReleaseApiItem {
  tag_name?: string;
  html_url?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: { name?: string; browser_download_url?: string }[];
}

function extractDownloadableRelease(
  data: GithubReleaseApiItem | null | undefined,
  preferredAssetName?: string
): LatestReleaseInfo | null {
  if (!data || data.draft || data.prerelease) return null;
  const tag = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
  if (!tag) return null;

  const assets = Array.isArray(data.assets) ? data.assets : [];
  const findAsset = (wanted: string) =>
    assets.find(
      (a) =>
        a.name?.toLowerCase() === wanted &&
        typeof a.browser_download_url === 'string' &&
        a.browser_download_url.length > 0
    );

  const chosenAsset =
    (preferredAssetName ? findAsset(preferredAssetName.toLowerCase()) : undefined) ??
    findAsset('gauss-setup.exe') ??
    findAsset('gauss.exe') ??
    findAsset('gauss-helper.exe');
  if (!chosenAsset?.browser_download_url) return null;

  return {
    version: normalizeVersion(tag),
    tag,
    releaseUrl: data.html_url || GAUSS_RELEASES_URL,
    downloadUrl: chosenAsset.browser_download_url,
    publishedAt: data.published_at ?? null,
    fetchedAt: Date.now(),
  };
}

export async function fetchLatestGithubRelease(
  force = false,
  preferredAssetName?: string
): Promise<LatestReleaseInfo | null> {
  if (!force) {
    const cached = readCache();
    if (cached) return cached;
  }

  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(LATEST_RELEASE_API, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      signal: ctrl.signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as GithubReleaseApiItem;
    const latestInfo = extractDownloadableRelease(data, preferredAssetName);
    if (latestInfo) {
      writeCache(latestInfo);
      return latestInfo;
    }

    // Latest release tag exists but binary assets are not attached yet (e.g. mid-upload).
    // Fall back to the newest published release that actually has downloadable binaries uploaded.
    const listRes = await fetch(RELEASES_LIST_API, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      signal: ctrl.signal,
      cache: 'no-store',
    });
    if (!listRes.ok) return null;
    const items = (await listRes.json()) as unknown;
    if (!Array.isArray(items)) return null;
    for (const item of items) {
      const candidate = extractDownloadableRelease(
        item as GithubReleaseApiItem,
        preferredAssetName
      );
      if (candidate) {
        writeCache(candidate);
        return candidate;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Fetches the live deployed `version.json` with cache bypassed to detect any new
 * Web App deploy (new version OR hotfix rebuild pushed to GitHub Pages).
 */
export async function checkWebAppUpdate(opts: {
  currentVersion: string;
  currentBuildId: string;
}): Promise<WebUpdateResult | null> {
  const { currentVersion, currentBuildId } = opts;
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 5000);
  try {
    const url = new URL(`version.json?_=${Date.now()}`, window.location.href).toString();
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: string; buildId?: string };
    const latestVersion = normalizeVersion(
      typeof data.version === 'string' ? data.version : currentVersion
    );
    const latestBuildId = typeof data.buildId === 'string' ? data.buildId.trim() : '';
    const normCurrent = normalizeVersion(currentVersion);

    const versionNewer = compareSemver(latestVersion, normCurrent) > 0;
    const buildChanged =
      Boolean(latestBuildId) &&
      Boolean(currentBuildId) &&
      latestBuildId !== currentBuildId;

    return {
      currentVersion: normCurrent,
      currentBuildId,
      latestVersion,
      latestBuildId,
      hasUpdate: versionNewer || buildChanged,
      checkedAt: Date.now(),
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Revalidates the entry HTML in the browser cache and refreshes to load the newly pushed Web App. */
export async function refreshToUpdateWebApp(): Promise<void> {
  try {
    await fetch(window.location.href, { cache: 'reload' });
  } catch {
    // ignore and still trigger reload
  }
  window.location.reload();
}

export async function checkForUpdates(opts: {
  isDesktop: boolean;
  appVersion: string;
  buildId: string;
  helperVersion: string | null;
  force?: boolean;
}): Promise<AllUpdatesStatus> {
  const { isDesktop, appVersion, buildId, helperVersion, force = false } = opts;
  const now = Date.now();

  // Run Web App manifest check (web mode only) and GitHub Releases check (Desktop or connected Helper) in parallel
  const webPromise: Promise<WebUpdateResult | null> = !isDesktop
    ? checkWebAppUpdate({ currentVersion: appVersion, currentBuildId: buildId })
    : Promise.resolve(null);

  const shouldCheckBinary = isDesktop || Boolean(helperVersion);
  const preferredAsset = isDesktop ? 'gauss.exe' : 'gauss-helper.exe';
  const releasePromise: Promise<LatestReleaseInfo | null> = shouldCheckBinary
    ? fetchLatestGithubRelease(force, preferredAsset)
    : Promise.resolve(null);

  const [web, release] = await Promise.all([webPromise, releasePromise]);

  let binary: UpdateCheckResult | null = null;
  let binaryCheckFailed = false;

  if (shouldCheckBinary) {
    const target: 'desktop' | 'helper' = isDesktop ? 'desktop' : 'helper';
    const currentVersion = normalizeVersion(isDesktop ? appVersion : helperVersion!);

    if (release) {
      binary = {
        target,
        currentVersion,
        latestVersion: release.version,
        hasUpdate: compareSemver(release.version, currentVersion) > 0,
        releaseUrl: release.releaseUrl,
        downloadUrl: release.downloadUrl,
        publishedAt: release.publishedAt,
        checkedAt: Date.now(),
      };
    } else {
      binaryCheckFailed = true;
    }
  }

  return {
    binary,
    web,
    binaryCheckFailed,
    webCheckFailed: !isDesktop && web === null,
    checkedAt: now,
  };
}
