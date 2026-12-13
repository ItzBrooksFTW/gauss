import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import {
  GAUSS_RELEASES_URL,
  type AppUpdateSnapshot,
} from '../protocol/desktopHid';
import {
  fetchLatestGithubRelease,
  refreshToUpdateWebApp,
  type AllUpdatesStatus,
  type LatestReleaseInfo,
} from '../protocol/updateChecker';

export type UpdateModalMode = 'prompt' | 'changelog';

interface UpdateModalProps {
  open: boolean;
  mode: UpdateModalMode;
  isDesktop: boolean;
  appVersion: string;
  updateStatus: AllUpdatesStatus | null;
  binaryUpdateProgress: AppUpdateSnapshot | null;
  onInstallDesktopUpdate: () => Promise<void>;
  onClose: () => void;
  onSkipVersion: () => void;
}

/** Renders inline markdown tokens: **bold**, `code`, [label](https://...), and bare https:// URLs. */
function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokenRe =
    /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s)<>]+)/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={keyIdx++} className="font-semibold text-zinc-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={keyIdx++}
          className="rounded border border-zinc-800 bg-zinc-900/90 px-1 py-0.5 font-mono text-[10.5px] text-amber-200/95"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const m = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
      if (m) {
        nodes.push(
          <a
            key={keyIdx++}
            href={m[2]}
            target="_blank"
            rel="noreferrer"
            className="text-amber-300 underline decoration-amber-500/40 underline-offset-2 transition hover:text-amber-200"
          >
            {m[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else if (/^https?:\/\//.test(token)) {
      const cleaned = token.replace(/[.,;:]+$/, '');
      const trailing = token.slice(cleaned.length);
      const prMatch = /\/pull\/(\d+)$/.exec(cleaned);
      const compareMatch = /\/compare\/([^/]+)$/.exec(cleaned);
      const label = prMatch
        ? `#${prMatch[1]}`
        : compareMatch
          ? compareMatch[1]
          : cleaned.replace(/^https?:\/\//, '');
      nodes.push(
        <a
          key={keyIdx++}
          href={cleaned}
          target="_blank"
          rel="noreferrer"
          className="text-amber-300 underline decoration-amber-500/40 underline-offset-2 transition hover:text-amber-200"
        >
          {label}
        </a>
      );
      if (trailing) nodes.push(trailing);
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

const ReleaseNotesMarkdown: React.FC<{ markdown: string }> = ({ markdown }) => {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: { indent: number; text: string }[] = [];
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    const items = listItems;
    listItems = [];
    blocks.push(
      <ul key={`list-${blockKey++}`} className="space-y-1.5 text-xs leading-relaxed text-zinc-300">
        {items.map((item, idx) => (
          <li
            key={idx}
            className="flex items-start gap-2"
            style={item.indent > 0 ? { paddingLeft: `${Math.min(item.indent, 2) * 14}px` } : undefined}
          >
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400/80" />
            <span className="min-w-0 flex-1 break-words">{renderInlineMarkdown(item.text)}</span>
          </li>
        ))}
      </ul>
    );
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    if (/^-{3,}$/.test(trimmed)) {
      flushList();
      blocks.push(<hr key={`hr-${blockKey++}`} className="border-zinc-800/80" />);
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      const content = headingMatch[2].trim();
      blocks.push(
        <h4
          key={`h-${blockKey++}`}
          className={
            level <= 2
              ? 'pt-1 text-xs font-bold uppercase tracking-wider text-amber-300'
              : 'pt-0.5 text-xs font-semibold text-zinc-100'
          }
        >
          {renderInlineMarkdown(content)}
        </h4>
      );
      continue;
    }

    const bulletMatch = /^(\s*)[-*+]\s+(.*)$/.exec(rawLine);
    if (bulletMatch) {
      const indent = Math.floor(bulletMatch[1].length / 2);
      listItems.push({ indent, text: bulletMatch[2].trim() });
      continue;
    }

    if (trimmed.startsWith('>')) {
      flushList();
      blocks.push(
        <blockquote
          key={`q-${blockKey++}`}
          className="border-l-2 border-amber-500/40 pl-3 text-xs italic leading-relaxed text-zinc-400"
        >
          {renderInlineMarkdown(trimmed.replace(/^>\s?/, ''))}
        </blockquote>
      );
      continue;
    }

    flushList();
    blocks.push(
      <p key={`p-${blockKey++}`} className="text-xs leading-relaxed text-zinc-300 break-words">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
  }
  flushList();

  return <div className="space-y-2.5">{blocks}</div>;
};

function formatReleaseDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  mode,
  isDesktop,
  appVersion,
  updateStatus,
  binaryUpdateProgress,
  onInstallDesktopUpdate,
  onClose,
  onSkipVersion,
}) => {
  const presence = useAnimatedPresence(open, 200);
  const [fetchedRelease, setFetchedRelease] = useState<LatestReleaseInfo | null>(null);
  const [loadingNotes, setLoadingNotes] = useState(false);

  const isBinaryUpdating =
    binaryUpdateProgress?.phase === 'checking' ||
    binaryUpdateProgress?.phase === 'downloading' ||
    binaryUpdateProgress?.phase === 'verifying' ||
    binaryUpdateProgress?.phase === 'installing' ||
    binaryUpdateProgress?.phase === 'restarting';
  const binaryErr = binaryUpdateProgress?.phase === 'error' ? binaryUpdateProgress.error : null;

  // On-demand fetch of GitHub release notes when opened in Changelog mode without cached release info
  useEffect(() => {
    if (!open) return;
    if (updateStatus?.latestRelease) {
      setFetchedRelease(updateStatus.latestRelease);
      return;
    }
    let cancelled = false;
    setLoadingNotes(true);
    void fetchLatestGithubRelease(false)
      .then((rel) => {
        if (!cancelled && rel) setFetchedRelease(rel);
      })
      .finally(() => {
        if (!cancelled) setLoadingNotes(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, updateStatus?.latestRelease]);

  // Close on Escape unless an in-place desktop update is actively running
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBinaryUpdating) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isBinaryUpdating, onClose]);

  if (!presence.mounted) return null;

  const hasWebUpdate = Boolean(updateStatus?.web?.hasUpdate);
  const hasBinaryUpdate = Boolean(updateStatus?.binary?.hasUpdate);
  const hasAnyUpdate = hasWebUpdate || hasBinaryUpdate;

  const releaseInfo = updateStatus?.latestRelease ?? fetchedRelease;
  const releaseNotes =
    updateStatus?.binary?.releaseNotes ?? releaseInfo?.releaseNotes ?? null;
  const releaseUrl =
    updateStatus?.binary?.releaseUrl ?? releaseInfo?.releaseUrl ?? GAUSS_RELEASES_URL;
  const publishedLabel = formatReleaseDate(
    updateStatus?.binary?.publishedAt ?? releaseInfo?.publishedAt
  );

  const targetLabel = isDesktop
    ? 'Gauss Desktop'
    : hasWebUpdate
      ? 'Gauss Web App'
      : hasBinaryUpdate
        ? 'Gauss Helper'
        : 'Gauss';

  const currentVersionDisplay =
    !isDesktop && !hasWebUpdate && updateStatus?.binary
      ? updateStatus.binary.currentVersion
      : appVersion;

  const latestVersionDisplay = hasBinaryUpdate
    ? updateStatus!.binary!.latestVersion
    : hasWebUpdate
      ? updateStatus!.web!.latestVersion
      : releaseInfo?.version ?? appVersion;

  const isPrompt = mode === 'prompt';
  const showVersionArrow =
    hasAnyUpdate && latestVersionDisplay && latestVersionDisplay !== currentVersionDisplay;

  return (
    <div
      className={`${
        presence.exiting ? 'animate-modal-backdrop-out' : 'animate-modal-backdrop'
      } fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm`}
      onClick={() => {
        if (!isBinaryUpdating) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-modal-title"
        className={`${
          presence.exiting ? 'animate-modal-out' : 'animate-modal-in'
        } flex max-h-[82vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-[#0d1017] shadow-2xl shadow-black/80`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800/85 px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                hasAnyUpdate
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-400'
                  : 'border-zinc-700/80 bg-zinc-900 text-zinc-300'
              }`}
            >
              {hasAnyUpdate ? (
                <Sparkles className="h-4.5 w-4.5" />
              ) : (
                <FileText className="h-4.5 w-4.5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  id="update-modal-title"
                  className="text-sm font-bold tracking-tight text-zinc-100"
                >
                  {isPrompt || hasAnyUpdate ? `${targetLabel} Update Available` : 'Changelog'}
                </h3>
                {showVersionArrow ? (
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10.5px] font-bold text-amber-200">
                    v{currentVersionDisplay} → v{latestVersionDisplay}
                  </span>
                ) : (
                  <span className="rounded-full border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-zinc-300">
                    v{latestVersionDisplay}
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                {publishedLabel && <span>Released {publishedLabel}</span>}
                {!hasAnyUpdate && !isPrompt && (
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" /> Up to date
                  </span>
                )}
                {!isDesktop && hasWebUpdate && hasBinaryUpdate && (
                  <span className="text-amber-300">
                    · Helper v{updateStatus!.binary!.latestVersion} also available in tray
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={isBinaryUpdating}
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800/80 hover:text-zinc-100 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Changelog Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loadingNotes ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
              Loading release notes…
            </div>
          ) : releaseNotes ? (
            <ReleaseNotesMarkdown markdown={releaseNotes} />
          ) : (
            <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/70 px-4 py-6 text-center text-xs text-zinc-400">
              <p>No detailed changelog notes were found for v{latestVersionDisplay}.</p>
              <a
                href={releaseUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 font-semibold text-amber-300 underline decoration-amber-500/40 underline-offset-2 hover:text-amber-200"
              >
                View release on GitHub <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}

          {/* Helper-only update guidance */}
          {!isDesktop && !hasWebUpdate && hasBinaryUpdate && !isBinaryUpdating && (
            <div className="mt-4 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-amber-200">
              Right-click the <strong>Gauss Helper</strong> icon in your Windows system tray and
              click <strong>Update Available</strong> to download and restart automatically.
            </div>
          )}

          {/* Live Desktop/Helper update progress or error */}
          {binaryErr && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
              <span className="break-words">{binaryErr}</span>
            </div>
          )}

          {isBinaryUpdating && (
            <div className="mt-4 space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-3">
              <div className="flex items-center justify-between gap-2 text-xs text-amber-200">
                <span className="inline-flex items-center gap-2 font-medium">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                  {binaryUpdateProgress?.phase === 'downloading'
                    ? `Downloading v${latestVersionDisplay}…`
                    : binaryUpdateProgress?.message || 'Installing update…'}
                </span>
                {binaryUpdateProgress?.phase === 'downloading' && (
                  <span className="font-mono text-[11px] font-semibold">
                    {binaryUpdateProgress.percent}%
                  </span>
                )}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-500/20">
                <div
                  className="h-full rounded-full bg-amber-400 transition-all duration-150"
                  style={{
                    width: `${
                      binaryUpdateProgress?.phase === 'downloading'
                        ? Math.max(6, binaryUpdateProgress.percent)
                        : 100
                    }%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/85 bg-zinc-950/60 px-5 py-3.5">
          <div className="flex items-center gap-2">
            {isPrompt ? (
              <button
                type="button"
                disabled={isBinaryUpdating}
                onClick={onSkipVersion}
                className="rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-1.5 text-xs font-medium text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40"
              >
                Don&apos;t ask me again
              </button>
            ) : (
              <a
                href={releaseUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
              >
                GitHub Releases <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isPrompt && (
              <a
                href={releaseUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
              >
                Releases <ExternalLink className="h-3 w-3" />
              </a>
            )}

            {hasWebUpdate ? (
              <button
                type="button"
                onClick={() => void refreshToUpdateWebApp()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-1.5 text-xs font-bold text-zinc-950 shadow shadow-sky-500/20 transition hover:bg-sky-400 active:scale-[0.98]"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Update
              </button>
            ) : isDesktop && (hasBinaryUpdate || isBinaryUpdating || binaryErr) ? (
              <button
                type="button"
                disabled={isBinaryUpdating}
                onClick={() => void onInstallDesktopUpdate()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400 active:scale-[0.98] disabled:opacity-65"
              >
                {isBinaryUpdating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {binaryUpdateProgress?.phase === 'downloading'
                      ? `${binaryUpdateProgress.percent}%`
                      : binaryUpdateProgress?.phase === 'restarting'
                        ? 'Restarting…'
                        : 'Installing…'}
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    {binaryErr ? 'Retry Update' : 'Update'}
                  </>
                )}
              </button>
            ) : !isDesktop && hasBinaryUpdate ? (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-zinc-950 shadow shadow-amber-500/20 transition hover:bg-amber-400 active:scale-[0.98]"
              >
                Got It
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-zinc-500 hover:text-white active:scale-[0.98]"
              >
                Close
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
