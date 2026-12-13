<p align="center">
  <img src="src-tauri/icons/icon.png" alt="Gauss logo" width="160">
</p>

# Gauss

Unofficial, open-source Hall-effect keyboard configurator for supported Akko & MonsGeek Hall-effect keyboards — proven on the **Akko MOD007S V3 HE / MOD007 Year of the Dragon V2** (`AT32F405` / V509 firmware).

- **Live Web App:** https://itzbrooksftw.github.io/gauss/
- **Windows Installer (`Gauss-Setup.exe`):** https://github.com/ItzBrooksFTW/gauss/releases/latest

> [!NOTE]
> **Development Note:** This project is vibe coded (AI-assisted). If you're completely averse to that you can stop reading. If you're a bit more openminded, I can assure you that every feature, firmware behavior, and UI detail is tested directly on my own keyboard and iterated on until everything works and feels the way I like it (I am extremely nitpicky).

Use Gauss 100% locally in your browser over WebHID with zero installation, pair the Web App with the lightweight **Gauss Helper** (~670 KB tray service) for native background features, or install the standalone **Gauss Desktop App** — all from one unified Windows installer (no admin required).

> [!IMPORTANT]
> **Hardware Compatibility:** Gauss is only proven and tested to work on the **Akko MOD007 Year of the Dragon V2 / MOD007S V3 HE ISO Layout** (`AT32F405`, stock V509 firmware). Because Gauss talks directly to the keyboard's low-level vendor HID protocol and flash layout, I cannot guarantee compatibility with other keyboards or revisions without knowing how their specific firmware works. See [COMPATIBILITY.md](COMPATIBILITY.md) for the full 118-board compatibility list (`1` Proven, `117` Untested), or follow [TESTING.md](TESTING.md) to safely test your keyboard and submit a report on [GitHub Issues](https://github.com/ItzBrooksFTW/gauss/issues/new/choose).

---

## Three Ways to Run Gauss

| Mode | Footprint | Highlights |
| --- | --- | --- |
| **Web App (WebHID)** | Zero install (Windows, macOS, Linux, ChromeOS) | Full Hall-effect tuning, DKS, Mod-Tap, SOCD, remapping, macros, RGB painter & diagnostics in Chrome/Edge/Opera. |
| **Web App + Gauss Helper** | ~670 KB (pure Win32, no WebView2) | Auto-launches via `gauss-helper://`, adds **5× faster batched native HID** (works in any browser with auto-connect), **Rotary Knob 2:1 Filter**, **Analog Gamepad Mode** (ViGEmBus + Snappy Joystick + global hotkey + OSD), and a custom dark tray popup that keeps working even after closing your browser. |
| **Gauss Desktop App** | Standalone Tauri v2 app | Everything in one native Windows app with custom titlebar, custom tray popup, auto-connect, minimize-to-tray, automatic GitHub update checks, and all background features built in. |

---

## Features

### Hall Effect & Keyboard Configuration
- **Per-Key Hall Effect Tuning**: Actuation point (`0.10–3.60 mm`), Continuous Rapid Trigger, top/bottom deadzones, switch profiles, and an interactive switch travel visualizer.
- **Advanced Key Modes**: SOCD (Simultaneous Opposing Cardinal Directions), Dynamic Keystroke (DKS), Mod-Tap (MT), and Toggle Key (TGL).
- **Multi-Layer Remapping & Rotary Knob**: Full Base, Fn Layer 1, and Fn Layer 2 remapping (including rotary knob turn/press actions) with automatic OS keyboard layout detection and ISO/ANSI physical geometry.
- **Onboard Hardware Macros**: 16 onboard flash slots (`M1`–`M16`) with live keystroke recording, timeline editor, mouse clicks, text insertion, and Play N× / Toggle Loop / Hold to Loop modes.
- **Lighting & Per-Key RGB Painter**: Built-in lighting modes, brightness/speed controls, and an interactive per-key brush painter with undo/redo.
- **Live Telemetry & Performance Diagnostics**: Automated Performance Health Check (resting drift, 83-key sensor baseline & noise floor, USB latency, and config bottlenecks), live travel oscilloscope, input timing / chatter / micro-drop monitor, and guided Hall sensor calibration wizard.
- **Fast Batched Native HID**: Desktop App & Gauss Helper batch HID reads/writes in Rust (`hid_transact_batch` / `hid_send_feature_batch`), skip unchanged keys, and skip unused DKS/MT sub-layers for ~4–6× faster reads and bulk writes.
- **Demo Mode**: Explore and test the full interface even without a keyboard connected.

### Windows Native Background Features *(Gauss Helper or Desktop App)*
- **Analog Gamepad Mode (Virtual Xbox 360)**: Pure-software Hall-effect analog sticks, triggers, and buttons over Microsoft WHQL-signed **ViGEmBus v1.22.0** (with 1-click SHA-256-verified in-app install & uninstall in Settings) — never modifies your onboard keyboard profiles.
  - **Snappy Joystick & Analog SOCD**: Choose between **Classic** (`pos − neg`), **Snappy** (deeper opposing key wins at full analog value with last-pressed tie-breaker), or **Last Input** (newest opposing key immediately takes over).
  - **Circular / Square Stick Clamp**, custom response curves, deadzone & full-travel sliders, 1-click presets (**Movement**, **Racing**, **Dual-Stick**), and lock-free keyboard key suppression.
  - **Global Toggle Hotkey**: Toggle Gamepad Mode anywhere (even in-game or when bound modifiers are suppressed), with optional subtle audio chime and click-through non-focus-stealing **OSD popup**.
