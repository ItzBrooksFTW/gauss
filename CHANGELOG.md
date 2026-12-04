# Changelog

All notable changes to **Gauss** are tracked here under `[Unreleased]` so release notes are ready when needed.

## [Unreleased]

### Added
- **Automatic Profile Switching per Game & Custom Profile Nicknames** (100% host-side, 0% idle CPU via Windows `SetWinEventHook`, works across Gauss Desktop and Web + Gauss Helper including when the browser tab is closed):
  - **Installed Game Scanner:** On-demand local discovery of installed Steam, Epic Games, Riot Games, GOG Galaxy, Ubisoft Connect, and Xbox / Game Pass titles with **folder matching** (catches multi-executable Unreal Shipping / DX11 / DX12 / Vulkan games automatically), plus **Running Apps** picker and native **Browse `.exe`** / manual entry
  - **3 Fallback Modes:** Revert to **Previous** profile (restores whichever profile was active before launching the game), revert to a **Fixed** profile (`P1–P4`), or **Stay** on the last matched profile — plus configurable Alt-Tab flash-protection debounce (`200–600 ms`), UWP/Game Pass unwrapping, shell/overlay/Gauss ignore list, manual-override respect, and optional OSD toasts
  - **Custom `P1–P4` Profile Nicknames:** Optional host-side labels for `P1–P4` shown in sidebar profile tooltips, rule pickers, and OSD toasts, plus a quick `Auto` shortcut/tooltip next to the sidebar profile switcher
- **Per-Profile Analog Gamepad Mode & Settings** (100% host-side, never modifies onboard keyboard profiles):
  - Remembers your last Gamepad Mode ON/OFF state independently for each keyboard profile (`P1–P4`) with quick `P1–P4`, `All`, and `None` toggles — automatically restoring it and hot-swapping settings whenever switching profiles via the app, system tray, or hardware profile keys (including standalone Gauss Helper mode)
  - Added **Per-Profile** vs **Shared (All)** Gamepad settings scope so each profile can store its own bindings, preset, deadzone, full travel, button threshold, curve, circular clamp, Snappy/SOCD mode, and key suppression, plus 1-click **Copy to P1–P4 / All** and optional profile JSON export/import support
- Cohesive UI motion & micro-interaction pass (zero idle CPU, GPU-composited, full `Reduce Motion` / `prefers-reduced-motion` support):
  - **Sliding pill indicators** (`useSlidingIndicator` + `SlidingPill`) across the left navigation rail, Onboard Profile switcher (`P1–P4` in app & Desktop tray), Polling Rate bars, Quick Actuation/RT mm presets, Step Size/Shift Multiplier grids, Advanced Keys sub-tabs & key picker categories, Keymap & Macro layer switchers, Lighting effect directions & remap groups, Gamepad Snappy Joystick mode, Macro delay mode, Keyboard Settings (Polling, RT Stabilizer, OS Mode), and App Settings Close Action
  - **Animated toggle switches** (`StudioSwitch`) with sliding thumb and accent glow replacing static `ON`/`OFF` pills across Performance (Rapid Trigger), Keyboard Settings, App Settings, Gamepad Mode, and the Desktop tray popup
  - **Smooth enter & exit transitions** for modals (Remap Confirmation, Key Picker, Calibration Wizard + step transitions), the WebHID Packet Inspector drawer, OSD Toast, Tray Menu, and conditional banners/cards, plus consistent hover highlights, tactile `active:scale` press feedback, and keyboard `focus-visible` rings
- Built-in Windows in-app self-updater (`winhttp.dll` + CNG `bcrypt.dll` SHA-256 & PE signature verification, atomic swap with rollback, and `--wait-pid` restart handoff) so users no longer need to re-download `Gauss-Setup.exe`:
  - **Gauss Desktop**: 1-click **Update Now** with live download progress and automatic restart in the header badge, landing banner, App Settings, About, and Desktop tray menu (updates `gauss.exe` independently)
  - **Gauss Helper**: Native **Update Available** card with inline progress bar and OSD toast inside the Helper system tray popup (updates `gauss-helper.exe` independently)
  - **Gauss Web App**: Notifies users when a Gauss Helper update is ready to install from the Helper tray menu, reflects live Helper update progress, and auto-reconnects when Helper restarts
  - **GitHub Releases CI**: Publishes `SHA256SUMS.txt` alongside release binaries for updater integrity verification
