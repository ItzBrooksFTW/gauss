# Gauss

Open-source WebHID Hall-effect keyboard configurator for the **Akko MOD007S V3 HE / MOD007 Year of the Dragon V2** (`AT32F405` / V509 firmware).

**Live Web App:** https://itzbrooksftw.github.io/gauss/

Runs 100% locally in Chromium-based browsers (Chrome, Edge, Opera) with no cloud account, telemetry, or background driver required.

## Features

- **Per-Key Hall Effect Tuning**: Actuation point (`0.10–3.60 mm`), Continuous Rapid Trigger, top/bottom deadzones, switch profiles, and an interactive switch travel visualizer.
- **Advanced Key Modes**: SOCD Snap Key, Dynamic Keystroke (DKS), Mod-Tap (MT), and Toggle Key (TGL).
- **Multi-Layer Remapping & Rotary Knob**: Full Base, Fn Layer 1, and Fn Layer 2 remapping (including rotary knob turn/press actions) with automatic OS keyboard layout detection and ISO/ANSI physical geometry.
- **Onboard Hardware Macros**: 16 onboard flash slots (`M1`–`M16`) with live keystroke recording, timeline editor, mouse clicks, text insertion, and Play N× / Toggle Loop / Hold to Loop modes.
- **Lighting & Per-Key RGB Painter**: Built-in lighting modes, brightness/speed controls, and an interactive per-key brush painter with undo/redo.
- **Live Telemetry & Performance Diagnostics**: Automated Performance Health Check (resting drift, 83-key sensor baseline & noise floor, USB latency, and config bottlenecks), live travel oscilloscope, input timing / chatter / micro-drop monitor, and guided Hall sensor calibration wizard.
- **Demo Mode**: Explore and test the full interface even without a keyboard connected.

## Getting Started

> Close the official Akko Cloud Driver before connecting so your browser can access the keyboard over WebHID.

```bash
npm install
npm run dev
```

Open `http://localhost:5173/` in Chrome, Edge, or Opera.

### Production Build

```bash
npm run build
```

## Development Note

This project is vibe coded (AI-assisted), with every feature, firmware behavior, and UI detail tested directly on my own keyboard and iterated on until everything works and feels the way I like it.

## License

Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE).

## Disclaimer

Independent open-source project — not affiliated with or endorsed by Akko.
