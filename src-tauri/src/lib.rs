mod auto_profile;
mod gamepad;
mod hid;
mod knob_filter;
mod updater;
mod web_presence;

use auto_profile::{
    AutoProfileConfig, AutoProfileState, AutoProfileStatus, InstalledGameInfo, RunningAppInfo,
};
use gamepad::{GamepadConfig, GamepadLivePreview, GamepadState};
use hid::HidState;
use knob_filter::{KnobFilterState, KnobFilterStats};
use updater::{UpdatePhase, UpdateSnapshot, UpdateTarget};
use web_presence::WebPresenceState;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, State};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TraySnapshot {
    pub connected: bool,
    pub is_simulator: bool,
    pub firmware: String,
    pub profile: u8,
    pub polling_label: String,
    pub knob_filter_enabled: bool,
    pub knob_actions_label: String,
    pub gamepad_enabled: bool,
    pub gamepad_preset_label: String,
    #[serde(default)]
    pub update_available_version: Option<String>,
    #[serde(default)]
    pub profile_names: [String; 4],
}

impl Default for TraySnapshot {
    fn default() -> Self {
        Self {
            connected: false,
            is_simulator: false,
            firmware: String::new(),
            profile: 0,
            polling_label: "8K".to_string(),
            knob_filter_enabled: false,
            knob_actions_label: "Vol - / Vol +".to_string(),
            gamepad_enabled: false,
            gamepad_preset_label: "Xbox 360 Analog".to_string(),
            update_available_version: None,
            profile_names: [String::new(), String::new(), String::new(), String::new()],
        }
    }
}

pub struct AppUpdaterState {
    busy: AtomicBool,
    snapshot: Mutex<UpdateSnapshot>,
}

impl Default for AppUpdaterState {
    fn default() -> Self {
        Self {
            busy: AtomicBool::new(false),
            snapshot: Mutex::new(UpdateSnapshot::idle(env!("CARGO_PKG_VERSION"))),
        }
    }
}

pub struct TrayState {
    minimize_to_tray: AtomicBool,
    popup_visible: AtomicBool,
    popup_gen: AtomicU64,
    snapshot: Mutex<TraySnapshot>,
}

impl Default for TrayState {
    fn default() -> Self {
        Self {
            minimize_to_tray: AtomicBool::new(true),
            popup_visible: AtomicBool::new(false),
            popup_gen: AtomicU64::new(0),
            snapshot: Mutex::new(TraySnapshot::default()),
        }
    }
}

#[derive(Default)]
pub struct OsdState {
    gen: AtomicU64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OsdToastPayload {
    title: String,
    subtitle: String,
    active: bool,
    seq: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AutostartStatus {
    enabled: bool,
    start_minimized: bool,
    disabled_by_task_manager: bool,
}

#[cfg(windows)]
const RUN_KEY_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(windows)]
const STARTUP_APPROVED_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
#[cfg(windows)]
const RUN_VALUE_NAME: &str = "Gauss";
#[cfg(windows)]
const HELPER_RUN_VALUE_NAME: &str = "GaussHelper";

fn hide_tray_popup(app: &AppHandle) {
    let ts = app.state::<TrayState>();
    ts.popup_visible.store(false, Ordering::SeqCst);
    ts.popup_gen.fetch_add(1, Ordering::SeqCst);
    if let Some(tray_win) = app.get_webview_window("tray-menu") {
        #[cfg(windows)]
        if let Ok(hwnd) = tray_win.hwnd() {
            use std::ffi::c_void;
            const SW_HIDE: i32 = 0;
            #[link(name = "user32")]
            extern "system" {
                fn ShowWindowAsync(hwnd: *mut c_void, n_cmd_show: i32) -> i32;
            }
            unsafe {
                ShowWindowAsync(hwnd.0 as *mut c_void, SW_HIDE);
            }
        }
        let _ = tray_win.hide();
    }
}

fn show_main_window(app: &AppHandle) {
    hide_tray_popup(app);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg(windows)]
fn apply_noactivate_style(hwnd_raw: usize) {
    use std::ffi::c_void;
    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_NOACTIVATE: isize = 0x0800_0000;
    const WS_EX_TOOLWINDOW: isize = 0x0000_0080;

    #[link(name = "user32")]
    extern "system" {
        fn GetWindowLongPtrW(hwnd: *mut c_void, n_index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: *mut c_void, n_index: i32, dw_new_long: isize) -> isize;
    }

    if hwnd_raw == 0 {
        return;
    }
    unsafe {
        let hwnd = hwnd_raw as *mut c_void;
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW);
    }
}

