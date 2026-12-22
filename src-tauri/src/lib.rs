mod auto_profile;
mod desktop_config;
mod gamepad;
mod hid;
mod knob_filter;
#[path = "../../src-helper/src/osd.rs"]
mod osd;
mod tray_popup;
mod updater;
mod web_presence;

use auto_profile::{
    AutoProfileConfig, AutoProfileState, AutoProfileStatus, AutoProfileSwitchEvent,
    FolderPickInfo, InstalledGameInfo, RunningAppInfo,
};
use desktop_config::{DesktopRuntimeConfig, GamepadStore, ProfileIndicatorSync, TrayMemoryMode};
use gamepad::{GamepadConfig, GamepadLivePreview, GamepadState};
use hid::{HidDeviceFilter, HidState};
use knob_filter::{KnobFilterState, KnobFilterStats};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State};
use updater::{UpdatePhase, UpdateSnapshot, UpdateTarget};
use web_presence::WebPresenceState;

fn default_true() -> bool {
    true
}

fn default_max_profiles() -> u8 {
    4
}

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
    #[serde(default = "default_true")]
    pub has_knob: bool,
    #[serde(default = "default_max_profiles")]
    pub max_profiles: u8,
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
            has_knob: true,
            max_profiles: 4,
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
    tray_memory_mode: Mutex<TrayMemoryMode>,
    runtime_config: Mutex<DesktopRuntimeConfig>,
    snapshot: Mutex<TraySnapshot>,
    main_suspended: AtomicBool,
    main_unloading: AtomicBool,
    pending_resume_sync: AtomicBool,
    quitting: AtomicBool,
}

impl Default for TrayState {
    fn default() -> Self {
        let cfg = desktop_config::load_config();
        let snap = TraySnapshot {
            connected: false,
            is_simulator: false,
            firmware: cfg.firmware.clone(),
            profile: cfg.profile & 3,
            polling_label: cfg.polling_label.clone(),
            knob_filter_enabled: cfg.knob_filter_enabled,
            knob_actions_label: cfg.knob_actions_label.clone(),
            has_knob: cfg.has_knob,
            max_profiles: cfg.max_profiles.clamp(1, 4),
            gamepad_enabled: cfg.gamepad_enabled,
            gamepad_preset_label: cfg.gamepad_preset_label.clone(),
            update_available_version: None,
            profile_names: cfg.profile_names.clone(),
        };
        Self {
            minimize_to_tray: AtomicBool::new(cfg.minimize_to_tray),
            tray_memory_mode: Mutex::new(cfg.tray_memory_mode),
            runtime_config: Mutex::new(cfg),
            snapshot: Mutex::new(snap),
            main_suspended: AtomicBool::new(false),
            main_unloading: AtomicBool::new(false),
            pending_resume_sync: AtomicBool::new(false),
            quitting: AtomicBool::new(false),
        }
    }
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
#[cfg(windows)]
const HOST_WND_CLASS: &str = "GaussDesktopHostWindow";
#[cfg(windows)]
const WM_APP_SHOW_MAIN: u32 = 0x8025;

#[cfg(windows)]
mod host_window {
    use super::*;
    use std::ffi::c_void;
    use std::mem::size_of;

    const WM_COMMAND: u32 = 0x0111;

    static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

    #[repr(C)]
    struct WndClassExW {
        cb_size: u32,
        style: u32,
        lpfn_wnd_proc: unsafe extern "system" fn(*mut c_void, u32, usize, isize) -> isize,
        cb_cls_extra: i32,
        cb_wnd_extra: i32,
        h_instance: *mut c_void,
        h_icon: *mut c_void,
        h_cursor: *mut c_void,
        hbr_background: *mut c_void,
        lpsz_menu_name: *const u16,
        lpsz_class_name: *const u16,
        h_icon_sm: *mut c_void,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(name: *const u16) -> *mut c_void;
    }

    #[link(name = "user32")]
    extern "system" {
        fn RegisterClassExW(wc: *const WndClassExW) -> u16;
        fn CreateWindowExW(
            ex_style: u32,
            class_name: *const u16,
            window_name: *const u16,
            style: u32,
            x: i32,
            y: i32,
            w: i32,
            h: i32,
            parent: *mut c_void,
            menu: *mut c_void,
            instance: *mut c_void,
            param: *mut c_void,
        ) -> *mut c_void;
        fn DefWindowProcW(hwnd: *mut c_void, msg: u32, w: usize, l: isize) -> isize;
    }

    unsafe extern "system" fn host_wnd_proc(
        hwnd: *mut c_void,
        msg: u32,
        w: usize,
        l: isize,
    ) -> isize {
        if msg == WM_APP_SHOW_MAIN {
            if let Some(app) = APP_HANDLE.get() {
                create_or_focus_main_window(app);
            }
            return 0;
        }
        if msg == WM_COMMAND {
            if let Some(app) = APP_HANDLE.get() {
                match w {
                    tray_popup::ID_OPEN_MAIN => create_or_focus_main_window(app),
                    tray_popup::ID_PROFILE_0..=tray_popup::ID_PROFILE_3 => {
                        handle_tray_select_profile(app, (w - tray_popup::ID_PROFILE_0) as u8);
                    }
                    tray_popup::ID_TOGGLE_KNOB => handle_tray_toggle_knob(app),
                    tray_popup::ID_TOGGLE_GAMEPAD => handle_tray_toggle_gamepad(app),
                    tray_popup::ID_INSTALL_UPDATE => {
                        let _ = install_app_update(app.clone());
                    }
                    tray_popup::ID_QUIT => quit_app(app),
                    _ => {}
                }
            }
            return 0;
        }
        DefWindowProcW(hwnd, msg, w, l)
    }