- **Rotary Knob 2:1 Click Filter**: Fixes the MOD007S V3 HE encoder sending two volume pulses per tactile detent by filtering the in-between pulse cleanly via a Windows `WH_KEYBOARD_LL` hook — zero profile edits and zero volume-bar flicker.
- **Custom Dark System Tray Popup**: Per-Monitor HiDPI dark Gauss popup with quick P1–P4 profile switching, Knob 2:1 Filter toggle, Gamepad Mode toggle, and Start with Windows toggle.
- **Automatic & Manual Update Checks**: Check for updates on demand (or automatically) across **Gauss Desktop**, **Gauss Helper**, and the **Web App** (which prompts you to refresh when a new web build is deployed), while `Gauss-Setup.exe` cleanly updates in place showing your current vs. target version.
- **Single Active Runtime**: Gauss Desktop and Gauss Helper enforce mutual exclusion at runtime and on Windows Startup so both never fight over HID, hooks, or ViGEmBus at the same time.

---

## Installation (Windows)

> Close any official vendor keyboard software (such as Akko Cloud Driver) before connecting so Gauss can access the keyboard's vendor HID interfaces.

1. Download **`Gauss-Setup.exe`** from the [latest GitHub Release](https://github.com/ItzBrooksFTW/gauss/releases/latest).
2. Run `Gauss-Setup.exe` (installs per-user to `%LOCALAPPDATA%\Gauss`, no UAC admin prompt required) and pick **Gauss Desktop App**, **Gauss Helper (Web Companion)**, or both.
3. Uninstall anytime cleanly from **Windows Settings → Installed Apps** or by re-running `Gauss-Setup.exe`.

## Using the Web App on Linux, macOS & ChromeOS

All onboard keyboard configuration features (actuation, Rapid Trigger, DKS/MT/TGL/SOCD, keymaps, macros, RGB, calibration, and live travel) communicate over standard USB HID (**WebHID**) and work in **Chrome**, **Edge**, or **Opera** on **Windows, macOS, Linux, and ChromeOS**.

> [!NOTE]
> **Windows-only features:** **Gauss Desktop**, **Gauss Helper** (batched native HID & tray), **Rotary Knob 2:1 Filter**, and **Analog Gamepad Mode** (ViGEmBus) rely on Windows-only drivers and hooks and are not available on macOS, Linux, or ChromeOS.

- **Linux (`udev` rule required):** Linux blocks non-root browser access to `/dev/hidraw*` by default. Run this once in a terminal, then unplug and replug your keyboard:
  ```bash
  printf 'KERNEL=="hidraw*", SUBSYSTEM=="hidraw", ATTRS{idVendor}=="3151", MODE="0660", TAG+="uaccess"\nKERNEL=="hidraw*", SUBSYSTEM=="hidraw", ATTRS{idVendor}=="38ee", MODE="0660", TAG+="uaccess"\nKERNEL=="hidraw*", SUBSYSTEM=="hidraw", ATTRS{idVendor}=="39ab", MODE="0660", TAG+="uaccess"\n' | sudo tee /etc/udev/rules.d/99-gauss-keyboards.rules && sudo udevadm control --reload-rules && sudo udevadm trigger
  ```
  *(Use a native `.deb` / `.rpm` / distro Chromium package — Snap and Flatpak browsers often sandbox raw USB HID access even after adding a `udev` rule.)*
- **macOS:** Use Chrome, Edge, or Opera (Safari and Firefox do not support WebHID). If the browser cannot open the keyboard, enable it under **System Settings → Privacy & Security → Input Monitoring** and restart the browser.
- **ChromeOS:** Connect the keyboard directly over USB and grant access in Chrome's WebHID prompt.

---

## Development & Building from Source

### Web App
```bash
npm install
npm run dev       # http://localhost:5173/
npm run build     # Type-check + production Vite bundle (dist/)
```

### Desktop App, Helper & Unified Installer (Windows, requires Rust toolchain)
```bash
npm run desktop:dev      # Run Tauri v2 desktop app in dev mode
npx tauri build --no-bundle   # Build src-tauri/target/release/gauss.exe
npm run helper:build     # Build src-helper/target/release/gauss-helper.exe (~670 KB)
npm run installer:build  # Compress & bundle both into src-installer/target/release/Gauss-Setup.exe
```

---

## Support Gauss

If you find Gauss useful and would like to support its development, you can [throw me something on Ko-fi](https://ko-fi.com/itzbrooksftw). Donations are entirely optional.

---

## License

Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE).

## Disclaimer

Unofficial, independent open-source project — not affiliated with, endorsed by, or sponsored by Akko, MonsGeek, Veekos, or Rongyuan. All product names, trademarks, and registered trademarks are property of their respective owners.
