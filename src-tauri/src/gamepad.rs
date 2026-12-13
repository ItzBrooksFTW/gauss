use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GamepadTarget {
    LsUp,
    LsDown,
    LsLeft,
    LsRight,
    RsUp,
    RsDown,
    RsLeft,
    RsRight,
    Lt,
    Rt,
    A,
    B,
    X,
    Y,
    Lb,
    Rb,
    L3,
    R3,
    Start,
    Back,
    Guide,
    DpadUp,
    DpadDown,
    DpadLeft,
    DpadRight,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamepadBinding {
    pub key_idx: u8,
    pub target: GamepadTarget,
    pub vk_code: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StickSocdMode {
    Classic,
    Snappy,
    LastInput,
}

impl Default for StickSocdMode {
    fn default() -> Self {
        Self::Classic
    }
}

fn default_units_per_mm() -> f32 {
    200.0
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamepadConfig {
    pub enabled: bool,
    pub suppress_keys: bool,
    pub deadzone_mm: f32,
    pub max_travel_mm: f32,
    pub button_threshold_mm: f32,
    pub curve_gamma: f32,
    pub circular_clamp: bool,
    #[serde(default)]
    pub stick_socd_mode: StickSocdMode,
    pub bindings: Vec<GamepadBinding>,
    #[serde(default = "default_units_per_mm")]
    pub units_per_mm: f32,
}

impl Default for GamepadConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            suppress_keys: true,
            deadzone_mm: 0.15,
            max_travel_mm: 3.30,
            button_threshold_mm: 1.20,
            curve_gamma: 1.0,
            circular_clamp: true,
            stick_socd_mode: StickSocdMode::Classic,
            bindings: Vec::new(),
            units_per_mm: 200.0,
        }
    }
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GamepadLivePreview {
    pub active: bool,
    pub driver_installed: bool,
    pub error: Option<String>,
    pub lx: f32,
    pub ly: f32,
    pub rx: f32,
    pub ry: f32,
    pub lt: f32,
    pub rt: f32,
    pub buttons: u16,
}

#[derive(Default)]
pub struct GamepadState {
    enabled_flag: AtomicBool,
    inner: Mutex<GamepadInner>,
}

struct GamepadInner {
    config: GamepadConfig,
    travel_units: [u16; 128],
    press_seq: [u64; 128],
    seq_counter: u64,
    driver_installed: bool,
    last_error: Option<String>,
    preview: GamepadLivePreview,
    #[cfg(windows)]
    target: Option<vigem_client::Xbox360Wired<vigem_client::Client>>,
}

impl Default for GamepadInner {
    fn default() -> Self {
        Self {
            config: GamepadConfig::default(),
            travel_units: [0u16; 128],
            press_seq: [0u64; 128],
            seq_counter: 0,
            driver_installed: false,
            last_error: None,
            preview: GamepadLivePreview::default(),
            #[cfg(windows)]
            target: None,
        }
    }
}

// Standard XInput / Xbox 360 button bitmasks
const BTN_DPAD_UP: u16 = 0x0001;
const BTN_DPAD_DOWN: u16 = 0x0002;
const BTN_DPAD_LEFT: u16 = 0x0004;
const BTN_DPAD_RIGHT: u16 = 0x0008;
const BTN_START: u16 = 0x0010;
const BTN_BACK: u16 = 0x0020;
const BTN_LTHUMB: u16 = 0x0040;
const BTN_RTHUMB: u16 = 0x0080;
const BTN_LB: u16 = 0x0100;
const BTN_RB: u16 = 0x0200;
const BTN_GUIDE: u16 = 0x0400;
const BTN_A: u16 = 0x1000;
const BTN_B: u16 = 0x2000;
const BTN_X: u16 = 0x4000;
const BTN_Y: u16 = 0x8000;

#[inline]
fn normalize_analog(units: u16, units_per_mm: f32, dz_mm: f32, max_mm: f32, gamma: f32) -> f32 {
    let mm = units as f32 / units_per_mm;
    if mm <= dz_mm {
        return 0.0;
    }
    let span = (max_mm - dz_mm).max(0.1);
    let t = ((mm - dz_mm) / span).clamp(0.0, 1.0);
    t.powf(gamma.clamp(0.3, 4.0))
}

#[inline]
fn clamp_stick(x: f32, y: f32, circular: bool) -> (f32, f32) {
    if circular {
        let mag = (x * x + y * y).sqrt();
        if mag > 1.0 {
            return (x / mag, y / mag);
        }
    }
    (x.clamp(-1.0, 1.0), y.clamp(-1.0, 1.0))
}

#[inline]
fn accum_dir(cur_val: &mut f32, cur_seq: &mut u64, val: f32, seq: u64) {
    if val > *cur_val || (val == *cur_val && val > 0.0 && seq > *cur_seq) {
        *cur_val = val;
        *cur_seq = seq;
    }
}

#[inline]
fn resolve_axis(pos: f32, pos_seq: u64, neg: f32, neg_seq: u64, mode: StickSocdMode) -> f32 {
    match mode {
        StickSocdMode::Classic => pos - neg,
        StickSocdMode::Snappy => {
            // Snappy Joystick: deeper opposing key wins at full analog output;
            // if tied (e.g. both bottomed out at 100%), most recently pressed direction wins.
            if pos <= 0.0 && neg <= 0.0 {
                0.0
            } else if pos > neg {
                pos
            } else if neg > pos {
                -neg
            } else if pos_seq >= neg_seq {
                pos
            } else {
                -neg
            }
        }
        StickSocdMode::LastInput => {
            // Analog SOCD: most recently pressed opposing direction immediately wins at its analog depth.
            if pos <= 0.0 && neg <= 0.0 {
                0.0
            } else if pos > 0.0 && neg <= 0.0 {
                pos
            } else if neg > 0.0 && pos <= 0.0 {
                -neg
            } else if pos_seq >= neg_seq {
                pos
            } else {
                -neg
            }
        }
    }
}

impl GamepadInner {
    fn compute_and_push(&mut self) {
        let cfg = &self.config;
        let units_per_mm = if cfg.units_per_mm.is_finite() && cfg.units_per_mm >= 10.0 {
            cfg.units_per_mm.clamp(10.0, 2000.0)
        } else {
            200.0
        };
        let dz = cfg.deadzone_mm.clamp(0.05, 2.0);
        let max_mm = cfg.max_travel_mm.clamp(dz + 0.1, 4.0);
        let btn_thresh_units = (cfg.button_threshold_mm.clamp(0.1, 3.8) * units_per_mm).round() as u16;
        let gamma = cfg.curve_gamma.clamp(0.3, 4.0);

        let (mut ls_u, mut ls_u_seq) = (0.0f32, 0u64);
        let (mut ls_d, mut ls_d_seq) = (0.0f32, 0u64);
        let (mut ls_l, mut ls_l_seq) = (0.0f32, 0u64);
        let (mut ls_r, mut ls_r_seq) = (0.0f32, 0u64);
        let (mut rs_u, mut rs_u_seq) = (0.0f32, 0u64);
        let (mut rs_d, mut rs_d_seq) = (0.0f32, 0u64);
        let (mut rs_l, mut rs_l_seq) = (0.0f32, 0u64);
        let (mut rs_r, mut rs_r_seq) = (0.0f32, 0u64);
        let mut lt = 0.0f32;
        let mut rt = 0.0f32;
        let mut buttons: u16 = 0;

        for b in &cfg.bindings {
            let idx = b.key_idx as usize;
            if idx >= self.travel_units.len() {
                continue;
            }
            let units = self.travel_units[idx];
            let seq = self.press_seq[idx];
            match b.target {
                GamepadTarget::LsUp => accum_dir(&mut ls_u, &mut ls_u_seq, normalize_analog(units, units_per_mm, dz, max_mm, gamma), seq),
                GamepadTarget::LsDown => accum_dir(&mut ls_d, &mut ls_d_seq, normalize_analog(units, units_per_mm, dz, max_mm, gamma), seq),
                GamepadTarget::LsLeft => accum_dir(&mut ls_l, &mut ls_l_seq, normalize_analog(units, units_per_mm, dz, max_mm, gamma), seq),
                GamepadTarget::LsRight => accum_dir(&mut ls_r, &mut ls_r_seq, normalize_analog(units, units_per_mm, dz, max_mm, gamma), seq),
                GamepadTarget::RsUp => accum_dir(&mut rs_u, &mut rs_u_seq, normalize_analog(units, units_per_mm, dz, max_mm, gamma), seq),
                GamepadTarget::RsDown => accum_dir(&mut rs_d, &mut rs_d_seq, normalize_analog(units, units_per_mm, dz, max_mm, gamma), seq),
                GamepadTarget::RsLeft => accum_dir(&mut rs_l, &mut rs_l_seq, normalize_analog(units, units_per_mm, dz, max_mm, gamma), seq),
                GamepadTarget::RsRight => accum_dir(&mut rs_r, &mut rs_r_seq, normalize_analog(units, units_per_mm, dz, max_mm, gamma), seq),
                GamepadTarget::Lt => lt = lt.max(normalize_analog(units, units_per_mm, dz, max_mm, gamma)),
                GamepadTarget::Rt => rt = rt.max(normalize_analog(units, units_per_mm, dz, max_mm, gamma)),
                GamepadTarget::A => if units >= btn_thresh_units { buttons |= BTN_A; },
                GamepadTarget::B => if units >= btn_thresh_units { buttons |= BTN_B; },
                GamepadTarget::X => if units >= btn_thresh_units { buttons |= BTN_X; },
                GamepadTarget::Y => if units >= btn_thresh_units { buttons |= BTN_Y; },
                GamepadTarget::Lb => if units >= btn_thresh_units { buttons |= BTN_LB; },
                GamepadTarget::Rb => if units >= btn_thresh_units { buttons |= BTN_RB; },
                GamepadTarget::L3 => if units >= btn_thresh_units { buttons |= BTN_LTHUMB; },
                GamepadTarget::R3 => if units >= btn_thresh_units { buttons |= BTN_RTHUMB; },
                GamepadTarget::Start => if units >= btn_thresh_units { buttons |= BTN_START; },
                GamepadTarget::Back => if units >= btn_thresh_units { buttons |= BTN_BACK; },
                GamepadTarget::Guide => if units >= btn_thresh_units { buttons |= BTN_GUIDE; },
                GamepadTarget::DpadUp => if units >= btn_thresh_units { buttons |= BTN_DPAD_UP; },
                GamepadTarget::DpadDown => if units >= btn_thresh_units { buttons |= BTN_DPAD_DOWN; },
                GamepadTarget::DpadLeft => if units >= btn_thresh_units { buttons |= BTN_DPAD_LEFT; },
                GamepadTarget::DpadRight => if units >= btn_thresh_units { buttons |= BTN_DPAD_RIGHT; },
            }
        }

        let raw_lx = resolve_axis(ls_r, ls_r_seq, ls_l, ls_l_seq, cfg.stick_socd_mode);
        let raw_ly = resolve_axis(ls_u, ls_u_seq, ls_d, ls_d_seq, cfg.stick_socd_mode);
        let raw_rx = resolve_axis(rs_r, rs_r_seq, rs_l, rs_l_seq, cfg.stick_socd_mode);
        let raw_ry = resolve_axis(rs_u, rs_u_seq, rs_d, rs_d_seq, cfg.stick_socd_mode);

        let (lx, ly) = clamp_stick(raw_lx, raw_ly, cfg.circular_clamp);
        let (rx, ry) = clamp_stick(raw_rx, raw_ry, cfg.circular_clamp);

        self.preview.lx = lx;
        self.preview.ly = ly;
        self.preview.rx = rx;
        self.preview.ry = ry;
        self.preview.lt = lt;
        self.preview.rt = rt;
        self.preview.buttons = buttons;

        #[cfg(windows)]
        if let Some(ref mut target) = self.target {
            let report = vigem_client::XGamepad {
                buttons: vigem_client::XButtons { raw: buttons },
                left_trigger: (lt * 255.0).round().clamp(0.0, 255.0) as u8,
                right_trigger: (rt * 255.0).round().clamp(0.0, 255.0) as u8,
                thumb_lx: (lx * 32767.0).round().clamp(-32768.0, 32767.0) as i16,
                thumb_ly: (ly * 32767.0).round().clamp(-32768.0, 32767.0) as i16,
                thumb_rx: (rx * 32767.0).round().clamp(-32768.0, 32767.0) as i16,
                thumb_ry: (ry * 32767.0).round().clamp(-32768.0, 32767.0) as i16,
            };
            let _ = target.update(&report);
        }
    }
}

impl GamepadState {
    pub fn probe_driver(&self) -> GamepadLivePreview {
        let mut guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => return GamepadLivePreview::default(),
        };

        #[cfg(windows)]
        {
            if guard.target.is_some() {
                guard.driver_installed = true;
            } else {
                match vigem_client::Client::connect() {
                    Ok(_) => {
                        guard.driver_installed = true;
                        if guard.last_error.as_deref().map_or(false, |e| e.contains("ViGEmBus")) {
                            guard.last_error = None;
                        }
                    }
                    Err(_) => {
                        guard.driver_installed = false;
                    }
                }
            }
        }

        guard.preview.driver_installed = guard.driver_installed;
        guard.preview.active = guard.config.enabled && guard.driver_installed;
        guard.preview.error = guard.last_error.clone();
        guard.preview.clone()
    }

    pub fn configure(&self, cfg: GamepadConfig) -> Result<GamepadLivePreview, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Gamepad lock poisoned".to_string())?;

        #[cfg(windows)]
        {
            if cfg.enabled {
                if guard.target.is_none() {
                    match vigem_client::Client::connect() {
                        Ok(client) => {
                            let mut target = vigem_client::Xbox360Wired::new(
                                client,
                                vigem_client::TargetId::XBOX360_WIRED,
                            );
                            if let Err(e) = target.plugin() {
                                guard.driver_installed = true;
                                guard.last_error = Some(format!("Failed to plug in virtual Xbox 360 controller: {e:?}"));
                                crate::knob_filter::set_suppressed_vks(&[]);
                                return Err(guard.last_error.clone().unwrap());
                            }
                            if let Err(e) = target.wait_ready() {
                                guard.driver_installed = true;
                                guard.last_error = Some(format!("Virtual Xbox 360 controller not ready: {e:?}"));
                                crate::knob_filter::set_suppressed_vks(&[]);
                                return Err(guard.last_error.clone().unwrap());
                            }
                            guard.target = Some(target);
                            guard.driver_installed = true;
                            guard.last_error = None;
                        }
                        Err(_) => {
                            guard.driver_installed = false;
                            guard.config = GamepadConfig {
                                enabled: false,
                                ..cfg
                            };
                            guard.last_error = Some(
                                "ViGEmBus driver not detected. Install the signed ViGEmBus driver to enable virtual Xbox 360 output."
                                    .to_string(),
                            );
                            crate::knob_filter::set_suppressed_vks(&[]);
                            return Err(guard.last_error.clone().unwrap());
                        }
                    }
                }

                // Update WH_KEYBOARD_LL key suppression bitmap for bound keys
                if cfg.suppress_keys {
                    let vks: Vec<u32> = cfg
                        .bindings
                        .iter()
                        .map(|b| b.vk_code)
                        .filter(|&v| v > 0 && v < 256)
                        .collect();
                    crate::knob_filter::set_suppressed_vks(&vks);
                } else {
                    crate::knob_filter::set_suppressed_vks(&[]);
                }
            } else {
                // Turning OFF: unplug virtual controller cleanly and release all suppressed keys
                if let Some(mut t) = guard.target.take() {
                    let _ = t.update(&vigem_client::XGamepad::default());
                    let _ = t.unplug();
                }
                guard.travel_units = [0u16; 128];
                guard.press_seq = [0u64; 128];
                guard.last_error = None;
                crate::knob_filter::set_suppressed_vks(&[]);
            }
        }

        guard.config = cfg;
        self.enabled_flag.store(guard.config.enabled, Ordering::Release);
        guard.compute_and_push();
        #[cfg(windows)]
        let active = guard.target.is_some();
        #[cfg(not(windows))]
        let active = false;

        guard.preview.active = active;
        guard.preview.driver_installed = guard.driver_installed;
        guard.preview.error = guard.last_error.clone();
        Ok(guard.preview.clone())
    }

    /// Hot path called directly from the native HID telemetry thread on every CMD 0x1B packet (< 0.5 ms).
    pub fn on_travel_sample(&self, key_idx: u8, travel_units: u16) {
        if !self.enabled_flag.load(Ordering::Acquire) {
            return;
        }
        let idx = key_idx as usize;
        if idx >= 128 {
            return;
        }
        if let Ok(mut guard) = self.inner.lock() {
            if !guard.config.enabled {
                return;
            }
            let prev = guard.travel_units[idx];
            if prev == travel_units {
                return;
            }
            let units_per_mm = if guard.config.units_per_mm.is_finite() && guard.config.units_per_mm >= 10.0 {
                guard.config.units_per_mm.clamp(10.0, 2000.0)
            } else {
                200.0
            };
            let dz_units = (guard.config.deadzone_mm.clamp(0.05, 2.0) * units_per_mm).round() as u16;
            if travel_units <= dz_units {
                guard.press_seq[idx] = 0;
            } else if prev <= dz_units || guard.press_seq[idx] == 0 {
                guard.seq_counter = guard.seq_counter.wrapping_add(1).max(1);
                guard.press_seq[idx] = guard.seq_counter;
            }
            guard.travel_units[idx] = travel_units;
            guard.compute_and_push();
        }
    }

    pub fn preview(&self) -> GamepadLivePreview {
        if let Ok(guard) = self.inner.lock() {
            guard.preview.clone()
        } else {
            GamepadLivePreview::default()
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled_flag.load(Ordering::Relaxed)
    }

    pub fn stop(&self) {
        self.enabled_flag.store(false, Ordering::Release);
        if let Ok(mut guard) = self.inner.lock() {
            guard.config.enabled = false;
            guard.travel_units = [0u16; 128];
            guard.press_seq = [0u64; 128];
            #[cfg(windows)]
            {
                if let Some(mut t) = guard.target.take() {
                    let _ = t.update(&vigem_client::XGamepad::default());
                    let _ = t.unplug();
                }
                crate::knob_filter::set_suppressed_vks(&[]);
            }
            guard.preview = GamepadLivePreview {
                driver_installed: guard.driver_installed,
                ..Default::default()
            };
        }
    }
}

