export type UnsupportedPlatformReason = 'non-pc';

export type HostOs = 'windows' | 'macos' | 'linux' | 'chromeos' | 'other';

export type WebAppPlatformSupport =
  | { supported: true; os: HostOs }
  | {
      supported: false;
      reason: UnsupportedPlatformReason;
      detectedLabel: string;
    };

interface NavigatorUAData {
  mobile?: boolean;
  platform?: string;
}

const NON_PC_UA_RE =
  /android|iphone|ipad|ipod|windows phone|mobile|tablet|blackberry|bb10|iemobile|opera mini|kindle|silk|playbook|playstation|xbox|nintendo|smart-tv|smarttv|tizen|webos/i;

const NON_PC_PLATFORM_RE = /^(iphone|ipad|ipod|android)/i;

function getNonPcLabel(ua: string, platform: string): string {
  if (/iphone/i.test(ua) || /^iphone/i.test(platform)) return 'iPhone (iOS)';
  if (/ipad/i.test(ua) || /^ipad/i.test(platform)) return 'iPad (iPadOS)';
  if (/ipod/i.test(ua) || /^ipod/i.test(platform)) return 'iPod';
  if ((/macintosh/i.test(ua) || /mac/i.test(platform)) && navigator.maxTouchPoints > 1) {
    return 'iPad (iPadOS)';
  }
  if (/android/i.test(ua) || /^android/i.test(platform)) return 'Android';
  if (/playstation|xbox|nintendo/i.test(ua)) return 'Game Console';
  if (/smart-tv|smarttv|tizen|webos/i.test(ua)) return 'Smart TV';
  return 'Mobile / Non-PC Device';
}

export function detectHostOs(): HostOs {
  if (typeof navigator === 'undefined') return 'other';

  const nav = navigator as Navigator & { userAgentData?: NavigatorUAData };
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const uaDataPlatform = (nav.userAgentData?.platform || '').toLowerCase();

  if (uaDataPlatform === 'windows' || /windows/i.test(ua) || /^win/i.test(platform)) {
    return 'windows';
  }
  if (uaDataPlatform === 'chrome os' || /cros/i.test(ua)) {
    return 'chromeos';
  }
  if (uaDataPlatform === 'macos' || /macintosh|mac os x/i.test(ua) || /^mac/i.test(platform)) {
    return 'macos';
  }
  if (uaDataPlatform === 'linux' || /linux/i.test(ua) || /^linux/i.test(platform)) {
    return 'linux';
  }
  return 'other';
}

export function getHostOsLabel(os: HostOs): string {
  switch (os) {
    case 'windows':
      return 'Windows';
    case 'macos':
      return 'macOS';
    case 'linux':
      return 'Linux';
    case 'chromeos':
      return 'ChromeOS';
    default:
      return 'Desktop';
  }
}

export const LINUX_UDEV_COMMAND =
  `printf 'KERNEL=="hidraw*", SUBSYSTEM=="hidraw", SUBSYSTEMS=="hid", KERNELS=="000[35]:3151:*", MODE="0660", TAG+="uaccess"\\nKERNEL=="hidraw*", SUBSYSTEM=="hidraw", SUBSYSTEMS=="hid", KERNELS=="000[35]:38EE:*", MODE="0660", TAG+="uaccess"\\nKERNEL=="hidraw*", SUBSYSTEM=="hidraw", SUBSYSTEMS=="hid", KERNELS=="000[35]:39AB:*", MODE="0660", TAG+="uaccess"\\n' | sudo tee /etc/udev/rules.d/70-gauss-keyboards.rules && sudo udevadm control --reload-rules && sudo udevadm trigger --subsystem-match=hidraw --action=add`;

export function detectWebAppPlatformSupport(): WebAppPlatformSupport {
  if (typeof navigator === 'undefined') {
    return { supported: true, os: 'other' };
  }

  const nav = navigator as Navigator & { userAgentData?: NavigatorUAData };
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouchPoints = navigator.maxTouchPoints || 0;

  const isIpadDesktopMode =
    (/macintosh/i.test(ua) || /mac/i.test(platform)) && maxTouchPoints > 1;

  const isCoarseNonDesktop =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse) and (hover: none)').matches &&
    !/windows/i.test(ua) &&
    !/macintosh|mac os x/i.test(ua) &&
    !/linux|cros/i.test(ua);

  if (
    nav.userAgentData?.mobile === true ||
    NON_PC_UA_RE.test(ua) ||
    NON_PC_PLATFORM_RE.test(platform) ||
    isIpadDesktopMode ||
    isCoarseNonDesktop
  ) {
    return {
      supported: false,
      reason: 'non-pc',
      detectedLabel: getNonPcLabel(ua, platform),
    };
  }

  return { supported: true, os: detectHostOs() };
}
