use crate::auto_profile::AutoProfileConfig;
use crate::gamepad::{GamepadBinding, GamepadConfig, StickSocdMode};
use crate::hid::HidDeviceFilter;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub const WEB_APP_URL: &str = "https://itzbrooksftw.github.io/gauss/";
pub const HELPER_PORT: u16 = 47629;

const RUN_KEY_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const STARTUP_APPROVED_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const RUN_VALUE_NAME: &str = "GaussHelper";
const DESKTOP_RUN_VALUE_NAME: &str = "Gauss";
const URI_PROTOCOL_KEY: &str = r"Software\Classes\gauss-helper";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyConfig {
    pub vk: u32,
    pub mods: u32,
    #[serde(default)]
    pub label: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnobConfig {
    pub enabled: bool,
    pub vks: Vec<u32>,
    pub reset_window_ms: u32,
}

impl Default for KnobConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            vks: vec![0xAE, 0xAF], // VK_VOLUME_DOWN, VK_VOLUME_UP
            reset_window_ms: 0,
        }
    }
}

fn default_units_per_mm() -> f32 {
    200.0
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamepadSettingsConfig {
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

impl GamepadSettingsConfig {
    pub fn from_gamepad_config(cfg: &GamepadConfig) -> Self {
        Self {
            suppress_keys: cfg.suppress_keys,
            deadzone_mm: cfg.deadzone_mm,
            max_travel_mm: cfg.max_travel_mm,
            button_threshold_mm: cfg.button_threshold_mm,
            curve_gamma: cfg.curve_gamma,
            circular_clamp: cfg.circular_clamp,
            stick_socd_mode: cfg.stick_socd_mode,
            bindings: cfg.bindings.clone(),
            units_per_mm: cfg.units_per_mm,
        }
    }

    pub fn to_gamepad_config(&self, enabled: bool) -> GamepadConfig {
        GamepadConfig {
            enabled,
            suppress_keys: self.suppress_keys,
            deadzone_mm: self.deadzone_mm,
            max_travel_mm: self.max_travel_mm,
            button_threshold_mm: self.button_threshold_mm,
            curve_gamma: self.curve_gamma,
            circular_clamp: self.circular_clamp,
            stick_socd_mode: self.stick_socd_mode,
            bindings: self.bindings.clone(),
            units_per_mm: self.units_per_mm,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamepadSharedSlot {
    #[serde(default = "default_preset_name")]
    pub preset_name: String,
    pub config: GamepadSettingsConfig,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamepadProfileSlot {
    #[serde(default = "default_preset_name")]
    pub preset_name: String,
    #[serde(default)]
    pub enabled: bool,
    pub config: GamepadSettingsConfig,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GamepadSettingsScope {
    PerProfile,
    Shared,
}

impl Default for GamepadSettingsScope {
    fn default() -> Self {
        Self::PerProfile
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamepadStore {
    #[serde(default = "default_store_version")]
    pub version: u8,
    #[serde(default)]
    pub scope: GamepadSettingsScope,
    pub shared: GamepadSharedSlot,
    pub profiles: [GamepadProfileSlot; 4],
}

fn default_store_version() -> u8 {
    2
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileIndicatorSync {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_target_mode")]
    pub target_mode: String,
    #[serde(default = "default_single_key_idx")]
    pub single_key_idx: u8,
    #[serde(default = "default_profile_keys")]
    pub profile_keys: [u8; 4],
    #[serde(default = "default_slot_colors")]
    pub slot_colors: [[u8; 3]; 4],
    #[serde(default)]
    pub base_colors: Vec<[u8; 3]>,
}

fn default_target_mode() -> String {
    "profileKeys".to_string()
}

fn default_single_key_idx() -> u8 {
    54
}

fn default_profile_keys() -> [u8; 4] {
    [54, 60, 66, 72]
}

fn default_slot_colors() -> [[u8; 3]; 4] {
    [
        [245, 158, 11],
        [239, 68, 68],
        [56, 189, 248],
        [16, 185, 129],
    ]
}

fn default_max_profiles() -> u8 {
    4
}

fn default_knob_actions_label() -> String {
    "Vol − / Vol +".to_string()
}

fn default_polling_label() -> String {
    "8K".to_string()
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedConfig {
    #[serde(default)]
    pub knob: KnobConfig,
    #[serde(default)]
    pub gamepad: GamepadConfig,
    #[serde(default)]
    pub gamepad_store: Option<GamepadStore>,
    #[serde(default)]
    pub hotkey: Option<HotkeyConfig>,
    #[serde(default = "default_true")]
    pub osd_enabled: bool,
    #[serde(default = "default_true")]
    pub chime_enabled: bool,
    #[serde(default = "default_preset_name")]
    pub preset_name: String,
    #[serde(default)]
    pub profile: u8,
    #[serde(default)]
    pub auto_profile: AutoProfileConfig,
    #[serde(default)]
    pub profile_indicator_sync: Option<ProfileIndicatorSync>,
    #[serde(default = "default_true")]
    pub has_knob: bool,
    #[serde(default = "default_max_profiles")]
    pub max_profiles: u8,
    #[serde(default = "default_units_per_mm")]
    pub units_per_mm: f32,
    #[serde(default)]
    pub last_filters: Vec<HidDeviceFilter>,
    #[serde(default)]
    pub last_allowed_dev_ids: Vec<u32>,
    #[serde(default = "default_knob_actions_label")]
    pub knob_actions_label: String,
    #[serde(default)]
    pub firmware: String,
    #[serde(default = "default_polling_label")]
    pub polling_label: String,
    #[serde(default)]
    pub profile_names: [String; 4],
}

impl PersistedConfig {
    pub fn resolve_gamepad_for_profile(&self, profile: u8) -> (GamepadConfig, String) {
        let p = (profile & 3) as usize;
        let (mut cfg, preset) = if let Some(ref store) = self.gamepad_store {
            let slot = &store.profiles[p];
            match store.scope {
                GamepadSettingsScope::Shared => (
                    store.shared.config.to_gamepad_config(slot.enabled),
                    store.shared.preset_name.clone(),
                ),
                GamepadSettingsScope::PerProfile => (
                    slot.config.to_gamepad_config(slot.enabled),
                    slot.preset_name.clone(),
                ),
            }
        } else {
            (self.gamepad.clone(), self.preset_name.clone())
        };
        if self.units_per_mm > 0.0 {
            cfg.units_per_mm = self.units_per_mm;
        }
        (cfg, preset)
    }

    pub fn ensure_gamepad_store(&mut self) -> &mut GamepadStore {
        if self.gamepad_store.is_none() {
            let base = GamepadSettingsConfig::from_gamepad_config(&self.gamepad);
            let preset = self.preset_name.clone();
            let make_slot = || GamepadProfileSlot {
                preset_name: preset.clone(),
                enabled: false,
                config: base.clone(),
            };
            let profiles = [make_slot(), make_slot(), make_slot(), make_slot()];
            self.gamepad_store = Some(GamepadStore {
                version: 2,
                scope: GamepadSettingsScope::PerProfile,
                shared: GamepadSharedSlot {
                    preset_name: preset,
                    config: base,
                },
                profiles,
            });
        }
        self.gamepad_store.as_mut().unwrap()
    }

    pub fn set_profile_gamepad_enabled(&mut self, profile: u8, enabled: bool) {
        let p = (profile & 3) as usize;
        let store = self.ensure_gamepad_store();
        store.profiles[p].enabled = enabled;
        let (cfg, preset) = self.resolve_gamepad_for_profile(profile);
        self.gamepad = cfg;
        self.preset_name = preset;
    }

    pub fn update_active_profile_from_config(&mut self, cfg: &GamepadConfig) {
        self.gamepad = cfg.clone();
        let p = (self.profile & 3) as usize;
        let settings = GamepadSettingsConfig::from_gamepad_config(cfg);
        if let Some(ref mut store) = self.gamepad_store {
            store.profiles[p].enabled = cfg.enabled;
            match store.scope {
                GamepadSettingsScope::Shared => {
                    store.shared.config = settings;
                }
                GamepadSettingsScope::PerProfile => {
                    store.profiles[p].config = settings;
                }
            }
        }
    }
}

fn default_true() -> bool {
    true
}

fn default_preset_name() -> String {
    "Analog Movement".to_string()
}

impl Default for PersistedConfig {
    fn default() -> Self {
        Self {
            knob: KnobConfig::default(),
            gamepad: GamepadConfig::default(),
            gamepad_store: None,
            hotkey: None,
            osd_enabled: true,
            chime_enabled: true,
            preset_name: default_preset_name(),
            profile: 0,
            auto_profile: AutoProfileConfig::default(),
            profile_indicator_sync: None,
            has_knob: true,
            max_profiles: default_max_profiles(),
            units_per_mm: default_units_per_mm(),
            last_filters: Vec::new(),
            last_allowed_dev_ids: Vec::new(),
            knob_actions_label: default_knob_actions_label(),
            firmware: String::new(),
            polling_label: default_polling_label(),
            profile_names: [String::new(), String::new(), String::new(), String::new()],
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutostartStatus {
    pub enabled: bool,
    pub start_minimized: bool,
    pub disabled_by_task_manager: bool,
}

pub fn config_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("GaussHelper").join("config.json")
}

pub fn load_config() -> PersistedConfig {
    let path = config_path();
    let Ok(text) = std::fs::read_to_string(&path) else {
        return PersistedConfig::default();
    };
    let mut cfg: PersistedConfig = serde_json::from_str(&text).unwrap_or_default();
    // Always start with Gamepad Mode OFF on boot so typing Windows login/PIN is never suppressed
    cfg.gamepad.enabled = false;
    cfg
}

pub fn save_config(cfg: &PersistedConfig) {
    let path = config_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let mut to_save = cfg.clone();
    // Persist gamepad.enabled as false on disk so boot always starts safely with keyboard normal
    to_save.gamepad.enabled = false;
    if let Ok(json) = serde_json::to_string_pretty(&to_save) {
        let _ = std::fs::write(&path, json);
    }
}

/// Shared Local Profile Library path (`%APPDATA%\Gauss\profile-library.json`),
/// matching Gauss Desktop so both modes see the exact same saved profiles.
pub fn profile_library_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Gauss").join("profile-library.json")
}

pub fn profile_indicator_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Gauss").join("profile-indicator.json")
}

pub fn lighting_gallery_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Gauss").join("lighting-gallery.json")
}

pub fn load_lighting_gallery() -> Result<Option<String>, String> {
    let path = lighting_gallery_path();
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Failed to read lighting gallery: {e}")),
    }
}

pub fn save_lighting_gallery(json: &str) -> Result<(), String> {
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

pub fn load_profile_indicator() -> Result<Option<String>, String> {
    let path = profile_indicator_path();
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Failed to read profile indicator config: {e}")),
    }
}

pub fn save_profile_indicator(json: &str) -> Result<(), String> {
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

pub fn load_profile_library() -> Result<Option<String>, String> {
    let path = profile_library_path();
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Failed to read profile library: {e}")),
    }
}

pub fn save_profile_library(json: &str) -> Result<(), String> {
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

pub fn get_autostart() -> AutostartStatus {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(run_key) = hkcu.open_subkey(RUN_KEY_PATH) {
            if run_key.get_value::<String, _>(RUN_VALUE_NAME).is_ok() {
                let mut disabled_by_tm = false;
                if let Ok(approved_key) = hkcu.open_subkey(STARTUP_APPROVED_PATH) {
                    if let Ok(raw) = approved_key.get_raw_value(RUN_VALUE_NAME) {
                        if let Some(&first) = raw.bytes.first() {
                            disabled_by_tm = (first & 1) == 1;
                        }
                    }
                }
                return AutostartStatus {
                    enabled: !disabled_by_tm,
                    start_minimized: true,
                    disabled_by_task_manager: disabled_by_tm,
                };
            }
        }
    }
    AutostartStatus {
        enabled: false,
        start_minimized: true,
        disabled_by_task_manager: false,
    }
}

pub fn set_autostart(enabled: bool) -> Result<(), String> {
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
                .map_err(|e| format!("Could not resolve Gauss Helper executable path: {e}"))?;
            let cmd = format!("\"{}\"", exe.to_string_lossy());
            run_key
                .set_value(RUN_VALUE_NAME, &cmd)
                .map_err(|e| format!("Failed to write startup entry: {e}"))?;

            if let Ok((approved_key, _)) =
                hkcu.create_subkey_with_flags(STARTUP_APPROVED_PATH, KEY_SET_VALUE)
            {
                let enabled_val = RegValue {
                    vtype: REG_BINARY,
                    bytes: vec![0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0].into(),
                };
                let _ = approved_key.set_raw_value(RUN_VALUE_NAME, &enabled_val);
                let _ = approved_key.delete_value(DESKTOP_RUN_VALUE_NAME);
            }
            // Ensure Gauss Desktop is not also scheduled at Windows startup
            let _ = run_key.delete_value(DESKTOP_RUN_VALUE_NAME);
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
        let _ = enabled;
        Ok(())
    }
}

/// Registers per-user `gauss-helper://` URI handler in HKCU\Software\Classes so the Web App can
/// launch Gauss Helper on demand without UAC admin privileges.
pub fn register_uri_protocol() {
    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
        use winreg::RegKey;

        let Ok(exe) = std::env::current_exe() else {
            return;
        };
        let exe_str = exe.to_string_lossy();
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok((root, _)) = hkcu.create_subkey_with_flags(URI_PROTOCOL_KEY, KEY_SET_VALUE) {
            let _ = root.set_value("", &"URL:Gauss Helper Protocol");
            let _ = root.set_value("URL Protocol", &"");
            if let Ok((icon_key, _)) = root.create_subkey_with_flags("DefaultIcon", KEY_SET_VALUE) {
                let _ = icon_key.set_value("", &format!("\"{exe_str}\",0"));
            }
            if let Ok((cmd_key, _)) =
                root.create_subkey_with_flags(r"shell\open\command", KEY_SET_VALUE)
            {
                let _ = cmd_key.set_value("", &format!("\"{exe_str}\" --from-uri"));
            }
        }
    }
}