    pub fn init_on_main_thread(app: AppHandle) -> usize {
        let _ = APP_HANDLE.set(app);
        unsafe {
            let hinst = GetModuleHandleW(std::ptr::null());
            let class_w: Vec<u16> = HOST_WND_CLASS
                .encode_utf16()
                .chain(std::iter::once(0))
                .collect();
            let title_w: Vec<u16> = "Gauss Desktop Host\0".encode_utf16().collect();
            let wc = WndClassExW {
                cb_size: size_of::<WndClassExW>() as u32,
                style: 0,
                lpfn_wnd_proc: host_wnd_proc,
                cb_cls_extra: 0,
                cb_wnd_extra: 0,
                h_instance: hinst,
                h_icon: std::ptr::null_mut(),
                h_cursor: std::ptr::null_mut(),
                hbr_background: std::ptr::null_mut(),
                lpsz_menu_name: std::ptr::null(),
                lpsz_class_name: class_w.as_ptr(),
                h_icon_sm: std::ptr::null_mut(),
            };
            RegisterClassExW(&wc);
            let hwnd = CreateWindowExW(
                0,
                class_w.as_ptr(),
                title_w.as_ptr(),
                0,
                0,
                0,
                0,
                0,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                hinst,
                std::ptr::null_mut(),
            );
            hwnd as usize
        }
    }
}

fn push_native_tray_state(app: &AppHandle) {
    let snap = app
        .state::<TrayState>()
        .snapshot
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    let upd = app
        .state::<AppUpdaterState>()
        .snapshot
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| UpdateSnapshot::idle(env!("CARGO_PKG_VERSION")));
    tray_popup::update_state(snap, upd);
}

static MAIN_UI_VISIBLE: AtomicBool = AtomicBool::new(false);

pub(crate) fn is_main_ui_visible() -> bool {
    MAIN_UI_VISIBLE.load(Ordering::Relaxed)
}

fn set_main_ui_visible(visible: bool) {
    MAIN_UI_VISIBLE.store(visible, Ordering::SeqCst);
}

pub(crate) fn is_main_ui_active(app: &AppHandle) -> bool {
    let ts = app.state::<TrayState>();
    if ts.main_suspended.load(Ordering::SeqCst) || ts.main_unloading.load(Ordering::SeqCst) {
        return false;
    }
    app.get_webview_window("main").is_some()
}

pub(crate) fn persist_hid_filters(
    app: &AppHandle,
    filters: Option<Vec<HidDeviceFilter>>,
    allowed_dev_ids: Option<Vec<u32>>,
) {
    if let Ok(mut cfg) = app.state::<TrayState>().runtime_config.lock() {
        let mut changed = false;
        if let Some(f) = filters {
            if !f.is_empty() && cfg.last_filters != f {
                cfg.last_filters = f;
                changed = true;
            }
        }
        if let Some(ids) = allowed_dev_ids {
            if !ids.is_empty() && cfg.last_allowed_dev_ids != ids {
                cfg.last_allowed_dev_ids = ids;
                changed = true;
            }
        }
        if changed {
            desktop_config::save_config(&cfg);
        }
    }
}

#[cfg(windows)]
fn suspend_main_webview(window: &tauri::WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, ICoreWebView2_3, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    };
    use webview2_com::TrySuspendCompletedHandler;
    use windows_core::Interface;

    let _ = window.with_webview(|wv| unsafe {
        if let Ok(core) = wv.controller().CoreWebView2() {
            if let Ok(wv19) = core.cast::<ICoreWebView2_19>() {
                let _ = wv19.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW);
            }
            if let Ok(wv3) = core.cast::<ICoreWebView2_3>() {
                let handler = TrySuspendCompletedHandler::create(Box::new(|_hr, _ok| Ok(())));
                let _ = wv3.TrySuspend(&handler);
            }
        }
    });
}

#[cfg(windows)]
fn resume_main_webview(window: &tauri::WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, ICoreWebView2_3, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    let _ = window.with_webview(|wv| unsafe {
        if let Ok(core) = wv.controller().CoreWebView2() {
            if let Ok(wv3) = core.cast::<ICoreWebView2_3>() {
                let _ = wv3.Resume();
            }
            if let Ok(wv19) = core.cast::<ICoreWebView2_19>() {
                let _ =
                    wv19.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL);
            }
        }
    });
}

fn build_main_window(app: &AppHandle, visible: bool) -> Option<tauri::WebviewWindow> {
    let mut builder = tauri::WebviewWindowBuilder::new(
        app,
        "main",
        tauri::WebviewUrl::App("index.html".into()),
    )
    .title("Gauss")
    .inner_size(1380.0, 840.0)
    .min_inner_size(1024.0, 640.0)
    .center()
    .decorations(false)
    .background_color(tauri::window::Color(7, 9, 13, 255))
    .visible(visible);

    #[cfg(windows)]
    {
        builder = builder.additional_browser_args("--disable-features=HardwareMediaKeyHandling");
    }

    let window = builder.build().ok()?;

    #[cfg(windows)]
    {
        let _ = window.with_webview(|wv| unsafe {
            if let Ok(core) = wv.controller().CoreWebView2() {
                if let Ok(settings) = core.Settings() {
                    let _ = settings.SetAreDefaultContextMenusEnabled(false);
                }
            }
        });
    }

    Some(window)
}