#[cfg(windows)]
fn show_window_noactivate(hwnd_raw: usize) {
    use std::ffi::c_void;
    const SW_SHOWNOACTIVATE: i32 = 4;
    const HWND_TOPMOST: isize = -1;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_SHOWWINDOW: u32 = 0x0040;

    #[link(name = "user32")]
    extern "system" {
        fn ShowWindow(hwnd: *mut c_void, n_cmd_show: i32) -> i32;
        fn SetWindowPos(
            hwnd: *mut c_void,
            hwnd_insert_after: *mut c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
    }

    if hwnd_raw == 0 {
        return;
    }
    unsafe {
        let hwnd = hwnd_raw as *mut c_void;
        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        SetWindowPos(
            hwnd,
            HWND_TOPMOST as *mut c_void,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    }
}

#[cfg(windows)]
fn spawn_tray_dismiss_watcher(app: AppHandle, hwnd_raw: usize, seq: u64) {
    use std::ffi::c_void;

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }
    #[repr(C)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    const VK_LBUTTON: i32 = 0x01;
    const VK_RBUTTON: i32 = 0x02;
    const VK_ESCAPE: i32 = 0x1B;

    #[link(name = "user32")]
    extern "system" {
        fn GetAsyncKeyState(v_key: i32) -> i16;
        fn GetCursorPos(lp_point: *mut Point) -> i32;
        fn GetWindowRect(hwnd: *mut c_void, lp_rect: *mut Rect) -> i32;
        fn IsWindowVisible(hwnd: *mut c_void) -> i32;
    }

    std::thread::spawn(move || {
        // Wait past the opening right-click release
        std::thread::sleep(std::time::Duration::from_millis(180));
        let mut prev_mouse = false;

        loop {
            let ts = app.state::<TrayState>();
            if ts.popup_gen.load(Ordering::SeqCst) != seq || !ts.popup_visible.load(Ordering::SeqCst)
            {
                return;
            }
            unsafe {
                if IsWindowVisible(hwnd_raw as *mut c_void) == 0 {
                    ts.popup_visible.store(false, Ordering::SeqCst);
                    return;
                }
                if (GetAsyncKeyState(VK_ESCAPE) as u16 & 0x8000) != 0 {
                    hide_tray_popup(&app);
                    return;
                }
                let mouse_down = ((GetAsyncKeyState(VK_LBUTTON) | GetAsyncKeyState(VK_RBUTTON))
                    as u16
                    & 0x8000)
                    != 0;
                if mouse_down && !prev_mouse {
                    let mut pt = Point { x: 0, y: 0 };
                    let mut rc = Rect {
                        left: 0,
                        top: 0,
                        right: 0,
                        bottom: 0,
                    };
                    if GetCursorPos(&mut pt) != 0
                        && GetWindowRect(hwnd_raw as *mut c_void, &mut rc) != 0
                    {
                        let inside =
                            pt.x >= rc.left && pt.x <= rc.right && pt.y >= rc.top && pt.y <= rc.bottom;
                        if !inside {
                            hide_tray_popup(&app);
                            return;
                        }
                    }
                }
                prev_mouse = mouse_down;
            }

            std::thread::sleep(std::time::Duration::from_millis(25));
        }
    });
}

fn toggle_tray_popup(app: &AppHandle, click_pos: PhysicalPosition<f64>) {
    let Some(tray_win) = app.get_webview_window("tray-menu") else {
        return;
    };

    if app.state::<TrayState>().popup_visible.load(Ordering::SeqCst) {
        hide_tray_popup(app);
        return;
    }

    let has_update_banner = app
        .state::<TrayState>()
        .snapshot
        .lock()
        .map(|s| s.update_available_version.is_some())
        .unwrap_or(false)
        || app
            .state::<AppUpdaterState>()
            .snapshot
            .lock()
            .map(|s| s.has_update())
            .unwrap_or(false);
    let desired_h = if has_update_banner { 424.0 } else { 356.0 };
    let _ = tray_win.set_size(LogicalSize::new(286.0, desired_h));

    let win_size = tray_win
        .outer_size()
        .unwrap_or(tauri::PhysicalSize::new(286, desired_h as u32));
    let w = win_size.width as i32;
    let h = win_size.height as i32;
    let cx = click_pos.x.round() as i32;
    let cy = click_pos.y.round() as i32;

    // Locate the monitor containing the tray icon click so DPI & multi-monitor clamping stay crisp
    let target_monitor = tray_win
        .available_monitors()
        .ok()
        .and_then(|list| {
            list.into_iter().find(|m| {
                let p = m.position();
                let s = m.size();
                cx >= p.x && cx < p.x + s.width as i32 && cy >= p.y && cy < p.y + s.height as i32
            })
        })
        .or_else(|| tray_win.primary_monitor().ok().flatten());

    let (x, y) = if let Some(mon) = target_monitor {
        let wa = mon.work_area();
        let wa_left = wa.position.x;
        let wa_top = wa.position.y;
        let wa_right = wa.position.x + wa.size.width as i32;
        let wa_bottom = wa.position.y + wa.size.height as i32;
        let pad = 8;

        let desired_x = cx - w / 2;
        let clamped_x = desired_x.clamp(wa_left + pad, (wa_right - w - pad).max(wa_left + pad));

        let mid_y = wa_top + (wa_bottom - wa_top) / 2;
        let desired_y = if cy >= mid_y {
            // Bottom taskbar (or overflow flyout above bottom taskbar)
            (cy - h - 10).min(wa_bottom - h - pad)
        } else {
            // Top taskbar
            (cy + 10).max(wa_top + pad)
        };
        let clamped_y = desired_y.clamp(wa_top + pad, (wa_bottom - h - pad).max(wa_top + pad));
        (clamped_x, clamped_y)
    } else {
        (cx - w / 2, (cy - h - 10).max(8))
    };

    let _ = tray_win.set_position(PhysicalPosition::new(x, y));
    if let Ok(snap) = app.state::<TrayState>().snapshot.lock() {
        let _ = tray_win.emit("tray-state-updated", snap.clone());
    }

    let ts = app.state::<TrayState>();
    let seq = ts.popup_gen.fetch_add(1, Ordering::SeqCst) + 1;
    ts.popup_visible.store(true, Ordering::SeqCst);

    // Show WITHOUT stealing focus so the Windows 11 tray overflow menu (^) stays open!
    #[cfg(windows)]
    {
        if let Ok(hwnd) = tray_win.hwnd() {
            let raw = hwnd.0 as usize;
            apply_noactivate_style(raw);
            show_window_noactivate(raw);
            spawn_tray_dismiss_watcher(app.clone(), raw, seq);
        } else {
            let _ = tray_win.show();
        }
    }
    #[cfg(not(windows))]
    {
        let _ = seq;
        let _ = tray_win.show();
        let _ = tray_win.set_focus();
    }
}

#[tauri::command]
fn get_autostart() -> Result<AutostartStatus, String> {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(run_key) = hkcu.open_subkey(RUN_KEY_PATH) {
            if let Ok(val) = run_key.get_value::<String, _>(RUN_VALUE_NAME) {
                let start_minimized = val.contains("--minimized");
                let mut disabled_by_tm = false;
                if let Ok(approved_key) = hkcu.open_subkey(STARTUP_APPROVED_PATH) {
                    if let Ok(raw) = approved_key.get_raw_value(RUN_VALUE_NAME) {
                        // Windows Task Manager sets byte 0 to odd (0x03/0x07) when disabled, even (0x02/0x06) when enabled
                        if let Some(&first) = raw.bytes.first() {
                            disabled_by_tm = (first & 1) == 1;
                        }
                    }
                }
                return Ok(AutostartStatus {
                    enabled: !disabled_by_tm,
                    start_minimized,
                    disabled_by_task_manager: disabled_by_tm,
                });
            }
        }
        Ok(AutostartStatus {
            enabled: false,
            start_minimized: true,
            disabled_by_task_manager: false,
        })
    }
    #[cfg(not(windows))]
    {
        Ok(AutostartStatus {
            enabled: false,
            start_minimized: true,
            disabled_by_task_manager: false,
        })
    }
}

