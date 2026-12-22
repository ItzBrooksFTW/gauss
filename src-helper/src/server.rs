use crate::auto_profile::{
    self, AutoProfileConfig, AutoProfileState, AutoProfileSwitchEvent,
};
use crate::config::{
    self, AutostartStatus, GamepadStore, HotkeyConfig, PersistedConfig, HELPER_PORT,
};
use crate::gamepad::{GamepadConfig, GamepadState};
use crate::hid::{EventHub, HidManager, HidTransactReq};
use crate::knob_filter::{self, KnobFilterState};
use crate::osd;
use crate::updater::{self, UpdatePhase, UpdateSnapshot, UpdateTarget};
use serde::Deserialize;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

pub const WM_APP_UPDATE_TRAY: u32 = 0x8004;
#[cfg(windows)]
const WM_CLOSE_MSG: u32 = 0x0010;
const AUTO_CHECK_COOLDOWN_MS: u64 = 30 * 60 * 1000;
const FORCE_CHECK_DEBOUNCE_MS: u64 = 5 * 1000;

pub struct AppState {
    pub hid: Arc<HidManager>,
    pub knob: Arc<KnobFilterState>,
    pub gamepad: Arc<GamepadState>,
    pub auto_profile: Arc<AutoProfileState>,
    pub events: Arc<EventHub>,
    pub config: Mutex<PersistedConfig>,
    pub web_live_stream: AtomicBool,
    pub tray_hwnd: AtomicU64,
    pub update_state: Mutex<UpdateSnapshot>,
    pub update_busy: AtomicBool,
    pub update_check_busy: AtomicBool,
}

impl AppState {
    pub fn notify_tray_update(&self) {
        #[cfg(windows)]
        {
            let hwnd = self.tray_hwnd.load(Ordering::Relaxed) as usize;
            if hwnd != 0 {
                #[link(name = "user32")]
                extern "system" {
                    fn PostMessageW(
                        hwnd: *mut std::ffi::c_void,
                        msg: u32,
                        w: usize,
                        l: isize,
                    ) -> i32;
                }
                unsafe {
                    PostMessageW(hwnd as *mut std::ffi::c_void, WM_APP_UPDATE_TRAY, 0, 0);
                }
            }
        }
    }

    pub fn toggle_gamepad_autonomous(&self) {
        let (profile, mut gp_cfg, osd_en, chime_en, preset_name) = match self.config.lock() {
            Ok(g) => {
                let p = g.profile & 3;
                let (cfg, preset) = g.resolve_gamepad_for_profile(p);
                (p, cfg, g.osd_enabled, g.chime_enabled, preset)
            }
            Err(_) => return,
        };
        let next = !self.gamepad.is_enabled();
        gp_cfg.enabled = next;

        if next {
            if !self.hid.is_open() {
                if let Err(err) = self
                    .hid
                    .connect(Arc::clone(&self.events), Arc::clone(&self.gamepad), false)
                {
                    if osd_en {
                        osd::show("Gamepad Mode Unavailable".to_string(), err, false);
                    }
                    return;
                }
            }
            if !self.hid.has_telemetry() {
                if osd_en {
                    osd::show(
                        "Gamepad Mode Unavailable".to_string(),
                        "USB wired required for Gamepad Mode".to_string(),
                        false,
                    );
                }
                return;
            }
            let _ = self.hid.set_travel_stream(true);
        }

        match self.gamepad.configure(gp_cfg.clone()) {
            Ok(preview) => {
                if let Ok(mut g) = self.config.lock() {
                    g.set_profile_gamepad_enabled(profile, next);
                    config::save_config(&g);
                }
                if !next && !self.web_live_stream.load(Ordering::Relaxed) {
                    let _ = self.hid.set_travel_stream(false);
                }
                if chime_en {
                    crate::gamepad::play_toggle_chime(next);
                }
                if osd_en {
                    let title = if next {
                        "Gamepad Mode ON"
                    } else {
                        "Gamepad Mode OFF"
                    };
                    let sub = if next {
                        format!("P{} · {preset_name} · Xbox 360", profile + 1)
                    } else {
                        format!("P{} · Controller disconnected", profile + 1)
                    };
                    osd::show(title.to_string(), sub, next);
                }
                self.events.broadcast(
                    "tray-gamepad-toggle",
                    &serde_json::json!({ "enabled": next, "preview": preview }),
                );
                self.notify_tray_update();
            }
            Err(err) => {
                if next && !self.web_live_stream.load(Ordering::Relaxed) {
                    let _ = self.hid.set_travel_stream(false);
                }
                if osd_en {
                    osd::show("Gamepad Mode Error".to_string(), err, false);
                }
            }
        }
    }

