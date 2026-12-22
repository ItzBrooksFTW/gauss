<p align="center">
  <img src="src-tauri/icons/icon.png" alt="Gauss logo" width="160">
</p>

# Gauss

Unofficial, open-source Hall-effect keyboard configurator for supported Akko & MonsGeek Hall-effect keyboards — proven on the **Akko MOD007S V3 HE / MOD007 Year of the Dragon V2** (`AT32F405` / V509 firmware).

- **Live Web App:** https://itzbrooksftw.github.io/gauss/
- **Windows Installer (`Gauss-Setup.exe`):** https://github.com/ItzBrooksFTW/gauss/releases/latest
- **Compatibility & Testing:** [COMPATIBILITY.md](COMPATIBILITY.md) · [TESTING.md](TESTING.md) · [CHANGELOG.md](CHANGELOG.md)

> [!NOTE]
> **Development Note:** This project is vibe coded (AI-assisted). If you're completely averse to that you can stop reading. If you're a bit more openminded, I can assure you that every feature, firmware behavior, and UI detail is tested directly on my own keyboard and iterated on until everything works and feels the way I like it (I am extremely nitpicky).

Use Gauss 100% locally in your browser over WebHID with zero installation, pair the Web App with the lightweight **Gauss Helper** (~1.2 MB pure Win32 tray service) for native background features, or install the standalone **Gauss Desktop App** — all from one unified Windows installer (no admin required).

> [!IMPORTANT]
> **Hardware Compatibility:** Gauss is only proven and tested to work on the **Akko MOD007 Year of the Dragon V2 / MOD007S V3 HE ISO Layout** (`AT32F405`, stock V509 firmware). Because Gauss talks directly to the keyboard's low-level vendor HID protocol and flash layout, I cannot guarantee compatibility with other keyboards or revisions without knowing how their specific firmware works. Experimental boards run strictly in **config-only mode** (bootloader entry and flash-erase commands are blocked). See [COMPATIBILITY.md](COMPATIBILITY.md) for the full compatibility list (72 models across 127 hardware revisions — `1` Proven, `126` Untested), or follow [TESTING.md](TESTING.md) to safely test your keyboard and submit a report on [GitHub Issues](https://github.com/ItzBrooksFTW/gauss/issues/new/choose).

---

## Three Ways to Run Gauss

| Mode | Footprint | Highlights |
| --- | --- | --- |
| **Web App (WebHID)** | Zero install (Windows, macOS, Linux, ChromeOS) | Full Hall-effect tuning, DKS, Mod-Tap, SOCD, remapping, macros, RGB painter & gallery, cross-board profiles, diagnostics, and calibration in Chrome/Edge/Opera. |
| **Web App + Gauss Helper** | ~1.2 MB (pure Win32, no WebView2) | Auto-launches via `gauss-helper://`, adds **5× faster batched native HID** (works in any browser with auto-connect), **Auto-Profile Switching**, **Rotary Knob 2:1 Filter**, **Analog Gamepad Mode** (ViGEmBus + Snappy Joystick + global hotkey + OSD), and a custom dark tray popup that keeps working even after closing your browser. |
| **Gauss Desktop App** | Standalone Tauri v2 app | Everything in one native Windows app with custom titlebar, custom tray popup, auto-connect, minimize-to-tray, automatic GitHub update checks with in-app changelog & installer, and all background features built in. |

---

## Features

