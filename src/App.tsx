import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Info,
  Keyboard,
  Layers,
  Lightbulb,
  ListVideo,
  Loader2,
  Play,
  Plug,
  PlugZap,
  Radio,
  RefreshCw,
  Settings,
  Sliders,
  Terminal,
} from 'lucide-react';
import { AboutPanel, GaussMark } from './components/AboutPanel';
import { AdvancedKeysPanel } from './components/AdvancedKeysPanel';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { KeyboardVisual, type StudioTab } from './components/KeyboardVisual';
import { KeymapPanel, LightingPanel } from './components/LightingAndKeymapPanel';
import { MacroPanel } from './components/MacroPanel';
import { PerformancePanel } from './components/PerformancePanel';
import { ProtocolDrawer } from './components/ProtocolDrawer';
import { SettingsPanel } from './components/SettingsPanel';
import { KEY_BY_IDX, KNOB_BY_IDX, POLLING_RATES, RGB_EFFECTS } from './data/ukIsoLayout';
import { useOsKeyboardLayout } from './hooks/useOsKeyboardLayout';
import { AkkoV509Transport } from './protocol/akkoV509';
import { makeMacroKeycode } from './protocol/macroCodec';
import { MockAkkoTransport } from './protocol/mockDevice';
import type {
  DeviceSettings,
  KeyHallConfig,
  KeymapLayerId,
  KeyboardSnapshot,
  KeyboardTransport,
  MacroEvent,
  MacroRepeatMode,
  MacroSlot,
  PacketLogEntry,
  RgbColor,
  RgbSettings,
} from './protocol/types';