#[tauri::command]
fn set_autostart(enabled: bool, start_minimized: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE, REG_BINARY};
        use winreg::{RegKey, RegValue};

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (run_key, _) = hkcu
            .create_subkey_with_flags(RUN_KEY_PATH, KEY_SET_VALUE)
            .map_err(|e| format!("Failed to open Windows startup registry key: {e}"))?;

        if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| format!("Could not resolve Gauss executable path: {e}"))?;
            let exe_str = exe.to_string_lossy();
            let cmd = if start_minimized {
                format!("\"{exe_str}\" --minimized")
            } else {
                format!("\"{exe_str}\"")
            };
            run_key
                .set_value(RUN_VALUE_NAME, &cmd)
                .map_err(|e| format!("Failed to write startup entry: {e}"))?;

            // Clear any Task Manager disabled override so Task Manager immediately reflects Enabled
            if let Ok((approved_key, _)) =
                hkcu.create_subkey_with_flags(STARTUP_APPROVED_PATH, KEY_SET_VALUE)
            {
                let approved_val = RegValue {
                    vtype: REG_BINARY,
                    bytes: vec![0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0].into(),
                };
                let _ = approved_key.set_raw_value(RUN_VALUE_NAME, &approved_val);
                let _ = approved_key.delete_value(HELPER_RUN_VALUE_NAME);
            }
            // Ensure Gauss Helper is not also scheduled at Windows startup
            let _ = run_key.delete_value(HELPER_RUN_VALUE_NAME);
        } else {
            let _ = run_key.delete_value(RUN_VALUE_NAME);
            if let Ok(approved_key) =
                hkcu.open_subkey_with_flags(STARTUP_APPROVED_PATH, KEY_SET_VALUE)
            {
                let _ = approved_key.delete_value(RUN_VALUE_NAME);
            }
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (enabled, start_minimized);
        Ok(())
    }
}

