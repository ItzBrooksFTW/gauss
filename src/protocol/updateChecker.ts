import { GAUSS_INSTALLER_URL, GAUSS_RELEASES_URL } from './desktopHid';

const LATEST_RELEASE_API = 'https://api.github.com/repos/ItzBrooksFTW/gauss/releases/latest';
const CACHE_KEY = 'gauss-latest-release-cache-v1';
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
  offlineFallback?: boolean;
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
      typeof parsed.fetchedAt === 'number' &&
      Date.now() - parsed.fetchedAt < CACHE_TTL_MS
    ) {
      return {
        version: parsed.version,
        tag: parsed.tag ?? `v${parsed.version}`,
        releaseUrl: parsed.releaseUrl ?? GAUSS_RELEASES_URL,
        downloadUrl: parsed.downloadUrl ?? GAUSS_INSTALLER_URL,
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

export async function fetchLatestGithubRelease(force = false): Promise<LatestReleaseInfo | null> {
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
    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      published_at?: string;
      assets?: { name?: string; browser_download_url?: string }[];
    };
    const tag = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
    if (!tag) return null;

    const version = normalizeVersion(tag);
    const setupAsset = Array.isArray(data.assets)
      ? data.assets.find((a) => a.name?.toLowerCase() === 'gauss-setup.exe')
      : undefined;

    const info: LatestReleaseInfo = {
      version,
      tag,
      releaseUrl: data.html_url || GAUSS_RELEASES_URL,
      downloadUrl: setupAsset?.browser_download_url || GAUSS_INSTALLER_URL,
      publishedAt: data.published_at ?? null,
      fetchedAt: Date.now(),
    };
    writeCache(info);
    return info;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkForUpdates(opts: {
  isDesktop: boolean;
  appVersion: string;
  helperVersion: string | null;
  force?: boolean;
}): Promise<UpdateCheckResult | null> {
  const { isDesktop, appVersion, helperVersion, force = false } = opts;
  if (!isDesktop && !helperVersion) return null;

  const target: 'desktop' | 'helper' = isDesktop ? 'desktop' : 'helper';
  const currentVersion = normalizeVersion(isDesktop ? appVersion : helperVersion!);

  const release = await fetchLatestGithubRelease(force);
  if (release) {
    // For the helper in the Web App, also treat the live Web App's own version as a floor
    let latestVersion = release.version;
    if (target === 'helper' && compareSemver(appVersion, latestVersion) > 0) {
      latestVersion = normalizeVersion(appVersion);
    }
    return {
      target,
      currentVersion,
      latestVersion,
      hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
      releaseUrl: release.releaseUrl,
      downloadUrl: release.downloadUrl,
      publishedAt: release.publishedAt,
      checkedAt: Date.now(),
    };
  }

  // Fallback when GitHub API is unreachable/rate-limited: Web App can still compare Helper against Web App version
  if (target === 'helper') {
    const webVer = normalizeVersion(appVersion);
    return {
      target: 'helper',
      currentVersion,
      latestVersion: webVer,
      hasUpdate: compareSemver(webVer, currentVersion) > 0,
      releaseUrl: GAUSS_RELEASES_URL,
      downloadUrl: GAUSS_INSTALLER_URL,
      publishedAt: null,
      checkedAt: Date.now(),
      offlineFallback: true,
    };
  }

  return null;
}