    pub fn apply_gamepad_for_profile_autonomous(&self, profile: u8, from_hardware: bool) {
        let p = profile & 3;
        let (gp_cfg, preset_name, osd_en, chime_en) = match self.config.lock() {
            Ok(mut g) => {
                g.profile = p;
                let (cfg, preset) = g.resolve_gamepad_for_profile(p);
                g.gamepad = cfg.clone();
                g.preset_name = preset.clone();
                let osd = g.osd_enabled;
                let chime = g.chime_enabled;
                config::save_config(&g);
                (cfg, preset, osd, chime)
            }
            Err(_) => return,
        };

        let was_enabled = self.gamepad.is_enabled();
        let mut gp_cfg = gp_cfg;
        let mut want_enabled = gp_cfg.enabled;

        if want_enabled {
            if !self.hid.is_open() {
                if let Err(err) = self
                    .hid
                    .connect(Arc::clone(&self.events), Arc::clone(&self.gamepad), false)
                {
                    if osd_en {
                        osd::show("Gamepad Mode Unavailable".to_string(), err, false);
                    }
                    self.notify_tray_update();
                    return;
                }
            }
            if !self.hid.has_telemetry() {
                want_enabled = false;
                gp_cfg.enabled = false;
                if osd_en {
                    osd::show(
                        "Gamepad Mode Unavailable".to_string(),
                        "USB wired required for Gamepad Mode".to_string(),
                        false,
                    );
                }
            } else {
                let _ = self.hid.set_travel_stream(true);
            }
        }

        match self.gamepad.configure(gp_cfg) {
            Ok(preview) => {
                if !want_enabled && was_enabled && !self.web_live_stream.load(Ordering::Relaxed) {
                    let _ = self.hid.set_travel_stream(false);
                }
                if want_enabled != was_enabled {
                    if chime_en {
                        crate::gamepad::play_toggle_chime(want_enabled);
                    }
                    if osd_en {
                        let title = if want_enabled {
                            "Gamepad Mode ON"
                        } else {
                            "Gamepad Mode OFF"
                        };
                        let sub = if want_enabled {
                            format!("P{} · {preset_name} · Xbox 360", p + 1)
                        } else {
                            format!("P{} · Controller disconnected", p + 1)
                        };
                        osd::show(title.to_string(), sub, want_enabled);
                    }
                } else if want_enabled {
                    if osd_en {
                        osd::show(
                            "Gamepad Profile".to_string(),
                            format!("P{} · {preset_name}", p + 1),
                            true,
                        );
                    }
                } else if !from_hardware && osd_en {
                    osd::show(
                        format!("Profile P{}", p + 1),
                        "Switched onboard keyboard profile".to_string(),
                        true,
                    );
                }
                self.events.broadcast(
                    "tray-gamepad-toggle",
                    &serde_json::json!({ "enabled": want_enabled, "preview": preview }),
                );
            }
            Err(err) => {
                if want_enabled && !self.web_live_stream.load(Ordering::Relaxed) {
                    let _ = self.hid.set_travel_stream(false);
                }
                if want_enabled {
                    if let Ok(mut g) = self.config.lock() {
                        g.set_profile_gamepad_enabled(p, false);
                        config::save_config(&g);
                    }
                }
                if osd_en {
                    osd::show("Gamepad Mode Error".to_string(), err, false);
                }
            }
        }
        self.notify_tray_update();
    }

