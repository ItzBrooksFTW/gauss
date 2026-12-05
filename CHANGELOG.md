# Changelog

All notable changes to **Gauss** are tracked here under `[Unreleased]` so release notes are ready when needed.

## [Unreleased]

## [v1.1.1] - 2026-12-05

### Fixed
- **Update Checker Accuracy & Resilience:** Distinguished `No public release` (HTTP 404), `GitHub rate-limited` (HTTP 403/429), `Release assets pending`, and `GitHub unreachable` in About and App Settings instead of showing `"GitHub unreachable"` for every failure; fell through to `/releases?per_page=5` on `/releases/latest` 404; skipped redundant Helper API calls on definitive 404/rate-limit responses; and added a rate-limit-free `HEAD` redirect fallback in the native Desktop/Helper updater.

## [v1.1.0] - 2026-12-05

### Highlights
- **Local Profile Library:** Save unlimited full-keyboard profiles (Hall actuation, Rapid Trigger, DKS/SOCD/Mod-Tap, keymaps, RGB/per-key RGB, and optional Analog Gamepad settings) with custom names, tags, notes, and custom hex accent colors. Flash any saved profile to onboard slots `P1–P4` using diff-based writes, or export/import `.json` backups (backwards-compatible with legacy `gauss-profile-N.json` exports).
- **Automatic Per-Game Profile Switching & Custom `P1–P4` Nicknames:** Automatically switch onboard profiles (`P1–P4`) when launching or Alt-Tabbing into games with zero idle CPU (`SetWinEventHook`). Includes a local game scanner (Steam, Epic Games, Riot Games, GOG Galaxy, Ubisoft Connect, Xbox/Game Pass) with folder matching, a Running Apps picker, 3 fallback modes (**Previous**, **Fixed**, **Stay**), and optional OSD toasts. Works in both Gauss Desktop and Web + Gauss Helper (even when the browser tab is closed).
- **Native Win32 Tray & Desktop Tray Memory Mode:** Replaced WebView2 tray/OSD windows with native Win32/GDI+ rendering and made Gauss Desktop's Rust backend autonomous in the tray. Cuts Gauss Desktop idle RAM from ~250 MB down to **~5–10 MB** (**Low Memory** mode) or **~60–100 MB** (**Instant Reopen** mode), selectable in **App Settings → Desktop** and **Gauss Setup (`Gauss-Setup.exe`)**.
- **Built-in In-App Self-Updater:** 1-click **Update Now** in Gauss Desktop and Gauss Helper with live download progress, SHA-256 & PE signature verification, atomic swap with rollback, and automatic restart — no need to re-download `Gauss-Setup.exe` for future updates.
- **Per-Profile Analog Gamepad Mode & Settings:** Independently remember Gamepad Mode ON/OFF and settings per keyboard profile (`P1–P4`) or keep them **Shared (All)**, with 1-click **Copy to P1–P4 / All** and **Reset to Default**.
- **Profile Indicator LED:** Light up your active profile-switching key (or a chosen key) in the color of the active profile (`P1–P4`) or linked Library profile, while safely backing up and preserving existing **Per-Key Custom** RGB layouts.

### Added
- **App Key Guard** (ON by default in App Settings): prevents `Tab` focus navigation and `Space` button activation or page scrolling while testing keys in Gauss.
- **Mutual Web App & Desktop App Detection:** When both the Web App and Desktop App are open simultaneously, both grey out their UIs and prompt that only 1 instance should be used at a time.
- **Inline Step Size & Shift-Click Multiplier:** Added click step size (`0.005`–`0.10 mm`) and Shift-click multiplier (`×2`–`×20`) selectors in the Performance tab preset bar.
- **V509 RGB Animator & Directional Lighting:** Added V509 RGB animator, directional lighting controls, custom tooltips, and platform support detection / unsupported-platform screen.
- **Testing Branch Deployment:** Added `.github/workflows/deploy-testing.yml` to deploy the `testing` branch to `/testing/` without overwriting `main`.

### Changed
- **0.005 mm Precision & Official Akko Terminology:** Expanded Rapid Trigger sensitivity to `0.005–2.500 mm` (`0.005 mm` steps) and Actuation/Release steps to `0.005 mm` with `.xx5` display precision; updated Keyboard Settings labels to **RT Stabilizer Filter** (`OFF`–`100%`) and **Falsetouch Guard**.
- **4-Stage DKS Editor & Live Actuation Visuals:** Redesigned the DKS editor into an interactive 4-stage node-and-span timeline with presets; wired **Switch Visualizer** and **Keyboard Visual** to real OS key events; added a dark studio `StudioColorPicker` with 2D pad and Hex/RGB inputs.
- **Cohesive UI Motion & Micro-Interactions:** Added sliding pill indicators (`SlidingPill`), animated toggle switches (`StudioSwitch`), and smooth modal/drawer transitions (respecting `Reduce Motion`).
- **Installer (`Gauss-Setup.exe`):** Added single-instance window focus guard (`Local\GaussSetupSingleInstance`), opt-in **Also delete user settings & saved profiles** checkbox on uninstall (unchecked by default so profiles/settings are preserved), and fixed **Cancel** on uninstall to return to Setup.
- **Profiles Tab UX:** Made **Onboard Hardware Slots (`P1–P4`)** cards directly clickable to switch slots and aligned Local Profile Library card footers evenly across rows.

### Fixed
- **Hardware DKS (`CMD 0x65`):** Fixed stage bit-encoding, continuous-hold spans (avoiding the stock V509 `0x0040` stuck-key quirk on fast release), Stage 1 actuation, on-demand flash hydration, write-race prevention, and RT/SOCD conflict clearing.
- **Web + Helper & Desktop Conflict Detection:** Eliminated Chrome Local Network Access warnings, prevented the Web App tab from closing on `gauss-helper://start`, verified GitHub Release assets before advertising Helper updates, and replaced TTL presence checks with an instant `/api/web-presence` SSE stream.
- **Telemetry & UI Polish:** Scaled live travel depth and Gamepad `Full 100% Travel` to each switch profile's `maxTravelMm` (e.g. `3.40 mm` Astrolink), reset workspace scroll position on tab switch, fixed initial `SlidingPill` highlights, fixed `-`/`+` stepper focus/pressed states, and restricted tooltips to hover-only.