export default function App() {
  const transportRef = useRef<KeyboardTransport | null>(null);
  const adcTimerRef = useRef<number | null>(null);

  const osLayout = useOsKeyboardLayout();

  const [snapshot, setSnapshot] = useState<KeyboardSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<StudioTab>('performance');
  const [activeLayer, setActiveLayer] = useState<KeymapLayerId>('base');
  const [selectedKeys, setSelectedKeys] = useState<Set<number>>(new Set([14])); // W
  const [liveTravel, setLiveTravel] = useState<Record<number, number>>({});
  const [lastTravelEvent, setLastTravelEvent] = useState<{ keyIdx: number; seq: number; ts: number } | null>(null);
  const travelSeqRef = useRef(0);
  const [liveAdc, setLiveAdc] = useState<Record<number, number>>({});
  const [streamEnabled, setStreamEnabled] = useState(false);
  const [adcPolling, setAdcPolling] = useState(false);
  const [busyTask, setBusyTask] = useState<string | null>(null);
  const busy = busyTask !== null;
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [logs, setLogs] = useState<PacketLogEntry[]>([]);
  const [brushColor, setBrushColor] = useState<RgbColor>({ r: 245, g: 158, b: 11 });
  const [paintBrushActive, setPaintBrushActive] = useState(false);
  const perKeyDraftRef = useRef<Record<number, RgbColor> | null>(null);
  const perKeyStrokeBeforeRef = useRef<Record<number, RgbColor> | null>(null);
  const [perKeyUndoStack, setPerKeyUndoStack] = useState<Record<number, RgbColor>[]>([]);
  const [perKeyRedoStack, setPerKeyRedoStack] = useState<Record<number, RgbColor>[]>([]);
  const [macroSlots, setMacroSlots] = useState<Record<number, MacroSlot>>({});

  const flashStatus = useCallback((msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg((prev) => (prev === msg ? null : prev)), 2500);
  }, []);

  const stopLiveTimers = useCallback(async () => {
    if (adcTimerRef.current !== null) {
      window.clearInterval(adcTimerRef.current);
      adcTimerRef.current = null;
    }
    setAdcPolling(false);
    if (transportRef.current?.isConnected && streamEnabled) {
      try {
        await transportRef.current.setLiveTravelStream(false);
      } catch {
        // ignore
      }
    }
    setStreamEnabled(false);
  }, [streamEnabled]);

  useEffect(() => {
    return () => {
      if (adcTimerRef.current !== null) window.clearInterval(adcTimerRef.current);
    };
  }, []);

  const connectWith = async (transport: KeyboardTransport) => {
    setError(null);
    setBusyTask('Connecting…');
    try {
      await stopLiveTimers();
      if (transportRef.current?.isConnected) {
        await transportRef.current.disconnect();
      }
      transport.onPacketLog((entry) => {
        setLogs((prev) => [entry, ...prev].slice(0, 150));
      });
      transport.onHardwareEvent((ev) => {
        if (ev.kind === 'fnLayer') {
          setSnapshot((prev) =>
            prev
              ? { ...prev, settings: { ...prev.settings, activeFnLayer: ev.activeFnLayer } }
              : prev
          );
          setActiveLayer((prevLayer) =>
            prevLayer === 'fn1' || prevLayer === 'fn2'
              ? ev.activeFnLayer === 0
                ? 'fn1'
                : 'fn2'
              : prevLayer
          );
          flashStatus(`Keyboard switched to Fn Layer ${ev.activeFnLayer + 1}`);
        } else if (ev.kind === 'winLock') {
          setSnapshot((prev) =>
            prev ? { ...prev, settings: { ...prev.settings, winLock: ev.winLock } } : prev
          );
          flashStatus(`Win Lock ${ev.winLock ? 'ON' : 'OFF'} (hardware)`);
        } else if (ev.kind === 'rgbMode') {
          if (ev.mode !== 13) setPaintBrushActive(false);
          setSnapshot((prev) => (prev ? { ...prev, rgb: { ...prev.rgb, mode: ev.mode } } : prev));
        } else if (ev.kind === 'rgbBrightness') {
          setSnapshot((prev) =>
            prev ? { ...prev, rgb: { ...prev.rgb, brightness: ev.brightness } } : prev
          );
        } else if (ev.kind === 'rgbSpeed') {
          setSnapshot((prev) => (prev ? { ...prev, rgb: { ...prev.rgb, speed: ev.speed } } : prev));
        } else if (ev.kind === 'rgbColorPreset') {
          setSnapshot((prev) =>
            prev ? { ...prev, rgb: { ...prev.rgb, colorPreset: ev.colorPreset } } : prev
          );
        } else if (ev.kind === 'osMode') {
          setSnapshot((prev) =>
            prev ? { ...prev, settings: { ...prev.settings, osMode: ev.osMode } } : prev
          );
          void (async () => {
            if (!transportRef.current?.isConnected) return;
            try {
              const [fn1, fn2] = await Promise.all([
                transportRef.current.readKeymapLayer(0, ev.osMode, 'fn1'),
                transportRef.current.readKeymapLayer(0, ev.osMode, 'fn2'),
              ]);
              setSnapshot((prev) =>
                prev ? { ...prev, keymaps: { ...prev.keymaps, fn1, fn2 } } : prev
              );
            } catch {
              // ignore
            }
          })();
          flashStatus(`Keyboard switched to ${ev.osMode.toUpperCase()} mode`);
        } else if (ev.kind === 'profile' || ev.kind === 'sysSync') {
          void (async () => {
            if (!transportRef.current?.isConnected) return;
            try {
              const refreshed = await transportRef.current.readFullSnapshot();
              setSnapshot(refreshed);
              if (ev.kind === 'profile') {
                flashStatus(`Keyboard switched to Profile ${ev.profile + 1}`);
              }
            } catch {
              // ignore
            }
          })();
        }
      });
      await transport.connect();
      transportRef.current = transport;
      setBusyTask('Reading keyboard…');
      const snap = await transport.readFullSnapshot();
      setSnapshot(snap);
      setActiveLayer('base');
      setPerKeyUndoStack([]);
      setPerKeyRedoStack([]);
      setMacroSlots({});
      flashStatus(
        transport.isSimulator
          ? 'Demo Mode active — all controls & live travel ready'
          : `Connected to ${snap.info.productName} (${snap.info.firmwareVersion})`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleDisconnect = async () => {
    setBusyTask('Disconnecting…');
    try {
      await stopLiveTimers();
      await transportRef.current?.disconnect();
      transportRef.current = null;
      setSnapshot(null);
      setLiveTravel({});
      setLiveAdc({});
      setMacroSlots({});
    } finally {
      setBusyTask(null);
    }
  };

  const handleRefresh = async () => {
    if (!transportRef.current?.isConnected) return;
    setBusyTask('Syncing…');
    setError(null);
    try {
      const snap = await transportRef.current.readFullSnapshot();
      setSnapshot(snap);
      setActiveLayer('base');
      setPerKeyUndoStack([]);
      setPerKeyRedoStack([]);
      setMacroSlots({});
      flashStatus('Synced settings from keyboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleUpdateKeys = async (
    indices: number[],
    patch: Partial<Omit<KeyHallConfig, 'keyIdx'>>
  ) => {
    if (!transportRef.current || !snapshot || indices.length === 0) return;
    setBusyTask(indices.length > 1 ? `Writing ${indices.length} keys…` : 'Writing key config…');
    setError(null);
    try {
      await transportRef.current.writeKeyHallConfig(indices, patch, snapshot.keys);
      setSnapshot((prev) => {
        if (!prev) return prev;
        const nextKeys = { ...prev.keys };
        for (const idx of indices) {
          if (nextKeys[idx]) nextKeys[idx] = { ...nextKeys[idx], ...patch };
        }
        return { ...prev, keys: nextKeys };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleUpdateSettings = async (next: DeviceSettings) => {
    if (!transportRef.current || !snapshot) return;
    const osChanged = next.osMode !== snapshot.settings.osMode;
    setBusyTask('Writing settings…');
    setError(null);
    try {
      await transportRef.current.setKeyboardSettings(next);
      let nextKeymaps = snapshot.keymaps;
      if (osChanged) {
        setBusyTask(`Reading ${next.osMode.toUpperCase()} Fn layers…`);
        const [fn1, fn2] = await Promise.all([
          transportRef.current.readKeymapLayer(next.profile, next.osMode, 'fn1'),
          transportRef.current.readKeymapLayer(next.profile, next.osMode, 'fn2'),
        ]);
        nextKeymaps = { ...snapshot.keymaps, fn1, fn2 };
      }
      setSnapshot({ ...snapshot, settings: next, keymaps: nextKeymaps });
      flashStatus('Saved keyboard settings');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleUpdatePowerFlags = async (ledPowerOff: boolean, winLock: boolean) => {
    if (!transportRef.current || !snapshot) return;
    setBusyTask('Writing LED power flag…');
    setError(null);
    try {
      await transportRef.current.setPowerFlags(ledPowerOff, winLock);
      setSnapshot({
        ...snapshot,
        settings: { ...snapshot.settings, ledPowerOff },
      });
      flashStatus(`LED Power Cut ${ledPowerOff ? 'ON' : 'OFF'}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleUpdatePollingRate = async (code: number) => {
    if (!transportRef.current || !snapshot) return;
    setBusyTask('Writing polling rate…');
    setError(null);
    try {
      await transportRef.current.setPollingRate(code);
      setSnapshot({
        ...snapshot,
        settings: { ...snapshot.settings, pollingRateCode: code },
      });
      const hz = POLLING_RATES.find((p) => p.code === code)?.hz ?? 8000;
      flashStatus(`Polling rate set to ${hz} Hz`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleOptimizeV509 = async () => {
    if (!transportRef.current || !snapshot) return;
    setBusyTask('Applying competitive tune…');
    setError(null);
    try {
      const nextSettings: DeviceSettings = {
        ...snapshot.settings,
        pollingRateCode: 0,
        antiJitter: false,
        stabilizerLevel: 0,
      };
      const nextRgb: RgbSettings = { ...snapshot.rgb, mode: 0, brightness: 0 };
      await transportRef.current.setPollingRate(0);
      await transportRef.current.setKeyboardSettings(nextSettings);
      await transportRef.current.setRgb(nextRgb);
      setSnapshot({ ...snapshot, settings: nextSettings, rgb: nextRgb });
      flashStatus('Applied Max Competitive preset (8K · 0.10 mm · Anti-Jitter OFF · RGB OFF)');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleSwitchProfile = async (profile: number) => {
    if (!transportRef.current || !snapshot) return;
    setBusyTask(`Switching to P${profile + 1}…`);
    setError(null);
    try {
      await transportRef.current.setProfile(profile);
      const refreshed = await transportRef.current.readFullSnapshot();
      setSnapshot(refreshed);
      setActiveLayer('base');
      setPerKeyUndoStack([]);
      setPerKeyRedoStack([]);
      setMacroSlots({});
      flashStatus(`Switched to Profile ${profile + 1}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleSelectLayer = async (layer: KeymapLayerId) => {
    setActiveLayer(layer);
    if (!transportRef.current || !snapshot) return;
    if (snapshot.keymaps[layer]) return;
    setBusyTask(`Reading ${layer.toUpperCase()}…`);
    try {
      const loaded = await transportRef.current.readKeymapLayer(
        snapshot.settings.profile,
        snapshot.settings.osMode,
        layer
      );
      setSnapshot((prev) =>
        prev ? { ...prev, keymaps: { ...prev.keymaps, [layer]: loaded } } : prev
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleUpdateRgb = async (rgb: RgbSettings) => {
    if (!transportRef.current || !snapshot) return;
    if (rgb.mode !== 13) setPaintBrushActive(false);
    setBusyTask('Writing lighting…');
    setError(null);
    try {
      await transportRef.current.setRgb(rgb);
      setSnapshot({ ...snapshot, rgb });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleApplyPerKeyColors = async (
    nextColors: Record<number, RgbColor>,
    switchToPerKeyMode = true,
    opts?: { recordHistory?: boolean; prevSnapshot?: Record<number, RgbColor> }
  ) => {
    if (!transportRef.current || !snapshot) return;
    const shouldRecord = opts?.recordHistory !== false;
    if (shouldRecord) {
      const before = structuredClone(opts?.prevSnapshot ?? snapshot.perKeyRgb);
      setPerKeyUndoStack((prev) => [...prev.slice(-29), before]);
      setPerKeyRedoStack([]);
    }
    setBusyTask('Writing per-key RGB…');
    setError(null);
    try {
      await transportRef.current.writePerKeyRgb(nextColors, 0);
      let nextRgb = snapshot.rgb;
      if (switchToPerKeyMode && snapshot.rgb.mode !== 13) {
        nextRgb = {
          ...snapshot.rgb,
          mode: 13,
          brightness: snapshot.rgb.brightness === 0 ? 3 : snapshot.rgb.brightness,
        };
        await transportRef.current.setRgb(nextRgb);
      }
      setSnapshot((prev) => (prev ? { ...prev, rgb: nextRgb, perKeyRgb: nextColors } : prev));
      flashStatus('Saved per-key RGB to keyboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleUndoPerKey = async () => {
    if (!snapshot || perKeyUndoStack.length === 0 || busy) return;
    const prevColors = perKeyUndoStack[perKeyUndoStack.length - 1];
    const currentColors = structuredClone(snapshot.perKeyRgb);
    setPerKeyUndoStack((stack) => stack.slice(0, -1));
    setPerKeyRedoStack((stack) => [...stack.slice(-29), currentColors]);
    await handleApplyPerKeyColors(prevColors, true, { recordHistory: false });
  };

  const handleRedoPerKey = async () => {
    if (!snapshot || perKeyRedoStack.length === 0 || busy) return;
    const nextColors = perKeyRedoStack[perKeyRedoStack.length - 1];
    const currentColors = structuredClone(snapshot.perKeyRgb);
    setPerKeyRedoStack((stack) => stack.slice(0, -1));
    setPerKeyUndoStack((stack) => [...stack.slice(-29), currentColors]);
    await handleApplyPerKeyColors(nextColors, true, { recordHistory: false });
  };

  const handlePaintKeyLive = (keyIdx: number) => {
    setSnapshot((prev) => {
      if (!prev) return prev;
      if (!perKeyStrokeBeforeRef.current) {
        perKeyStrokeBeforeRef.current = structuredClone(prev.perKeyRgb);
      }
      const nextPerKey = { ...prev.perKeyRgb, [keyIdx]: { ...brushColor } };
      perKeyDraftRef.current = nextPerKey;
      const nextRgb = prev.rgb.mode === 13 ? prev.rgb : { ...prev.rgb, mode: 13 };
      return { ...prev, rgb: nextRgb, perKeyRgb: nextPerKey };
    });
  };

  const handlePaintStrokeEnd = () => {
    if (perKeyDraftRef.current) {
      const toCommit = perKeyDraftRef.current;
      const beforeStroke = perKeyStrokeBeforeRef.current ?? undefined;
      perKeyDraftRef.current = null;
      perKeyStrokeBeforeRef.current = null;
      void handleApplyPerKeyColors(toCommit, true, {
        recordHistory: true,
        prevSnapshot: beforeStroke,
      });
    }
  };

  const busyRef = useRef(busy);
  busyRef.current = busy;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const adcPollingRef = useRef(adcPolling);
  adcPollingRef.current = adcPolling;
  const calibratingRef = useRef(false);

  const handleCalibratingChange = useCallback((active: boolean) => {
    calibratingRef.current = active;
  }, []);

  const handleReadAdcSnapshot = useCallback(async () => {
    if (!transportRef.current?.isConnected) return {};
    return transportRef.current.readLiveAdcSnapshot();
  }, []);

  const handleReadTravelSnapshot = useCallback(async () => {
    if (!transportRef.current?.isConnected) return {};
    return transportRef.current.readLiveTravelSnapshot();
  }, []);

  const handleTopCal = useCallback(async (active: boolean) => {
    setBusyTask(active ? 'Starting top cal…' : 'Finishing top cal…');
    try {
      await transportRef.current!.setTopCalibration(active);
    } finally {
      setBusyTask(null);
    }
  }, []);

  const handleBottomCal = useCallback(async (active: boolean) => {
    setBusyTask(active ? 'Starting bottom cal…' : 'Finishing bottom cal…');
    try {
      await transportRef.current!.setBottomCalibration(active);
    } finally {
      setBusyTask(null);
    }
  }, []);

  // Lightweight background sync (~1s) over the main Config interface (0x84/0x85/0x89/0x87)
  // Detects onboard Fn+AltGr (Fn 1/2), Fn+F9..F12 (Profile), Fn+Win, Fn+O, Fn+W, and RGB hotkeys reliably
  // even when Chrome hasn't separately granted the secondary 0xFFFF:0x01 notification interface.
  useEffect(() => {
    if (!snapshot || transportRef.current?.isSimulator) return;
    let inFlight = false;
    const id = window.setInterval(async () => {
      const tr = transportRef.current;
      const cur = snapshotRef.current;
      if (
        inFlight ||
        !tr?.isConnected ||
        tr.isSimulator ||
        !cur ||
        busyRef.current ||
        adcPollingRef.current ||
        calibratingRef.current ||
        document.hidden
      ) {
        return;
      }
      inFlight = true;
      try {
        const delta = await tr.pollHardwareStateSilent();
        if (!delta || !snapshotRef.current || busyRef.current) return;
        const prev = snapshotRef.current;

        if (delta.profile !== prev.settings.profile) {
          const refreshed = await tr.readFullSnapshot();
          setSnapshot(refreshed);
          setActiveLayer('base');
          flashStatus(`Keyboard switched to Profile ${delta.profile + 1}`);
          return;
        }

        const fnChanged = delta.activeFnLayer !== prev.settings.activeFnLayer;
        const osChanged = delta.osMode !== prev.settings.osMode;
        const settingsChanged =
          fnChanged ||
          osChanged ||
          delta.ledPowerOff !== prev.settings.ledPowerOff ||
          delta.wasdArrowSwap !== prev.settings.wasdArrowSwap ||
          delta.antiJitter !== prev.settings.antiJitter ||
          delta.stabilizerLevel !== prev.settings.stabilizerLevel;
        const rgbChanged =
          delta.rgb.mode !== prev.rgb.mode ||
          delta.rgb.brightness !== prev.rgb.brightness ||
          delta.rgb.speed !== prev.rgb.speed ||
          delta.rgb.colorPreset !== prev.rgb.colorPreset ||
          delta.rgb.r !== prev.rgb.r ||
          delta.rgb.g !== prev.rgb.g ||
          delta.rgb.b !== prev.rgb.b;

        if (settingsChanged || rgbChanged) {
          let nextKeymaps = prev.keymaps;
          if (osChanged) {
            const [fn1, fn2] = await Promise.all([
              tr.readKeymapLayer(delta.profile, delta.osMode, 'fn1'),
              tr.readKeymapLayer(delta.profile, delta.osMode, 'fn2'),
            ]);
            nextKeymaps = { ...prev.keymaps, fn1, fn2 };
          }
          if (delta.rgb.mode !== 13) setPaintBrushActive(false);
          setSnapshot((s) =>
            s
              ? {
                  ...s,
                  settings: {
                    ...s.settings,
                    osMode: delta.osMode,
                    activeFnLayer: delta.activeFnLayer,
                    antiJitter: delta.antiJitter,
                    stabilizerLevel: delta.stabilizerLevel,
                    wasdArrowSwap: delta.wasdArrowSwap,
                    ledPowerOff: delta.ledPowerOff,
                  },
                  rgb: delta.rgb,
                  keymaps: nextKeymaps,
                }
              : s
          );
          if (fnChanged) {
            setActiveLayer((prevLayer) =>
              prevLayer === 'fn1' || prevLayer === 'fn2'
                ? delta.activeFnLayer === 0
                  ? 'fn1'
                  : 'fn2'
                : prevLayer
            );
            flashStatus(`Keyboard switched to Fn Layer ${delta.activeFnLayer + 1}`);
          } else if (osChanged) {
            flashStatus(`Keyboard switched to ${delta.osMode.toUpperCase()} mode`);
          }
        }
      } finally {
        inFlight = false;
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [Boolean(snapshot), flashStatus]);

  // Keyboard shortcuts for Per-Key Painter Undo (Ctrl+Z) & Redo (Ctrl+Y / Ctrl+Shift+Z)
  useEffect(() => {
    if (activeTab !== 'lighting' || snapshot?.rgb.mode !== 13) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        void handleUndoPerKey();
      } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        void handleRedoPerKey();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleRemapKey = async (keyIdx: number, code: number) => {
    if (!transportRef.current || !snapshot) return;
    const layerLabel =
      activeLayer === 'base' ? 'Base' : activeLayer === 'fn1' ? 'Fn Layer 1' : 'Fn Layer 2';
    setBusyTask(`Writing ${layerLabel}…`);
    setError(null);
    try {
      const currentMap = snapshot.keymaps[activeLayer] ?? {};
      await transportRef.current.writeKeymapEntry(
        snapshot.settings.profile,
        snapshot.settings.osMode,
        activeLayer,
        keyIdx,
        code,
        currentMap
      );
      setSnapshot((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          keymaps: {
            ...prev.keymaps,
            [activeLayer]: { ...(prev.keymaps[activeLayer] ?? {}), [keyIdx]: code },
          },
          actionSlots:
            activeLayer === 'base'
              ? { ...prev.actionSlots, 0: { ...prev.actionSlots[0], [keyIdx]: code } }
              : prev.actionSlots,
        };
      });
      flashStatus(`Updated ${layerLabel} keymap`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleReadMacroSlot = useCallback(async (slot: number): Promise<MacroSlot | null> => {
    if (!transportRef.current?.isConnected) return null;
    setBusyTask(`Reading Macro M${slot + 1}…`);
    setError(null);
    try {
      const loaded = await transportRef.current.readMacroSlot(slot);
      setMacroSlots((prev) => ({ ...prev, [slot]: loaded }));
      return loaded;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusyTask(null);
    }
  }, []);

  const handleSaveMacroSlot = async (
    slot: number,
    repeatCount: number,
    events: MacroEvent[]
  ) => {
    if (!transportRef.current?.isConnected) return;
    setBusyTask(`Saving Macro M${slot + 1}…`);
    setError(null);
    try {
      await transportRef.current.writeMacroSlot(slot, repeatCount, events);
      setMacroSlots((prev) => ({
        ...prev,
        [slot]: {
          slot,
          name: prev[slot]?.name || `Macro ${slot + 1}`,
          repeatCount,
          events,
        },
      }));
      flashStatus(`Saved Macro M${slot + 1} to keyboard`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleBindMacroToKey = async (
    keyIdx: number,
    slot: number,
    repeatMode: MacroRepeatMode
  ) => {
    await handleRemapKey(keyIdx, makeMacroKeycode(slot, repeatMode));
  };

  const handleUnbindMacroKey = async (keyIdx: number) => {
    const defaultCode =
      activeLayer === 'base'
        ? KEY_BY_IDX.get(keyIdx)?.defaultCode ?? KNOB_BY_IDX.get(keyIdx)?.defaultCode ?? 0
        : 0;
    await handleRemapKey(keyIdx, defaultCode);
  };

  const handleWriteActionSlot = async (
    indices: number[],
    slot: 0 | 1 | 2 | 3,
    code: number
  ) => {
    if (!transportRef.current || !snapshot || indices.length === 0) return;
    setBusyTask('Saving key binding…');
    setError(null);
    try {
      for (const idx of indices) {
        await transportRef.current.writeActionSlotKey(snapshot.settings.profile, slot, idx, code);
      }
      setSnapshot((prev) => {
        if (!prev) return prev;
        const nextSlotMap = { ...prev.actionSlots[slot] };
        const nextBase = slot === 0 ? { ...prev.keymaps.base } : prev.keymaps.base;
        for (const idx of indices) {
          nextSlotMap[idx] = code;
          if (slot === 0) nextBase[idx] = code;
        }
        return {
          ...prev,
          keymaps: slot === 0 ? { ...prev.keymaps, base: nextBase } : prev.keymaps,
          actionSlots: { ...prev.actionSlots, [slot]: nextSlotMap },
        };
      });
      flashStatus('Saved key binding');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleToggleStream = async () => {
    if (!transportRef.current) return;
    const next = !streamEnabled;
    try {
      await transportRef.current.setLiveTravelStream(next, (ev) => {
        setLiveTravel((prev) => ({ ...prev, [ev.keyIdx]: ev.travelUnits }));
        if (ev.travelUnits > 20) {
          travelSeqRef.current += 1;
          setLastTravelEvent({ keyIdx: ev.keyIdx, seq: travelSeqRef.current, ts: performance.now() });
        }
      });
      setStreamEnabled(next);
      if (!next) {
        setLiveTravel({});
        setLastTravelEvent(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleAdcPolling = () => {
    if (!transportRef.current) return;
    if (adcPolling) {
      if (adcTimerRef.current !== null) window.clearInterval(adcTimerRef.current);
      adcTimerRef.current = null;
      setAdcPolling(false);
      return;
    }
    setAdcPolling(true);
    const poll = async () => {
      if (!transportRef.current?.isConnected) return;
      try {
        const adc = await transportRef.current.readLiveAdcSnapshot();
        setLiveAdc(adc);
      } catch {
        // ignore transient poll errors
      }
    };
    poll();
    adcTimerRef.current = window.setInterval(poll, 250);
  };

  const handleExportJson = () => {
    if (!snapshot) return;
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gauss-profile-${snapshot.settings.profile + 1}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flashStatus('Exported profile JSON');
  };

  const handleImportJson = async (file: File) => {
    if (!transportRef.current || !snapshot) return;
    try {
      const parsed = JSON.parse(await file.text()) as KeyboardSnapshot;
      if (!parsed.keys || !parsed.settings) throw new Error('Invalid profile JSON format');
      setBusyTask('Importing profile…');
      await transportRef.current.setKeyboardSettings(parsed.settings);
      await transportRef.current.setPollingRate(parsed.settings.pollingRateCode);
      if (parsed.rgb) await transportRef.current.setRgb(parsed.rgb);
      for (const cfg of Object.values(parsed.keys)) {
        await transportRef.current.writeKeyHallConfig([cfg.keyIdx], cfg, snapshot.keys);
      }
      setSnapshot({
        ...snapshot,
        settings: parsed.settings,
        rgb: parsed.rgb ?? snapshot.rgb,
        keys: parsed.keys,
      });
      flashStatus('Imported profile to keyboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const webHidSupported = typeof navigator !== 'undefined' && 'hid' in navigator;
  const activeKeymap = snapshot?.keymaps[activeLayer] ?? snapshot?.keymaps.base ?? {};
  const effectiveFloorMm = snapshot ? 0.1 + 0.05 * snapshot.settings.stabilizerLevel : 0.1;

  const navItems: { id: StudioTab; label: string; icon: typeof Sliders }[] = [
    { id: 'performance', label: 'Performance', icon: Sliders },
    { id: 'advanced', label: 'Advanced Keys', icon: Layers },
    { id: 'keymap', label: 'Remap & Layers', icon: Keyboard },
    { id: 'macros', label: 'Macros', icon: ListVideo },
    { id: 'lighting', label: 'Lighting', icon: Lightbulb },
    { id: 'diagnostics', label: 'Live Telemetry', icon: Activity },
    { id: 'settings', label: 'Keyboard Settings', icon: Settings },
    { id: 'about', label: 'About', icon: Info },
  ];

  // Landing screen before connecting
  if (!snapshot) {
    return (
      <div className="mx-auto flex min-h-screen max-w-4xl flex-col items-center justify-center px-4 py-12">
        <div className="animate-panel-in w-full rounded-3xl border border-zinc-800/90 bg-[#0d1017]/95 p-8 text-center shadow-2xl">
          <div className="animate-hero-glow mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-500/40 bg-gradient-to-br from-amber-500/20 to-amber-700/5">
            <GaussMark className="h-9 w-9 text-amber-400" />
          </div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-950 px-3 py-1 font-mono text-[11px] text-zinc-400">
            8000 Hz Hall Effect · {osLayout.detectedName}
          </div>
          <h1 className="mb-2 text-3xl font-bold tracking-tight text-zinc-100">Gauss</h1>
          <p className="mx-auto mb-7 max-w-lg text-sm text-zinc-400">
            Open WebHID Hall-effect configurator for the{' '}
            <strong className="text-zinc-200">Akko MOD007S V3 HE / YOTD V2</strong>. Close the official Akko Cloud
            Driver before connecting so Chrome/Edge can access the keyboard.
          </p>

          {error && (
            <div className="mx-auto mb-5 max-w-lg rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-left text-xs text-red-200">
              <strong>Connection Error:</strong> {error}
            </div>
          )}

          {!webHidSupported && (
            <div className="mx-auto mb-5 max-w-md rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              WebHID requires <strong>Chrome</strong>, <strong>Edge</strong>, or <strong>Opera</strong>. You can
              still explore everything in Demo Mode below.
            </div>
          )}

          <div className="flex flex-wrap justify-center gap-3">
            <button
              disabled={busy || !webHidSupported}
              onClick={() => connectWith(new AkkoV509Transport())}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-3 text-sm font-bold text-zinc-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 disabled:opacity-40"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <PlugZap className="h-4 w-4" />
              )}
              {busy ? busyTask : 'Connect Keyboard'}
            </button>
            <button
              disabled={busy}
              onClick={() => connectWith(new MockAkkoTransport())}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-6 py-3 text-sm font-semibold text-zinc-100 transition hover:border-sky-400 hover:text-sky-300"
            >
              <Play className="h-4 w-4" /> Launch Demo Mode
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Flagship Left Navigation Rail */}
      <aside className="flex w-full shrink-0 flex-col justify-between border-b border-zinc-800/80 bg-[#0a0d13]/95 p-4 lg:w-60 lg:border-b-0 lg:border-r">
        <div>
          {/* Brand */}
          <div className="mb-5 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15">
              <GaussMark className="h-5 w-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-zinc-100">
                Gauss
              </div>
              <div className="flex items-center gap-1.5 font-mono text-[10px]">
                {busy ? (
                  <>
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin text-amber-400" />
                    <span className="truncate text-amber-300">{busyTask}</span>
                  </>
                ) : (
                  <>
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                    <span className="truncate text-emerald-400">{snapshot.info.firmwareVersion}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Profile Switcher */}
          <div className="mb-5">
            <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Onboard Profile
            </div>
            <div className="grid grid-cols-4 gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
              {[0, 1, 2, 3].map((p) => (
                <button
                  key={p}
                  disabled={busy}
                  onClick={() => handleSwitchProfile(p)}
                  className={`rounded-lg py-1.5 font-mono text-xs font-bold transition duration-150 active:scale-95 ${
                    snapshot.settings.profile === p
                      ? 'bg-amber-500 text-zinc-950 shadow shadow-amber-500/25'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  P{p + 1}
                </button>
              ))}
            </div>
          </div>

          {/* Nav Links */}
          <nav className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`group flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all duration-150 active:scale-[0.98] ${
                    active
                      ? 'border border-amber-500/35 bg-amber-500/15 text-amber-200 shadow-[inset_2px_0_0_0_rgba(245,158,11,0.85)]'
                      : 'border border-transparent text-zinc-400 hover:translate-x-0.5 hover:bg-zinc-900/80 hover:text-zinc-100'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 transition-transform duration-150 ${
                      active ? 'scale-105 text-amber-400' : 'text-zinc-500 group-hover:text-zinc-300'
                    }`}
                  />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Utility Controls */}
        <div className="mt-4 space-y-2 border-t border-zinc-800/80 pt-4">
          <button
            disabled={busy}
            onClick={handleToggleStream}
            className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              streamEnabled
                ? 'border-sky-400/60 bg-sky-400/15 text-sky-300'
                : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-sky-500/50'
            }`}
          >
            <Radio className={`h-3.5 w-3.5 ${streamEnabled ? 'animate-pulse text-sky-400' : ''}`} />
            {streamEnabled ? 'Live Key Test: ON' : 'Live Key Test: OFF'}
          </button>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              disabled={busy}
              onClick={handleRefresh}
              title="Re-read from keyboard"
              className="flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-2 text-zinc-400 hover:border-amber-400 hover:text-amber-300"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => setLogOpen((o) => !o)}
              title="Toggle WebHID Hex Packet Log"
              className={`flex items-center justify-center rounded-lg border py-2 text-xs ${
                logOpen
                  ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
            </button>
            <button
              disabled={busy}
              onClick={handleDisconnect}
              title="Disconnect"
              className="flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-2 text-zinc-400 hover:border-red-500/60 hover:text-red-300"
            >
              <Plug className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Studio Workspace */}
      <main className="flex-1 overflow-y-auto px-4 py-5 lg:px-7">
        <div className="mx-auto max-w-[1260px] space-y-4">
          {/* Quick Hardware Status Bar (convenient 1-click polling + V509 health!) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800/80 bg-[#0d1017]/90 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-zinc-300">Polling:</span>
              <div className="flex items-center gap-1">
                {POLLING_RATES.slice(0, 4).map((p) => (
                  <button
                    key={p.code}
                    disabled={busy}
                    onClick={() => handleUpdatePollingRate(p.code)}
                    className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold transition ${
                      snapshot.settings.pollingRateCode === p.code
                        ? 'bg-sky-400 text-zinc-950'
                        : 'border border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600'
                    }`}
                  >
                    {p.short}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {busy && (
                <span
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-300"
                  role="status"
                  aria-live="polite"
                >
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {busyTask}
                </span>
              )}
              <button
                disabled={busy}
                onClick={() =>
                  handleUpdateSettings({
                    ...snapshot.settings,
                    activeFnLayer: snapshot.settings.activeFnLayer === 0 ? 1 : 0,
                  })
                }
                title="Active Fn Layer on keyboard (updates live on Fn+AltGr — click to toggle)"
                className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-sky-300 transition hover:border-sky-400"
              >
                Fn {snapshot.settings.activeFnLayer + 1}
              </button>
              <button
                onClick={() => setActiveTab('settings')}
                className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                  snapshot.settings.stabilizerLevel === 0 && !snapshot.settings.antiJitter
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                }`}
                title="Click to adjust minimum travel step and anti-jitter settings"
              >
                Step: {effectiveFloorMm.toFixed(2)}mm
                {snapshot.settings.antiJitter ? ' · Clamp ON' : ''}
              </button>
              <button
                onClick={() => setActiveTab('lighting')}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                  snapshot.rgb.mode === 0
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : 'border-zinc-700 bg-zinc-900 text-zinc-300'
                }`}
              >
                RGB: {RGB_EFFECTS.find((e) => e.id === snapshot.rgb.mode)?.name ?? 'Custom'}
              </button>
            </div>
          </div>

          {/* Error Alert */}
          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
              <strong>Error:</strong> {error}
            </div>
          )}

          {/* Sculpted 75% + Knob Showcase (hidden on About view for a clean info page) */}
          {activeTab !== 'about' && (
            <KeyboardVisual
              activeTab={activeTab}
              activeLayer={activeLayer}
              keys={snapshot.keys}
              keymap={activeKeymap}
              actionSlots={snapshot.actionSlots}
              rgb={snapshot.rgb}
              perKeyRgb={snapshot.perKeyRgb}
              paintBrushActive={paintBrushActive}
              onPaintKey={handlePaintKeyLive}
              onPaintStrokeEnd={handlePaintStrokeEnd}
              selectedKeys={selectedKeys}
              onSelectKeys={setSelectedKeys}
              liveTravel={liveTravel}
              liveAdc={liveAdc}
              osLayoutMap={osLayout.layoutMap}
              osShiftedMap={osLayout.shiftedMap}
              osLayoutLabel={osLayout.detectedName}
              physicalLayout={osLayout.physicalLayout}
            />
          )}

          {/* Active Workspace View (smooth panel transition per tab) */}
          <div key={activeTab} className="animate-panel-in">
            {activeTab === 'performance' && (
              <PerformancePanel
                selectedKeys={selectedKeys}
                keys={snapshot.keys}
                liveTravel={liveTravel}
                osLayoutMap={osLayout.layoutMap}
                busy={busy}
                onUpdateKeys={handleUpdateKeys}
              />
            )}

            {activeTab === 'advanced' && (
              <AdvancedKeysPanel
                selectedKeys={selectedKeys}
                keys={snapshot.keys}
                actionSlots={snapshot.actionSlots}
                osLayoutMap={osLayout.layoutMap}
                busy={busy}
                onUpdateKeys={handleUpdateKeys}
                onWriteActionSlot={handleWriteActionSlot}
              />
            )}

            {activeTab === 'keymap' && (
              <KeymapPanel
                selectedKeys={selectedKeys}
                activeLayer={activeLayer}
                activeFnLayer={snapshot.settings.activeFnLayer}
                osMode={snapshot.settings.osMode}
                onSelectLayer={handleSelectLayer}
                onSetActiveFnLayer={(fnLayer) =>
                  handleUpdateSettings({ ...snapshot.settings, activeFnLayer: fnLayer })
                }
                keymap={activeKeymap}
                keys={snapshot.keys}
                actionSlots={snapshot.actionSlots}
                osLayoutMap={osLayout.layoutMap}
                busy={busy}
                onRemapKey={handleRemapKey}
              />
            )}

            {activeTab === 'macros' && (
              <MacroPanel
                selectedKeys={selectedKeys}
                activeLayer={activeLayer}
                onSelectLayer={handleSelectLayer}
                keymap={activeKeymap}
                allKeymaps={snapshot.keymaps}
                macroSlots={macroSlots}
                osLayoutMap={osLayout.layoutMap}
                busy={busy}
                onReadMacroSlot={handleReadMacroSlot}
                onSaveMacroSlot={handleSaveMacroSlot}
                onBindMacroToKey={handleBindMacroToKey}
                onUnbindKey={handleUnbindMacroKey}
              />
            )}

            {activeTab === 'lighting' && (
              <LightingPanel
                rgb={snapshot.rgb}
                perKeyRgb={snapshot.perKeyRgb}
                selectedKeys={selectedKeys}
                brushColor={brushColor}
                paintBrushActive={paintBrushActive}
                canUndo={perKeyUndoStack.length > 0}
                canRedo={perKeyRedoStack.length > 0}
                onUndo={handleUndoPerKey}
                onRedo={handleRedoPerKey}
                onChangeBrushColor={setBrushColor}
                onTogglePaintBrush={() => setPaintBrushActive((b) => !b)}
                onApplyPerKeyColors={handleApplyPerKeyColors}
                busy={busy}
                onUpdateRgb={handleUpdateRgb}
              />
            )}

            {activeTab === 'diagnostics' && (
              <DiagnosticsPanel
                snapshot={snapshot}
                isSimulator={transportRef.current?.isSimulator ?? false}
                selectedKeyIdx={Array.from(selectedKeys)[0]}
                lastTravelEvent={lastTravelEvent}
                liveTravel={liveTravel}
                liveAdc={liveAdc}
                osLayoutMap={osLayout.layoutMap}
                physicalLayout={osLayout.physicalLayout}
                streamEnabled={streamEnabled}
                adcPolling={adcPolling}
                busy={busy}
                onToggleStream={handleToggleStream}
                onToggleAdcPolling={handleToggleAdcPolling}
                onTopCal={handleTopCal}
                onBottomCal={handleBottomCal}
                onReadAdcSnapshot={handleReadAdcSnapshot}
                onReadTravelSnapshot={handleReadTravelSnapshot}
                onCalibratingChange={handleCalibratingChange}
                onUpdateSettings={handleUpdateSettings}
                onUpdatePollingRate={handleUpdatePollingRate}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsPanel
                settings={snapshot.settings}
                osLayoutOverride={osLayout.override}
                osLayoutLabel={osLayout.detectedName}
                onSetOsLayoutOverride={osLayout.setOverride}
                busy={busy}
                onUpdateSettings={handleUpdateSettings}
                onUpdatePowerFlags={handleUpdatePowerFlags}
                onUpdatePollingRate={handleUpdatePollingRate}
                onOptimizeV509={handleOptimizeV509}
                onExportJson={handleExportJson}
                onImportJson={handleImportJson}
                onFactoryReset={async () => {
                  setBusyTask('Resetting keyboard…');
                  try {
                    await transportRef.current!.factoryReset();
                    flashStatus('Factory reset sent — re-reading in 1s');
                    window.setTimeout(handleRefresh, 1000);
                  } finally {
                    setBusyTask(null);
                  }
                }}
                onRebootBootloader={async () => {
                  setBusyTask('Rebooting to bootloader…');
                  try {
                    await transportRef.current!.rebootToBootloader();
                    await handleDisconnect();
                    flashStatus('Keyboard rebooted into firmware bootloader mode');
                  } finally {
                    setBusyTask(null);
                  }
                }}
              />
            )}

            {activeTab === 'about' && (
              <AboutPanel
                snapshot={snapshot}
                isSimulator={transportRef.current?.isSimulator ?? false}
                osLayoutLabel={osLayout.detectedName}
                webHidSupported={webHidSupported}
              />
            )}
          </div>

          <ProtocolDrawer
            open={logOpen}
            entries={logs}
            onClose={() => setLogOpen(false)}
            onClear={() => setLogs([])}
          />
        </div>
      </main>

      {/* Floating Status & Write Toasts (fixed overlay — zero layout shift) */}
      {(busy || statusMsg) && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2"
        >
          {statusMsg && (
            <div
              key={statusMsg}
              className="animate-toast-in inline-flex items-center gap-2 rounded-full border border-emerald-500/45 bg-[#0b1412]/95 px-4 py-2 text-xs font-medium text-emerald-200 shadow-lg shadow-black/60 backdrop-blur-md"
            >
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
              <span>{statusMsg}</span>
            </div>
          )}
          {busy && (
            <div className="animate-toast-in inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-[#0d1017]/95 px-3.5 py-2 text-xs font-medium text-amber-200 shadow-lg shadow-black/50 backdrop-blur-md">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              <span>{busyTask}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