#[tauri::command]
fn set_minimize_to_tray(state: State<'_, TrayState>, enabled: bool) {
    state.minimize_to_tray.store(enabled, Ordering::SeqCst);
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) {
    app.state::<KnobFilterState>().set_focused(false);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

#[tauri::command]
fn update_tray_tooltip(app: AppHandle, tooltip: String) {
    if let Some(tray) = app.tray_by_id("gauss-tray") {
        let _ = tray.set_tooltip(Some(tooltip));
    }
}

#[tauri::command]
fn sync_tray_state(
    app: AppHandle,
    tray_state: State<'_, TrayState>,
    auto_profile_state: State<'_, AutoProfileState>,
    snapshot: TraySnapshot,
) {
    auto_profile_state.set_active_profile(snapshot.profile, false);
    if let Ok(mut guard) = tray_state.snapshot.lock() {
        *guard = snapshot.clone();
    }
    if let Some(tray_win) = app.get_webview_window("tray-menu") {
        let _ = tray_win.emit("tray-state-updated", snapshot);
    }
}

#[tauri::command]
fn get_tray_state(tray_state: State<'_, TrayState>) -> TraySnapshot {
    tray_state
        .snapshot
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn tray_open_main(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn tray_hide_menu(app: AppHandle) {
    hide_tray_popup(&app);
}

#[tauri::command]
fn tray_select_profile(
    app: AppHandle,
    tray_state: State<'_, TrayState>,
    auto_profile_state: State<'_, AutoProfileState>,
    profile: u8,
) {
    let clamped = profile.min(3);
    auto_profile_state.set_active_profile(clamped, true);
    if let Ok(mut guard) = tray_state.snapshot.lock() {
        guard.profile = clamped;
        if let Some(tray_win) = app.get_webview_window("tray-menu") {
            let _ = tray_win.emit("tray-state-updated", guard.clone());
        }
    }
    let _ = app.emit("tray-switch-profile", clamped);
}

#[tauri::command]
fn tray_toggle_knob_filter(
    app: AppHandle,
    tray_state: State<'_, TrayState>,
    knob_state: State<'_, KnobFilterState>,
) -> Result<bool, String> {
    let cur = knob_state.stats();
    let next_enabled = !cur.enabled;
    let vks = if cur.tracked_vks.is_empty() {
        vec![0xAE, 0xAF]
    } else {
        cur.tracked_vks
    };
    knob_state.configure(next_enabled, vks, cur.reset_window_ms)?;

    if let Ok(mut guard) = tray_state.snapshot.lock() {
        guard.knob_filter_enabled = next_enabled;
        if let Some(tray_win) = app.get_webview_window("tray-menu") {
            let _ = tray_win.emit("tray-state-updated", guard.clone());
        }
    }
    let _ = app.emit("tray-knob-filter-changed", next_enabled);
    Ok(next_enabled)
}

#[tauri::command]
fn set_knob_filter(
    app: AppHandle,
    tray_state: State<'_, TrayState>,
    knob_state: State<'_, KnobFilterState>,
    enabled: bool,
    vks: Vec<u32>,
    reset_window_ms: u32,
) -> Result<KnobFilterStats, String> {
    let stats = knob_state.configure(enabled, vks, reset_window_ms)?;
    if let Ok(mut guard) = tray_state.snapshot.lock() {
        guard.knob_filter_enabled = enabled;
        if let Some(tray_win) = app.get_webview_window("tray-menu") {
            let _ = tray_win.emit("tray-state-updated", guard.clone());
        }
    }
    Ok(stats)
}

#[tauri::command]
fn get_knob_filter_stats(knob_state: State<'_, KnobFilterState>) -> KnobFilterStats {
    knob_state.stats()
}

#[tauri::command]
fn reset_knob_filter_counts(knob_state: State<'_, KnobFilterState>) {
    knob_state.reset_counts();
}

#[tauri::command]
fn gamepad_probe_driver(gp: State<'_, GamepadState>) -> GamepadLivePreview {
    gp.probe_driver()
}

#[tauri::command]
async fn gamepad_install_vigembus(app: AppHandle) -> Result<GamepadLivePreview, String> {
    tauri::async_runtime::spawn_blocking(gamepad::download_and_install_vigembus)
        .await
        .map_err(|e| format!("Installer task failed: {e}"))??;
    Ok(app.state::<GamepadState>().probe_driver())
}

#[tauri::command]
async fn gamepad_uninstall_vigembus(app: AppHandle) -> Result<GamepadLivePreview, String> {
    // Release any active virtual Xbox 360 handle before uninstalling so Windows doesn't require a reboot
    app.state::<GamepadState>().stop();
    if let Ok(mut guard) = app.state::<TrayState>().snapshot.lock() {
        guard.gamepad_enabled = false;
        if let Some(tray_win) = app.get_webview_window("tray-menu") {
            let _ = tray_win.emit("tray-state-updated", guard.clone());
        }
    }
    let _ = app.emit("tray-gamepad-toggle", false);
    tauri::async_runtime::spawn_blocking(gamepad::uninstall_vigembus)
        .await
        .map_err(|e| format!("Uninstaller task failed: {e}"))??;
    Ok(app.state::<GamepadState>().probe_driver())
}

#[tauri::command]
fn gamepad_configure(
    app: AppHandle,
    tray_state: State<'_, TrayState>,
    gp: State<'_, GamepadState>,
    config: GamepadConfig,
) -> Result<GamepadLivePreview, String> {
    let res = gp.configure(config)?;
    if let Ok(mut guard) = tray_state.snapshot.lock() {
        guard.gamepad_enabled = res.active;
        if let Some(tray_win) = app.get_webview_window("tray-menu") {
            let _ = tray_win.emit("tray-state-updated", guard.clone());
        }
    }
    Ok(res)
}

#[tauri::command]
fn gamepad_get_preview(gp: State<'_, GamepadState>) -> GamepadLivePreview {
    gp.preview()
}

#[tauri::command]
fn tray_toggle_gamepad(app: AppHandle, gp: State<'_, GamepadState>) {
    let next = !gp.is_enabled();
    let _ = app.emit("tray-gamepad-toggle", next);
}

#[tauri::command]
fn gamepad_set_hotkey(vk: u32, mods: u32) {
    knob_filter::set_gamepad_hotkey(vk, mods);
}

#[tauri::command]
fn gamepad_set_hotkey_suspended(suspended: bool) {
    knob_filter::set_gamepad_hotkey_suspended(suspended);
}

#[tauri::command]
fn gamepad_play_chime(enabled: bool) {
    gamepad::play_toggle_chime(enabled);
}

#[tauri::command]
fn show_osd_toast(
    app: AppHandle,
    osd: State<'_, OsdState>,
    title: String,
    subtitle: String,
    active: bool,
) {
    let Some(win) = app.get_webview_window("osd-toast") else {
        return;
    };

    let seq = osd.gen.fetch_add(1, Ordering::SeqCst) + 1;

    // Keep OSD click-through and positioned neatly in bottom-right work area above taskbar
    let _ = win.set_ignore_cursor_events(true);
    let win_size = win
        .outer_size()
        .unwrap_or(tauri::PhysicalSize::new(340, 78));
    if let Ok(Some(mon)) = win.primary_monitor() {
        let wa = mon.work_area();
        let pad = 16;
        let x = (wa.position.x + wa.size.width as i32 - win_size.width as i32 - pad)
            .max(wa.position.x + pad);
        let y = (wa.position.y + wa.size.height as i32 - win_size.height as i32 - pad)
            .max(wa.position.y + pad);
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }

    let _ = win.emit(
        "osd-toast-show",
        OsdToastPayload {
            title,
            subtitle,
            active,
            seq,
        },
    );

    // Show WITHOUT stealing focus or activating (SW_SHOWNOACTIVATE = 4) so fullscreen games stay undisturbed
    #[cfg(windows)]
    {
        if let Ok(hwnd) = win.hwnd() {
            use std::ffi::c_void;
            const SW_SHOWNOACTIVATE: i32 = 4;
            const HWND_TOPMOST: isize = -1;
            const SWP_NOSIZE: u32 = 0x0001;
            const SWP_NOMOVE: u32 = 0x0002;
            const SWP_NOACTIVATE: u32 = 0x0010;
            const SWP_SHOWWINDOW: u32 = 0x0040;
            #[link(name = "user32")]
            extern "system" {
                fn ShowWindow(hwnd: *mut c_void, n_cmd_show: i32) -> i32;
                fn SetWindowPos(
                    hwnd: *mut c_void,
                    hwnd_insert_after: *mut c_void,
                    x: i32,
                    y: i32,
                    cx: i32,
                    cy: i32,
                    flags: u32,
                ) -> i32;
            }
            unsafe {
                ShowWindow(hwnd.0 as *mut c_void, SW_SHOWNOACTIVATE);
                SetWindowPos(
                    hwnd.0 as *mut c_void,
                    HWND_TOPMOST as *mut c_void,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                );
            }
        } else {
            let _ = win.show();
        }
    }
    #[cfg(not(windows))]
    {
        let _ = win.show();
    }

    let app_clone = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(1950));
        if app_clone.state::<OsdState>().gen.load(Ordering::SeqCst) == seq {
            if let Some(w) = app_clone.get_webview_window("osd-toast") {
                let _ = w.hide();
            }
        }
    });
}