    pub fn apply_profile_indicator_autonomous(&self, profile: u8) {
        let p = (profile & 3) as usize;
        let sync = match self.config.lock() {
            Ok(g) => g.profile_indicator_sync.clone(),
            Err(_) => return,
        };
        match self.hid.restore_profile_lighting(profile, sync.as_ref()) {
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
        // Only write CMD 0x0C if this profile is currently in Per-Key Custom mode (13)
        let Ok(mode) = self.hid.read_rgb_mode() else {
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
        let _ = self.hid.write_per_key_rgb(&colors);
    }

    pub fn on_hardware_profile_switched(&self, profile: u8) {
        self.auto_profile.set_active_profile(profile, true);
        self.apply_gamepad_for_profile_autonomous(profile, true);
        // Wait for the keyboard's ~70ms profile flash commit to settle before writing CMD 0x0C
        std::thread::sleep(std::time::Duration::from_millis(85));
        self.apply_profile_indicator_autonomous(profile);
    }

    pub fn toggle_knob_filter_autonomous(&self) {
        let (next, vks, win) = match self.config.lock() {
            Ok(mut g) => {
                let next = !self.knob.is_enabled();
                g.knob.enabled = next;
                let vks = if g.knob.vks.is_empty() {
                    vec![0xAE, 0xAF]
                } else {
                    g.knob.vks.clone()
                };
                let win = g.knob.reset_window_ms;
                config::save_config(&g);
                (next, vks, win)
            }
            Err(_) => return,
        };
        self.knob.configure(next, vks, win);
        self.events
            .broadcast("tray-knob-filter-changed", &serde_json::json!(next));
        self.notify_tray_update();
    }

    pub fn switch_profile_autonomous(&self, profile: u8) {
        let p = profile & 3;
        self.auto_profile.set_active_profile(p, true);
        if let Ok(mut g) = self.config.lock() {
            g.profile = p;
            config::save_config(&g);
        }
        // If a web app tab is open, let it handle the full snapshot refresh; if not, send CMD 0x04 directly!
        if self.events.has_clients() {
            self.events
                .broadcast("tray-switch-profile", &serde_json::json!(p));
            self.notify_tray_update();
        } else {
            if !self.hid.is_open() {
                let _ = self
                    .hid
                    .connect(Arc::clone(&self.events), Arc::clone(&self.gamepad), false);
            }
            if self.hid.set_profile(p).is_ok() {
                self.apply_gamepad_for_profile_autonomous(p, false);
                self.apply_profile_indicator_autonomous(p);
            } else {
                self.notify_tray_update();
            }
        }
    }

    pub fn handle_auto_profile_switch(&self, ev: AutoProfileSwitchEvent) {
        let p = ev.profile & 3;
        let (osd_en, profile_label) = match self.config.lock() {
            Ok(mut g) => {
                g.profile = p;
                let custom_name = g
                    .auto_profile
                    .profile_names
                    .get(p as usize)
                    .map(|s| s.trim().to_string())
                    .unwrap_or_default();
                let label = if custom_name.is_empty() {
                    format!("Profile P{}", p + 1)
                } else {
                    format!("P{} · {custom_name}", p + 1)
                };
                let osd = g.osd_enabled && g.auto_profile.osd_enabled;
                config::save_config(&g);
                (osd, label)
            }
            Err(_) => (false, format!("Profile P{}", p + 1)),
        };

        if self.events.has_clients() {
            if let Ok(val) = serde_json::to_value(&ev) {
                self.events.broadcast("auto-profile-switch", &val);
            }
            self.notify_tray_update();
        } else {
            if !self.hid.is_open() {
                let _ = self
                    .hid
                    .connect(Arc::clone(&self.events), Arc::clone(&self.gamepad), false);
            }
            if self.hid.set_profile(p).is_ok() {
                self.apply_gamepad_for_profile_autonomous(p, true);
                self.apply_profile_indicator_autonomous(p);
                if osd_en {
                    let sub = if let Some(ref rname) = ev.rule_name {
                        format!("Auto · {rname}")
                    } else if ev.is_fallback {
                        "Auto · Restored profile".to_string()
                    } else {
                        format!("Auto · {}", ev.exe_name)
                    };
                    osd::show_with_kind(
                        profile_label,
                        sub,
                        true,
                        osd::OsdKind::Profile,
                        Some(format!("P{}", p + 1)),
                    );
                }
            } else {
                self.notify_tray_update();
            }
        }
    }

    pub fn update_snapshot(&self) -> UpdateSnapshot {
        self.update_state
            .lock()
            .map(|g| g.clone())
            .unwrap_or_else(|_| UpdateSnapshot::idle(env!("CARGO_PKG_VERSION")))
    }

    fn set_update_snapshot(&self, snap: UpdateSnapshot) {
        if let Ok(mut g) = self.update_state.lock() {
            *g = snap.clone();
        }
        if let Ok(val) = serde_json::to_value(&snap) {
            self.events.broadcast("helper-update-status", &val);
        }
        self.notify_tray_update();
    }

    /// Quietly checks GitHub Releases for a newer `gauss-helper.exe` on a background thread.
    pub fn check_update_async(self: &Arc<Self>, force: bool) {
        if self.update_busy.load(Ordering::SeqCst) {
            return;
        }
        let now = updater::now_epoch_ms();
        let cur = self.update_snapshot();
        if let Some(last) = cur.checked_at_ms {
            let cooldown = if force {
                FORCE_CHECK_DEBOUNCE_MS
            } else {
                AUTO_CHECK_COOLDOWN_MS
            };
            if now.saturating_sub(last) < cooldown {
                return;
            }
        }
        if self
            .update_check_busy
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }

        let st = Arc::clone(self);
        thread::spawn(move || {
            let cur_ver = updater::normalize_version(env!("CARGO_PKG_VERSION"));
            let res = updater::check_latest_release(UpdateTarget::Helper);
            st.update_check_busy.store(false, Ordering::SeqCst);

            // Never clobber an active download/install started while check was in flight
            if st.update_busy.load(Ordering::SeqCst) {
                return;
            }

            if let Ok(rel) = res {
                let has_new = updater::compare_semver(&rel.version, &cur_ver) > 0;
                st.set_update_snapshot(UpdateSnapshot {
                    phase: if has_new {
                        UpdatePhase::Available
                    } else {
                        UpdatePhase::UpToDate
                    },
                    current_version: cur_ver,
                    latest_version: Some(rel.version),
                    release_url: Some(rel.release_url),
                    downloaded_bytes: 0,
                    total_bytes: 0,
                    percent: 0,
                    message: None,
                    error: None,
                    checked_at_ms: Some(updater::now_epoch_ms()),
                });
            }
        });
    }

    /// Downloads, verifies, swaps `gauss-helper.exe`, and cleanly restarts into the new version.
    /// Initiated exclusively from the native Win32 Helper tray popup.
    pub fn install_update_async(self: &Arc<Self>) {
        if self
            .update_busy
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }

        let st = Arc::clone(self);
        thread::spawn(move || {
            let prev = st.update_snapshot();
            let mut last_latest = prev.latest_version.clone();
            let mut last_url = prev.release_url.clone();

            let res = updater::download_and_apply_update(
                UpdateTarget::Helper,
                env!("CARGO_PKG_VERSION"),
                |snap| {
                    if snap.latest_version.is_some() {
                        last_latest = snap.latest_version.clone();
                    }
                    if snap.release_url.is_some() {
                        last_url = snap.release_url.clone();
                    }
                    st.set_update_snapshot(snap);
                },
            );

            let osd_en = st.config.lock().map(|g| g.osd_enabled).unwrap_or(true);

            match res {
                Ok(rel) => {
                    if osd_en {
                        osd::show(
                            "Gauss Helper Updated".to_string(),
                            format!("Restarting into v{}…", rel.version),
                            true,
                        );
                    }
                    thread::sleep(Duration::from_millis(250));
                    match updater::spawn_updated_self(&[]) {
                        Ok(()) => {
                            #[cfg(windows)]
                            {
                                let hwnd = st.tray_hwnd.load(Ordering::SeqCst) as usize;
                                if hwnd != 0 {
                                    #[link(name = "user32")]
                                    extern "system" {
                                        fn PostMessageW(
                                            hwnd: *mut std::ffi::c_void,
                                            msg: u32,
                                            w: usize,
                                            l: isize,
                                        ) -> i32;
                                    }
                                    unsafe {
                                        PostMessageW(
                                            hwnd as *mut std::ffi::c_void,
                                            WM_CLOSE_MSG,
                                            0,
                                            0,
                                        );
                                    }
                                    return;
                                }
                            }
                            std::process::exit(0);
                        }
                        Err(err) => {
                            st.update_busy.store(false, Ordering::SeqCst);
                            if osd_en {
                                osd::show("Helper Update Failed".to_string(), err.clone(), false);
                            }
                            st.set_update_snapshot(UpdateSnapshot {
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
                            });
                        }
                    }
                }
                Err(err) => {
                    st.update_busy.store(false, Ordering::SeqCst);
                    if osd_en {
                        osd::show("Helper Update Failed".to_string(), err.clone(), false);
                    }
                    st.set_update_snapshot(UpdateSnapshot {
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
                    });
                }
            }
        });
    }
}

