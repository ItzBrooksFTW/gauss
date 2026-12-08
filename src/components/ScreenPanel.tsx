import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Globe,
  Image as ImageIcon,
  Monitor,
  Palette,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { RongyuanScreenSpec } from '../protocol/rongyuan/types';

interface ScreenPanelProps {
  screen: RongyuanScreenSpec;
  busy: boolean;
  onSyncClock: () => Promise<void>;
  onSetLanguage: (isChinese: boolean) => Promise<void>;
  onSetLanguageIndex?: (langIndex: number) => Promise<void>;
  onUploadImage: (
    width: number,
    height: number,
    rgb565BeColMajor: Uint8Array,
    layerIndex: number,
    onProgress: (pct: number) => void
  ) => Promise<void>;
}

const MULTI_SCREEN_LANGUAGES: { index: number; label: string }[] = [
  { index: 0, label: 'English' },
  { index: 1, label: '中文 (简体)' },
  { index: 2, label: '中文 (繁體)' },
  { index: 3, label: '日本語' },
  { index: 4, label: '한국어' },
];

/**
 * Encode an HTMLCanvasElement's exact pixel data into Rongyuan TFT RGB565 Big-Endian,
 * column-major scan order (`x` outer loop, `y` inner loop), verified from Akko `db09bebc.js`
 * (`cImageDataToScreenData` + `numToRgb565Num`).
 */
function encodeCanvasToRgb565BeColMajor(canvas: HTMLCanvasElement): Uint8Array {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Unable to read canvas 2D context.');
  const { width, height } = canvas;
  const img = ctx.getImageData(0, 0, width, height).data;
  const out = new Uint8Array(width * height * 2);
  let pos = 0;
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      const i = (y * width + x) * 4;
      const r = img[i];
      const g = img[i + 1];
      const b = img[i + 2];
      const rgb565 = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
      out[pos++] = (rgb565 >> 8) & 0xff;
      out[pos++] = rgb565 & 0xff;
    }
  }
  return out;
}

/** Draw a 3-bar Red | Green | Blue test pattern with a top-left white corner marker */
function drawRgbTestPattern(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const third = Math.floor(w / 3);
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, third, h);
  ctx.fillStyle = '#00ff00';
  ctx.fillRect(third, 0, third, h);
  ctx.fillStyle = '#0000ff';
  ctx.fillRect(third * 2, 0, w - third * 2, h);

  // Top-left white L-marker to verify column-major / orientation immediately
  const m = Math.max(10, Math.round(Math.min(w, h) * 0.14));
  const t = Math.max(3, Math.round(m * 0.25));
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(4, 4, m, t);
  ctx.fillRect(4, 4, t, m);

  // Center label
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  const pillH = Math.max(18, Math.round(h * 0.2));
  ctx.fillRect(0, Math.round((h - pillH) / 2), w, pillH);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.max(10, Math.round(pillH * 0.55))}px monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`RGB ${w}x${h}`, w / 2, h / 2);
}