fn hide_tray_popup(_app: &AppHandle) {
    tray_popup::hide();
}

fn create_or_focus_main_window(app: &AppHandle) {
    tray_popup::hide();
    let ts = app.state::<TrayState>();
    if let Some(window) = app.get_webview_window("main") {
        let was_suspended = ts.main_suspended.swap(false, Ordering::SeqCst);
        #[cfg(windows)]
        if was_suspended {
            resume_main_webview(&window);
        }
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        set_main_ui_visible(true);
        if ts.pending_resume_sync.swap(false, Ordering::SeqCst) {
            if let Ok(snap) = ts.snapshot.lock() {
                let _ = window.emit("desktop-window-resumed", snap.clone());
            }
        }
        return;
    }

    ts.main_suspended.store(false, Ordering::SeqCst);
    ts.main_unloading.store(false, Ordering::SeqCst);
    ts.pending_resume_sync.store(false, Ordering::SeqCst);
    if let Some(window) = build_main_window(app, true) {
        set_main_ui_visible(true);
        let _ = window.set_focus();
    }
}

fn hide_or_unload_main_window(app: &AppHandle) {
    set_main_ui_visible(false);
    app.state::<KnobFilterState>().set_focused(false);
    let ts = app.state::<TrayState>();
    let mode = ts
        .tray_memory_mode
        .lock()
        .map(|g| *g)
        .unwrap_or(TrayMemoryMode::LowMemory);

    let Some(window) = app.get_webview_window("main") else {
        return;
    };

    match mode {
        TrayMemoryMode::LowMemory => {
            ts.main_unloading.store(true, Ordering::SeqCst);
            ts.main_suspended.store(false, Ordering::SeqCst);
            let _ = window.destroy();
        }
        TrayMemoryMode::InstantReopen => {
            let _ = window.hide();
            ts.main_suspended.store(true, Ordering::SeqCst);
            #[cfg(windows)]
            suspend_main_webview(&window);
        }
    }
}

fn toggle_tray_popup(app: &AppHandle, click_pos: PhysicalPosition<f64>) {
    if !is_main_ui_active(app) {
        let probe_handle = app.clone();
        std::thread::spawn(move || {
            let hid = probe_handle.state::<HidState>();
            let found = hid.is_open()
                || hid.probe_connected_internal(None).unwrap_or(false);
            let mut changed = false;
            if let Ok(mut snap) = probe_handle.state::<TrayState>().snapshot.lock() {
                if !snap.is_simulator && snap.connected != found {
                    snap.connected = found;
                    changed = true;
                }
            }
            if changed {
                push_native_tray_state(&probe_handle);
            }
        });
    }
    let snap = app
        .state::<TrayState>()
        .snapshot
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    let upd = app
        .state::<AppUpdaterState>()
        .snapshot
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| UpdateSnapshot::idle(env!("CARGO_PKG_VERSION")));
    tray_popup::toggle_at(
        click_pos.x.round() as i32,
        click_pos.y.round() as i32,
        snap,
        upd,
    );
}

fn apply_profile_indicator_autonomous(app: &AppHandle, profile: u8) {
    let p = (profile & 3) as usize;
    let sync = match app.state::<TrayState>().runtime_config.lock() {
        Ok(g) => g.profile_indicator_sync.clone(),
        Err(_) => return,
    };
    let hid = app.state::<HidState>();
    match hid.restore_profile_lighting(profile, sync.as_ref()) {
        Ok(false) => {}
        Ok(true) => return,
        Err(e) => {
            eprintln!("Profile lighting: {e}");
            return;
        }
    }
    let Some(sync) = sync else {
        return;
    };
    if !sync.enabled {
        return;
    }
    let Ok(mode) = hid.read_rgb_mode() else {
        return;
    };
    if mode != 13 {
        return;
    }
    let mut colors = [[0u8; 3]; 128];
    for (i, c) in sync.base_colors.iter().take(128).enumerate() {
        colors[i] = *c;
    }
    let target_key = if sync.target_mode == "singleKey" {
        sync.single_key_idx as usize
    } else {
        sync.profile_keys[p] as usize
    };
    if target_key < 128 {
        colors[target_key] = sync.slot_colors[p];
    }
    let _ = hid.write_per_key_rgb(&colors);
}

fn handle_hardware_profile_switched(app: &AppHandle, profile: u8) {
    let clamped = profile & 3;
    app.state::<AutoProfileState>()
        .set_active_profile(clamped, true);
    let ts = app.state::<TrayState>();
    if let Ok(mut cfg) = ts.runtime_config.lock() {
        cfg.profile = clamped;
        desktop_config::save_config(&cfg);
    }
    if let Ok(mut snap) = ts.snapshot.lock() {
        snap.profile = clamped;
    }
    ts.pending_resume_sync.store(true, Ordering::SeqCst);
    push_native_tray_state(app);
    apply_gamepad_for_profile_autonomous(app, clamped);
    std::thread::sleep(std::time::Duration::from_millis(85));
    apply_profile_indicator_autonomous(app, clamped);
}