/// Downloads the official signed ViGEmBus v1.22.0 installer from GitHub, verifies its exact SHA-256
/// digest, runs the elevated installer, and waits for completion before cleaning up the temp file.
#[cfg(windows)]
pub fn download_and_install_vigembus() -> Result<(), String> {
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const SEE_MASK_NOCLOSEPROCESS: u32 = 0x0000_0040;
    const SW_SHOWNORMAL: i32 = 1;
    const INFINITE: u32 = 0xFFFF_FFFF;
    const ERROR_CANCELLED: u32 = 1223;

    const VIGEM_URL: &str =
        "https://github.com/nefarius/ViGEmBus/releases/download/v1.22.0/ViGEmBus_1.22.0_x64_x86_arm64.exe";
    const EXPECTED_SHA256: &str =
        "89220a7865076b342892f98865f3499fb7c4cfd673159e89d352c360fd014c6a";

    #[repr(C)]
    struct ShellExecuteInfoW {
        cb_size: u32,
        f_mask: u32,
        hwnd: *mut c_void,
        lp_verb: *const u16,
        lp_file: *const u16,
        lp_parameters: *const u16,
        lp_directory: *const u16,
        n_show: i32,
        h_inst_app: *mut c_void,
        lp_id_list: *mut c_void,
        lp_class: *const u16,
        hkey_class: *mut c_void,
        dw_hot_key: u32,
        h_icon_or_monitor: *mut c_void,
        h_process: *mut c_void,
    }

    #[cfg(target_pointer_width = "64")]
    const _: () = assert!(size_of::<ShellExecuteInfoW>() == 112);

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteExW(p_exec_info: *mut ShellExecuteInfoW) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn WaitForSingleObject(h_handle: *mut c_void, dw_milliseconds: u32) -> u32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
        fn GetLastError() -> u32;
    }

    let temp_path = std::env::temp_dir().join("ViGEmBus_1.22.0_x64_x86_arm64.exe");
    let _ = std::fs::remove_file(&temp_path);

    // 1. Download via built-in Windows curl.exe (silent, follows GitHub release redirects)
    let dl = Command::new("curl.exe")
        .args([
            "-fsSL",
            "--retry",
            "2",
            "--connect-timeout",
            "15",
            "-o",
            temp_path.to_str().ok_or("Invalid temp directory path")?,
            VIGEM_URL,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to start download: {e}"))?;

    if !dl.status.success() || !temp_path.exists() {
        let stderr = String::from_utf8_lossy(&dl.stderr);
        let _ = std::fs::remove_file(&temp_path);
        return Err(format!(
            "Could not download ViGEmBus v1.22.0 from GitHub. Check your internet connection. {}",
            stderr.trim()
        ));
    }

    // 2. Verify SHA-256 digest using Windows certutil before executing
    let hash_out = Command::new("certutil")
        .args(["-hashfile", temp_path.to_str().unwrap_or(""), "SHA256"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| {
            let _ = std::fs::remove_file(&temp_path);
            format!("Failed to verify installer checksum: {e}")
        })?;

    let hash_stdout = String::from_utf8_lossy(&hash_out.stdout);
    let actual_hash = hash_stdout
        .lines()
        .map(|l| l.trim().replace(' ', "").to_ascii_lowercase())
        .find(|l| l.len() == 64 && l.chars().all(|c| c.is_ascii_hexdigit()))
        .unwrap_or_default();

    if actual_hash != EXPECTED_SHA256 {
        let _ = std::fs::remove_file(&temp_path);
        return Err(format!(
            "Installer checksum mismatch (got {actual_hash}). Aborted for safety."
        ));
    }

    // 3. Launch official WHQL-signed installer with UAC elevation and wait for setup to complete
    let verb_w: Vec<u16> = "runas\0".encode_utf16().collect();
    let file_w: Vec<u16> = format!("{}\0", temp_path.to_string_lossy())
        .encode_utf16()
        .collect();

    unsafe {
        let mut sei = zeroed::<ShellExecuteInfoW>();
        sei.cb_size = size_of::<ShellExecuteInfoW>() as u32;
        sei.f_mask = SEE_MASK_NOCLOSEPROCESS;
        sei.lp_verb = verb_w.as_ptr();
        sei.lp_file = file_w.as_ptr();
        sei.n_show = SW_SHOWNORMAL;

        if ShellExecuteExW(&mut sei) == 0 {
            let err = GetLastError();
            let _ = std::fs::remove_file(&temp_path);
            if err == ERROR_CANCELLED {
                return Err("Installation cancelled at Windows UAC prompt.".to_string());
            }
            return Err(format!(
                "Failed to launch ViGEmBus installer (Win32 error {err})."
            ));
        }

        if !sei.h_process.is_null() {
            WaitForSingleObject(sei.h_process, INFINITE);
            CloseHandle(sei.h_process);
        }
    }

    let _ = std::fs::remove_file(&temp_path);
    Ok(())
}

#[cfg(not(windows))]
pub fn download_and_install_vigembus() -> Result<(), String> {
    Err("ViGEmBus is only supported on Windows.".to_string())
}

/// Locates ViGEmBus in Windows Uninstall registry hives and launches its official elevated uninstaller.
#[cfg(windows)]
pub fn uninstall_vigembus() -> Result<(), String> {
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    const SEE_MASK_NOCLOSEPROCESS: u32 = 0x0000_0040;
    const SW_SHOWNORMAL: i32 = 1;
    const INFINITE: u32 = 0xFFFF_FFFF;
    const ERROR_CANCELLED: u32 = 1223;

    #[repr(C)]
    struct ShellExecuteInfoW {
        cb_size: u32,
        f_mask: u32,
        hwnd: *mut c_void,
        lp_verb: *const u16,
        lp_file: *const u16,
        lp_parameters: *const u16,
        lp_directory: *const u16,
        n_show: i32,
        h_inst_app: *mut c_void,
        lp_id_list: *mut c_void,
        lp_class: *const u16,
        hkey_class: *mut c_void,
        dw_hot_key: u32,
        h_icon_or_monitor: *mut c_void,
        h_process: *mut c_void,
    }

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteExW(p_exec_info: *mut ShellExecuteInfoW) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn WaitForSingleObject(h_handle: *mut c_void, dw_milliseconds: u32) -> u32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
        fn GetLastError() -> u32;
    }

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let hives = [
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
    ];

    let mut found_cmd: Option<String> = None;
    for hive in hives {
        if let Ok(root) = hklm.open_subkey(hive) {
            for name in root.enum_keys().flatten() {
                if let Ok(sub) = root.open_subkey(&name) {
                    let display: String = sub.get_value("DisplayName").unwrap_or_default();
                    let lower = display.to_ascii_lowercase();
                    if lower.contains("vigem") || lower.contains("virtual gamepad emulation bus") {
                        if let Ok(cmd) = sub.get_value::<String, _>("UninstallString") {
                            if !cmd.trim().is_empty() {
                                found_cmd = Some(cmd);
                                break;
                            }
                        }
                    }
                }
            }
        }
        if found_cmd.is_some() {
            break;
        }
    }

    let raw_cmd = found_cmd.ok_or_else(|| {
        "Could not find a registered ViGEmBus uninstaller in Windows Apps & Features.".to_string()
    })?;

    // Split command into (executable, arguments), converting MsiExec /I -> /X so it always uninstalls
    let trimmed = raw_cmd.trim();
    let (exe, raw_args) = if let Some(rest) = trimmed.strip_prefix('"') {
        match rest.find('"') {
            Some(end) => (rest[..end].to_string(), rest[end + 1..].trim().to_string()),
            None => (rest.to_string(), String::new()),
        }
    } else {
        match trimmed.find(char::is_whitespace) {
            Some(sp) => (trimmed[..sp].to_string(), trimmed[sp..].trim().to_string()),
            None => (trimmed.to_string(), String::new()),
        }
    };

    let args = if exe.to_ascii_lowercase().contains("msiexec") {
        raw_args.replacen("/I", "/X", 1).replacen("/i", "/X", 1)
    } else {
        raw_args
    };

    let verb_w: Vec<u16> = "runas\0".encode_utf16().collect();
    let file_w: Vec<u16> = format!("{exe}\0").encode_utf16().collect();
    let params_w: Vec<u16> = format!("{args}\0").encode_utf16().collect();

    unsafe {
        let mut sei = zeroed::<ShellExecuteInfoW>();
        sei.cb_size = size_of::<ShellExecuteInfoW>() as u32;
        sei.f_mask = SEE_MASK_NOCLOSEPROCESS;
        sei.lp_verb = verb_w.as_ptr();
        sei.lp_file = file_w.as_ptr();
        if !args.is_empty() {
            sei.lp_parameters = params_w.as_ptr();
        }
        sei.n_show = SW_SHOWNORMAL;

        if ShellExecuteExW(&mut sei) == 0 {
            let err = GetLastError();
            if err == ERROR_CANCELLED {
                return Err("Uninstall cancelled at Windows UAC prompt.".to_string());
            }
            return Err(format!(
                "Failed to launch ViGEmBus uninstaller (Win32 error {err})."
            ));
        }

        if !sei.h_process.is_null() {
            WaitForSingleObject(sei.h_process, INFINITE);
            CloseHandle(sei.h_process);
        }
    }

    Ok(())
}

#[cfg(not(windows))]
pub fn uninstall_vigembus() -> Result<(), String> {
    Err("ViGEmBus is only supported on Windows.".to_string())
}

/// Synthesizes a soft, subtle 2-note 16-bit PCM WAV chime in static memory and plays it via winmm
/// so toggling Gamepad Mode in-game gives clean audio feedback even when minimized to tray.
#[cfg(windows)]
pub fn play_toggle_chime(enabled: bool) {
    use std::sync::OnceLock;

    const SND_ASYNC: u32 = 0x0001;
    const SND_NODEFAULT: u32 = 0x0002;
    const SND_MEMORY: u32 = 0x0004;

    #[link(name = "winmm")]
    extern "system" {
        fn PlaySoundW(psz_sound: *const u8, hmod: *mut std::ffi::c_void, fdw_sound: u32) -> i32;
    }

    fn build_chime_wav(f1: f32, f2: f32) -> Vec<u8> {
        let sr: u32 = 22050;
        let note_samples = (sr as f32 * 0.068) as usize; // 68 ms per note (~136 ms total)
        let total_samples = note_samples * 2;
        let data_bytes = (total_samples * 2) as u32;
        let mut wav = Vec::with_capacity(44 + data_bytes as usize);

        // Standard 44-byte PCM WAV header (mono, 16-bit, 22050 Hz)
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&(36 + data_bytes).to_le_bytes());
        wav.extend_from_slice(b"WAVE");
        wav.extend_from_slice(b"fmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes()); // PCM
        wav.extend_from_slice(&1u16.to_le_bytes()); // Mono
        wav.extend_from_slice(&sr.to_le_bytes());
        wav.extend_from_slice(&(sr * 2).to_le_bytes());
        wav.extend_from_slice(&2u16.to_le_bytes());
        wav.extend_from_slice(&16u16.to_le_bytes());
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&data_bytes.to_le_bytes());

        let amp = 0.16f32 * 32767.0;
        for (note_idx, freq) in [f1, f2].into_iter().enumerate() {
            let _ = note_idx;
            for i in 0..note_samples {
                let t = i as f32 / sr as f32;
                let norm = i as f32 / note_samples as f32;
                // Smooth attack & decay envelope to prevent any click/pop
                let env = if norm < 0.12 {
                    norm / 0.12
                } else {
                    ((1.0 - norm) / 0.88).powf(1.4)
                };
                let s = (2.0 * std::f32::consts::PI * freq * t).sin() * env * amp;
                wav.extend_from_slice(&(s.round() as i16).to_le_bytes());
            }
        }
        wav
    }

    static CHIME_ON: OnceLock<Vec<u8>> = OnceLock::new();
    static CHIME_OFF: OnceLock<Vec<u8>> = OnceLock::new();

    // Rising fifth (C5 -> G5) for ON, gentle falling fifth (E5 -> A4) for OFF
    let buf = if enabled {
        CHIME_ON.get_or_init(|| build_chime_wav(523.25, 783.99))
    } else {
        CHIME_OFF.get_or_init(|| build_chime_wav(659.25, 440.00))
    };

    unsafe {
        PlaySoundW(
            buf.as_ptr(),
            std::ptr::null_mut(),
            SND_MEMORY | SND_ASYNC | SND_NODEFAULT,
        );
    }
}

#[cfg(not(windows))]
pub fn play_toggle_chime(_enabled: bool) {}