- Separate GitHub Pages deployment workflow (`.github/workflows/deploy-testing.yml`) for the `testing` branch at `/testing/` without overwriting the `main` production site
- Mutual Web App & Desktop App detection: when both the Web App and Desktop App are open simultaneously, both grey out their UIs and prompt that only 1 instance should be used at a time
- App Key Guard (ON by default in App Settings): prevents `Tab` focus navigation and `Space` button activation or page scrolling while testing keys in Gauss
- V509 RGB animator, directional lighting, custom tooltips, and UI polish (`2f43d3f`)
- Platform support detection and notice/unsupported-platform UI (`src/utils/platformSupport.ts`, `src/components/PlatformNoticeCard.tsx`, `src/components/UnsupportedPlatformScreen.tsx`)
- Inline click step size (`0.005`–`0.10 mm`) and Shift-click multiplier (`×2`–`×20`) selector in the Performance tab preset bar, persisted locally
- Added **Reset to Default** button (with confirmation dialog) in the Analog Gamepad Mode header to restore default bindings, deadzone, travel, button threshold, curve, and stick behavior

### Changed
- Redesigned the RGB color picker (`StudioColorPicker`) to match the app's dark anodized studio theme with a 2D saturation/brightness pad, hue slider, Hex and R/G/B inputs, and quick swatches across both Global RGB and Per-Key Painter
- Redesigned the DKS (Dynamic Keystroke) editor to an industry-standard 4-stage node-and-span timeline (click nodes to Tap, drag across nodes to Hold & Release, live travel depth bar & real-time stage/output highlighting, plus Walk → Sprint, Double Tap, and Tap · Deep Hold presets)
- Updated `README.md` with non-clickable Gauss logo and brand heading
- Expanded Rapid Trigger sensitivity range to `0.005–2.500 mm` (`0.005 mm` steps) and Actuation/Release step size to `0.005 mm` with 3-decimal `.xx5` display precision across sliders, keycaps, visualizer, and diagnostics
- Aligned Keyboard Settings, header status pill, DKS tooltip, and Health Auditor labels with the official Akko Cloud Driver terminology: replaced the `Minimum Travel Step` slider with **RT Stabilizer Filter** (`OFF` / `25%` / `50%` / `75%` / `100%`, showing stock V509's `0.10–0.30 mm` live travel-delta floor) and renamed `Global Anti-Jitter Clamp` to **Falsetouch Guard**
- Wired both **Switch Visualizer** and the main **Keyboard Visual** keycap highlights to drive live actuation directly from real OS `keydown`/`keyup` events sent by the keyboard (accounting for remaps, WASD↔Arrow swap, macOS swap, Mod-Tap, and DKS), and updated threshold markers and preview fallback to reflect **Falsetouch Guard** and **RT Stabilizer Filter** clamping

### Fixed
- Fixed Web App Gauss Helper update check advertising newer versions that are not yet uploaded to GitHub Releases: removed the Web App version override and offline fallback, and verified that `Gauss-Setup.exe` is actually attached to the published release before prompting to update
- Fixed the Web App closing its browser tab when launching Gauss Helper via `gauss-helper://start` by probing silently on startup, triggering the URI in-page on user action, and waiting on the page until Helper connects (with a **Use Web-only** / **Cancel** option)
- Fixed V509 DKS (Dynamic Keystroke) not working on hardware: corrected `CMD 0x65 sub 0x08` 2-bit stage encoding to use V509 continuous-hold spans (`val = 3`, also avoiding a stock V509 `0x0040` stuck-key quirk on fast release), corrected `CMD 0x65 sub 0x04` to configure Stage 1 Shallow Actuation (with Stage 2 reflecting hardware bottom-out), added on-demand DKS flash hydration, prevented `0x0A`/`0x65` write races, and cleanly cleared Rapid Trigger / SOCD conflicts when enabling DKS
- Made the main workspace scroll container full-width so scrolling works from the outer margins on wide screens across App Settings, Live Telemetry, Gamepad, and Macros tabs
- Fixed `-` / `+` stepper buttons losing their outline or sticking in a pressed state when Shift-clicking
- Fixed Live Telemetry oscilloscope, Travel Depth readout, and keycap travel bars displaying up to `3.60 mm` on `3.40 mm` Akko Astrolink switches by scaling and clamping live travel UI to each switch profile's `maxTravelMm` (with raw firmware reading shown in a tooltip when exceeded)
- Fixed Chrome Local Network Access warnings racking up in DevTools by feature-detecting and passing `targetAddressSpace: 'loopback'` on Helper fetches, checking Chrome's `loopback-network` permission state (skipping unsolicited probes on load/focus when disconnected), skipping Helper probes on non-Windows browsers, removing the 4.5-second background polling loop, and adding a 12-second timeout with backoff when waiting for `gauss-helper://start`
- Fixed Analog Gamepad **Full 100% Travel** slider max to match the configured switch profile's `maxTravelMm` (`3.40 mm` / `3.50 mm`) instead of a hardcoded `3.55 mm`, and updated all Gamepad slider value labels (`Analog Deadzone`, `Full 100% Travel`, `Digital Button Threshold`) to update live while dragging
