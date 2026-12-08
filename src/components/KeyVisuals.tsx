import {
  ArrowLeftRight,
  Battery,
  Bluetooth,
  Cable,
  Calculator,
  Compass,
  FolderOpen,
  Gauge,
  Globe,
  Home,
  Keyboard,
  Layers,
  LightbulbOff,
  Lock,
  Mail,
  Moon,
  Mouse,
  MousePointerClick,
  Music,
  Palette,
  Play,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Square,
  Sun,
  SunDim,
  Timer,
  ToggleRight,
  Volume1,
  Volume2,
  VolumeX,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { formatAkkoKeycode } from '../data/ukIsoLayout';

export type KeycodeCategory = 'none' | 'rgb' | 'keyboard' | 'media' | 'os' | 'mouse' | 'macro' | 'key';

export interface KeycodeCategoryStyle {
  id: Exclude<KeycodeCategory, 'none'>;
  label: string;
  dotClass: string;
  capClasses: string;
  textClass: string;
  iconClass: string;
  badgeClass: string;
  isoStroke: string;
  isoFillTop: string;
  isoFillBot: string;
}

export const FN_CATEGORY_STYLES: Record<Exclude<KeycodeCategory, 'none'>, KeycodeCategoryStyle> = {
  rgb: {
    id: 'rgb',
    label: 'RGB',
    dotClass: 'bg-rose-400',
    capClasses: 'keycap-surface border-rose-400/55 bg-gradient-to-b from-[#281522] to-[#170d15] hover:border-rose-300',
    textClass: 'text-rose-200',
    iconClass: 'text-rose-400',
    badgeClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
    isoStroke: 'rgba(251, 113, 133, 0.6)',
    isoFillTop: '#281522',
    isoFillBot: '#170d15',
  },
  keyboard: {
    id: 'keyboard',
    label: 'Keyboard',
    dotClass: 'bg-amber-400',
    capClasses: 'keycap-surface border-amber-400/55 bg-gradient-to-b from-[#261e12] to-[#16120b] hover:border-amber-300',
    textClass: 'text-amber-200',
    iconClass: 'text-amber-400',
    badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    isoStroke: 'rgba(251, 191, 36, 0.6)',
    isoFillTop: '#261e12',
    isoFillBot: '#16120b',
  },
  media: {
    id: 'media',
    label: 'Media',
    dotClass: 'bg-sky-400',
    capClasses: 'keycap-surface border-sky-400/55 bg-gradient-to-b from-[#132230] to-[#0c1620] hover:border-sky-300',
    textClass: 'text-sky-200',
    iconClass: 'text-sky-400',
    badgeClass: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
    isoStroke: 'rgba(56, 189, 248, 0.6)',
    isoFillTop: '#132230',
    isoFillBot: '#0c1620',
  },
  os: {
    id: 'os',
    label: 'OS / Apps',
    dotClass: 'bg-emerald-400',
    capClasses: 'keycap-surface border-emerald-400/55 bg-gradient-to-b from-[#122620] to-[#0b1814] hover:border-emerald-300',
    textClass: 'text-emerald-200',
    iconClass: 'text-emerald-400',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
    isoStroke: 'rgba(52, 211, 153, 0.6)',
    isoFillTop: '#122620',
    isoFillBot: '#0b1814',
  },
  mouse: {
    id: 'mouse',
    label: 'Mouse',
    dotClass: 'bg-violet-400',
    capClasses: 'keycap-surface border-violet-400/55 bg-gradient-to-b from-[#1f1630] to-[#130e1f] hover:border-violet-300',
    textClass: 'text-violet-200',
    iconClass: 'text-violet-400',
    badgeClass: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
    isoStroke: 'rgba(167, 139, 250, 0.6)',
    isoFillTop: '#1f1630',
    isoFillBot: '#130e1f',
  },
  macro: {
    id: 'macro',
    label: 'Macro',
    dotClass: 'bg-teal-400',
    capClasses: 'keycap-surface border-teal-400/60 bg-gradient-to-b from-[#112726] to-[#0b1919] hover:border-teal-300',
    textClass: 'text-teal-200',
    iconClass: 'text-teal-400',
    badgeClass: 'border-teal-500/40 bg-teal-500/15 text-teal-300',
    isoStroke: 'rgba(45, 212, 191, 0.65)',
    isoFillTop: '#112726',
    isoFillBot: '#0b1919',
  },
  key: {
    id: 'key',
    label: 'Keys',
    dotClass: 'bg-indigo-400',
    capClasses: 'keycap-surface border-indigo-400/55 bg-gradient-to-b from-[#171b30] to-[#0f1221] hover:border-indigo-300',
    textClass: 'text-indigo-200',
    iconClass: 'text-indigo-300',
    badgeClass: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
    isoStroke: 'rgba(129, 140, 248, 0.6)',
    isoFillTop: '#171b30',
    isoFillBot: '#0f1221',
  },
};

const OS_CONSUMER_USAGES = new Set([
  0x018a, // Mail
  0x0192, // Calculator
  0x0194, // File Explorer
  0x0221, // Browser Search
  0x0223, // Browser Home
  0x0224, // Browser Back
  0x0225, // Browser Forward
  0x0227, // Browser Refresh
]);

export function getKeycodeCategory(code: number): KeycodeCategory {
  const u = code >>> 0;
  if (u === 0) return 'none';
  if (u === 0x00000c0a) return 'rgb'; // LED Power toggle
  if (u === 0x52e00000 || u === 0x2ce30012 || u === 0x2ce30112) return 'os'; // macOS Mission Control / Spotlight
  const type = u & 0xff;
  if (type === 0x0d) return 'rgb';
  if (type === 0x09) return 'macro';
  if (type === 0x08 || type === 0x0a || type === 0x0e || type === 0x13) return 'keyboard';
  if (type === 0x01) return 'mouse';
  if (type === 0x02) return 'os';
  if (type === 0x03) {
    const usage = (u >>> 16) & 0xffff;
    return OS_CONSUMER_USAGES.has(usage) ? 'os' : 'media';
  }
  return 'key';
}

/** Factory Reset (Hold) and Fn Layer Switching (Fn 1 / Fn 2) are permanently locked against remapping. */
export const HARDLOCKED_KEYCODES = new Set<number>([
  0x0000020a, // Factory Reset (Hold)
  0x00000b0a, // Toggle Active Fn Layer (Fn 1 / Fn 2)
]);

export function isHardlockedKeycode(code: number): boolean {
  return HARDLOCKED_KEYCODES.has(code >>> 0);
}

/** Other keyboard/profile functions (excluding hardlocked ones) require confirmation before unassigning or reassigning. */
export function isConfirmableKeyboardFunction(code: number): boolean {
  const u = code >>> 0;
  return !isHardlockedKeycode(u) && getKeycodeCategory(u) === 'keyboard';
}

export interface KeycodeVisualMeta {
  icon?: LucideIcon;
  /** Compact 1-4 char label that always fits cleanly on a 1u keycap */
  short: string;
  /** Full descriptive name shown in hover popups & tooltips */
  fullName: string;
}

const KEYCODE_VISUAL_MAP: Record<number, KeycodeVisualMeta> = {
  // Consumer / Media (byte0 = 0x03)
  0x00e90003: { icon: Volume2, short: '+', fullName: 'Volume Up' },
  0x00ea0003: { icon: Volume1, short: '-', fullName: 'Volume Down' },
  0x00e20003: { icon: VolumeX, short: '', fullName: 'Mute Audio' },
  0x00cd0003: { icon: Play, short: '', fullName: 'Play / Pause' },
  0x00b50003: { icon: SkipForward, short: '', fullName: 'Next Track' },
  0x00b60003: { icon: SkipBack, short: '', fullName: 'Previous Track' },
  0x00b70003: { icon: Square, short: '', fullName: 'Stop Media' },
  0x006f0003: { icon: Sun, short: '+', fullName: 'Screen Brightness Up' },
  0x00700003: { icon: SunDim, short: '-', fullName: 'Screen Brightness Down' },
  0x01830003: { icon: Music, short: '', fullName: 'Media Player' },
  0x01920003: { icon: Calculator, short: '', fullName: 'Calculator' },
  0x018a0003: { icon: Mail, short: '', fullName: 'Email Client' },
  0x01940003: { icon: FolderOpen, short: '', fullName: 'File Explorer / My PC' },
  0x02210003: { icon: Search, short: '', fullName: 'Browser Search' },
  0x02230003: { icon: Home, short: '', fullName: 'Browser Home' },
  0x02240003: { icon: Globe, short: '←', fullName: 'Browser Back' },
  0x02250003: { icon: Globe, short: '→', fullName: 'Browser Forward' },
  0x02270003: { icon: RefreshCw, short: '', fullName: 'Browser Refresh' },

  // Mouse (byte0 = 0x01)
  0x00f00001: { icon: MousePointerClick, short: 'L', fullName: 'Mouse Left Click' },
  0x00f10001: { icon: MousePointerClick, short: 'R', fullName: 'Mouse Right Click' },
  0x00f20001: { icon: MousePointerClick, short: 'M', fullName: 'Mouse Middle Click' },
  0x00f30001: { icon: Mouse, short: 'B4', fullName: 'Mouse Side Back (M4)' },
  0x00f40001: { icon: Mouse, short: 'B5', fullName: 'Mouse Side Forward (M5)' },
  0x01f50001: { icon: Mouse, short: '↑', fullName: 'Mouse Wheel Up' },
  0xfff50001: { icon: Mouse, short: '↓', fullName: 'Mouse Wheel Down' },
  0x01f80001: { icon: Mouse, short: '→', fullName: 'Mouse Tilt Right' },
  0xfff80001: { icon: Mouse, short: '←', fullName: 'Mouse Tilt Left' },

  // System Power (byte0 = 0x02)
  0x00000102: { icon: Power, short: '', fullName: 'System Power Down' },
  0x00000202: { icon: Moon, short: '', fullName: 'System Sleep' },
  0x00000402: { icon: Sun, short: 'Wk', fullName: 'System Wake' },

  // Profiles (byte0 = 0x08)
  0x00040008: { icon: Layers, short: 'P1', fullName: 'Switch to Profile 1' },
  0x01040008: { icon: Layers, short: 'P2', fullName: 'Switch to Profile 2' },
  0x02040008: { icon: Layers, short: 'P3', fullName: 'Switch to Profile 3' },
  0x03040008: { icon: Layers, short: 'P4', fullName: 'Switch to Profile 4' },
  0x04040008: { icon: Layers, short: 'P5', fullName: 'Switch to Profile 5' },
  0x00030008: { icon: Layers, short: 'P+', fullName: 'Cycle Next Profile' },

  // Connectivity / Wireless Mode (byte0 = 0x0E)
  0x0000000e: { icon: Bluetooth, short: 'BT1', fullName: 'Bluetooth Channel 1' },
  0x0001000e: { icon: Bluetooth, short: 'BT2', fullName: 'Bluetooth Channel 2' },
  0x0002000e: { icon: Bluetooth, short: 'BT3', fullName: 'Bluetooth Channel 3' },
  0x0005000e: { icon: Radio, short: '2.4G', fullName: '2.4 GHz Wireless Mode' },
  0x0006000e: { icon: Cable, short: 'USB', fullName: 'USB Wired Mode' },

  // Keyboard Hardware / Fn Controls (byte0 = 0x0A)
  0x0000010a: { short: 'Fn', fullName: 'Fn Modifier (Momentary)' },
  0x0001010a: { short: 'rFn', fullName: 'Right Fn Modifier' },
  0x0000020a: { icon: RotateCcw, short: 'Rst', fullName: 'Factory Reset (Hold)' },
  0x0000030a: { icon: Lock, short: 'Win', fullName: 'Toggle Windows Key Lock' },
  0x0000080a: { icon: Battery, short: 'Bat', fullName: 'Check Battery Level' },
  0x0000090a: { icon: Keyboard, short: 'OS', fullName: 'Switch OS Mode' },
  0x00000a0a: { icon: ArrowLeftRight, short: 'W↔↑', fullName: 'Swap WASD ↔ Arrow Keys' },
  0x00000b0a: { icon: Layers, short: 'Fn2', fullName: 'Toggle Active Fn Layer (Fn 1 / Fn 2)' },
  0x00000c0a: { icon: LightbulbOff, short: 'LED', fullName: 'Toggle LED Backlight Power' },
  0x00000d0a: { icon: Sliders, short: 'V/Br', fullName: 'Toggle Knob: Volume ↔ Brightness' },
  0x00000e0a: { icon: Sliders, short: 'V/Br', fullName: 'Toggle Knob: Volume ↔ Brightness' },
  0x00000f0a: { icon: Sliders, short: 'V/Br', fullName: 'Toggle Knob: Volume ↔ Brightness' },
  0x0000050a: { icon: Keyboard, short: 'OS', fullName: 'Switch Win / Mac OS Mode' },
  0x0003050a: { icon: Keyboard, short: 'OS', fullName: 'Switch Win / Mac OS Mode (Hold)' },
  0x0000160a: { icon: Sliders, short: 'Sw+', fullName: 'Cycle Switch / Actuation Profile' },
  0x0000170a: { icon: Keyboard, short: 'App', fullName: 'Fn Context / Secondary RCtrl' },
  0x0000180a: { icon: Timer, short: 'Tmr', fullName: 'Countdown Timer' },
  0x0001180a: { icon: Sparkles, short: 'AI1', fullName: 'AI Shortcut 1' },
  0x0002180a: { icon: Sparkles, short: 'AI2', fullName: 'AI Shortcut 2' },
  0x0003180a: { icon: Sparkles, short: 'AI', fullName: 'DeepSeek AI Assistant' },
  0x0000190a: { icon: Sliders, short: 'Act-', fullName: 'Actuation / Mode Preset −' },
  0x00001a0a: { icon: Sliders, short: 'Act+', fullName: 'Actuation / Mode Preset +' },
  0x00001b0a: { icon: Sliders, short: 'RT', fullName: 'Toggle Rapid Trigger' },
  0x00001c0a: { icon: Sliders, short: 'Mod', fullName: 'Cycle Keyboard Mode' },

  // RGB Shortcuts (byte0 = 0x0D)
  0x0000010d: { icon: Sparkles, short: 'FX+', fullName: 'Cycle RGB Effect Mode' },
  0x0001020d: { icon: Sun, short: 'Br+', fullName: 'RGB Brightness Up' },
  0x0002020d: { icon: SunDim, short: 'Br-', fullName: 'RGB Brightness Down' },
  0x0002030d: { icon: Gauge, short: 'Sp+', fullName: 'RGB Speed Up' },
  0x0001030d: { icon: Gauge, short: 'Sp-', fullName: 'RGB Speed Down' },
  0x0000050d: { icon: Palette, short: 'Clr', fullName: 'Cycle RGB Color' },
  0x0001050d: { icon: Palette, short: 'Clr', fullName: 'Cycle RGB Color' },
  0x0004010d: { icon: Sparkles, short: 'FX1', fullName: 'RGB Effect Group 1' },
  0x0005010d: { icon: Sparkles, short: 'FX2', fullName: 'RGB Effect Group 2' },
  0x0006010d: { icon: Sparkles, short: 'FX3', fullName: 'RGB Effect Group 3' },
  0x0007010d: { icon: Sparkles, short: 'FX4', fullName: 'RGB Effect Group 4' },
  0x0008010d: { icon: Sparkles, short: 'FX5', fullName: 'RGB Effect Group 5' },
  0x0009010d: { icon: Sparkles, short: 'FX6', fullName: 'RGB Effect Group 6' },
  0x0200050d: { icon: Compass, short: '←', fullName: 'RGB Effect Direction Left' },
  0x0100050d: { icon: Compass, short: '→', fullName: 'RGB Effect Direction Right' },

  // Side LED & Logo LED Shortcuts (byte0 = 0x0D, byte1 = 0x08 / 0x09)
  0x0000080d: { icon: Sparkles, short: 'SFx', fullName: 'Cycle Side LED Effect' },
  0x0001080d: { icon: Sun, short: 'SBr+', fullName: 'Side LED Brightness Up' },
  0x0002080d: { icon: SunDim, short: 'SBr-', fullName: 'Side LED Brightness Down' },
  0x0003080d: { icon: Palette, short: 'SClr', fullName: 'Cycle Side LED Color' },
  0x0005080d: { icon: Gauge, short: 'SSp+', fullName: 'Side LED Speed Up' },
  0x0006080d: { icon: Gauge, short: 'SSp-', fullName: 'Side LED Speed Down' },
  0x0000090d: { icon: Sparkles, short: 'LFx', fullName: 'Cycle Logo LED Effect' },
  0x0003090d: { icon: Palette, short: 'LClr', fullName: 'Cycle Logo LED Color' },
  0x0101090d: { icon: Sun, short: 'LBr+', fullName: 'Logo LED Brightness Up' },
  0x0201090d: { icon: SunDim, short: 'LBr-', fullName: 'Logo LED Brightness Down' },

  // Onboard Screen / Special Controls (byte0 = 0x13)
  0x00000113: { icon: Sliders, short: 'Scr', fullName: 'Toggle Screen Mode' },
  0x00010113: { icon: Sliders, short: 'Scr+', fullName: 'Next Screen Page' },
  0x00030113: { icon: Sliders, short: 'Scr-', fullName: 'Previous Screen Page' },
  0x00010313: { icon: Sliders, short: 'Scr↺', fullName: 'Screen Knob Turn Left (CCW)' },
  0x00020313: { icon: Sliders, short: 'Scr↻', fullName: 'Screen Knob Turn Right (CW)' },
  0x00030313: { icon: Sliders, short: 'Scr', fullName: 'Screen Knob Mode Toggle' },
  0x00040313: { icon: Sliders, short: 'Scr⏺', fullName: 'Screen Knob Press / Confirm' },

  // macOS Combos
  0x52e00000: { icon: Layers, short: 'MC', fullName: 'Mission Control (Ctrl + ↑)' },
  0x0052e000: { icon: Layers, short: 'MC', fullName: 'Mission Control (Ctrl + ↑)' },
  0x2ce30012: { icon: Search, short: 'Spot', fullName: 'Spotlight Search (Cmd + Space)' },
  0x2ce30112: { icon: Search, short: 'Spot', fullName: 'Spotlight Search (Cmd + Space)' },
  0x029f0003: { icon: Search, short: 'Mac', fullName: 'macOS Quick Action' },
  0x02a00003: { icon: Search, short: 'Dict', fullName: 'macOS Dictation / Siri' },

  // Unshown Standard HID keys with cleaner short cap labels
  0x00490000: { short: 'Ins', fullName: 'Insert' },
  0x00460000: { short: 'Prt', fullName: 'Print Screen' },
  0x00470000: { short: 'Scr', fullName: 'Scroll Lock' },
  0x00480000: { short: 'Pau', fullName: 'Pause / Break' },
  0x00000000: { short: '—', fullName: 'Unassigned / Transparent' },
};

export function getKeycodeVisual(
  code: number,
  osLayoutMap?: Map<string, string>
): KeycodeVisualMeta {
  const unsigned = code >>> 0;
  const preset = KEYCODE_VISUAL_MAP[unsigned];
  if (preset) return preset;

  if ((unsigned & 0xff) === 0x09) {
    const slot = (unsigned >>> 16) & 0xff;
    const mode = (unsigned >>> 8) & 0xff;
    const modeLabel = mode === 1 ? 'Toggle Loop' : mode === 2 ? 'Hold to Loop' : 'Play N×';
    return {
      icon: Play,
      short: `M${slot + 1}`,
      fullName: `Macro M${slot + 1} (${modeLabel})`,
    };
  }

  const formatted = formatAkkoKeycode(unsigned, osLayoutMap);
  return {
    short: formatted,
    fullName: formatted,
  };
}

/** Crisp Wooting-style micro-icons for keycap badges and legend pills */
export const ModeBadgeIcons = {
  RT: (props: { className?: string }) => <Zap className={props.className ?? 'h-2.5 w-2.5 text-sky-400'} />,
  SOCD: (props: { className?: string }) => (
    <ArrowLeftRight className={props.className ?? 'h-2.5 w-2.5 text-emerald-400'} />
  ),
  DKS: (props: { className?: string }) => (
    <Layers className={props.className ?? 'h-2.5 w-2.5 text-violet-400'} />
  ),
  MT: (props: { className?: string }) => (
    <Timer className={props.className ?? 'h-2.5 w-2.5 text-fuchsia-400'} />
  ),
  TGL: (props: { className?: string }) => (
    <ToggleRight className={props.className ?? 'h-2.5 w-2.5 text-indigo-400'} />
  ),
};