fn quit_app(app: &AppHandle) {
    hide_tray_popup(app);
    app.state::<AutoProfileState>().stop_hook();
    app.state::<GamepadState>().stop();
    app.state::<KnobFilterState>().stop();
    app.state::<HidState>().close_all();
    let _ = app.remove_tray_by_id("gauss-tray");
    app.exit(0);
}

#[tauri::command]
fn auto_profile_set_config(
    auto_profile_state: State<'_, AutoProfileState>,
    config: AutoProfileConfig,
) -> AutoProfileStatus {
    auto_profile_state.configure(config);
    auto_profile_state.get_status()
}

#[tauri::command]
fn auto_profile_get_status(
    auto_profile_state: State<'_, AutoProfileState>,
) -> AutoProfileStatus {
    auto_profile_state.get_status()
}

#[tauri::command]
fn auto_profile_sync_active_profile(
    auto_profile_state: State<'_, AutoProfileState>,
    profile: u8,
    is_manual: bool,
) {
    auto_profile_state.set_active_profile(profile, is_manual);
}

#[tauri::command]
async fn auto_profile_list_running_apps() -> Result<Vec<RunningAppInfo>, String> {
    tauri::async_runtime::spawn_blocking(auto_profile::list_running_apps)
        .await
        .map_err(|e| format!("Failed to list running apps: {e}"))
}

#[tauri::command]
async fn auto_profile_scan_installed_games() -> Result<Vec<InstalledGameInfo>, String> {
    tauri::async_runtime::spawn_blocking(auto_profile::scan_installed_games)
        .await
        .map_err(|e| format!("Failed to scan installed games: {e}"))
}

#[tauri::command]
async fn auto_profile_browse_exe(app: AppHandle) -> Result<Option<RunningAppInfo>, String> {
    #[cfg(windows)]
    let owner_hwnd = app
        .get_webview_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|h| h.0 as usize)
        .unwrap_or(0);
    #[cfg(not(windows))]
    let owner_hwnd = {
        let _ = app;
        0usize
    };
    tauri::async_runtime::spawn_blocking(move || auto_profile::browse_exe_dialog(owner_hwnd))
        .await
        .map_err(|e| format!("Executable picker failed: {e}"))?
}

#[tauri::command]
fn app_quit(app: AppHandle) {
    quit_app(&app);
}

fn emit_app_update_progress(app: &AppHandle, snap: UpdateSnapshot) {
    if let Ok(mut guard) = app.state::<AppUpdaterState>().snapshot.lock() {
        *guard = snap.clone();
    }
    let _ = app.emit("app-update-progress", snap);
}

#[tauri::command]
fn get_app_update_state(updater_state: State<'_, AppUpdaterState>) -> UpdateSnapshot {
    updater_state
        .snapshot
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| UpdateSnapshot::idle(env!("CARGO_PKG_VERSION")))
}

#[tauri::command]
fn install_app_update(app: AppHandle) -> Result<(), String> {
    let updater_state = app.state::<AppUpdaterState>();
    if updater_state
        .busy
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(());
    }

    let main_visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(true);

    let app_clone = app.clone();
    std::thread::spawn(move || {
        let mut last_latest: Option<String> = None;
        let mut last_url: Option<String> = None;

        let res = updater::download_and_apply_update(
            UpdateTarget::Desktop,
            env!("CARGO_PKG_VERSION"),
            |snap| {
                if snap.latest_version.is_some() {
                    last_latest = snap.latest_version.clone();
                }
                if snap.release_url.is_some() {
                    last_url = snap.release_url.clone();
                }
                emit_app_update_progress(&app_clone, snap);
            },
        );

        match res {
            Ok(_rel) => {
                std::thread::sleep(std::time::Duration::from_millis(250));
                let extra: &[&str] = if main_visible { &[] } else { &["--minimized"] };
                match updater::spawn_updated_self(extra) {
                    Ok(()) => {
                        quit_app(&app_clone);
                    }
                    Err(err) => {
                        app_clone.state::<AppUpdaterState>().busy.store(false, Ordering::SeqCst);
                        emit_app_update_progress(
                            &app_clone,
                            UpdateSnapshot {
                                phase: UpdatePhase::Error,
                                current_version: updater::normalize_version(env!("CARGO_PKG_VERSION")),
                                latest_version: last_latest,
                                release_url: last_url,
                                downloaded_bytes: 0,
                                total_bytes: 0,
                                percent: 0,
                                message: None,
                                error: Some(err),
                                checked_at_ms: Some(updater::now_epoch_ms()),
                            },
                        );
                    }
                }
            }
            Err(err) => {
                app_clone.state::<AppUpdaterState>().busy.store(false, Ordering::SeqCst);
                emit_app_update_progress(
                    &app_clone,
                    UpdateSnapshot {
                        phase: UpdatePhase::Error,
                        current_version: updater::normalize_version(env!("CARGO_PKG_VERSION")),
                        latest_version: last_latest,
                        release_url: last_url,
                        downloaded_bytes: 0,
                        total_bytes: 0,
                        percent: 0,
                        message: None,
                        error: Some(err),
                        checked_at_ms: Some(updater::now_epoch_ms()),
                    },
                );
            }
        }
    });

    Ok(())
}