fn apply_gamepad_for_profile_autonomous(app: &AppHandle, profile: u8) {
    let ts = app.state::<TrayState>();
    let (target_en, mut gp_cfg, preset_label) = match ts.runtime_config.lock() {
        Ok(g) => {
            let (cfg, preset) = g.resolve_gamepad_for_profile(profile);
            (cfg.enabled, cfg, preset)
        }
        Err(_) => return,
    };

    let gp = app.state::<GamepadState>();
    let hid = app.state::<HidState>();
    let was_enabled = gp.is_enabled();
    let mut effective_en = target_en;
    if effective_en {
        if hid.ensure_connected_background(app).is_err() {
            return;
        }
        if !hid.has_telemetry() {
            effective_en = false;
        } else {
            let _ = hid.set_travel_stream(true);
        }
    }

    gp_cfg.enabled = effective_en;
    match gp.configure(gp_cfg) {
        Ok(preview) => {
            if !preview.active && was_enabled && !is_main_ui_active(app) {
                let _ = hid.set_travel_stream(false);
            }
            if let Ok(mut cfg) = ts.runtime_config.lock() {
                cfg.set_profile_gamepad_enabled(profile, preview.active);
                desktop_config::save_config(&cfg);
            }
            if let Ok(mut snap) = ts.snapshot.lock() {
                snap.gamepad_enabled = preview.active;
                snap.gamepad_preset_label = preset_label;
            }
            push_native_tray_state(app);
        }
        Err(_) => {
            if effective_en && !is_main_ui_active(app) {
                let _ = hid.set_travel_stream(false);
            }
        }
    }
}

fn handle_tray_select_profile(app: &AppHandle, profile: u8) {
    let clamped = profile & 3;
    app.state::<AutoProfileState>()
        .set_active_profile(clamped, true);

    let ts = app.state::<TrayState>();
    if let Ok(mut cfg) = ts.runtime_config.lock() {
        cfg.profile = clamped;
        desktop_config::save_config(&cfg);
    }
    if let Ok(mut snap) = ts.snapshot.lock() {
        snap.profile = clamped;
    }
    push_native_tray_state(app);

    if is_main_ui_active(app) {
        let _ = app.emit("tray-switch-profile", clamped);
    } else {
        ts.pending_resume_sync.store(true, Ordering::SeqCst);
        let app_clone = app.clone();
        std::thread::spawn(move || {
            let hid = app_clone.state::<HidState>();
            if hid.ensure_connected_background(&app_clone).is_ok() {
                if let Ok(mut snap) = app_clone.state::<TrayState>().snapshot.lock() {
                    snap.connected = true;
                }
                if hid.set_profile(clamped).is_ok() {
                    apply_gamepad_for_profile_autonomous(&app_clone, clamped);
                    apply_profile_indicator_autonomous(&app_clone, clamped);
                }
            }
            push_native_tray_state(&app_clone);
        });
    }
}

fn handle_auto_profile_switch(app: &AppHandle, ev: AutoProfileSwitchEvent) {
    let clamped = ev.profile & 3;
    let ts = app.state::<TrayState>();
    let (osd_en, profile_label) = match ts.runtime_config.lock() {
        Ok(mut cfg) => {
            cfg.profile = clamped;
            desktop_config::save_config(&cfg);
            (
                cfg.auto_profile.osd_enabled && cfg.osd_enabled,
                cfg.profile_display_label(clamped),
            )
        }
        Err(_) => (true, format!("Profile {}", clamped + 1)),
    };
    if let Ok(mut snap) = ts.snapshot.lock() {
        snap.profile = clamped;
    }
    push_native_tray_state(app);

    if is_main_ui_active(app) {
        let _ = app.emit("auto-profile-switch", ev);
    } else {
        ts.pending_resume_sync.store(true, Ordering::SeqCst);
        let app_clone = app.clone();
        let subtitle = if let Some(name) = ev.rule_name.as_deref().filter(|s| !s.trim().is_empty()) {
            format!("Auto · {name}")
        } else if ev.is_fallback {
            "Auto · Restored profile".to_string()
        } else {
            format!("Auto · {}", ev.exe_name)
        };
        std::thread::spawn(move || {
            let hid = app_clone.state::<HidState>();
            if hid.ensure_connected_background(&app_clone).is_ok() {
                if let Ok(mut snap) = app_clone.state::<TrayState>().snapshot.lock() {
                    snap.connected = true;
                }
                if hid.set_profile(clamped).is_ok() {
                    apply_gamepad_for_profile_autonomous(&app_clone, clamped);
                    apply_profile_indicator_autonomous(&app_clone, clamped);
                    if osd_en {
                        osd::show_with_kind(
                            profile_label,
                            subtitle,
                            true,
                            osd::OsdKind::Profile,
                            Some(format!("P{}", clamped + 1)),
                        );
                    }
                }
            }
            push_native_tray_state(&app_clone);
        });
    }
}

fn handle_tray_toggle_knob(app: &AppHandle) {
    let knob_state = app.state::<KnobFilterState>();
    let cur = knob_state.stats();
    let next_enabled = !cur.enabled;
    let vks = if cur.tracked_vks.is_empty() {
        vec![0xAE, 0xAF]
    } else {
        cur.tracked_vks
    };
    if knob_state
        .configure(next_enabled, vks.clone(), cur.reset_window_ms)
        .is_err()
    {
        return;
    }

    let ts = app.state::<TrayState>();
    if let Ok(mut cfg) = ts.runtime_config.lock() {
        cfg.knob_filter_enabled = next_enabled;
        cfg.knob_vks = vks;
        cfg.knob_reset_window_ms = cur.reset_window_ms;
        desktop_config::save_config(&cfg);
    }
    if let Ok(mut snap) = ts.snapshot.lock() {
        snap.knob_filter_enabled = next_enabled;
    }
    push_native_tray_state(app);

    if is_main_ui_active(app) {
        let _ = app.emit("tray-knob-filter-changed", next_enabled);
    } else {
        ts.pending_resume_sync.store(true, Ordering::SeqCst);
    }
}

