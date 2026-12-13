import type { DeviceInfo } from '../protocol/types';

export const GAUSS_ISSUES_CHOOSE_URL =
  'https://github.com/ItzBrooksFTW/gauss/issues/new/choose';

export const GAUSS_TESTING_GUIDE_URL =
  'https://github.com/ItzBrooksFTW/gauss/blob/main/TESTING.md';

export interface GitHubIssueUrlOptions {
  info?: DeviceInfo;
  isSimulator?: boolean;
  isDesktop?: boolean;
  helperActive?: boolean;
}

/**
 * Builds a pre-filled GitHub Issue URL for the `keyboard-test-report.yml` form
 * when connected to real hardware, or links to the issue chooser otherwise.
 */
export function buildGitHubIssueUrl({
  info,
  isSimulator = false,
  isDesktop = false,
  helperActive = false,
}: GitHubIssueUrlOptions): string {
  if (!info || isSimulator) {
    return GAUSS_ISSUES_CHOOSE_URL;
  }

  const params = new URLSearchParams();
  params.set('template', 'keyboard-test-report.yml');

  if (info.productName) {
    params.set('title', `[Board Test] ${info.productName}`);
    const layoutSuffix = info.keyLayout ? ` (${info.keyLayout})` : '';
    params.set('model', `${info.productName}${layoutSuffix}`);
  }
  if (typeof info.deviceId === 'number' && info.deviceId > 0) {
    params.set('dev_id', String(info.deviceId));
  }
  if (info.firmwareVersion) {
    params.set('firmware', info.firmwareVersion);
  }
  if (typeof info.vid === 'number' && typeof info.pid === 'number') {
    const vid = `0x${info.vid.toString(16).toUpperCase().padStart(4, '0')}`;
    const pid = `0x${info.pid.toString(16).toUpperCase().padStart(4, '0')}`;
    params.set('vid_pid', `${vid}:${pid}`);
  }

  const connectionLabel =
    info.connectionType === '24g'
      ? '2.4 GHz Wireless Dongle'
      : info.connectionType === 'bt'
        ? 'Bluetooth'
        : 'USB Wired';
  params.set('connection', connectionLabel);

  const appModeLabel = isDesktop
    ? 'Gauss Desktop (.exe)'
    : helperActive
      ? 'Web + Gauss Helper'
      : 'Web Only (WebHID)';
  params.set('app_mode', appModeLabel);

  return `https://github.com/ItzBrooksFTW/gauss/issues/new?${params.toString()}`;
}