/// Opens a native Save As dialog and writes `contents` to the chosen JSON path.
/// Returns `Ok(true)` if saved, `Ok(false)` if the user cancelled.
#[tauri::command]
async fn save_json_file_dialog(
    app: AppHandle,
    default_name: String,
    contents: String,
) -> Result<bool, String> {
    #[cfg(windows)]
    {
        let owner_hwnd = app
            .get_webview_window("main")
            .and_then(|w| w.hwnd().ok())
            .map(|h| h.0 as usize)
            .unwrap_or(0);

        tauri::async_runtime::spawn_blocking(move || {
            use std::ffi::{c_void, OsString};
            use std::os::windows::ffi::OsStringExt;
            use std::path::PathBuf;

            const OFN_OVERWRITEPROMPT: u32 = 0x0000_0002;
            const OFN_NOCHANGEDIR: u32 = 0x0000_0008;
            const OFN_PATHMUSTEXIST: u32 = 0x0000_0800;
            const OFN_EXPLORER: u32 = 0x0008_0000;

            #[repr(C)]
            struct OpenFileNameW {
                l_struct_size: u32,
                hwnd_owner: *mut c_void,
                h_instance: *mut c_void,
                lpstr_filter: *const u16,
                lpstr_custom_filter: *mut u16,
                n_max_custom_filter: u32,
                n_filter_index: u32,
                lpstr_file: *mut u16,
                n_max_file: u32,
                lpstr_file_title: *mut u16,
                n_max_file_title: u32,
                lpstr_initial_dir: *const u16,
                lpstr_title: *const u16,
                flags: u32,
                n_file_offset: u16,
                n_file_extension: u16,
                lpstr_def_ext: *const u16,
                l_cust_data: isize,
                lpfn_hook: *const c_void,
                lp_template_name: *const u16,
                pv_reserved: *mut c_void,
                dw_reserved: u32,
                flags_ex: u32,
            }

            #[link(name = "comdlg32")]
            extern "system" {
                fn GetSaveFileNameW(lpofn: *mut OpenFileNameW) -> i32;
                fn CommDlgExtendedError() -> u32;
            }

            #[link(name = "shell32")]
            extern "system" {
                fn SHGetFolderPathW(
                    hwnd: *mut c_void,
                    csidl: i32,
                    h_token: *mut c_void,
                    dw_flags: u32,
                    psz_path: *mut u16,
                ) -> i32;
            }

            const CSIDL_DESKTOPDIRECTORY: i32 = 0x0010;
            let mut desktop_buf = [0u16; 260];
            let has_desktop = unsafe {
                SHGetFolderPathW(
                    std::ptr::null_mut(),
                    CSIDL_DESKTOPDIRECTORY,
                    std::ptr::null_mut(),
                    0,
                    desktop_buf.as_mut_ptr(),
                )
            } == 0;

            let filter: Vec<u16> = "JSON Files (*.json)\0*.json\0All Files (*.*)\0*.*\0\0"
                .encode_utf16()
                .collect();
            let title: Vec<u16> = "Export Profile JSON\0".encode_utf16().collect();
            let def_ext: Vec<u16> = "json\0".encode_utf16().collect();

            let mut file_buf = vec![0u16; 32768];
            let initial: Vec<u16> = default_name.encode_utf16().collect();
            let copy_len = initial.len().min(file_buf.len().saturating_sub(1));
            file_buf[..copy_len].copy_from_slice(&initial[..copy_len]);

            let mut ofn = OpenFileNameW {
                l_struct_size: std::mem::size_of::<OpenFileNameW>() as u32,
                hwnd_owner: owner_hwnd as *mut c_void,
                h_instance: std::ptr::null_mut(),
                lpstr_filter: filter.as_ptr(),
                lpstr_custom_filter: std::ptr::null_mut(),
                n_max_custom_filter: 0,
                n_filter_index: 1,
                lpstr_file: file_buf.as_mut_ptr(),
                n_max_file: file_buf.len() as u32,
                lpstr_file_title: std::ptr::null_mut(),
                n_max_file_title: 0,
                lpstr_initial_dir: if has_desktop {
                    desktop_buf.as_ptr()
                } else {
                    std::ptr::null()
                },
                lpstr_title: title.as_ptr(),
                flags: OFN_EXPLORER | OFN_PATHMUSTEXIST | OFN_OVERWRITEPROMPT | OFN_NOCHANGEDIR,
                n_file_offset: 0,
                n_file_extension: 0,
                lpstr_def_ext: def_ext.as_ptr(),
                l_cust_data: 0,
                lpfn_hook: std::ptr::null(),
                lp_template_name: std::ptr::null(),
                pv_reserved: std::ptr::null_mut(),
                dw_reserved: 0,
                flags_ex: 0,
            };

            let ok = unsafe { GetSaveFileNameW(&mut ofn) };
            if ok == 0 {
                let err = unsafe { CommDlgExtendedError() };
                if err == 0 {
                    return Ok(false);
                }
                return Err(format!("Save dialog failed (code {err})"));
            }

            let nul_pos = file_buf.iter().position(|&c| c == 0).unwrap_or(file_buf.len());
            let path = PathBuf::from(OsString::from_wide(&file_buf[..nul_pos]));
            std::fs::write(&path, contents.as_bytes())
                .map_err(|e| format!("Failed to write {}: {e}", path.display()))?;
            Ok(true)
        })
        .await
        .map_err(|e| format!("Save dialog task failed: {e}"))?
    }

    #[cfg(not(windows))]
    {
        let _ = (app, default_name, contents);
        Err("Native save dialog is only supported on Windows".to_string())
    }
}

