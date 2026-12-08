use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AutoProfileMatchType {
    ExeName,
    FullPath,
    Folder,
}

impl Default for AutoProfileMatchType {
    fn default() -> Self {
        Self::ExeName
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum AutoProfileFallback {
    Previous,
    Fixed { profile: u8 },
    Stay,
}

impl Default for AutoProfileFallback {
    fn default() -> Self {
        Self::Previous
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoProfileRule {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub match_type: AutoProfileMatchType,
    pub pattern: String,
    pub profile: u8,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoProfileConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub fallback: AutoProfileFallback,
    #[serde(default = "default_debounce_ms")]
    pub debounce_ms: u32,
    #[serde(default = "default_true")]
    pub osd_enabled: bool,
    #[serde(default = "default_profile_names")]
    pub profile_names: [String; 4],
    #[serde(default)]
    pub rules: Vec<AutoProfileRule>,
}

fn default_true() -> bool {
    true
}

fn default_debounce_ms() -> u32 {
    350
}

fn default_profile_names() -> [String; 4] {
    [String::new(), String::new(), String::new(), String::new()]
}

impl Default for AutoProfileConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            fallback: AutoProfileFallback::Previous,
            debounce_ms: default_debounce_ms(),
            osd_enabled: true,
            profile_names: default_profile_names(),
            rules: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoProfileStatus {
    pub enabled: bool,
    pub hook_installed: bool,
    pub last_exe: Option<String>,
    pub last_full_path: Option<String>,
    pub last_title: Option<String>,
    pub matched_rule_id: Option<String>,
    pub matched_rule_name: Option<String>,
    pub active_profile: u8,
    pub saved_previous_profile: Option<u8>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningAppInfo {
    pub exe_name: String,
    pub full_path: String,
    pub window_title: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledGameInfo {
    pub name: String,
    pub launcher: String,
    pub install_dir: String,
    pub primary_exe: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoProfileSwitchEvent {
    pub profile: u8,
    pub rule_id: Option<String>,
    pub rule_name: Option<String>,
    pub exe_name: String,
    pub is_fallback: bool,
}

type SwitchCallback = Arc<dyn Fn(AutoProfileSwitchEvent) + Send + Sync + 'static>;

struct AutoProfileInner {
    config: AutoProfileConfig,
    hook_installed: bool,
    active_profile: u8,
    max_profiles: u8,
    saved_previous_profile: Option<u8>,
    active_rule_id: Option<String>,
    active_rule_name: Option<String>,
    last_exe: Option<String>,
    last_full_path: Option<String>,
    last_title: Option<String>,
    manual_override: bool,
    manual_override_rule_id: Option<String>,
    manual_override_exe: Option<String>,
}

impl Default for AutoProfileInner {
    fn default() -> Self {
        Self {
            config: AutoProfileConfig::default(),
            hook_installed: false,
            active_profile: 0,
            max_profiles: 4,
            saved_previous_profile: None,
            active_rule_id: None,
            active_rule_name: None,
            last_exe: None,
            last_full_path: None,
            last_title: None,
            manual_override: false,
            manual_override_rule_id: None,
            manual_override_exe: None,
        }
    }
}

pub struct AutoProfileState {
    engine: Arc<AutoProfileEngine>,
    hook_thread: Mutex<Option<JoinHandle<()>>>,
}

struct AutoProfileEngine {
    inner: Mutex<AutoProfileInner>,
    callback: Mutex<Option<SwitchCallback>>,
    pending_seq: AtomicU64,
    hook_thread_id: AtomicU32,
}

impl Default for AutoProfileState {
    fn default() -> Self {
        Self {
            engine: Arc::new(AutoProfileEngine {
                inner: Mutex::new(AutoProfileInner::default()),
                callback: Mutex::new(None),
                pending_seq: AtomicU64::new(0),
                hook_thread_id: AtomicU32::new(0),
            }),
            hook_thread: Mutex::new(None),
        }
    }
}

static ACTIVE_ENGINE: Mutex<Option<Arc<AutoProfileEngine>>> = Mutex::new(None);

impl AutoProfileState {
    pub fn set_callback<F>(&self, cb: F)
    where
        F: Fn(AutoProfileSwitchEvent) + Send + Sync + 'static,
    {
        if let Ok(mut guard) = self.callback_lock() {
            *guard = Some(Arc::new(cb));
        }
    }

    fn callback_lock(&self) -> Result<std::sync::MutexGuard<'_, Option<SwitchCallback>>, ()> {
        self.engine.callback.lock().map_err(|_| ())
    }

    pub fn set_max_profiles(&self, max_profiles: u8) {
        let clamped = max_profiles.clamp(1, 4);
        if let Ok(mut inner) = self.engine.inner.lock() {
            inner.max_profiles = clamped;
            if inner.active_profile >= clamped {
                inner.active_profile = clamped - 1;
            }
            if let Some(prev) = inner.saved_previous_profile {
                if prev >= clamped {
                    inner.saved_previous_profile = None;
                }
            }
        }
    }

    pub fn set_active_profile(&self, profile: u8, is_manual: bool) {
        if let Ok(mut inner) = self.engine.inner.lock() {
            let max_p = inner.max_profiles.clamp(1, 4);
            let p = (profile & 3).min(max_p - 1);
            let changed = inner.active_profile != p;
            inner.active_profile = p;
            if is_manual && changed {
                inner.manual_override = true;
                inner.manual_override_rule_id = inner.active_rule_id.clone();
                inner.manual_override_exe = inner.last_exe.clone();
                if inner.active_rule_id.is_none() {
                    inner.saved_previous_profile = None;
                }
            }
        }
    }

    pub fn configure(&self, mut config: AutoProfileConfig) {
        config.debounce_ms = config.debounce_ms.clamp(50, 3000);
        let want_enabled = config.enabled;
        if let Ok(mut inner) = self.engine.inner.lock() {
            inner.config = config;
            if !want_enabled {
                inner.active_rule_id = None;
                inner.active_rule_name = None;
                inner.saved_previous_profile = None;
                inner.manual_override = false;
                inner.manual_override_rule_id = None;
                inner.manual_override_exe = None;
            }
        }
        if want_enabled {
            self.start_hook();
        } else {
            self.stop_hook();
        }
    }

    #[allow(dead_code)]
    pub fn get_config(&self) -> AutoProfileConfig {
        self.engine
            .inner
            .lock()
            .map(|g| g.config.clone())
            .unwrap_or_default()
    }

    pub fn get_status(&self) -> AutoProfileStatus {
        match self.engine.inner.lock() {
            Ok(inner) => AutoProfileStatus {
                enabled: inner.config.enabled,
                hook_installed: inner.hook_installed,
                last_exe: inner.last_exe.clone(),
                last_full_path: inner.last_full_path.clone(),
                last_title: inner.last_title.clone(),
                matched_rule_id: inner.active_rule_id.clone(),
                matched_rule_name: inner.active_rule_name.clone(),
                active_profile: inner.active_profile,
                saved_previous_profile: inner.saved_previous_profile,
            },
            Err(_) => AutoProfileStatus {
                enabled: false,
                hook_installed: false,
                last_exe: None,
                last_full_path: None,
                last_title: None,
                matched_rule_id: None,
                matched_rule_name: None,
                active_profile: 0,
                saved_previous_profile: None,
            },
        }
    }

    pub fn start_hook(&self) {
        #[cfg(windows)]
        {
            let mut handle_guard = match self.hook_thread.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            if handle_guard.is_some() {
                return;
            }
            if let Ok(mut active) = ACTIVE_ENGINE.lock() {
                *active = Some(Arc::clone(&self.engine));
            }
            let engine = Arc::clone(&self.engine);
            let handle = thread::spawn(move || {
                win_impl::run_event_hook_loop(engine);
            });
            *handle_guard = Some(handle);
        }
    }

    pub fn stop_hook(&self) {
        #[cfg(windows)]
        {
            self.engine.pending_seq.fetch_add(1, Ordering::SeqCst);
            let tid = self.engine.hook_thread_id.swap(0, Ordering::SeqCst);
            if tid != 0 {
                win_impl::post_quit_to_thread(tid);
            }
            if let Ok(mut handle_guard) = self.hook_thread.lock() {
                if let Some(h) = handle_guard.take() {
                    let _ = h.join();
                }
            }
            if let Ok(mut inner) = self.engine.inner.lock() {
                inner.hook_installed = false;
            }
        }
    }
}

impl Drop for AutoProfileState {
    fn drop(&mut self) {
        self.stop_hook();
    }
}

fn normalize_win_path(p: &str) -> String {
    p.trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

fn is_transient_shell_exe(exe_lower: &str) -> bool {
    matches!(
        exe_lower,
        "shellexperiencehost.exe"
            | "startmenuexperiencehost.exe"
            | "searchhost.exe"
            | "searchapp.exe"
            | "searchui.exe"
            | "lockapp.exe"
            | "screenclippinghost.exe"
            | "gamebar.exe"
            | "gamebarftserver.exe"
            | "dwm.exe"
            | "textinputhost.exe"
            | "applicationframehost.exe"
            | "gauss.exe"
            | "gauss-helper.exe"
    )
}

fn is_ignored_game_helper_exe(exe_lower: &str) -> bool {
    exe_lower.starts_with("unins")
        || exe_lower.contains("crashhandler")
        || exe_lower.contains("crashreport")
        || exe_lower.contains("bugsplat")
        || exe_lower.contains("redist")
        || exe_lower.contains("prereq")
        || exe_lower.contains("easyanticheat")
        || exe_lower.contains("battleye")
        || exe_lower.contains("dxsetup")
        || exe_lower.contains("vcredist")
}

fn rule_matches(rule: &AutoProfileRule, exe_lower: &str, full_path_lower: &str) -> bool {
    if !rule.enabled {
        return false;
    }
    let pat = normalize_win_path(&rule.pattern);
    if pat.is_empty() {
        return false;
    }
    match rule.match_type {
        AutoProfileMatchType::ExeName => {
            let pat_exe = if pat.ends_with(".exe") {
                pat
            } else {
                format!("{pat}.exe")
            };
            exe_lower == pat_exe
        }
        AutoProfileMatchType::FullPath => !full_path_lower.is_empty() && full_path_lower == pat,
        AutoProfileMatchType::Folder => {
            if full_path_lower.is_empty() || is_ignored_game_helper_exe(exe_lower) {
                return false;
            }
            let prefix = format!("{pat}\\");
            full_path_lower.starts_with(&prefix)
        }
    }
}

impl AutoProfileEngine {
    fn on_foreground_changed(
        self: &Arc<Self>,
        exe_name: String,
        full_path: String,
        window_title: String,
    ) {
        let exe_lower = exe_name.to_ascii_lowercase();
        if exe_lower.is_empty() || is_transient_shell_exe(&exe_lower) {
            return;
        }

        let debounce_ms = {
            let Ok(mut inner) = self.inner.lock() else {
                return;
            };
            if !inner.config.enabled {
                return;
            }
            inner.last_exe = Some(exe_name.clone());
            inner.last_full_path = Some(full_path.clone());
            inner.last_title = if window_title.is_empty() {
                None
            } else {
                Some(window_title)
            };
            inner.config.debounce_ms.clamp(50, 3000)
        };

        let seq = self.pending_seq.fetch_add(1, Ordering::SeqCst) + 1;
        let engine = Arc::clone(self);
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(debounce_ms as u64));
            if engine.pending_seq.load(Ordering::SeqCst) != seq {
                return;
            }
            engine.evaluate_and_dispatch(exe_name, full_path);
        });
    }

    fn evaluate_and_dispatch(&self, exe_name: String, full_path: String) {
        let exe_lower = exe_name.to_ascii_lowercase();
        let full_lower = normalize_win_path(&full_path);

        let event_to_emit: Option<AutoProfileSwitchEvent> = {
            let Ok(mut inner) = self.inner.lock() else {
                return;
            };
            if !inner.config.enabled {
                return;
            }

            let max_profiles = inner.max_profiles.clamp(1, 4);
            let matched = inner
                .config
                .rules
                .iter()
                .find(|r| (r.profile & 3) < max_profiles && rule_matches(r, &exe_lower, &full_lower))
                .cloned();

            // Respect a manual profile switch until the user moves to a different rule/app
            if inner.manual_override {
                let same_context = match (&matched, &inner.manual_override_rule_id) {
                    (Some(r), Some(ov_id)) => r.id == *ov_id,
                    (None, None) => inner
                        .manual_override_exe
                        .as_deref()
                        .map(|e| e.eq_ignore_ascii_case(&exe_name))
                        .unwrap_or(false),
                    _ => false,
                };
                if same_context {
                    return;
                }
                inner.manual_override = false;
                inner.manual_override_rule_id = None;
                inner.manual_override_exe = None;
            }

            match matched {
                Some(rule) => {
                    if inner.active_rule_id.is_none() {
                        inner.saved_previous_profile = Some(inner.active_profile);
                    }
                    inner.active_rule_id = Some(rule.id.clone());
                    inner.active_rule_name = Some(rule.name.clone());

                    let target = rule.profile & 3;
                    if target < max_profiles && target != inner.active_profile {
                        inner.active_profile = target;
                        Some(AutoProfileSwitchEvent {
                            profile: target,
                            rule_id: Some(rule.id),
                            rule_name: Some(rule.name),
                            exe_name,
                            is_fallback: false,
                        })
                    } else {
                        None
                    }
                }
                None => {
                    let was_matched = inner.active_rule_id.is_some();
                    inner.active_rule_id = None;
                    inner.active_rule_name = None;

                    let fallback_target = if was_matched {
                        match inner.config.fallback {
                            AutoProfileFallback::Previous => inner.saved_previous_profile.take(),
                            AutoProfileFallback::Fixed { profile } => {
                                inner.saved_previous_profile = None;
                                Some(profile & 3)
                            }
                            AutoProfileFallback::Stay => {
                                inner.saved_previous_profile = None;
                                None
                            }
                        }
                    } else {
                        None
                    };

                    if let Some(target) = fallback_target {
                        if target < max_profiles && target != inner.active_profile {
                            inner.active_profile = target;
                            Some(AutoProfileSwitchEvent {
                                profile: target,
                                rule_id: None,
                                rule_name: None,
                                exe_name,
                                is_fallback: true,
                            })
                        } else {
                            None
                        }
                    } else {
                        None
                    }
                }
            }
        };

        if let Some(ev) = event_to_emit {
            let cb = self.callback.lock().ok().and_then(|g| g.clone());
            if let Some(cb) = cb {
                cb(ev);
            }
        }
    }
}

pub fn list_running_apps() -> Vec<RunningAppInfo> {
    #[cfg(windows)]
    {
        win_impl::list_running_apps()
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

pub fn browse_exe_dialog(owner_hwnd: usize) -> Result<Option<RunningAppInfo>, String> {
    #[cfg(windows)]
    {
        win_impl::browse_exe_dialog(owner_hwnd)
    }
    #[cfg(not(windows))]
    {
        let _ = owner_hwnd;
        Err("Native executable picker is only supported on Windows".to_string())
    }
}

pub fn scan_installed_games() -> Vec<InstalledGameInfo> {
    #[cfg(windows)]
    {
        scanner::scan_installed_games()
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

#[cfg(windows)]
mod win_impl {
    use super::*;
    use std::ffi::{c_void, OsString};
    use std::os::windows::ffi::OsStringExt;

    const EVENT_SYSTEM_FOREGROUND: u32 = 0x0003;
    const WINEVENT_OUTOFCONTEXT: u32 = 0x0000;
    const WINEVENT_SKIPOWNPROCESS: u32 = 0x0002;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const WM_QUIT: u32 = 0x0012;

    type WinEventProc = unsafe extern "system" fn(
        h_win_event_hook: *mut c_void,
        event: u32,
        hwnd: *mut c_void,
        id_object: i32,
        id_child: i32,
        id_event_thread: u32,
        dwms_event_time: u32,
    );

    type EnumWindowsProc = unsafe extern "system" fn(*mut c_void, isize) -> i32;

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct Msg {
        hwnd: *mut c_void,
        message: u32,
        w_param: usize,
        l_param: isize,
        time: u32,
        pt: Point,
        l_private: u32,
    }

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

    #[link(name = "user32")]
    extern "system" {
        fn SetWinEventHook(
            event_min: u32,
            event_max: u32,
            hmod_win_event_proc: *mut c_void,
            pfn_win_event_proc: WinEventProc,
            id_process: u32,
            id_thread: u32,
            dw_flags: u32,
        ) -> *mut c_void;
        fn UnhookWinEvent(h_win_event_hook: *mut c_void) -> i32;
        fn GetMessageW(msg: *mut Msg, hwnd: *mut c_void, min: u32, max: u32) -> i32;
        fn TranslateMessage(msg: *const Msg) -> i32;
        fn DispatchMessageW(msg: *const Msg) -> isize;
        fn PostThreadMessageW(id_thread: u32, msg: u32, w_param: usize, l_param: isize) -> i32;
        fn GetWindowThreadProcessId(hwnd: *mut c_void, lpdw_process_id: *mut u32) -> u32;
        fn GetWindowTextW(hwnd: *mut c_void, lp_string: *mut u16, n_max_count: i32) -> i32;
        fn GetClassNameW(hwnd: *mut c_void, lp_class_name: *mut u16, n_max_count: i32) -> i32;
        fn IsWindowVisible(hwnd: *mut c_void) -> i32;
        fn EnumWindows(lp_enum_func: EnumWindowsProc, l_param: isize) -> i32;
        fn EnumChildWindows(
            hwnd_parent: *mut c_void,
            lp_enum_func: EnumWindowsProc,
            l_param: isize,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
        fn OpenProcess(
            dw_desired_access: u32,
            b_inherit_handle: i32,
            dw_process_id: u32,
        ) -> *mut c_void;
        fn QueryFullProcessImageNameW(
            h_process: *mut c_void,
            dw_flags: u32,
            lp_exe_name: *mut u16,
            lpdw_size: *mut u32,
        ) -> i32;
        fn CloseHandle(h: *mut c_void) -> i32;
    }

    #[link(name = "comdlg32")]
    extern "system" {
        fn GetOpenFileNameW(lpofn: *mut OpenFileNameW) -> i32;
        fn CommDlgExtendedError() -> u32;
    }

    pub fn post_quit_to_thread(tid: u32) {
        unsafe {
            PostThreadMessageW(tid, WM_QUIT, 0, 0);
        }
    }

    fn query_process_image_path(pid: u32) -> Option<String> {
        if pid == 0 {
            return None;
        }
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            let mut buf = [0u16; 1024];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut size);
            CloseHandle(h);
            if ok == 0 || size == 0 {
                return None;
            }
            let s = OsString::from_wide(&buf[..size as usize]);
            Some(s.to_string_lossy().into_owned())
        }
    }

    fn get_window_title(hwnd: *mut c_void) -> String {
        let mut buf = [0u16; 256];
        let len = unsafe { GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
        if len <= 0 {
            return String::new();
        }
        OsString::from_wide(&buf[..len as usize])
            .to_string_lossy()
            .trim()
            .to_string()
    }

    fn get_window_class(hwnd: *mut c_void) -> String {
        let mut buf = [0u16; 128];
        let len = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
        if len <= 0 {
            return String::new();
        }
        OsString::from_wide(&buf[..len as usize])
            .to_string_lossy()
            .into_owned()
    }

    struct UwpSearch {
        host_pid: u32,
        real_pid: Option<u32>,
    }

    unsafe extern "system" fn enum_uwp_child(hwnd: *mut c_void, l_param: isize) -> i32 {
        let state = &mut *(l_param as *mut UwpSearch);
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid != 0 && pid != state.host_pid {
            let cls = get_window_class(hwnd);
            if cls == "Windows.UI.Core.CoreWindow" {
                state.real_pid = Some(pid);
                return 0; // stop
            }
            if state.real_pid.is_none() {
                state.real_pid = Some(pid);
            }
        }
        1
    }

    fn resolve_window_info(hwnd: *mut c_void) -> Option<(String, String, String)> {
        if hwnd.is_null() {
            return None;
        }
        let mut pid: u32 = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut pid);
        }
        if pid == 0 {
            return None;
        }
        let mut full_path = query_process_image_path(pid)?;
        let mut exe_name = Path::new(&full_path)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();

        // Unwrap UWP / Xbox Game Pass apps hosted inside ApplicationFrameHost.exe
        if exe_name.eq_ignore_ascii_case("ApplicationFrameHost.exe") {
            let mut search = UwpSearch {
                host_pid: pid,
                real_pid: None,
            };
            unsafe {
                EnumChildWindows(hwnd, enum_uwp_child, &mut search as *mut UwpSearch as isize);
            }
            if let Some(real_pid) = search.real_pid {
                if let Some(real_path) = query_process_image_path(real_pid) {
                    if let Some(real_exe) = Path::new(&real_path)
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned())
                    {
                        full_path = real_path;
                        exe_name = real_exe;
                    }
                }
            }
        }

        let title = get_window_title(hwnd);
        Some((exe_name, full_path, title))
    }

    unsafe extern "system" fn win_event_proc(
        _hook: *mut c_void,
        event: u32,
        hwnd: *mut c_void,
        _id_object: i32,
        _id_child: i32,
        _id_event_thread: u32,
        _dwms_event_time: u32,
    ) {
        if event != EVENT_SYSTEM_FOREGROUND || hwnd.is_null() {
            return;
        }
        let Some((exe_name, full_path, title)) = resolve_window_info(hwnd) else {
            return;
        };
        let engine = ACTIVE_ENGINE.lock().ok().and_then(|g| g.clone());
        if let Some(engine) = engine {
            engine.on_foreground_changed(exe_name, full_path, title);
        }
    }

    pub fn run_event_hook_loop(engine: Arc<AutoProfileEngine>) {
        unsafe {
            let tid = GetCurrentThreadId();
            engine.hook_thread_id.store(tid, Ordering::SeqCst);

            let hook = SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                std::ptr::null_mut(),
                win_event_proc,
                0,
                0,
                WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
            );

            if let Ok(mut inner) = engine.inner.lock() {
                inner.hook_installed = !hook.is_null();
            }

            if hook.is_null() {
                engine.hook_thread_id.store(0, Ordering::SeqCst);
                return;
            }

            let mut msg: Msg = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            UnhookWinEvent(hook);
            engine.hook_thread_id.store(0, Ordering::SeqCst);
            if let Ok(mut inner) = engine.inner.lock() {
                inner.hook_installed = false;
            }
        }
    }

    struct EnumAppsAcc {
        seen_exes: HashSet<String>,
        apps: Vec<RunningAppInfo>,
    }

    unsafe extern "system" fn enum_running_windows(hwnd: *mut c_void, l_param: isize) -> i32 {
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let title = get_window_title(hwnd);
        if title.is_empty() {
            return 1;
        }
        let Some((exe_name, full_path, _)) = resolve_window_info(hwnd) else {
            return 1;
        };
        let exe_lower = exe_name.to_ascii_lowercase();
        if exe_lower.is_empty() || is_transient_shell_exe(&exe_lower) {
            return 1;
        }
        let acc = &mut *(l_param as *mut EnumAppsAcc);
        if acc.seen_exes.insert(exe_lower) {
            acc.apps.push(RunningAppInfo {
                exe_name,
                full_path,
                window_title: title,
            });
        }
        1
    }

    pub fn list_running_apps() -> Vec<RunningAppInfo> {
        let mut acc = EnumAppsAcc {
            seen_exes: HashSet::new(),
            apps: Vec::new(),
        };
        unsafe {
            EnumWindows(
                enum_running_windows,
                &mut acc as *mut EnumAppsAcc as isize,
            );
        }
        acc.apps
            .sort_by(|a, b| a.window_title.to_lowercase().cmp(&b.window_title.to_lowercase()));
        acc.apps
    }

    pub fn browse_exe_dialog(owner_hwnd: usize) -> Result<Option<RunningAppInfo>, String> {
        const OFN_FILEMUSTEXIST: u32 = 0x0000_1000;
        const OFN_PATHMUSTEXIST: u32 = 0x0000_0800;
        const OFN_NOCHANGEDIR: u32 = 0x0000_0008;
        const OFN_EXPLORER: u32 = 0x0008_0000;

        let filter: Vec<u16> = "Executable Files (*.exe)\0*.exe\0All Files (*.*)\0*.*\0\0"
            .encode_utf16()
            .collect();
        let title: Vec<u16> = "Select Game or Application Executable\0"
            .encode_utf16()
            .collect();
        let mut file_buf = vec![0u16; 32768];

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
            lpstr_initial_dir: std::ptr::null(),
            lpstr_title: title.as_ptr(),
            flags: OFN_EXPLORER | OFN_PATHMUSTEXIST | OFN_FILEMUSTEXIST | OFN_NOCHANGEDIR,
            n_file_offset: 0,
            n_file_extension: 0,
            lpstr_def_ext: std::ptr::null(),
            l_cust_data: 0,
            lpfn_hook: std::ptr::null(),
            lp_template_name: std::ptr::null(),
            pv_reserved: std::ptr::null_mut(),
            dw_reserved: 0,
            flags_ex: 0,
        };

        let ok = unsafe { GetOpenFileNameW(&mut ofn) };
        if ok == 0 {
            let err = unsafe { CommDlgExtendedError() };
            if err == 0 {
                return Ok(None);
            }
            return Err(format!("Open file dialog failed (code {err})"));
        }

        let nul_pos = file_buf.iter().position(|&c| c == 0).unwrap_or(file_buf.len());
        let full_path = OsString::from_wide(&file_buf[..nul_pos])
            .to_string_lossy()
            .into_owned();
        let exe_name = Path::new(&full_path)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let stem = Path::new(&full_path)
            .file_stem()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| exe_name.clone());

        Ok(Some(RunningAppInfo {
            exe_name,
            full_path,
            window_title: stem,
        }))
    }
}

#[cfg(windows)]
mod scanner {
    use super::*;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    pub fn scan_installed_games() -> Vec<InstalledGameInfo> {
        let mut out = Vec::new();
        let mut seen_dirs: HashSet<String> = HashSet::new();

        scan_steam(&mut out, &mut seen_dirs);
        scan_epic(&mut out, &mut seen_dirs);
        scan_riot(&mut out, &mut seen_dirs);
        scan_gog(&mut out, &mut seen_dirs);
        scan_ubisoft(&mut out, &mut seen_dirs);
        scan_xbox_games(&mut out, &mut seen_dirs);

        out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        out
    }

    fn push_unique(
        out: &mut Vec<InstalledGameInfo>,
        seen_dirs: &mut HashSet<String>,
        name: String,
        launcher: &str,
        install_dir: PathBuf,
        primary_exe: Option<String>,
    ) {
        let trimmed_name = name.trim().to_string();
        if trimmed_name.is_empty() || !install_dir.exists() {
            return;
        }
        let dir_str = install_dir.to_string_lossy().into_owned();
        let norm = normalize_win_path(&dir_str);
        if norm.is_empty() || !seen_dirs.insert(norm) {
            return;
        }
        out.push(InstalledGameInfo {
            name: trimmed_name,
            launcher: launcher.to_string(),
            install_dir: dir_str,
            primary_exe,
        });
    }

    fn is_steam_tool_name(name: &str) -> bool {
        let lower = name.to_ascii_lowercase();
        lower.contains("steamworks common redistributables")
            || lower.starts_with("proton ")
            || lower.starts_with("steam linux runtime")
            || lower == "steamvr"
    }

    fn extract_vdf_quoted_value(line: &str, key: &str) -> Option<String> {
        let mut parts = line.split('"');
        let _prefix = parts.next()?;
        let k = parts.next()?;
        if !k.eq_ignore_ascii_case(key) {
            return None;
        }
        let _sep = parts.next()?;
        let val = parts.next()?;
        Some(val.replace("\\\\", "\\"))
    }

    fn scan_steam(out: &mut Vec<InstalledGameInfo>, seen_dirs: &mut HashSet<String>) {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let steam_root = hkcu
            .open_subkey(r"Software\Valve\Steam")
            .ok()
            .and_then(|k| k.get_value::<String, _>("SteamPath").ok())
            .map(|s| PathBuf::from(s.replace('/', "\\")))
            .unwrap_or_else(|| PathBuf::from(r"C:\Program Files (x86)\Steam"));

        if !steam_root.exists() {
            return;
        }

        let mut libraries: Vec<PathBuf> = vec![steam_root.clone()];
        let vdf_path = steam_root.join("steamapps").join("libraryfolders.vdf");
        if let Ok(content) = std::fs::read_to_string(&vdf_path) {
            for line in content.lines() {
                if let Some(p) = extract_vdf_quoted_value(line, "path") {
                    let pb = PathBuf::from(p);
                    if !libraries
                        .iter()
                        .any(|existing| normalize_win_path(&existing.to_string_lossy()) == normalize_win_path(&pb.to_string_lossy()))
                    {
                        libraries.push(pb);
                    }
                }
            }
        }

        for lib in libraries {
            let steamapps = lib.join("steamapps");
            let Ok(entries) = std::fs::read_dir(&steamapps) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if !fname.starts_with("appmanifest_") || !fname.ends_with(".acf") {
                    continue;
                }
                let Ok(text) = std::fs::read_to_string(&path) else {
                    continue;
                };
                let mut name: Option<String> = None;
                let mut installdir: Option<String> = None;
                for line in text.lines() {
                    if name.is_none() {
                        if let Some(v) = extract_vdf_quoted_value(line, "name") {
                            name = Some(v);
                        }
                    }
                    if installdir.is_none() {
                        if let Some(v) = extract_vdf_quoted_value(line, "installdir") {
                            installdir = Some(v);
                        }
                    }
                    if name.is_some() && installdir.is_some() {
                        break;
                    }
                }
                if let (Some(name), Some(installdir)) = (name, installdir) {
                    if is_steam_tool_name(&name) {
                        continue;
                    }
                    let full_dir = steamapps.join("common").join(&installdir);
                    push_unique(out, seen_dirs, name, "Steam", full_dir, None);
                }
            }
        }
    }

    fn scan_epic(out: &mut Vec<InstalledGameInfo>, seen_dirs: &mut HashSet<String>) {
        let prog_data = std::env::var_os("PROGRAMDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\ProgramData"));
        let manifests = prog_data
            .join("Epic")
            .join("EpicGamesLauncher")
            .join("Data")
            .join("Manifests");
        let Ok(entries) = std::fs::read_dir(&manifests) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("item") {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(&path) else {
                continue;
            };
            let Ok(val) = serde_json::from_str::<serde_json::Value>(&text) else {
                continue;
            };
            let name = val
                .get("DisplayName")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let loc = val
                .get("InstallLocation")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if name.is_empty() || loc.is_empty() {
                continue;
            }
            let primary_exe = val
                .get("LaunchExecutable")
                .and_then(|v| v.as_str())
                .and_then(|s| Path::new(s).file_name())
                .map(|n| n.to_string_lossy().into_owned());
            push_unique(out, seen_dirs, name, "Epic", PathBuf::from(loc), primary_exe);
        }
    }