fn toggle_gamepad_autonomous(app: &AppHandle) {
    let ts = app.state::<TrayState>();
    let (profile, mut gp_cfg, osd_en, chime_en, preset_label) = match ts.runtime_config.lock() {
        Ok(g) => {
            let p = g.profile & 3;
            let (cfg, preset) = g.resolve_gamepad_for_profile(p);
            (p, cfg, g.osd_enabled, g.chime_enabled, preset)
        }
        Err(_) => return,
    };

    let gp = app.state::<GamepadState>();
    let next = !gp.is_enabled();
    gp_cfg.enabled = next;

    let hid = app.state::<HidState>();
    if next {
        if let Err(err) = hid.ensure_connected_background(app) {
            if osd_en {
                osd::show("Gamepad Mode Unavailable".to_string(), err, false);
            }
            return;
        }
        if !hid.has_telemetry() {
            if osd_en {
                osd::show(
                    "Gamepad Mode Unavailable".to_string(),
                    "USB wired required for Gamepad Mode".to_string(),
                    false,
                );
            }
            return;
        }
        let _ = hid.set_travel_stream(true);
    }

    match gp.configure(gp_cfg) {
        Ok(preview) => {
            if !preview.active && !is_main_ui_active(app) {
                let _ = hid.set_travel_stream(false);
            }
            if let Ok(mut cfg) = ts.runtime_config.lock() {
                cfg.set_profile_gamepad_enabled(profile, preview.active);
                desktop_config::save_config(&cfg);
            }
            if let Ok(mut snap) = ts.snapshot.lock() {
                snap.connected = true;
                snap.gamepad_enabled = preview.active;
                snap.gamepad_preset_label = preset_label.clone();
            }
            ts.pending_resume_sync.store(true, Ordering::SeqCst);
            push_native_tray_state(app);
            if chime_en {
                gamepad::play_toggle_chime(preview.active);
            }
            if osd_en {
                let title = if preview.active {
                    "Gamepad Mode Enabled"
                } else {
                    "Gamepad Mode Disabled"
                };
                osd::show(title.to_string(), preset_label, preview.active);
            }
        }
        Err(err) => {
            if next && !is_main_ui_active(app) {
                let _ = hid.set_travel_stream(false);
            }
            if osd_en {
                osd::show("Gamepad Mode Error".to_string(), err, false);
            }
        }
    }
}

fn handle_tray_toggle_gamepad(app: &AppHandle) {
    if is_main_ui_active(app) {
        let next = !app.state::<GamepadState>().is_enabled();
        let _ = app.emit("tray-gamepad-toggle", next);
    } else {
        let app_clone = app.clone();
        std::thread::spawn(move || toggle_gamepad_autonomous(&app_clone));
    }
}