fn profile_library_path() -> std::path::PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Gauss").join("profile-library.json")
}

fn profile_indicator_path() -> std::path::PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Gauss").join("profile-indicator.json")
}

#[tauri::command]
fn profile_indicator_load() -> Result<Option<String>, String> {
    let path = profile_indicator_path();
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Failed to read profile indicator config: {e}")),
    }
}

#[tauri::command]
fn profile_indicator_save(json: String) -> Result<(), String> {
    let path = profile_indicator_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create profile indicator directory: {e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json.as_bytes())
        .map_err(|e| format!("Failed to write temporary profile indicator config: {e}"))?;
    if std::fs::rename(&tmp, &path).is_err() {
        std::fs::write(&path, json.as_bytes())
            .map_err(|e| format!("Failed to save profile indicator config: {e}"))?;
        let _ = std::fs::remove_file(&tmp);
    }
    Ok(())
}

#[tauri::command]
fn profile_library_load() -> Result<Option<String>, String> {
    let path = profile_library_path();
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Failed to read profile library: {e}")),
    }
}

#[tauri::command]
fn profile_library_save(json: String) -> Result<(), String> {
    let path = profile_library_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create profile library directory: {e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json.as_bytes())
        .map_err(|e| format!("Failed to write temporary profile library: {e}"))?;
    if std::fs::rename(&tmp, &path).is_err() {
        std::fs::write(&path, json.as_bytes())
            .map_err(|e| format!("Failed to save profile library: {e}"))?;
        let _ = std::fs::remove_file(&tmp);
    }
    Ok(())
}

#[cfg(windows)]
struct SingleInstanceGuard {
    desktop_mutex: usize,
    runtime_mutex: usize,
}

#[cfg(windows)]
impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        use std::ffi::c_void;
        #[link(name = "kernel32")]
        extern "system" {
            fn CloseHandle(h: *mut c_void) -> i32;
        }
        unsafe {
            if self.runtime_mutex != 0 {
                CloseHandle(self.runtime_mutex as *mut c_void);
            }
            if self.desktop_mutex != 0 {
                CloseHandle(self.desktop_mutex as *mut c_void);
            }
        }
    }
}