    fn scan_riot(out: &mut Vec<InstalledGameInfo>, seen_dirs: &mut HashSet<String>) {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(uninst) = hkcu.open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Uninstall") {
            for key_name in uninst.enum_keys().flatten() {
                if !key_name.starts_with("Riot Game ") {
                    continue;
                }
                let Ok(sub) = uninst.open_subkey(&key_name) else {
                    continue;
                };
                let name = sub
                    .get_value::<String, _>("DisplayName")
                    .unwrap_or_else(|_| key_name.trim_start_matches("Riot Game ").to_string());
                let loc = sub.get_value::<String, _>("InstallLocation").ok();
                if let Some(loc) = loc {
                    push_unique(out, seen_dirs, name, "Riot", PathBuf::from(loc), None);
                }
            }
        }
    }

    fn scan_gog(out: &mut Vec<InstalledGameInfo>, seen_dirs: &mut HashSet<String>) {
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        let Ok(games) = hklm.open_subkey(r"SOFTWARE\WOW6432Node\GOG.com\Games") else {
            return;
        };
        for key_name in games.enum_keys().flatten() {
            let Ok(sub) = games.open_subkey(&key_name) else {
                continue;
            };
            let Ok(name) = sub.get_value::<String, _>("gameName") else {
                continue;
            };
            let Ok(path) = sub.get_value::<String, _>("path") else {
                continue;
            };
            let primary_exe = sub
                .get_value::<String, _>("exe")
                .ok()
                .and_then(|s| Path::new(&s).file_name().map(|n| n.to_string_lossy().into_owned()));
            push_unique(out, seen_dirs, name, "GOG", PathBuf::from(path), primary_exe);
        }
    }

    fn scan_ubisoft(out: &mut Vec<InstalledGameInfo>, seen_dirs: &mut HashSet<String>) {
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        let Ok(installs) = hklm.open_subkey(r"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs")
        else {
            return;
        };
        for key_name in installs.enum_keys().flatten() {
            let Ok(sub) = installs.open_subkey(&key_name) else {
                continue;
            };
            let Ok(dir) = sub.get_value::<String, _>("InstallDir") else {
                continue;
            };
            let pb = PathBuf::from(dir.replace('/', "\\"));
            let name = pb
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            push_unique(out, seen_dirs, name, "Ubisoft", pb, None);
        }
    }

    fn scan_xbox_games(out: &mut Vec<InstalledGameInfo>, seen_dirs: &mut HashSet<String>) {
        for letter in b'C'..=b'Z' {
            let root = PathBuf::from(format!("{}:\\XboxGames", letter as char));
            if !root.is_dir() {
                continue;
            }
            let Ok(entries) = std::fs::read_dir(&root) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let content_dir = path.join("Content");
                if !content_dir.is_dir() {
                    continue;
                }
                let name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                push_unique(out, seen_dirs, name, "Xbox", path, None);
            }
        }
    }
}