fn is_allowed_origin(origin: &str) -> bool {
    let o = origin.trim().trim_end_matches('/');
    o.eq_ignore_ascii_case("https://itzbrooksftw.github.io")
        || o.eq_ignore_ascii_case("http://localhost")
        || o.eq_ignore_ascii_case("http://127.0.0.1")
        || o.starts_with("http://localhost:")
        || o.starts_with("http://127.0.0.1:")
        || o.starts_with("https://localhost:")
}

fn cors_headers(origin: Option<&str>) -> String {
    let mut h = String::new();
    if let Some(orig) = origin {
        h.push_str(&format!("Access-Control-Allow-Origin: {orig}\r\n"));
        h.push_str("Vary: Origin\r\n");
    }
    h.push_str("Access-Control-Allow-Private-Network: true\r\n");
    h.push_str("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n");
    h.push_str("Access-Control-Allow-Headers: Content-Type\r\n");
    h.push_str("Access-Control-Max-Age: 600\r\n");
    h
}

fn write_json(stream: &mut TcpStream, status: &str, origin: Option<&str>, body: &str) {
    let cors = cors_headers(origin);
    let resp = format!(
        "HTTP/1.1 {status}\r\n{cors}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

fn write_error(stream: &mut TcpStream, status: &str, origin: Option<&str>, msg: &str) {
    let body = serde_json::json!({ "error": msg }).to_string();
    write_json(stream, status, origin, &body);
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SendFeatureBody {
    report_id: u8,
    data: Vec<u8>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ConnectHidBody {
    #[serde(default)]
    filters: Option<Vec<crate::hid::HidDeviceFilter>>,
    #[serde(default)]
    allowed_dev_ids: Option<Vec<u32>>,
    #[serde(default)]
    target_path: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ProbeHidBody {
    #[serde(default)]
    filters: Option<Vec<crate::hid::HidDeviceFilter>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GetFeatureBody {
    report_id: u8,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TransactBody {
    report_id: u8,
    data: Vec<u8>,
    wait_ms: u64,
    expect_echo_cmd: Option<u8>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TransactBatchBody {
    report_id: u8,
    requests: Vec<HidTransactReq>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SendBatchBody {
    report_id: u8,
    packets: Vec<Vec<u8>>,
    inter_delay_ms: u64,
    final_delay_ms: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct KnobFilterBody {
    enabled: bool,
    vks: Vec<u32>,
    reset_window_ms: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HotkeyBody {
    vk: u32,
    mods: u32,
    #[serde(default)]
    label: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SuspendedBody {
    suspended: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChimeBody {
    enabled: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OsdBody {
    title: String,
    subtitle: String,
    active: bool,
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    badge_text: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AutostartBody {
    enabled: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PrefsBody {
    osd_enabled: Option<bool>,
    chime_enabled: Option<bool>,
    preset_name: Option<String>,
    profile: Option<u8>,
    web_live_stream: Option<bool>,
    gamepad_store: Option<GamepadStore>,
    has_knob: Option<bool>,
    max_profiles: Option<u8>,
    units_per_mm: Option<f32>,
    knob_actions_label: Option<String>,
    firmware: Option<String>,
    polling_label: Option<String>,
    profile_names: Option<[String; 4]>,
}

fn read_http_request(stream: &mut TcpStream) -> Option<(String, String, Option<String>, Vec<u8>)> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut raw = Vec::with_capacity(2048);
    let mut chunk = [0u8; 4096];
    let header_end;
    loop {
        let n = stream.read(&mut chunk).ok()?;
        if n == 0 {
            return None;
        }
        raw.extend_from_slice(&chunk[..n]);
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = pos + 4;
            break;
        }
        if raw.len() > 64 * 1024 {
            return None;
        }
    }

    let header_str = std::str::from_utf8(&raw[..header_end]).ok()?;
    let mut lines = header_str.split("\r\n");
    let first = lines.next()?;
    let mut parts = first.split_whitespace();
    let method = parts.next()?.to_string();
    let path = parts.next()?.split('?').next().unwrap_or("/").to_string();

    let mut origin: Option<String> = None;
    let mut content_len: usize = 0;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("origin") {
                origin = Some(v.trim().to_string());
            } else if k.eq_ignore_ascii_case("content-length") {
                content_len = v.trim().parse().unwrap_or(0).min(16 * 1024 * 1024);
            }
        }
    }

    let mut body = raw[header_end..].to_vec();
    while body.len() < content_len {
        let need = (content_len - body.len()).min(chunk.len());
        let n = stream.read(&mut chunk[..need]).ok()?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
    }
    body.truncate(content_len);

    Some((method, path, origin, body))
}

fn handle_client(mut stream: TcpStream, state: Arc<AppState>) {
    let _ = stream.set_nodelay(true);
    let Some((method, path, origin, body)) = read_http_request(&mut stream) else {
        return;
    };

    if let Some(ref orig) = origin {
        if !is_allowed_origin(orig) {
            write_error(
                &mut stream,
                "403 Forbidden",
                None,
                "Origin not allowed by Gauss Helper",
            );
            return;
        }
    }

    let orig_ref = origin.as_deref();

    if method == "OPTIONS" {
        let cors = cors_headers(orig_ref);
        let resp = format!("HTTP/1.1 204 No Content\r\n{cors}Content-Length: 0\r\nConnection: close\r\n\r\n");
        let _ = stream.write_all(resp.as_bytes());
        return;
    }

    // Server-Sent Events stream for real-time HID telemetry & tray/hotkey push notifications
    if method == "GET" && path == "/events" {
        let _ = stream.set_read_timeout(None);
        let _ = stream.set_nodelay(true);
        let cors = cors_headers(orig_ref);
        let hdr = format!(
            "HTTP/1.1 200 OK\r\n{cors}Content-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n\r\n: gauss-helper-connected\n\n"
        );
        if stream.write_all(hdr.as_bytes()).is_ok() {
            state.events.add_client(stream);
        }
        return;
    }

    match (method.as_str(), path.as_str()) {
        ("GET", "/api/health") => {
            let body = serde_json::json!({
                "ok": true,
                "name": "gauss-helper",
                "version": env!("CARGO_PKG_VERSION"),
                "hidOpen": state.hid.is_open(),
                "gamepadEnabled": state.gamepad.is_enabled(),
                "knobFilterEnabled": state.knob.is_enabled(),
            })
            .to_string();
            write_json(&mut stream, "200 OK", orig_ref, &body);
        }

        ("GET", "/api/state") => {
            let cfg = state.config.lock().map(|g| g.clone()).unwrap_or_default();
            let autostart: AutostartStatus = config::get_autostart();
            let body = serde_json::json!({
                "knob": state.knob.stats(),
                "gamepadConfig": cfg.gamepad,
                "gamepadStore": cfg.gamepad_store,
                "gamepadPreview": state.gamepad.preview(),
                "hotkey": cfg.hotkey,
                "osdEnabled": cfg.osd_enabled,
                "chimeEnabled": cfg.chime_enabled,
                "presetName": cfg.preset_name,
                "profile": cfg.profile,
                "autostart": autostart,
            })
            .to_string();
            write_json(&mut stream, "200 OK", orig_ref, &body);
        }

        ("GET", "/api/hid/probe") => {
            let connected = state.hid.is_open_and_present() || state.hid.probe_connected_self(None);
            let body = serde_json::json!({ "connected": connected }).to_string();
            write_json(&mut stream, "200 OK", orig_ref, &body);
        }

        ("POST", "/api/hid/probe") => {
            let req = serde_json::from_slice::<ProbeHidBody>(&body).unwrap_or_default();
            let connected = state.hid.is_open_and_present()
                || state.hid.probe_connected_self(req.filters.as_deref());
            let body = serde_json::json!({ "connected": connected }).to_string();
            write_json(&mut stream, "200 OK", orig_ref, &body);
        }

        ("GET", "/api/hid/devices") => {
            match state.hid.list_devices(None) {
                Ok(devices) => {
                    let body = serde_json::json!({ "devices": devices }).to_string();
                    write_json(&mut stream, "200 OK", orig_ref, &body);
                }
                Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
            }
        }

        ("POST", "/api/hid/devices") => {
            let req = serde_json::from_slice::<ProbeHidBody>(&body).unwrap_or_default();
            match state.hid.list_devices(req.filters.as_deref()) {
                Ok(devices) => {
                    let body = serde_json::json!({ "devices": devices }).to_string();
                    write_json(&mut stream, "200 OK", orig_ref, &body);
                }
                Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
            }
        }

        ("POST", "/api/hid/connect") => {
            let req = serde_json::from_slice::<ConnectHidBody>(&body).unwrap_or_default();
            if let Ok(mut g) = state.config.lock() {
                let mut changed = false;
                if let Some(ref f) = req.filters {
                    if !f.is_empty() && g.last_filters != *f {
                        g.last_filters = f.clone();
                        changed = true;
                    }
                }
                if let Some(ref ids) = req.allowed_dev_ids {
                    if !ids.is_empty() && g.last_allowed_dev_ids != *ids {
                        g.last_allowed_dev_ids = ids.clone();
                        changed = true;
                    }
                }
                if changed {
                    config::save_config(&g);
                }
            }
            match state.hid.connect_with_filters(
                Arc::clone(&state.events),
                Arc::clone(&state.gamepad),
                false,
                req.filters,
                req.allowed_dev_ids,
                req.target_path,
            ) {
                Ok(res) => {
                    let body = serde_json::to_string(&res).unwrap_or_else(|_| "{}".to_string());
                    write_json(&mut stream, "200 OK", orig_ref, &body);
                }
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e),
            }
        }

        ("POST", "/api/hid/disconnect") => {
            // Keep HID alive if background Gamepad Mode is actively using live travel; otherwise close cleanly
            state.web_live_stream.store(false, Ordering::SeqCst);
            if !state.gamepad.is_enabled() {
                state.hid.close_all();
            }
            write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#);
        }

        ("POST", "/api/hid/send") => {
            match serde_json::from_slice::<SendFeatureBody>(&body) {
                Ok(req) => {
                    if req.data.first().copied() == Some(0x1b) {
                        let on = req.data.get(1).copied().unwrap_or(0) != 0;
                        state.web_live_stream.store(on, Ordering::SeqCst);
                    }
                    match state.hid.send_feature(req.report_id, &req.data) {
                        Ok(()) => write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#),
                        Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
                    }
                }
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
            }
        }

        ("POST", "/api/hid/output") => {
            match serde_json::from_slice::<SendFeatureBody>(&body) {
                Ok(req) => match state.hid.send_output(req.report_id, &req.data) {
                    Ok(()) => write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#),
                    Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
                },
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
            }
        }

        ("POST", "/api/hid/get") => match serde_json::from_slice::<GetFeatureBody>(&body) {
            Ok(req) => match state.hid.get_feature(req.report_id) {
                Ok(data) => {
                    let out = serde_json::json!({ "data": data }).to_string();
                    write_json(&mut stream, "200 OK", orig_ref, &out);
                }
                Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
            },
            Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
        },

        ("POST", "/api/hid/transact") => match serde_json::from_slice::<TransactBody>(&body) {
            Ok(req) => {
                match state
                    .hid
                    .transact(req.report_id, &req.data, req.wait_ms, req.expect_echo_cmd)
                {
                    Ok(data) => {
                        let out = serde_json::json!({ "data": data }).to_string();
                        write_json(&mut stream, "200 OK", orig_ref, &out);
                    }
                    Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
                }
            }
            Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
        },

        ("POST", "/api/hid/transact-batch") => {
            match serde_json::from_slice::<TransactBatchBody>(&body) {
                Ok(req) => match state.hid.transact_batch(req.report_id, &req.requests) {
                    Ok(responses) => {
                        let out = serde_json::json!({ "responses": responses }).to_string();
                        write_json(&mut stream, "200 OK", orig_ref, &out);
                    }
                    Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
                },
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
            }
        }

        ("POST", "/api/hid/send-batch") => match serde_json::from_slice::<SendBatchBody>(&body) {
            Ok(req) => {
                for p in &req.packets {
                    if p.first().copied() == Some(0x1b) {
                        let on = p.get(1).copied().unwrap_or(0) != 0;
                        state.web_live_stream.store(on, Ordering::SeqCst);
                    }
                }
                match state.hid.send_feature_batch(
                    req.report_id,
                    &req.packets,
                    req.inter_delay_ms,
                    req.final_delay_ms,
                ) {
                    Ok(()) => write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#),
                    Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
                }
            }
            Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
        },

        ("POST", "/api/knob-filter") => match serde_json::from_slice::<KnobFilterBody>(&body) {
            Ok(req) => {
                let stats = state
                    .knob
                    .configure(req.enabled, req.vks.clone(), req.reset_window_ms);
                if let Ok(mut g) = state.config.lock() {
                    g.knob.enabled = req.enabled;
                    g.knob.vks = req.vks;
                    g.knob.reset_window_ms = req.reset_window_ms;
                    config::save_config(&g);
                }
                state.notify_tray_update();
                let out = serde_json::to_string(&stats).unwrap_or_else(|_| "{}".to_string());
                write_json(&mut stream, "200 OK", orig_ref, &out);
            }
            Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
        },

        ("GET", "/api/knob-filter/stats") => {
            let stats = state.knob.stats();
            let out = serde_json::to_string(&stats).unwrap_or_else(|_| "{}".to_string());
            write_json(&mut stream, "200 OK", orig_ref, &out);
        }

        ("POST", "/api/knob-filter/reset") => {
            state.knob.reset_counts();
            write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#);
        }

        ("GET", "/api/gamepad/probe") => {
            let preview = state.gamepad.probe_driver();
            let out = serde_json::to_string(&preview).unwrap_or_else(|_| "{}".to_string());
            write_json(&mut stream, "200 OK", orig_ref, &out);
        }

        ("GET", "/api/gamepad/preview") => {
            let preview = state.gamepad.preview();
            let out = serde_json::to_string(&preview).unwrap_or_else(|_| "{}".to_string());
            write_json(&mut stream, "200 OK", orig_ref, &out);
        }

        ("POST", "/api/gamepad/configure") => {
            match serde_json::from_slice::<GamepadConfig>(&body) {
                Ok(cfg) => {
                    if cfg.enabled {
                        if !state.hid.is_open() {
                            let _ = state.hid.connect(
                                Arc::clone(&state.events),
                                Arc::clone(&state.gamepad),
                                false,
                            );
                        }
                        if !state.hid.has_telemetry() {
                            write_error(
                                &mut stream,
                                "400 Bad Request",
                                orig_ref,
                                "Analog Gamepad Mode requires a USB wired connection for live travel telemetry.",
                            );
                            return;
                        }
                    }
                    match state.gamepad.configure(cfg.clone()) {
                        Ok(preview) => {
                            if let Ok(mut g) = state.config.lock() {
                                g.update_active_profile_from_config(&cfg);
                                config::save_config(&g);
                            }
                            state.notify_tray_update();
                            let out =
                                serde_json::to_string(&preview).unwrap_or_else(|_| "{}".to_string());
                            write_json(&mut stream, "200 OK", orig_ref, &out);
                        }
                        Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e),
                    }
                }
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
            }
        }

        ("POST", "/api/gamepad/hotkey") => match serde_json::from_slice::<HotkeyBody>(&body) {
            Ok(req) => {
                knob_filter::set_gamepad_hotkey(req.vk, req.mods);
                if let Ok(mut g) = state.config.lock() {
                    g.hotkey = if req.vk == 0 {
                        None
                    } else {
                        Some(HotkeyConfig {
                            vk: req.vk,
                            mods: req.mods,
                            label: req.label,
                        })
                    };
                    config::save_config(&g);
                }
                write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#);
            }
            Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
        },

        ("POST", "/api/gamepad/hotkey-suspended") => {
            match serde_json::from_slice::<SuspendedBody>(&body) {
                Ok(req) => {
                    knob_filter::set_gamepad_hotkey_suspended(req.suspended);
                    write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#);
                }
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
            }
        }

        ("POST", "/api/gamepad/chime") => match serde_json::from_slice::<ChimeBody>(&body) {
            Ok(req) => {
                crate::gamepad::play_toggle_chime(req.enabled);
                write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#);
            }
            Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
        },

        ("POST", "/api/gamepad/install-vigembus") => {
            match crate::gamepad::download_and_install_vigembus() {
                Ok(()) => {
                    let preview = state.gamepad.probe_driver();
                    let out = serde_json::to_string(&preview).unwrap_or_else(|_| "{}".to_string());
                    write_json(&mut stream, "200 OK", orig_ref, &out);
                }
                Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
            }
        }

        ("POST", "/api/gamepad/uninstall-vigembus") => {
            state.gamepad.stop();
            if let Ok(mut g) = state.config.lock() {
                let p = g.profile & 3;
                g.set_profile_gamepad_enabled(p, false);
                config::save_config(&g);
            }
            state.events.broadcast(
                "tray-gamepad-toggle",
                &serde_json::json!({ "enabled": false, "preview": state.gamepad.preview() }),
            );
            state.notify_tray_update();
            match crate::gamepad::uninstall_vigembus() {
                Ok(()) => {
                    let preview = state.gamepad.probe_driver();
                    let out = serde_json::to_string(&preview).unwrap_or_else(|_| "{}".to_string());
                    write_json(&mut stream, "200 OK", orig_ref, &out);
                }
                Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
            }
        }

        ("POST", "/api/osd") => match serde_json::from_slice::<OsdBody>(&body) {
            Ok(req) => {
                osd::show_with_kind(
                    req.title,
                    req.subtitle,
                    req.active,
                    osd::OsdKind::from_str_opt(req.kind.as_deref()),
                    req.badge_text,
                );
                write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#);
            }
            Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
        },

        ("POST", "/api/prefs") => match serde_json::from_slice::<PrefsBody>(&body) {
            Ok(req) => {
                if let Some(live) = req.web_live_stream {
                    state.web_live_stream.store(live, Ordering::SeqCst);
                }
                if let Some(max_p) = req.max_profiles {
                    state.auto_profile.set_max_profiles(max_p);
                }
                if let Some(has_k) = req.has_knob {
                    state.knob.set_has_knob(has_k);
                }
                if let Some(upm) = req.units_per_mm {
                    if upm > 0.0 {
                        state.hid.set_travel_1byte(upm <= 10.0);
                    }
                }
                if let Ok(mut g) = state.config.lock() {
                    if let Some(v) = req.osd_enabled {
                        g.osd_enabled = v;
                    }
                    if let Some(v) = req.chime_enabled {
                        g.chime_enabled = v;
                    }
                    if let Some(v) = req.preset_name {
                        g.preset_name = v;
                    }
                    if let Some(v) = req.profile {
                        g.profile = v & 3;
                        state.auto_profile.set_active_profile(v & 3, false);
                    }
                    if let Some(store) = req.gamepad_store {
                        g.gamepad_store = Some(store);
                        let (resolved_cfg, resolved_preset) =
                            g.resolve_gamepad_for_profile(g.profile);
                        g.gamepad = resolved_cfg;
                        g.preset_name = resolved_preset;
                    }
                    if let Some(v) = req.has_knob {
                        g.has_knob = v;
                    }
                    if let Some(v) = req.max_profiles {
                        g.max_profiles = v.clamp(1, 4);
                    }
                    if let Some(v) = req.units_per_mm {
                        if v > 0.0 {
                            g.units_per_mm = v;
                        }
                    }
                    if let Some(v) = req.knob_actions_label {
                        if !v.trim().is_empty() {
                            g.knob_actions_label = v;
                        }
                    }
                    if let Some(v) = req.firmware {
                        g.firmware = v;
                    }
                    if let Some(v) = req.polling_label {
                        g.polling_label = v;
                    }
                    if let Some(v) = req.profile_names {
                        g.profile_names = v;
                    }
                    config::save_config(&g);
                }
                state.notify_tray_update();
                write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#);
            }
            Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
        },

        ("GET", "/api/autostart") => {
            let st = config::get_autostart();
            let out = serde_json::to_string(&st).unwrap_or_else(|_| "{}".to_string());
            write_json(&mut stream, "200 OK", orig_ref, &out);
        }

        ("POST", "/api/autostart") => match serde_json::from_slice::<AutostartBody>(&body) {
            Ok(req) => match config::set_autostart(req.enabled) {
                Ok(()) => write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#),
                Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
            },
            Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
        },

        ("GET", "/api/update/status") => {
            let snap = state.update_snapshot();
            let out = serde_json::to_string(&snap).unwrap_or_else(|_| "{}".to_string());
            write_json(&mut stream, "200 OK", orig_ref, &out);
        }

        ("POST", "/api/update/check") => {
            state.check_update_async(true);
            let snap = state.update_snapshot();
            let out = serde_json::to_string(&snap).unwrap_or_else(|_| "{}".to_string());
            write_json(&mut stream, "200 OK", orig_ref, &out);
        }

        ("GET", "/api/auto-profile/config") => {
            let cfg = state
                .config
                .lock()
                .map(|g| g.auto_profile.clone())
                .unwrap_or_default();
            let out = serde_json::to_string(&cfg).unwrap_or_else(|_| "{}".to_string());
            write_json(&mut stream, "200 OK", orig_ref, &out);
        }

        ("POST", "/api/auto-profile/config") => {
            match serde_json::from_slice::<AutoProfileConfig>(&body) {
                Ok(cfg) => {
                    state.auto_profile.configure(cfg.clone());
                    if let Ok(mut g) = state.config.lock() {
                        g.auto_profile = cfg;
                        config::save_config(&g);
                    }
                    let st = state.auto_profile.get_status();
                    let out = serde_json::to_string(&st).unwrap_or_else(|_| "{}".to_string());
                    write_json(&mut stream, "200 OK", orig_ref, &out);
                }
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
            }
        }

        ("GET", "/api/auto-profile/status") => {
            let st = state.auto_profile.get_status();
            let out = serde_json::to_string(&st).unwrap_or_else(|_| "{}".to_string());
            write_json(&mut stream, "200 OK", orig_ref, &out);
        }

        ("POST", "/api/auto-profile/sync-profile") => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct SyncProfileBody {
                profile: u8,
                #[serde(default)]
                is_manual: bool,
            }
            match serde_json::from_slice::<SyncProfileBody>(&body) {
                Ok(req) => {
                    state
                        .auto_profile
                        .set_active_profile(req.profile, req.is_manual);
                    write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#);
                }
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
            }
        }

        ("GET", "/api/auto-profile/running-apps") => {
            let apps = auto_profile::list_running_apps();
            let out = serde_json::to_string(&apps).unwrap_or_else(|_| "[]".to_string());
            write_json(&mut stream, "200 OK", orig_ref, &out);
        }

        ("GET", "/api/auto-profile/installed-games") => {
            let games = auto_profile::scan_installed_games();
            let out = serde_json::to_string(&games).unwrap_or_else(|_| "[]".to_string());
            write_json(&mut stream, "200 OK", orig_ref, &out);
        }

        ("POST", "/api/auto-profile/browse-exe") => {
            match auto_profile::browse_exe_dialog(0) {
                Ok(res) => {
                    let out = serde_json::to_string(&res).unwrap_or_else(|_| "null".to_string());
                    write_json(&mut stream, "200 OK", orig_ref, &out);
                }
                Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
            }
        }

        ("POST", "/api/auto-profile/browse-folder") => {
            match auto_profile::browse_folder_dialog(0) {
                Ok(res) => {
                    let out = serde_json::to_string(&res).unwrap_or_else(|_| "null".to_string());
                    write_json(&mut stream, "200 OK", orig_ref, &out);
                }
                Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
            }
        }

        ("GET", "/api/profile-library") => match config::load_profile_library() {
            Ok(json) => {
                let out = serde_json::json!({ "json": json }).to_string();
                write_json(&mut stream, "200 OK", orig_ref, &out);
            }
            Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
        },

        ("POST", "/api/profile-library") => {
            #[derive(Deserialize)]
            struct SaveLibraryBody {
                json: String,
            }
            match serde_json::from_slice::<SaveLibraryBody>(&body) {
                Ok(req) => match config::save_profile_library(&req.json) {
                    Ok(()) => write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#),
                    Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
                },
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
            }
        }

        ("POST", "/api/profile-lighting") => {
            let result = serde_json::from_slice(&body)
                .map_err(|e| e.to_string())
                .and_then(crate::hid::profile_lighting::access);
            match result {
                Ok(data) => write_json(&mut stream, "200 OK", orig_ref, &data.to_string()),
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e),
            }
        }

        ("GET", "/api/profile-indicator") => match config::load_profile_indicator() {
            Ok(json) => {
                let out = serde_json::json!({ "json": json }).to_string();
                write_json(&mut stream, "200 OK", orig_ref, &out);
            }
            Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
        },

        ("POST", "/api/profile-indicator") => {
            #[derive(Deserialize)]
            struct SaveIndicatorBody {
                json: String,
            }
            match serde_json::from_slice::<SaveIndicatorBody>(&body) {
                Ok(req) => match config::save_profile_indicator(&req.json) {
                    Ok(()) => write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#),
                    Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
                },
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
            }
        }

        ("GET", "/api/lighting-gallery") => match config::load_lighting_gallery() {
            Ok(json) => {
                let out = serde_json::json!({ "json": json }).to_string();
                write_json(&mut stream, "200 OK", orig_ref, &out);
            }
            Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
        },

        ("POST", "/api/lighting-gallery") => {
            #[derive(Deserialize)]
            struct SaveGalleryBody {
                json: String,
            }
            match serde_json::from_slice::<SaveGalleryBody>(&body) {
                Ok(req) => match config::save_lighting_gallery(&req.json) {
                    Ok(()) => write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#),
                    Err(e) => write_error(&mut stream, "500 Internal Server Error", orig_ref, &e),
                },
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
            }
        }

        ("POST", "/api/profile-indicator-sync") => {
            match serde_json::from_slice::<config::ProfileIndicatorSync>(&body) {
                Ok(sync) => {
                    if let Ok(mut g) = state.config.lock() {
                        g.profile_indicator_sync = Some(sync);
                        config::save_config(&g);
                    }
                    write_json(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#);
                }
                Err(e) => write_error(&mut stream, "400 Bad Request", orig_ref, &e.to_string()),
            }
        }

        _ => write_error(&mut stream, "404 Not Found", orig_ref, "Unknown endpoint"),
    }
}

pub fn start_http_server(state: Arc<AppState>) {
    thread::spawn(move || {
        let listener = match TcpListener::bind(("127.0.0.1", HELPER_PORT)) {
            Ok(l) => l,
            Err(_) => {
                // Retry briefly during Desktop -> Helper handoff or self-update restart
                let mut bound = None;
                for _ in 0..10 {
                    thread::sleep(Duration::from_millis(150));
                    if let Ok(l) = TcpListener::bind(("127.0.0.1", HELPER_PORT)) {
                        bound = Some(l);
                        break;
                    }
                }
                match bound {
                    Some(l) => l,
                    None => return,
                }
            }
        };
        for stream in listener.incoming().flatten() {
            let st = Arc::clone(&state);
            thread::spawn(move || handle_client(stream, st));
        }
    });
}
