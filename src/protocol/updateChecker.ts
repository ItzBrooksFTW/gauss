import { GAUSS_RELEASES_URL } from './desktopHid';

const LATEST_RELEASE_API = 'https://api.github.com/repos/ItzBrooksFTW/gauss/releases/latest';
const RELEASES_LIST_API = 'https://api.github.com/repos/ItzBrooksFTW/gauss/releases?per_page=5';
const CACHE_KEY = 'gauss-latest-release-cache-v3';
const CACHE_TTL_MS = 15 * 60 * 1000;

export interface LatestReleaseInfo {
  version: string;
  tag: string;
  releaseUrl: string;
  downloadUrl: string;
  publishedAt: string | null;
  releaseNotes: string | null;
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
  releaseNotes: string | null;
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

export type BinaryUpdateCheckError = 'not-found' | 'rate-limited' | 'no-assets' | 'network';

export interface AllUpdatesStatus {
  /** Desktop App update (in Desktop mode) or Gauss Helper update (in Web mode when Helper is connected). */
  binary: UpdateCheckResult | null;
  /** Web App update (in Web mode, comparing deployed version.json against the currently loaded bundle). */
  web: WebUpdateResult | null;
  /** Latest GitHub release metadata (including cleaned release notes) when fetched. */
  latestRelease?: LatestReleaseInfo | null;
  /** Whether the GitHub release check failed (e.g. offline, private repo, or rate-limited). */
  binaryCheckFailed?: boolean;
  /** Specific reason why the GitHub release check failed, when `binaryCheckFailed` is true. */
  binaryCheckError?: BinaryUpdateCheckError;
  /** Whether the Web App version.json check failed. */
  webCheckFailed?: boolean;
  checkedAt: number;
}

/**
 * Cleans GitHub release markdown for in-app display by stripping the standard
 * "Which file should I download?" asset table preamble above the first `---` divider.
 */
export function cleanReleaseNotes(rawBody?: string | null): string | null {
  if (!rawBody || typeof rawBody !== 'string') return null;
  let text = rawBody.replace(/\r\n/g, '\n').trim();
  if (!text) return null;

  if (/^#{1,3}\s+which file should i download\?/i.test(text)) {
    const dividerIdx = text.search(/\n-{3,}\s*(?:\n|$)/);
    if (dividerIdx !== -1) {
      text = text.slice(dividerIdx).replace(/^\n-{3,}\s*/, '').trim();
    }
  }

  return text.length > 0 ? text : null;
}

export function formatBinaryCheckErrorBadge(err?: BinaryUpdateCheckError): string {
  switch (err) {
    case 'not-found':
      return 'No public release';
    case 'rate-limited':
      return 'GitHub rate-limited';
    case 'no-assets':
      return 'Release assets pending';
    default:
      return 'GitHub unreachable';
  }
}

export function formatBinaryCheckErrorDetail(err?: BinaryUpdateCheckError): string {
  switch (err) {
    case 'not-found':
      return 'No public GitHub release found (repository may be private or unpublished)';
    case 'rate-limited':
      return 'GitHub API rate limit reached — try again in a few minutes';
    case 'no-assets':
      return 'Latest GitHub release is still uploading Windows binaries';
    default:
      return 'Could not reach GitHub — check your internet connection';
  }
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
        releaseNotes: typeof parsed.releaseNotes === 'string' ? parsed.releaseNotes : null,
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
  body?: string;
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
    releaseNotes: cleanReleaseNotes(data.body),
    fetchedAt: Date.now(),
  };
}

interface GithubReleaseFetchResult {
  release: LatestReleaseInfo | null;
  error?: BinaryUpdateCheckError;
}

async function fetchLatestGithubReleaseDetailed(
  force = false,
  preferredAssetName?: string
): Promise<GithubReleaseFetchResult> {
  if (!force) {
    const cached = readCache();
    if (cached) return { release: cached };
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

    if (res.status === 403 || res.status === 429) {
      return { release: null, error: 'rate-limited' };
    }

    if (res.ok) {
      const data = (await res.json()) as GithubReleaseApiItem;
      const latestInfo = extractDownloadableRelease(data, preferredAssetName);
      if (latestInfo) {
        writeCache(latestInfo);
        return { release: latestInfo };
      }
    } else if (res.status !== 404) {
      return { release: null, error: 'network' };
    }

    // Either latest release tag has no downloadable binary assets attached yet (e.g. mid-upload)
    // or `/releases/latest` returned 404. Fall back to the recent releases list before failing.
    const listRes = await fetch(RELEASES_LIST_API, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      signal: ctrl.signal,
      cache: 'no-store',
    });
    if (listRes.status === 403 || listRes.status === 429) {
      return { release: null, error: 'rate-limited' };
    }
    if (listRes.status === 404) {
      return { release: null, error: 'not-found' };
    }
    if (!listRes.ok) {
      return { release: null, error: 'network' };
    }

    const items = (await listRes.json()) as unknown;
    if (!Array.isArray(items) || items.length === 0) {
      return { release: null, error: 'not-found' };
    }
    for (const item of items) {
      const candidate = extractDownloadableRelease(
        item as GithubReleaseApiItem,
        preferredAssetName
      );
      if (candidate) {
        writeCache(candidate);
        return { release: candidate };
      }
    }
    return { release: null, error: 'no-assets' };
  } catch {
    return { release: null, error: 'network' };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchLatestGithubRelease(
  force = false,
  preferredAssetName?: string
): Promise<LatestReleaseInfo | null> {
  const { release } = await fetchLatestGithubReleaseDetailed(force, preferredAssetName);
  return release;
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
  const releasePromise: Promise<GithubReleaseFetchResult | null> = shouldCheckBinary
    ? fetchLatestGithubReleaseDetailed(force, preferredAsset)
    : Promise.resolve(null);

  let [web, releaseRes] = await Promise.all([webPromise, releasePromise]);

  // In Web-only mode, if a Web App update is available, also fetch latest GitHub release notes
  // so the launch update popup can display the changelog.
  if (!shouldCheckBinary && web?.hasUpdate) {
    releaseRes = await fetchLatestGithubReleaseDetailed(force);
  }

  let binary: UpdateCheckResult | null = null;
  let binaryCheckFailed = false;
  let binaryCheckError: BinaryUpdateCheckError | undefined;
  const latestRelease = releaseRes?.release ?? null;

  if (shouldCheckBinary) {
    const target: 'desktop' | 'helper' = isDesktop ? 'desktop' : 'helper';
    const currentVersion = normalizeVersion(isDesktop ? appVersion : helperVersion!);

    if (latestRelease) {
      binary = {
        target,
        currentVersion,
        latestVersion: latestRelease.version,
        hasUpdate: compareSemver(latestRelease.version, currentVersion) > 0,
        releaseUrl: latestRelease.releaseUrl,
        downloadUrl: latestRelease.downloadUrl,
        publishedAt: latestRelease.publishedAt,
        releaseNotes: latestRelease.releaseNotes,
        checkedAt: Date.now(),
      };
    } else {
      binaryCheckFailed = true;
      binaryCheckError = releaseRes?.error ?? 'network';
    }
  }

  return {
    binary,
    web,
    latestRelease,
    binaryCheckFailed,
    binaryCheckError,
    webCheckFailed: !isDesktop && web === null,
    checkedAt: now,
  };
}