### Hall Effect & Multi-Board Keyboard Configuration
- **Multi-Board Catalog (72 Models / 127 Hardware Revisions, Config-Only)**: Supports proven `akko-v509` (`MOD007S V3 HE / YOTD V2`), modern Rongyuan `ry5088` (92 staged/experimental revisions), and legacy `yc3121` (`CommonKbYc500`, 34 experimental revisions) with live **Homepage Recognized Devices** discovery and automatic per-board capability gating.
- **Precision-Aware Hall Effect Tuning**: Per-key actuation, Continuous Rapid Trigger, top/bottom deadzones, switch profiles, and an interactive switch travel visualizer — dynamically scaled across `0.1 mm`, `0.01 mm`, `0.005 mm`, and `0.001 mm` boards.
- **Hybrid Mechanical Switch (`MX`) Support**: Per-key mechanical switch profile (`0x07`) on hybrid TMR / `MOD68` boards, automatically excluding mechanical keys from magnetic controls, calibration counts, and Hall health warnings.
- **Advanced Key Modes**: SOCD (Simultaneous Opposing Cardinal Directions), Dynamic Keystroke (DKS), Mod-Tap (MT), and Toggle Key (TGL).
- **Hardware-Owned Layouts & Multi-Layer Remapping**: Sculpted physical layouts across `60%`, `65%`, `75%`, `TKL`, `98%`, and `100%` in `ANSI`, `ISO`, and `JIS`, decoupled from OS keycap legend language, with Base / Fn1 / Fn2 and rotary knob turn/press remapping.
- **Onboard Hardware Macros**: 16 onboard flash slots (`M1`–`M16`) with live keystroke recording, timeline editor, mouse clicks, text insertion, local draft Undo/Redo, and Play N× / Toggle Loop / Hold to Loop modes.
- **Lighting, Per-Key Gallery, Side LEDs & Profile Indicator**: Layout-aware RGB animator, interactive per-key brush painter with **Right-Click Eraser**, **Per-Key Lighting Gallery** (8 starter presets + compact `GAUSS-RGB1:` share codes), **Side LED Strip** controls on supported boards, and **Profile Indicator LED**.
- **Per-profile lighting** is optional. Enable it in **App Settings → Display & Interface**, select a profile, then edit **Lighting** as usual. Each profile starts with your current lighting. Gauss remembers changes automatically, including per-key colors and supported side LEDs. Turning the option off keeps your saved lighting.
  - **Web only** stores settings in this browser for this site. Keep the tab open and connected so Gauss can restore lighting when you switch profiles.
  - **Gauss Helper and Desktop** share lighting settings on this PC. Keep either app running for background switching. On boards with shared lighting, such as the FUN68 ISO, the keyboard alone cannot recall a different effect for each profile.
  - **Profile Indicator LED** is separate. Animated effects such as Breathing can run without the indicator.
- **Universal Cross-Board Profile Library & Share Codes**: Save, organize, and cross-load profiles across different layouts and travel precisions with selective category apply, Fn layer routing, author metadata, and compact `GAUSS-PROF1:` shareable codes.
- **Onboard TFT/OLED Screen Support**: Clock Sync, Language Switch, and safe RGB565 image/test-pattern upload for screen-equipped catalog boards.
- **Wireless (`2.4 GHz` & Bluetooth) Battery & Status**: Live battery badge, sleep/wake recovery, and low-battery OSD notifications on supported tri-mode keyboards.
- **App-Wide Undo & Redo (`Ctrl+Z` / `Ctrl+Y`)**: Unified 50-step command history across every editable tab (including cross-profile hardware undo).
- **Live Telemetry, Diagnostics & Guided Calibration**: Automated Performance Health Check (resting drift, dynamic magnetic sensor baseline & noise floor, link latency, and config bottlenecks), 60+ FPS anti-aliased `<canvas>` live oscilloscope, input timing / chatter / micro-drop monitor, and USB-wired guided Hall sensor calibration wizard.
- **Isolated Demo Sandbox & Visual Board Picker**: Explore 72 keyboard models (covering all 127 hardware revisions) in a self-contained in-memory sandbox without touching your real profiles or settings, with opt-in interactive keyboard input and one-click Reset Demo.
- **In-App Report Issue Button**: Opens GitHub's structured Board Test Report with your connected board's model, `dev_id`, firmware version, `VID:PID`, connection mode, and runtime mode pre-filled.

### Windows Native Background Features *(Gauss Helper or Desktop App)*
- **Background profile lighting** restores the selected profile's lighting on tray, keyboard and automatic profile changes, even with the web tab closed.
- **Auto-Profile Switching**: Automatically switches onboard keyboard profiles when alt-tabbing into games or applications, with anti-cheat process resolution (`BattlEye` / `EasyAntiCheat` / `Vanguard`), folder-based rules, and native Browse Folder / `.exe` pickers.
- **Analog Gamepad Mode (Virtual Xbox 360)**: Pure-software Hall-effect analog sticks, triggers, and buttons over Microsoft WHQL-signed **ViGEmBus v1.22.0** (with 1-click SHA-256-verified in-app install & uninstall in Settings) — never modifies your onboard keyboard profiles.
  - **Snappy Joystick & Analog SOCD**: Choose between **Classic** (`pos − neg`), **Snappy** (deeper opposing key wins at full analog value with last-pressed tie-breaker), or **Last Input** (newest opposing key immediately takes over).
  - **Circular / Square Stick Clamp**, custom response curves, deadzone & full-travel sliders, 1-click presets (**Movement**, **Racing**, **Dual-Stick**), and lock-free keyboard key suppression.
  - **Global Toggle Hotkey**: Toggle Gamepad Mode anywhere (even in-game or when bound modifiers are suppressed), with optional subtle audio chime and click-through non-focus-stealing **OSD popup**.