export const ScreenPanel: React.FC<ScreenPanelProps> = ({
  screen,
  busy,
  onSyncClock,
  onSetLanguage,
  onSetLanguageIndex,
  onUploadImage,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [layerIdx, setLayerIdx] = useState(0);
  const [sourceLabel, setSourceLabel] = useState<string>('RGB Test Pattern');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const layerCount = Math.max(1, Math.min(5, screen.layers || 1));
  const supportsRgb565Upload = !screen.mode || screen.mode === '16';

  useEffect(() => {
    setLayerIdx((prev) => (prev >= layerCount ? 0 : prev));
  }, [layerCount, screen.width, screen.height]);

  useEffect(() => {
    if (canvasRef.current) {
      drawRgbTestPattern(canvasRef.current);
      setSourceLabel('RGB Test Pattern');
    }
  }, [screen.width, screen.height]);

  const handleLoadTestPattern = () => {
    if (!canvasRef.current) return;
    drawRgbTestPattern(canvasRef.current);
    setSourceLabel('RGB Test Pattern');
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canvasRef.current) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        // Center-crop ("cover") to exact screen dimensions
        const scale = Math.max(screen.width / img.width, screen.height / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const dx = (screen.width - drawW) / 2;
        const dy = (screen.height - drawH) / 2;
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, screen.width, screen.height);
        ctx.drawImage(img, dx, dy, drawW, drawH);
        setSourceLabel(file.name);
        setStatusMsg(null);
        setErrorMsg(null);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setErrorMsg('Could not decode image file. Try a standard PNG, JPG, or WebP.');
    };
    img.src = url;
  };

  const handleUpload = async () => {
    if (!canvasRef.current || uploading || busy) return;
    setUploading(true);
    setProgress(0);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const payload = encodeCanvasToRgb565BeColMajor(canvasRef.current);
      await onUploadImage(screen.width, screen.height, payload, layerIdx, (pct) => {
        setProgress(pct);
      });
      setStatusMsg(`Uploaded ${sourceLabel} (${screen.width}×${screen.height} RGB565) to Layer ${layerIdx + 1}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  const handleSyncClock = async () => {
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await onSyncClock();
      setStatusMsg('Synced system date & time to keyboard screen.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLanguage = async (isChinese: boolean) => {
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await onSetLanguage(isChinese);
      setStatusMsg(`Screen language set to ${isChinese ? 'Chinese' : 'English'}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLanguageIndex = async (langIndex: number, label: string) => {
    if (!onSetLanguageIndex) return;
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await onSetLanguageIndex(langIndex);
      setStatusMsg(`Screen language set to ${label}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const disabled = busy || uploading;
  const maxPreviewW = screen.width > screen.height ? 340 : 210;
  const previewScale = Math.min(2, maxPreviewW / screen.width);
  const previewW = Math.round(screen.width * previewScale);
  const previewH = Math.round(screen.height * previewScale);

  return (
    <div className="grid gap-4 lg:grid-cols-[1.1fr_1.4fr]">
      {/* Left: Quick 1-Packet Screen Utilities + Safety Info */}
      <div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Monitor className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Onboard TFT Screen</h3>
          </div>
          <span className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
            {screen.width}×{screen.height} · RGB565
          </span>
        </div>

        {/* Clock Sync */}
        {screen.hasDate !== false && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                <Clock className="h-3.5 w-3.5 text-sky-400" />
                Sync Keyboard Clock
              </div>
              <div className="text-[11px] text-zinc-400">
                Sends your PC&apos;s current date &amp; time in a single packet (CMD 0x28).
              </div>
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void handleSyncClock()}
              className="shrink-0 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:border-sky-400/70 hover:bg-sky-500/20 active:scale-95 disabled:opacity-40"
            >
              Sync Now
            </button>
          </div>
        )}

        {/* Language Switch */}
        {(screen.canSwitchLanguage || screen.canMultiLanguageSwitch) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                <Globe className="h-3.5 w-3.5 text-emerald-400" />
                Screen Language
              </div>
              <div className="text-[11px] text-zinc-400">
                {screen.canMultiLanguageSwitch && onSetLanguageIndex
                  ? 'Select the onboard screen menu language (CMD 0x27).'
                  : 'Switches onboard menu text between English and Chinese (CMD 0x27).'}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {screen.canMultiLanguageSwitch && onSetLanguageIndex ? (
                MULTI_SCREEN_LANGUAGES.map((lang) => (
                  <button
                    key={lang.index}
                    type="button"
                    disabled={disabled}
                    onClick={() => void handleLanguageIndex(lang.index, lang.label)}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-emerald-400/60 hover:text-emerald-200 active:scale-95 disabled:opacity-40"
                  >
                    {lang.label}
                  </button>
                ))
              ) : (
                <>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => void handleLanguage(false)}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-emerald-400/60 hover:text-emerald-200 active:scale-95 disabled:opacity-40"
                  >
                    English
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => void handleLanguage(true)}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-emerald-400/60 hover:text-emerald-200 active:scale-95 disabled:opacity-40"
                  >
                    中文
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Safety Architecture Callout */}
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3.5 text-[11px] leading-relaxed text-zinc-300">
          <div className="mb-1 flex items-center gap-1.5 font-semibold text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Safe Framebuffer Transfer
          </div>
          <p className="text-zinc-400">
            Gauss writes strictly to the external SPI TFT framebuffer (<span className="font-mono text-zinc-300">0xA5 → 0x25</span>)
            with live telemetry &amp; background polling paused, and permanently blocks chip-erase (<span className="font-mono text-zinc-300">0xAC</span>) and bootloader commands.
            MCU firmware is never touched.
          </p>
        </div>
      </div>

      {/* Right: RGB565 Image & Test Pattern Uploader */}
      <div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#0d1017] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Custom Image &amp; Test Pattern</h3>
          </div>
          {layerCount > 1 && (
            <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
              {Array.from({ length: layerCount }, (_, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={disabled}
                  onClick={() => setLayerIdx(idx)}
                  className={`rounded-md px-2 py-0.5 font-mono font-semibold transition ${
                    layerIdx === idx
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  L{idx + 1}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Live Exact-Resolution Canvas Preview */}
        <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/90 p-4">
          <canvas
            ref={canvasRef}
            width={screen.width}
            height={screen.height}
            style={{ width: previewW, height: previewH, imageRendering: 'pixelated' }}
            className="rounded-lg border border-zinc-700/80 shadow-lg"
          />
          <div className="mt-2 font-mono text-[10.5px] text-zinc-400">
            {sourceLabel} · {(screen.width * screen.height * 2 / 1024).toFixed(1)} KB (RGB565 BE · Col-Major)
          </div>
        </div>

        {/* Controls */}
        {!supportsRgb565Upload && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            This display uses pixel format mode <span className="font-mono">{screen.mode}</span> (non-RGB565). Image upload is currently limited to 16-bit RGB565 screens.
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-800 active:scale-95 disabled:opacity-40"
          >
            <ImageIcon className="h-3.5 w-3.5" /> Choose Image…
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={handleLoadTestPattern}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition hover:border-sky-400/60 hover:text-sky-200 active:scale-95 disabled:opacity-40"
          >
            <Palette className="h-3.5 w-3.5" /> RGB Test Pattern
          </button>
          <button
            type="button"
            disabled={disabled || !supportsRgb565Upload}
            onClick={() => void handleUpload()}
            className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 shadow-sm shadow-amber-500/20 transition hover:bg-amber-400 active:scale-95 disabled:opacity-40"
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? `Uploading ${progress}%…` : `Upload to Screen`}
          </button>
        </div>

        {/* Progress Bar */}
        {uploading && (
          <div className="space-y-1">
            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-900">
              <div
                className="h-full rounded-full bg-amber-400 transition-all duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="text-[11px] text-amber-300/90">
              Transferring TFT framebuffer ({progress}%) — do not unplug the keyboard…
            </div>
          </div>
        )}

        {statusMsg && (
          <div className="animate-panel-in flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{statusMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="animate-panel-in rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
      </div>
    </div>
  );
};