#[cfg(windows)]
fn acquire_single_instance_or_focus() -> Option<SingleInstanceGuard> {
    use std::ffi::c_void;
    const ERROR_ALREADY_EXISTS: u32 = 183;
    const SW_SHOW: i32 = 5;
    const SW_RESTORE: i32 = 9;
    const WM_COMMAND: u32 = 0x0111;
    const HELPER_ID_QUIT: usize = 1099;
    const MB_OK: u32 = 0x0000_0000;
    const MB_ICONINFORMATION: u32 = 0x0000_0040;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateMutexW(attrs: *mut c_void, initial_owner: i32, name: *const u16) -> *mut c_void;
        fn GetLastError() -> u32;
        fn CloseHandle(h: *mut c_void) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn FindWindowW(class_name: *const u16, window_name: *const u16) -> *mut c_void;
        fn ShowWindow(hwnd: *mut c_void, cmd_show: i32) -> i32;
        fn SetForegroundWindow(hwnd: *mut c_void) -> i32;
        fn PostMessageW(hwnd: *mut c_void, msg: u32, w_param: usize, l_param: isize) -> i32;
        fn MessageBoxW(
            hwnd: *mut c_void,
            text: *const u16,
            caption: *const u16,
            utype: u32,
        ) -> i32;
    }

    let desktop_name: Vec<u16> = "Local\\GaussDesktopSingleInstance\0".encode_utf16().collect();
    let runtime_name: Vec<u16> = "Local\\GaussRuntimeSingleInstance\0".encode_utf16().collect();
    let helper_class: Vec<u16> = "GaussHelperTrayWindow\0".encode_utf16().collect();

    unsafe {
        let desktop_handle = CreateMutexW(std::ptr::null_mut(), 0, desktop_name.as_ptr());
        if desktop_handle.is_null() {
            return Some(SingleInstanceGuard {
                desktop_mutex: 0,
                runtime_mutex: 0,
            });
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            CloseHandle(desktop_handle);
            let title: Vec<u16> = "Gauss\0".encode_utf16().collect();
            let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
            if !hwnd.is_null() {
                ShowWindow(hwnd, SW_SHOW);
                ShowWindow(hwnd, SW_RESTORE);
                SetForegroundWindow(hwnd);
            }
            return None;
        }

        // If Gauss Helper is running, gracefully ask it to quit so Desktop & Helper never run together
        let helper_hwnd = FindWindowW(helper_class.as_ptr(), std::ptr::null());
        if !helper_hwnd.is_null() {
            PostMessageW(helper_hwnd, WM_COMMAND, HELPER_ID_QUIT, 0);
        }

        let mut runtime_handle: *mut c_void = std::ptr::null_mut();
        for attempt in 0..50 {
            let h = CreateMutexW(std::ptr::null_mut(), 0, runtime_name.as_ptr());
            if h.is_null() {
                runtime_handle = std::ptr::null_mut();
                break;
            }
            let already = GetLastError() == ERROR_ALREADY_EXISTS;
            let helper_still_up = !FindWindowW(helper_class.as_ptr(), std::ptr::null()).is_null();
            if !already && !helper_still_up {
                runtime_handle = h;
                break;
            }
            CloseHandle(h);
            if attempt == 0 || attempt == 10 {
                let hw = FindWindowW(helper_class.as_ptr(), std::ptr::null());
                if !hw.is_null() {
                    PostMessageW(hw, WM_COMMAND, HELPER_ID_QUIT, 0);
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }

        if runtime_handle.is_null() {
            CloseHandle(desktop_handle);
            let title: Vec<u16> = "Gauss\0".encode_utf16().collect();
            let body: Vec<u16> =
                "Gauss Helper is currently running and could not be closed automatically.\n\nClose Gauss Helper from the system tray and try launching Gauss Desktop again.\0"
                    .encode_utf16()
                    .collect();
            MessageBoxW(
                std::ptr::null_mut(),
                body.as_ptr(),
                title.as_ptr(),
                MB_OK | MB_ICONINFORMATION,
            );
            return None;
        }

        Some(SingleInstanceGuard {
            desktop_mutex: desktop_handle as usize,
            runtime_mutex: runtime_handle as usize,
        })
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    updater::handle_post_update_startup_args();

    #[cfg(windows)]
    let _instance_mutex = match acquire_single_instance_or_focus() {
        Some(h) => h,
        None => return,
    };

    let launched_minimized = std::env::args().any(|a| a == "--minimized");

    tauri::Builder::default()
        .manage(HidState::default())
        .manage(TrayState::default())
        .manage(KnobFilterState::default())
        .manage(GamepadState::default())
        .manage(AutoProfileState::default())
        .manage(OsdState::default())
        .manage(WebPresenceState::default())
        .manage(AppUpdaterState::default())
        .setup(move |app| {
            web_presence::start(app.handle().clone());
            {
                let emit_handle = app.handle().clone();
                app.state::<AutoProfileState>().set_callback(move |ev| {
                    let _ = emit_handle.emit("auto-profile-switch", ev);
                });
            }
            // Install WH_KEYBOARD_LL + focused hotkey subclass directly on Tauri's main Win32 UI thread
            #[cfg(windows)]
            let main_hwnd = app
                .get_webview_window("main")
                .and_then(|w| w.hwnd().ok())
                .map(|h| h.0 as usize)
                .unwrap_or(0);
            #[cfg(not(windows))]
            let main_hwnd = 0usize;
            app.state::<KnobFilterState>()
                .install_on_main_thread(app.handle().clone(), main_hwnd);

            let mut builder = TrayIconBuilder::with_id("gauss-tray")
                .tooltip("Gauss — Hall Effect Configurator")
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| match event {
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } => {
                        show_main_window(tray.app_handle());
                    }
                    TrayIconEvent::Click {
                        button: MouseButton::Right,
                        button_state: MouseButtonState::Up,
                        position,
                        ..
                    } => {
                        toggle_tray_popup(tray.app_handle(), position);
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon() {
                builder = builder.icon(icon.clone());
            }

            builder.build(app)?;

            if let Some(osd_win) = app.get_webview_window("osd-toast") {
                let _ = osd_win.set_ignore_cursor_events(true);
            }
            #[cfg(windows)]
            if let Some(tray_win) = app.get_webview_window("tray-menu") {
                if let Ok(hwnd) = tray_win.hwnd() {
                    apply_noactivate_style(hwnd.0 as usize);
                }
            }

            if launched_minimized {
                app.state::<KnobFilterState>().set_focused(false);
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            } else {
                show_main_window(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            hid::hid_probe_connected,
            hid::hid_connect,
            hid::hid_disconnect,
            hid::hid_send_feature,
            hid::hid_get_feature,
            hid::hid_transact,
            hid::hid_transact_batch,
            hid::hid_send_feature_batch,
            get_autostart,
            set_autostart,
            set_minimize_to_tray,
            hide_to_tray,
            update_tray_tooltip,
            sync_tray_state,
            get_tray_state,
            tray_open_main,
            tray_hide_menu,
            tray_select_profile,
            tray_toggle_knob_filter,
            set_knob_filter,
            get_knob_filter_stats,
            reset_knob_filter_counts,
            gamepad_probe_driver,
            gamepad_install_vigembus,
            gamepad_uninstall_vigembus,
            gamepad_configure,
            gamepad_get_preview,
            gamepad_set_hotkey,
            gamepad_set_hotkey_suspended,
            gamepad_play_chime,
            show_osd_toast,
            tray_toggle_gamepad,
            app_quit,
            get_app_update_state,
            install_app_update,
            save_json_file_dialog,
            profile_library_load,
            profile_library_save,
            profile_indicator_load,
            profile_indicator_save,
            web_presence::get_web_app_active,
            auto_profile_set_config,
            auto_profile_get_status,
            auto_profile_sync_active_profile,
            auto_profile_list_running_apps,
            auto_profile_scan_installed_games,
            auto_profile_browse_exe,
        ])
        .on_window_event(|window, event| {
            if window.label() == "osd-toast" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
                return;
            }
            if window.label() == "tray-menu" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
                return;
            }

            match event {
                tauri::WindowEvent::Focused(focused) => {
                    window.state::<KnobFilterState>().set_focused(*focused);
                }
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    let tray_state = window.state::<TrayState>();
                    if tray_state.minimize_to_tray.load(Ordering::SeqCst) {
                        api.prevent_close();
                        window.state::<KnobFilterState>().set_focused(false);
                        let _ = window.hide();
                    } else {
                        api.prevent_close();
                        quit_app(window.app_handle());
                    }
                }
                tauri::WindowEvent::Destroyed => {
                    quit_app(window.app_handle());
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Gauss desktop application");
}