pub fn on_gamepad_hotkey_pressed(app: &AppHandle) {
    if is_main_ui_active(app) {
        let _ = app.emit("gamepad-hotkey-pressed", ());
    } else {
        let app_clone = app.clone();
        std::thread::spawn(move || toggle_gamepad_autonomous(&app_clone));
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
fn get_tray_memory_mode(state: State<'_, TrayState>) -> TrayMemoryMode {
    state
        .tray_memory_mode
        .lock()
        .map(|g| *g)
        .unwrap_or(TrayMemoryMode::LowMemory)
}

#[tauri::command]
fn set_tray_memory_mode(state: State<'_, TrayState>, mode: TrayMemoryMode) {
    if let Ok(mut g) = state.tray_memory_mode.lock() {
        *g = mode;
    }
    if let Ok(mut cfg) = state.runtime_config.lock() {
        cfg.tray_memory_mode = mode;
        desktop_config::save_config(&cfg);
    }
}

#[tauri::command]
fn set_minimize_to_tray(state: State<'_, TrayState>, enabled: bool) {
    state.minimize_to_tray.store(enabled, Ordering::SeqCst);
    if let Ok(mut cfg) = state.runtime_config.lock() {
        cfg.minimize_to_tray = enabled;
        desktop_config::save_config(&cfg);
    }
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) {
    hide_or_unload_main_window(&app);
}

#[tauri::command]
fn update_tray_tooltip(app: AppHandle, tooltip: String) {
    if let Some(tray) = app.tray_by_id("gauss-tray") {
        let _ = tray.set_tooltip(Some(tooltip));
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct DesktopPrefsPayload {
    osd_enabled: Option<bool>,
    chime_enabled: Option<bool>,
    preset_name: Option<String>,
    profile: Option<u8>,
    gamepad_store: Option<GamepadStore>,
    has_knob: Option<bool>,
    max_profiles: Option<u8>,
    units_per_mm: Option<f32>,
    knob_actions_label: Option<String>,
    firmware: Option<String>,
    polling_label: Option<String>,
    profile_names: Option<[String; 4]>,
}

#[tauri::command]
fn sync_desktop_prefs(
    app: AppHandle,
    tray_state: State<'_, TrayState>,
    auto_profile_state: State<'_, AutoProfileState>,
    knob_state: State<'_, KnobFilterState>,
    hid_state: State<'_, HidState>,
    prefs: DesktopPrefsPayload,
) {
    if let Some(max_p) = prefs.max_profiles {
        auto_profile_state.set_max_profiles(max_p);
    }
    if let Some(has_k) = prefs.has_knob {
        knob_state.set_has_knob(has_k);
    }
    if let Some(upm) = prefs.units_per_mm {
        if upm > 0.0 {
            hid_state.set_travel_1byte(upm <= 10.0);
        }
    }
    if let Some(p) = prefs.profile {
        auto_profile_state.set_active_profile(p & 3, false);
    }

    if let Ok(mut cfg) = tray_state.runtime_config.lock() {
        if let Some(v) = prefs.osd_enabled {
            cfg.osd_enabled = v;
        }
        if let Some(v) = prefs.chime_enabled {
            cfg.chime_enabled = v;
        }
        if let Some(v) = prefs.preset_name {
            cfg.gamepad_preset_label = v;
        }
        if let Some(v) = prefs.profile {
            cfg.profile = v & 3;
        }
        if let Some(store) = prefs.gamepad_store {
            cfg.apply_gamepad_store(store);
        }
        if let Some(v) = prefs.has_knob {
            cfg.has_knob = v;
        }
        if let Some(v) = prefs.max_profiles {
            cfg.max_profiles = v.clamp(1, 4);
        }
        if let Some(v) = prefs.units_per_mm {
            if v > 0.0 {
                cfg.units_per_mm = v;
            }
        }
        if let Some(v) = prefs.knob_actions_label {
            if !v.trim().is_empty() {
                cfg.knob_actions_label = v;
            }
        }
        if let Some(v) = prefs.firmware {
            if !v.trim().is_empty() {
                cfg.firmware = v;
            }
        }
        if let Some(v) = prefs.polling_label {
            if !v.trim().is_empty() {
                cfg.polling_label = v;
            }
        }
        if let Some(v) = prefs.profile_names {
            cfg.profile_names = v;
        }
        desktop_config::save_config(&cfg);
    }

    if let Ok(mut snap) = tray_state.snapshot.lock() {
        if let Some(v) = prefs.has_knob {
            snap.has_knob = v;
        }
        if let Some(v) = prefs.max_profiles {
            snap.max_profiles = v.clamp(1, 4);
        }
    }
    push_native_tray_state(&app);
}

#[tauri::command]
fn profile_lighting(request: hid::profile_lighting::Request) -> Result<serde_json::Value, String> {
    hid::profile_lighting::access(request)
}

#[tauri::command]
fn sync_profile_indicator(tray_state: State<'_, TrayState>, payload: ProfileIndicatorSync) {
    if let Ok(mut cfg) = tray_state.runtime_config.lock() {
        cfg.profile_indicator_sync = Some(payload);
        desktop_config::save_config(&cfg);
    }
}

#[tauri::command]
fn sync_tray_state(
    app: AppHandle,
    tray_state: State<'_, TrayState>,
    auto_profile_state: State<'_, AutoProfileState>,
    knob_state: State<'_, KnobFilterState>,
    snapshot: TraySnapshot,
) {
    let max_p = snapshot.max_profiles.clamp(1, 4);
    auto_profile_state.set_max_profiles(max_p);
    auto_profile_state.set_active_profile(snapshot.profile, false);
    knob_state.set_has_knob(snapshot.has_knob);
    if let Ok(mut cfg) = tray_state.runtime_config.lock() {
        cfg.profile = snapshot.profile & 3;
        cfg.profile_names = snapshot.profile_names.clone();
        if !snapshot.firmware.trim().is_empty() {
            cfg.firmware = snapshot.firmware.clone();
        }
        if !snapshot.polling_label.trim().is_empty() {
            cfg.polling_label = snapshot.polling_label.clone();
        }
        cfg.knob_filter_enabled = snapshot.knob_filter_enabled;
        cfg.has_knob = snapshot.has_knob;
        cfg.max_profiles = max_p;
        if !snapshot.knob_actions_label.trim().is_empty() {
            cfg.knob_actions_label = snapshot.knob_actions_label.clone();
        }
        cfg.gamepad_enabled = snapshot.gamepad_enabled;
        if !snapshot.gamepad_preset_label.trim().is_empty() {
            cfg.gamepad_preset_label = snapshot.gamepad_preset_label.clone();
        }
        desktop_config::save_config(&cfg);
    }
    if let Ok(mut guard) = tray_state.snapshot.lock() {
        *guard = snapshot;
    }
    push_native_tray_state(&app);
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
    create_or_focus_main_window(&app);
}

#[tauri::command]
fn tray_hide_menu(app: AppHandle) {
    hide_tray_popup(&app);
}

#[tauri::command]
fn tray_select_profile(app: AppHandle, profile: u8) {
    handle_tray_select_profile(&app, profile);
}

#[tauri::command]
fn tray_toggle_knob_filter(app: AppHandle, knob_state: State<'_, KnobFilterState>) -> Result<bool, String> {
    handle_tray_toggle_knob(&app);
    Ok(knob_state.stats().enabled)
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
    let stats = knob_state.configure(enabled, vks.clone(), reset_window_ms)?;
    if let Ok(mut cfg) = tray_state.runtime_config.lock() {
        cfg.knob_filter_enabled = enabled;
        cfg.knob_vks = vks;
        cfg.knob_reset_window_ms = reset_window_ms;
        desktop_config::save_config(&cfg);
    }
    if let Ok(mut guard) = tray_state.snapshot.lock() {
        guard.knob_filter_enabled = enabled;
    }
    push_native_tray_state(&app);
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
    }
    push_native_tray_state(&app);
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
    hid: State<'_, HidState>,
    gp: State<'_, GamepadState>,
    config: GamepadConfig,
) -> Result<GamepadLivePreview, String> {
    if config.enabled && !hid.has_telemetry() {
        return Err(
            "Analog Gamepad Mode requires a USB wired connection for live travel telemetry."
                .to_string(),
        );
    }
    let res = gp.configure(config.clone())?;
    if let Ok(mut cfg) = tray_state.runtime_config.lock() {
        let p = (cfg.profile & 3) as usize;
        cfg.gamepad_config = config.clone();
        cfg.gamepad_per_profile_configs[p] = Some(config);
        cfg.set_profile_gamepad_enabled(p as u8, res.active);
        desktop_config::save_config(&cfg);
    }
    if let Ok(mut guard) = tray_state.snapshot.lock() {
        guard.gamepad_enabled = res.active;
    }
    push_native_tray_state(&app);
    Ok(res)
}

#[tauri::command]
fn gamepad_get_preview(gp: State<'_, GamepadState>) -> GamepadLivePreview {
    gp.preview()
}

#[tauri::command]
fn tray_toggle_gamepad(app: AppHandle) {
    handle_tray_toggle_gamepad(&app);
}

#[tauri::command]
fn gamepad_set_hotkey(tray_state: State<'_, TrayState>, vk: u32, mods: u32) {
    knob_filter::set_gamepad_hotkey(vk, mods);
    if let Ok(mut cfg) = tray_state.runtime_config.lock() {
        cfg.gamepad_hotkey_vk = vk;
        cfg.gamepad_hotkey_mods = mods;
        desktop_config::save_config(&cfg);
    }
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
    title: String,
    subtitle: String,
    active: bool,
    kind: Option<String>,
    badge_text: Option<String>,
) {
    osd::show_with_kind(
        title,
        subtitle,
        active,
        osd::OsdKind::from_str_opt(kind.as_deref()),
        badge_text,
    );
}

fn quit_app(app: &AppHandle) {
    app.state::<TrayState>()
        .quitting
        .store(true, Ordering::SeqCst);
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
    tray_state: State<'_, TrayState>,
    auto_profile_state: State<'_, AutoProfileState>,
    config: AutoProfileConfig,
) -> AutoProfileStatus {
    if let Ok(mut cfg) = tray_state.runtime_config.lock() {
        cfg.auto_profile = config.clone();
        desktop_config::save_config(&cfg);
    }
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
async fn auto_profile_browse_folder(app: AppHandle) -> Result<Option<FolderPickInfo>, String> {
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
    tauri::async_runtime::spawn_blocking(move || auto_profile::browse_folder_dialog(owner_hwnd))
        .await
        .map_err(|e| format!("Folder picker failed: {e}"))?
}

#[tauri::command]
fn app_quit(app: AppHandle) {
    quit_app(&app);
}

fn emit_app_update_progress(app: &AppHandle, snap: UpdateSnapshot) {
    if let Ok(mut guard) = app.state::<AppUpdaterState>().snapshot.lock() {
        *guard = snap.clone();
    }
    push_native_tray_state(app);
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

fn lighting_gallery_path() -> std::path::PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Gauss").join("lighting-gallery.json")
}

#[tauri::command]
fn lighting_gallery_load() -> Result<Option<String>, String> {
    let path = lighting_gallery_path();
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Failed to read lighting gallery: {e}")),
    }
}

#[tauri::command]
fn lighting_gallery_save(json: String) -> Result<(), String> {
    let path = lighting_gallery_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create lighting gallery directory: {e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json.as_bytes())
        .map_err(|e| format!("Failed to write temporary lighting gallery: {e}"))?;
    if std::fs::rename(&tmp, &path).is_err() {
        std::fs::write(&path, json.as_bytes())
            .map_err(|e| format!("Failed to save lighting gallery: {e}"))?;
        let _ = std::fs::remove_file(&tmp);
    }
    Ok(())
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
            let host_class: Vec<u16> = HOST_WND_CLASS
                .encode_utf16()
                .chain(std::iter::once(0))
                .collect();
            let host_hwnd = FindWindowW(host_class.as_ptr(), std::ptr::null());
            if !host_hwnd.is_null() {
                PostMessageW(host_hwnd, WM_APP_SHOW_MAIN, 0, 0);
            } else {
                let title: Vec<u16> = "Gauss\0".encode_utf16().collect();
                let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
                if !hwnd.is_null() {
                    ShowWindow(hwnd, SW_SHOW);
                    ShowWindow(hwnd, SW_RESTORE);
                    SetForegroundWindow(hwnd);
                }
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

    let app = tauri::Builder::default()
        .manage(HidState::default())
        .manage(TrayState::default())
        .manage(KnobFilterState::default())
        .manage(GamepadState::default())
        .manage(AutoProfileState::default())
        .manage(WebPresenceState::default())
        .manage(AppUpdaterState::default())
        .setup(move |app| {
            web_presence::start(app.handle().clone());

            // Permanent hidden host window + native GDI/GDI+ OSD & Tray Popup on main UI thread (zero WebView2!)
            #[cfg(windows)]
            let host_hwnd = host_window::init_on_main_thread(app.handle().clone());
            #[cfg(not(windows))]
            let host_hwnd = 0usize;

            osd::init_on_main_thread();
            tray_popup::init_on_main_thread(host_hwnd);

            // Install WH_KEYBOARD_LL + hotkey handler on the permanent host HWND
            app.state::<KnobFilterState>()
                .install_on_main_thread(app.handle().clone(), host_hwnd);

            // Wire Auto-Profile callback (emits to UI if open, switches autonomously over HID if unloaded/suspended)
            {
                let cb_handle = app.handle().clone();
                app.state::<AutoProfileState>().set_callback(move |ev| {
                    handle_auto_profile_switch(&cb_handle, ev);
                });
            }
            {
                let hw_handle = app.handle().clone();
                app.state::<HidState>().set_on_hardware_profile(std::sync::Arc::new(move |p| {
                    handle_hardware_profile_switched(&hw_handle, p);
                }));
            }

            // Arm persisted background features immediately (works even when launched --minimized with zero WebView2!)
            let initial_cfg = app
                .state::<TrayState>()
                .runtime_config
                .lock()
                .map(|g| g.clone())
                .unwrap_or_default();

            app.state::<HidState>().hydrate_persisted(
                &initial_cfg.last_filters,
                &initial_cfg.last_allowed_dev_ids,
                initial_cfg.units_per_mm <= 10.0,
            );
            app.state::<KnobFilterState>()
                .set_has_knob(initial_cfg.has_knob);
            if initial_cfg.has_knob && initial_cfg.knob_filter_enabled {
                let _ = app.state::<KnobFilterState>().configure(
                    true,
                    initial_cfg.knob_vks.clone(),
                    initial_cfg.knob_reset_window_ms,
                );
            }
            if initial_cfg.gamepad_hotkey_vk != 0 {
                knob_filter::set_gamepad_hotkey(
                    initial_cfg.gamepad_hotkey_vk,
                    initial_cfg.gamepad_hotkey_mods,
                );
            }
            app.state::<AutoProfileState>()
                .set_max_profiles(initial_cfg.max_profiles);
            app.state::<AutoProfileState>()
                .set_active_profile(initial_cfg.profile & 3, false);
            app.state::<AutoProfileState>()
                .configure(initial_cfg.auto_profile.clone());

            // Probe keyboard presence in background so the native tray popup immediately shows live status
            {
                let probe_handle = app.handle().clone();
                std::thread::spawn(move || {
                    if let Ok(found) = probe_handle.state::<HidState>().probe_connected_internal(None) {
                        if let Ok(mut snap) = probe_handle.state::<TrayState>().snapshot.lock() {
                            if !snap.connected {
                                snap.connected = found;
                            }
                        }
                        push_native_tray_state(&probe_handle);
                    }
                });
            }

            let mut builder = TrayIconBuilder::with_id("gauss-tray")
                .tooltip("Gauss — Hall Effect Configurator")
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| match event {
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } => {
                        create_or_focus_main_window(tray.app_handle());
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
            push_native_tray_state(app.handle());

            if launched_minimized {
                app.state::<KnobFilterState>().set_focused(false);
                if initial_cfg.tray_memory_mode == TrayMemoryMode::InstantReopen {
                    if let Some(win) = build_main_window(app.handle(), false) {
                        app.state::<TrayState>()
                            .main_suspended
                            .store(true, Ordering::SeqCst);
                        #[cfg(windows)]
                        suspend_main_webview(&win);
                    }
                }
                // In LowMemory mode, do not create `main` at all — zero WebView2 processes!
            } else {
                create_or_focus_main_window(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            hid::hid_probe_connected,
            hid::hid_list_devices,
            hid::hid_connect,
            hid::hid_disconnect,
            hid::hid_send_feature,
            hid::hid_send_output,
            hid::hid_get_feature,
            hid::hid_transact,
            hid::hid_transact_batch,
            hid::hid_send_feature_batch,
            get_autostart,
            set_autostart,
            get_tray_memory_mode,
            set_tray_memory_mode,
            set_minimize_to_tray,
            hide_to_tray,
            update_tray_tooltip,
            sync_desktop_prefs,
            profile_lighting,
            sync_profile_indicator,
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
            lighting_gallery_load,
            lighting_gallery_save,
            web_presence::get_web_app_active,
            auto_profile_set_config,
            auto_profile_get_status,
            auto_profile_sync_active_profile,
            auto_profile_list_running_apps,
            auto_profile_scan_installed_games,
            auto_profile_browse_exe,
            auto_profile_browse_folder,
        ])
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Focused(focused) => {
                window.state::<KnobFilterState>().set_focused(*focused);
            }
            tauri::WindowEvent::CloseRequested { api, .. } => {
                let tray_state = window.state::<TrayState>();
                if tray_state.minimize_to_tray.load(Ordering::SeqCst) {
                    api.prevent_close();
                    hide_or_unload_main_window(window.app_handle());
                } else {
                    api.prevent_close();
                    quit_app(window.app_handle());
                }
            }
            tauri::WindowEvent::Destroyed => {
                set_main_ui_visible(false);
                let tray_state = window.state::<TrayState>();
                if tray_state.main_unloading.swap(false, Ordering::SeqCst) {
                    // Intentional unload to tray in LowMemory mode — keep Gauss alive in tray!
                    return;
                }
                if !tray_state.quitting.load(Ordering::SeqCst) {
                    quit_app(window.app_handle());
                }
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("error while building Gauss desktop application");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::ExitRequested { api, .. } = event {
            if !app_handle.state::<TrayState>().quitting.load(Ordering::SeqCst) {
                api.prevent_exit();
            }
        }
    });
}
