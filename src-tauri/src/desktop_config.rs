//! Persisted runtime configuration for Gauss Desktop (`%APPDATA%\Gauss\desktop-runtime.json`).
//! Enables autonomous background operation (Knob 2:1 Filter, Analog Gamepad Mode,
//! Automatic Profile Switching, and Tray Memory Mode) even when the main WebView2 window
//! is destroyed or suspended in the system tray.

use crate::auto_profile::AutoProfileConfig;
use crate::gamepad::{GamepadBinding, GamepadConfig, StickSocdMode};
use crate::hid::HidDeviceFilter;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TrayMemoryMode {
    /// Destroys the main WebView2 window when minimized to tray (~5-10 MB RAM, ~350-500 ms reopen).
    LowMemory,
    /// Keeps the main WebView2 hidden + suspended (~60-100 MB RAM, instant <50 ms reopen).
    InstantReopen,
}

impl Default for TrayMemoryMode {
    fn default() -> Self {
        Self::LowMemory
    }
}

fn default_true() -> bool {
    true
}
fn default_knob_vks() -> Vec<u32> {
    vec![0xAE, 0xAF]
}
fn default_knob_window() -> u32 {
    0
}
fn default_max_profiles() -> u8 {
    4
}
fn default_units_per_mm() -> f32 {
    200.0
}
fn default_store_version() -> u8 {
    2
}
fn default_preset_name() -> String {
    "Analog Movement".to_string()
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
fn default_knob_label() -> String {
    "Vol - / Vol +".to_string()
}
fn default_gamepad_label() -> String {
    "Xbox 360 Analog".to_string()
}
fn default_polling_label() -> String {
    "8K".to_string()
}
fn default_gamepad_scope() -> String {
    "per-profile".to_string()
}
fn default_per_profile_labels() -> [String; 4] {
    [
        "Xbox 360 Analog".to_string(),
        "Xbox 360 Analog".to_string(),
        "Xbox 360 Analog".to_string(),
        "Xbox 360 Analog".to_string(),
    ]
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopRuntimeConfig {
    #[serde(default)]
    pub tray_memory_mode: TrayMemoryMode,
    #[serde(default = "default_true")]
    pub minimize_to_tray: bool,
    #[serde(default)]
    pub profile: u8,
    #[serde(default)]
    pub profile_names: [String; 4],
    #[serde(default)]
    pub firmware: String,
    #[serde(default = "default_polling_label")]
    pub polling_label: String,
    #[serde(default)]
    pub knob_filter_enabled: bool,
    #[serde(default = "default_knob_vks")]
    pub knob_vks: Vec<u32>,
    #[serde(default = "default_knob_window")]
    pub knob_reset_window_ms: u32,
    #[serde(default = "default_knob_label")]
    pub knob_actions_label: String,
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
    #[serde(default)]
    pub gamepad_enabled: bool,
    #[serde(default = "default_gamepad_scope")]
    pub gamepad_scope: String,
    #[serde(default)]
    pub gamepad_per_profile_enabled: [bool; 4],
    #[serde(default)]
    pub gamepad_config: GamepadConfig,
    #[serde(default)]
    pub gamepad_per_profile_configs: [Option<GamepadConfig>; 4],
    #[serde(default)]
    pub gamepad_store: Option<GamepadStore>,
    #[serde(default = "default_gamepad_label")]
    pub gamepad_preset_label: String,
    #[serde(default = "default_per_profile_labels")]
    pub gamepad_per_profile_preset_labels: [String; 4],
    #[serde(default)]
    pub gamepad_hotkey_vk: u32,
    #[serde(default)]
    pub gamepad_hotkey_mods: u32,
    #[serde(default = "default_true")]
    pub osd_enabled: bool,
    #[serde(default = "default_true")]
    pub chime_enabled: bool,
    #[serde(default)]
    pub auto_profile: AutoProfileConfig,
    #[serde(default)]
    pub profile_indicator_sync: Option<ProfileIndicatorSync>,
}

impl Default for DesktopRuntimeConfig {
    fn default() -> Self {
        Self {
            tray_memory_mode: TrayMemoryMode::LowMemory,
            minimize_to_tray: true,
            profile: 0,
            profile_names: [String::new(), String::new(), String::new(), String::new()],
            firmware: String::new(),
            polling_label: default_polling_label(),
            knob_filter_enabled: false,
            knob_vks: default_knob_vks(),
            knob_reset_window_ms: default_knob_window(),
            knob_actions_label: default_knob_label(),
            has_knob: true,
            max_profiles: default_max_profiles(),
            units_per_mm: default_units_per_mm(),
            last_filters: Vec::new(),
            last_allowed_dev_ids: Vec::new(),
            gamepad_enabled: false,
            gamepad_scope: default_gamepad_scope(),
            gamepad_per_profile_enabled: [false; 4],
            gamepad_config: GamepadConfig::default(),
            gamepad_per_profile_configs: [None, None, None, None],
            gamepad_store: None,
            gamepad_preset_label: default_gamepad_label(),
            gamepad_per_profile_preset_labels: default_per_profile_labels(),
            gamepad_hotkey_vk: 0,
            gamepad_hotkey_mods: 0,
            osd_enabled: true,
            chime_enabled: true,
            auto_profile: AutoProfileConfig::default(),
            profile_indicator_sync: None,
        }
    }
}

impl DesktopRuntimeConfig {
    pub fn apply_gamepad_store(&mut self, store: GamepadStore) {
        self.gamepad_scope = match store.scope {
            GamepadSettingsScope::Shared => "shared".to_string(),
            GamepadSettingsScope::PerProfile => "per-profile".to_string(),
        };
        for i in 0..4 {
            self.gamepad_per_profile_enabled[i] = store.profiles[i].enabled;
            self.gamepad_per_profile_configs[i] =
                Some(store.profiles[i].config.to_gamepad_config(store.profiles[i].enabled));
            self.gamepad_per_profile_preset_labels[i] = store.profiles[i].preset_name.clone();
        }
        self.gamepad_store = Some(store);
        let (cfg, preset) = self.resolve_gamepad_for_profile(self.profile);
        self.gamepad_enabled = cfg.enabled;
        self.gamepad_config = cfg;
        self.gamepad_preset_label = preset;
    }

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
        } else if self.gamepad_scope == "per-profile" {
            if let Some(cfg) = &self.gamepad_per_profile_configs[p] {
                let label = self.gamepad_per_profile_preset_labels[p].trim();
                let preset = if label.is_empty() {
                    self.gamepad_preset_label.clone()
                } else {
                    label.to_string()
                };
                (cfg.clone(), preset)
            } else {
                (self.gamepad_config.clone(), self.gamepad_preset_label.clone())
            }
        } else {
            (self.gamepad_config.clone(), self.gamepad_preset_label.clone())
        };
        if self.units_per_mm > 0.0 {
            cfg.units_per_mm = self.units_per_mm;
        }
        (cfg, preset)
    }

    pub fn set_profile_gamepad_enabled(&mut self, profile: u8, enabled: bool) {
        let p = (profile & 3) as usize;
        self.gamepad_enabled = enabled;
        self.gamepad_per_profile_enabled[p] = enabled;
        self.gamepad_config.enabled = enabled;
        if let Some(cfg) = self.gamepad_per_profile_configs[p].as_mut() {
            cfg.enabled = enabled;
        }
        if let Some(ref mut store) = self.gamepad_store {
            store.profiles[p].enabled = enabled;
        }
    }

    pub fn profile_display_label(&self, profile: u8) -> String {
        let p = (profile & 3) as usize;
        let nick = self.profile_names[p].trim();
        if nick.is_empty() {
            format!("Profile {}", p + 1)
        } else {
            format!("P{} · {}", p + 1, nick)
        }
    }
}

pub fn config_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Gauss").join("desktop-runtime.json")
}

pub fn load_config() -> DesktopRuntimeConfig {
    let path = config_path();
    match std::fs::read_to_string(&path) {
        Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
        Err(_) => DesktopRuntimeConfig::default(),
    }
}

pub fn save_config(cfg: &DesktopRuntimeConfig) {
    let path = config_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(cfg) {
        let tmp = path.with_extension("json.tmp");
        if std::fs::write(&tmp, json.as_bytes()).is_ok() {
            if std::fs::rename(&tmp, &path).is_err() {
                let _ = std::fs::write(&path, json.as_bytes());
                let _ = std::fs::remove_file(&tmp);
            }
        } else {
            let _ = std::fs::write(&path, json.as_bytes());
        }
    }
}