- **Rotary Knob 2:1 Click Filter**: Fixes the MOD007S V3 HE encoder sending two volume pulses per tactile detent by filtering the in-between pulse cleanly via a Windows `WH_KEYBOARD_LL` hook — zero profile edits, zero volume-bar flicker, and automatically hidden/suspended on knobless keyboards.
- **Custom Dark System Tray Popup**: Per-Monitor HiDPI dark Gauss popup with dynamic `P1–P2` / `P1–P4` profile switching, Knob 2:1 Filter toggle, Gamepad Mode toggle, and Start with Windows toggle.
- **Launch Update Popup & In-App Changelog**: Automatically checks for updates across **Gauss Desktop**, **Gauss Helper**, and the **Web App**, shows formatted release notes with a per-version *"Don't ask me again"* option, and supports inline Desktop updates via `Gauss-Setup.exe`.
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
> **Windows-only features:** **Gauss Desktop**, **Gauss Helper** (batched native HID & tray), **Auto-Profile Switching**, **Rotary Knob 2:1 Filter**, and **Analog Gamepad Mode** (ViGEmBus) rely on Windows-only drivers and hooks and are not available on macOS, Linux, or ChromeOS.

- **Linux (`udev` rule required):** Linux blocks non-root browser access to `/dev/hidraw*` by default. Run this once in a terminal (covers USB wired, 2.4 GHz dongle, and Bluetooth across all supported VIDs `3151`, `38EE`, `39AB`), then reconnect your keyboard:
  ```bash
  printf 'KERNEL=="hidraw*", SUBSYSTEM=="hidraw", SUBSYSTEMS=="hid", KERNELS=="000[35]:3151:*", MODE="0660", TAG+="uaccess"\nKERNEL=="hidraw*", SUBSYSTEM=="hidraw", SUBSYSTEMS=="hid", KERNELS=="000[35]:38EE:*", MODE="0660", TAG+="uaccess"\nKERNEL=="hidraw*", SUBSYSTEM=="hidraw", SUBSYSTEMS=="hid", KERNELS=="000[35]:39AB:*", MODE="0660", TAG+="uaccess"\n' | sudo tee /etc/udev/rules.d/70-gauss-keyboards.rules && sudo udevadm control --reload-rules && sudo udevadm trigger --subsystem-match=hidraw --action=add
  ```
  *(Use a native `.deb` / `.rpm` / distro Chromium package — Snap and Flatpak browsers often sandbox raw USB HID access even after adding a `udev` rule.)*
- **macOS:** Use Chrome, Edge, or Opera (Safari and Firefox do not support WebHID). If the browser cannot open the keyboard, enable it under **System Settings → Privacy & Security → Input Monitoring** and restart the browser.
- **ChromeOS:** Connect the keyboard directly over USB and grant access in Chrome's WebHID prompt.

---

## Development & Building from Source

### Web App
```bash
npm install
npm run dev        # http://localhost:5173/
npm run typecheck  # Fast TypeScript check
npm run build      # Type-check + production Vite bundle (dist/)
```

### Desktop App, Helper & Unified Installer (Windows, requires Rust toolchain)
```bash
npm run desktop:dev           # Run Tauri v2 desktop app in dev mode
npm run check:desktop         # Fast cargo check for src-tauri
npm run check:helper          # Fast cargo check for src-helper
npm run check:installer       # Fast cargo check for src-installer
npx tauri build --no-bundle   # Build src-tauri/target/release/gauss.exe
npm run helper:build          # Build src-helper/target/release/gauss-helper.exe (~1.2 MB)
npm run installer:build       # Compress & bundle both into src-installer/target/release/Gauss-Setup.exe
```

---

## Support Gauss

If you find Gauss useful and would like to support its development, you can [throw me something on Ko-fi](https://ko-fi.com/itzbrooksftw). Donations are entirely optional. Gauss will stay **free** and **open-source** regardless.

---

## License

Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE).

## Disclaimer

Unofficial, independent open-source project — not affiliated with, endorsed by, or sponsored by Akko, MonsGeek, Veekos, or Rongyuan. All product names, trademarks, and registered trademarks are property of their respective owners.
