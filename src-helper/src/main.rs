#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[path = "../../src-tauri/src/auto_profile.rs"]
mod auto_profile;
mod config;
#[path = "../../src-tauri/src/gamepad.rs"]
mod gamepad;
mod hid;
mod knob_filter;
mod osd;
mod server;
#[cfg(windows)]
mod tray_popup;
#[path = "../../src-tauri/src/updater.rs"]
mod updater;

use auto_profile::AutoProfileState;
use config::{get_autostart, load_config, set_autostart, WEB_APP_URL};
use gamepad::GamepadState;
use hid::{EventHub, HidManager};
use knob_filter::{KnobFilterState, ID_HK_GP, WM_APP_GP_HOTKEY, WM_APP_SYNC_HOTKEYS};
use server::{start_http_server, AppState, WM_APP_UPDATE_TRAY};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

static GLOBAL_STATE: OnceLock<Arc<AppState>> = OnceLock::new();

#[cfg(windows)]
mod win_tray {
    use super::*;
    use crate::tray_popup::{
        self, ID_INSTALL_UPDATE, ID_OPEN_WEB, ID_PROFILE_0, ID_PROFILE_3, ID_QUIT,
        ID_TOGGLE_AUTOSTART, ID_TOGGLE_GAMEPAD, ID_TOGGLE_KNOB,
    };
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};

    const WM_DESTROY: u32 = 0x0002;
    const WM_CLOSE: u32 = 0x0010;
    const WM_COMMAND: u32 = 0x0111;
    const WM_LBUTTONDBLCLK: u32 = 0x0203;
    const WM_RBUTTONUP: u32 = 0x0205;
    const WM_CONTEXTMENU: u32 = 0x007B;
    const WM_APP_TRAY: u32 = 0x8001;

    const NIM_ADD: u32 = 0x0000_0000;
    const NIM_MODIFY: u32 = 0x0000_0001;
    const NIM_DELETE: u32 = 0x0000_0002;
    const NIF_MESSAGE: u32 = 0x0000_0001;
    const NIF_ICON: u32 = 0x0000_0002;
    const NIF_TIP: u32 = 0x0000_0004;

    const ERROR_ALREADY_EXISTS: u32 = 183;
    const SW_SHOWNORMAL: i32 = 1;
    const TRAY_ICON_ID: u32 = 1;
    const SM_CXSMICON: i32 = 49;
    const SM_CYSMICON: i32 = 50;

    static ICON_BYTES: &[u8] = include_bytes!("../../src-tauri/icons/icon.ico");
    static TRAY_ICON_HANDLE: AtomicU64 = AtomicU64::new(0);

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

    #[repr(C)]
    struct NotifyIconDataW {
        cb_size: u32,
        hwnd: *mut c_void,
        u_id: u32,
        u_flags: u32,
        u_callback_message: u32,
        h_icon: *mut c_void,
        sz_tip: [u16; 128],
        dw_state: u32,
        dw_state_mask: u32,
        sz_info: [u16; 256],
        u_timeout_or_version: u32,
        sz_info_title: [u16; 64],
        dw_info_flags: u32,
        guid_item: [u8; 16],
        h_balloon_icon: *mut c_void,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(lp_module_name: *const u16) -> *mut c_void;
        fn GetProcAddress(hmodule: *mut c_void, lp_proc_name: *const u8) -> *mut c_void;
        fn CreateMutexW(attrs: *mut c_void, initial_owner: i32, name: *const u16) -> *mut c_void;
        fn OpenMutexW(desired_access: u32, inherit: i32, name: *const u16) -> *mut c_void;
        fn GetLastError() -> u32;
        fn CloseHandle(h: *mut c_void) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn SetProcessDPIAware() -> i32;
        fn GetSystemMetrics(n_index: i32) -> i32;
        fn MessageBoxW(
            hwnd: *mut c_void,
            text: *const u16,
            caption: *const u16,
            utype: u32,
        ) -> i32;
        fn RegisterClassExW(lpwcx: *const WndClassExW) -> u16;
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
        fn GetMessageW(msg: *mut Msg, hwnd: *mut c_void, min: u32, max: u32) -> i32;
        fn TranslateMessage(msg: *const Msg) -> i32;
        fn DispatchMessageW(msg: *const Msg) -> isize;
        fn PostQuitMessage(exit_code: i32);
        fn DestroyWindow(hwnd: *mut c_void) -> i32;
        fn CreateIconFromResourceEx(
            presbits: *const u8,
            dw_res_size: u32,
            f_icon: i32,
            dw_ver: u32,
            cx_desired: i32,
            cy_desired: i32,
            flags: u32,
        ) -> *mut c_void;
        fn LoadIconW(hinstance: *mut c_void, icon_name: *const u16) -> *mut c_void;
    }

    #[link(name = "shell32")]
    extern "system" {
        fn Shell_NotifyIconW(dw_message: u32, lpdata: *mut NotifyIconDataW) -> i32;
        fn ShellExecuteW(
            hwnd: *mut c_void,
            op: *const u16,
            file: *const u16,
            params: *const u16,
            dir: *const u16,
            show: i32,
        ) -> *mut c_void;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Enables Per-Monitor V2 DPI awareness so the Win32 tray menu, icon, and OSD render razor-sharp on HiDPI displays.
    pub fn enable_high_dpi() {
        unsafe {
            let user32_w = to_wide("user32.dll");
            let hmod = GetModuleHandleW(user32_w.as_ptr());
            if !hmod.is_null() {
                let proc = GetProcAddress(hmod, b"SetProcessDpiAwarenessContext\0".as_ptr());
                if !proc.is_null() {
                    let f: unsafe extern "system" fn(isize) -> i32 = std::mem::transmute(proc);
                    // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
                    if f(-4) != 0 {
                        return;
                    }
                    // Fallback: DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE = -3
                    if f(-3) != 0 {
                        return;
                    }
                }
            }
            SetProcessDPIAware();
        }
    }

    /// Loads the best size-matched image from the embedded `.ico` directory via Win32.
    pub(crate) unsafe fn load_icon_sized(target_px: i32) -> *mut c_void {
        let target_cx = target_px.max(16);
        let target_cy = target_cx;
        if ICON_BYTES.len() >= 22 {
            let count = u16::from_le_bytes([ICON_BYTES[4], ICON_BYTES[5]]) as usize;
            let mut best: Option<(usize, usize, i32)> = None;
            for i in 0..count {
                let off = 6 + i * 16;
                if off + 16 > ICON_BYTES.len() {
                    break;
                }
                let w = if ICON_BYTES[off] == 0 {
                    256i32
                } else {
                    ICON_BYTES[off] as i32
                };
                let size = u32::from_le_bytes([
                    ICON_BYTES[off + 8],
                    ICON_BYTES[off + 9],
                    ICON_BYTES[off + 10],
                    ICON_BYTES[off + 11],
                ]) as usize;
                let data_off = u32::from_le_bytes([
                    ICON_BYTES[off + 12],
                    ICON_BYTES[off + 13],
                    ICON_BYTES[off + 14],
                    ICON_BYTES[off + 15],
                ]) as usize;
                if data_off + size <= ICON_BYTES.len() {
                    // Prefer exact match or smallest image >= target_cx so downscaling stays crisp
                    let diff = w - target_cx;
                    let score = if diff == 0 {
                        10_000
                    } else if diff > 0 {
                        5_000 - diff
                    } else {
                        1_000 + diff
                    };
                    if best.map_or(true, |b| score > b.2) {
                        best = Some((data_off, size, score));
                    }
                }
            }
            if let Some((off, size, _)) = best {
                let h = CreateIconFromResourceEx(
                    ICON_BYTES[off..].as_ptr(),
                    size as u32,
                    1,
                    0x0003_0000,
                    target_cx,
                    target_cy,
                    0,
                );
                if !h.is_null() {
                    return h;
                }
            }
        }
        LoadIconW(std::ptr::null_mut(), 32512usize as *const u16)
    }

    unsafe fn load_embedded_tray_icon() -> *mut c_void {
        let target_cx = GetSystemMetrics(SM_CXSMICON).max(GetSystemMetrics(SM_CYSMICON)).max(16);
        load_icon_sized(target_cx)
    }

    fn build_tooltip(state: &AppState) -> String {
        let knob = if state.knob.is_enabled() { "ON" } else { "OFF" };
        let gp = if state.gamepad.is_enabled() {
            "ON"
        } else {
            "OFF"
        };
        let prof = state.config.lock().map(|g| g.profile + 1).unwrap_or(1);
        let upd = state.update_snapshot();
        if upd.has_update() {
            if let Some(ref ver) = upd.latest_version {
                return format!(
                    "Gauss Helper · Update v{ver} available · P{prof} · Knob {knob} · Gamepad {gp}"
                );
            }
        }
        format!("Gauss Helper · P{prof} · Knob {knob} · Gamepad {gp}")
    }

    unsafe fn set_tray_icon(hwnd: *mut c_void, msg: u32, tip: &str) {
        let mut nid = zeroed::<NotifyIconDataW>();
        nid.cb_size = size_of::<NotifyIconDataW>() as u32;
        nid.hwnd = hwnd;
        nid.u_id = TRAY_ICON_ID;
        nid.u_flags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
        nid.u_callback_message = WM_APP_TRAY;
        nid.h_icon = TRAY_ICON_HANDLE.load(Ordering::Relaxed) as *mut c_void;
        for (i, ch) in tip.encode_utf16().take(127).enumerate() {
            nid.sz_tip[i] = ch;
        }
        Shell_NotifyIconW(msg, &mut nid);
    }

    unsafe fn remove_tray_icon(hwnd: *mut c_void) {
        let mut nid = zeroed::<NotifyIconDataW>();
        nid.cb_size = size_of::<NotifyIconDataW>() as u32;
        nid.hwnd = hwnd;
        nid.u_id = TRAY_ICON_ID;
        Shell_NotifyIconW(NIM_DELETE, &mut nid);
    }

    unsafe fn open_web_app() {
        let op = to_wide("open");
        let url = to_wide(WEB_APP_URL);
        ShellExecuteW(
            std::ptr::null_mut(),
            op.as_ptr(),
            url.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        );
    }

    unsafe extern "system" fn tray_wnd_proc(
        hwnd: *mut c_void,
        msg: u32,
        w_param: usize,
        l_param: isize,
    ) -> isize {
        match msg {
            WM_APP_TRAY => {
                let ev = (l_param as u32) & 0xffff;
                if ev == WM_RBUTTONUP || ev == WM_CONTEXTMENU {
                    tray_popup::toggle_at_cursor();
                } else if ev == WM_LBUTTONDBLCLK {
                    tray_popup::hide();
                    open_web_app();
                }
                0
            }
            WM_APP_SYNC_HOTKEYS => {
                crate::knob_filter::handle_sync_hotkeys(hwnd as usize);
                0
            }
            0x0312 => {
                // WM_HOTKEY (idle Gamepad toggle hotkey registered natively via RegisterHotKey)
                if w_param as i32 == ID_HK_GP && !crate::knob_filter::is_gamepad_hotkey_suspended() {
                    if let Some(st) = GLOBAL_STATE.get() {
                        let st_clone = Arc::clone(st);
                        std::thread::spawn(move || st_clone.toggle_gamepad_autonomous());
                    }
                }
                0
            }
            WM_APP_GP_HOTKEY => {
                if !crate::knob_filter::is_gamepad_hotkey_suspended() {
                    if let Some(st) = GLOBAL_STATE.get() {
                        let st_clone = Arc::clone(st);
                        std::thread::spawn(move || st_clone.toggle_gamepad_autonomous());
                    }
                }
                0
            }
            WM_APP_UPDATE_TRAY => {
                if let Some(st) = GLOBAL_STATE.get() {
                    let tip = build_tooltip(st);
                    set_tray_icon(hwnd, NIM_MODIFY, &tip);
                }
                tray_popup::refresh();
                0
            }
            WM_COMMAND => {
                let id = w_param & 0xffff;
                if let Some(st) = GLOBAL_STATE.get() {
                    match id {
                        ID_OPEN_WEB => open_web_app(),
                        ID_PROFILE_0..=ID_PROFILE_3 => {
                            let p = (id - ID_PROFILE_0) as u8;
                            let st_clone = Arc::clone(st);
                            std::thread::spawn(move || st_clone.switch_profile_autonomous(p));
                        }
                        ID_TOGGLE_KNOB => st.toggle_knob_filter_autonomous(),
                        ID_TOGGLE_GAMEPAD => {
                            let st_clone = Arc::clone(st);
                            std::thread::spawn(move || st_clone.toggle_gamepad_autonomous());
                        }
                        ID_TOGGLE_AUTOSTART => {
                            let next = !get_autostart().enabled;
                            let _ = set_autostart(next);
                            tray_popup::refresh();
                        }
                        ID_INSTALL_UPDATE => {
                            st.install_update_async();
                        }
                        ID_QUIT => {
                            tray_popup::hide();
                            st.auto_profile.stop_hook();
                            st.gamepad.stop();
                            st.knob.stop();
                            st.hid.close_all();
                            remove_tray_icon(hwnd);
                            DestroyWindow(hwnd);
                        }
                        _ => {}
                    }
                }
                0
            }
            WM_CLOSE => {
                if let Some(st) = GLOBAL_STATE.get() {
                    tray_popup::hide();
                    st.auto_profile.stop_hook();
                    st.gamepad.stop();
                    st.knob.stop();
                    st.hid.close_all();
                }
                remove_tray_icon(hwnd);
                DestroyWindow(hwnd);
                0
            }
            WM_DESTROY => {
                tray_popup::hide();
                remove_tray_icon(hwnd);
                PostQuitMessage(0);
                0
            }
            _ => DefWindowProcW(hwnd, msg, w_param, l_param),
        }
    }

    pub struct SingleInstanceGuard {
        helper_mutex: *mut c_void,
        runtime_mutex: *mut c_void,
    }

    impl Drop for SingleInstanceGuard {
        fn drop(&mut self) {
            unsafe {
                if !self.runtime_mutex.is_null() {
                    CloseHandle(self.runtime_mutex);
                }
                if !self.helper_mutex.is_null() {
                    CloseHandle(self.helper_mutex);
                }
            }
        }
    }

    pub fn acquire_single_instance(silent_on_desktop_conflict: bool) -> Option<SingleInstanceGuard> {
        const SYNCHRONIZE: u32 = 0x0010_0000;
        const MB_OK: u32 = 0x0000_0000;
        const MB_ICONINFORMATION: u32 = 0x0000_0040;

        let helper_name = to_wide("Local\\GaussHelperSingleInstance");
        let desktop_name = to_wide("Local\\GaussDesktopSingleInstance");
        let runtime_name = to_wide("Local\\GaussRuntimeSingleInstance");
        unsafe {
            let helper_h = CreateMutexW(std::ptr::null_mut(), 0, helper_name.as_ptr());
            if helper_h.is_null() {
                return Some(SingleInstanceGuard {
                    helper_mutex: std::ptr::null_mut(),
                    runtime_mutex: std::ptr::null_mut(),
                });
            }
            if GetLastError() == ERROR_ALREADY_EXISTS {
                CloseHandle(helper_h);
                return None;
            }

            // Check both the shared runtime mutex and legacy Desktop mutex so Helper never starts alongside Desktop
            let desktop_existing = OpenMutexW(SYNCHRONIZE, 0, desktop_name.as_ptr());
            let desktop_running = !desktop_existing.is_null();
            if desktop_running {
                CloseHandle(desktop_existing);
            }

            let runtime_h = CreateMutexW(std::ptr::null_mut(), 0, runtime_name.as_ptr());
            let runtime_busy = !runtime_h.is_null() && GetLastError() == ERROR_ALREADY_EXISTS;

            if desktop_running || runtime_busy {
                if !runtime_h.is_null() {
                    CloseHandle(runtime_h);
                }
                CloseHandle(helper_h);
                if !silent_on_desktop_conflict {
                    let title = to_wide("Gauss Helper");
                    let body = to_wide(
                        "Gauss Desktop is already running.\n\nGauss Desktop and Gauss Helper cannot run at the same time. Close Gauss Desktop first if you want to use Gauss Helper instead.",
                    );
                    MessageBoxW(
                        std::ptr::null_mut(),
                        body.as_ptr(),
                        title.as_ptr(),
                        MB_OK | MB_ICONINFORMATION,
                    );
                }
                return None;
            }

            Some(SingleInstanceGuard {
                helper_mutex: helper_h,
                runtime_mutex: runtime_h,
            })
        }
    }

    pub fn run_event_loop(state: Arc<AppState>) {
        let class_name = to_wide("GaussHelperTrayWindow");
        let title = to_wide("Gauss Helper");
        unsafe {
            let hinst = GetModuleHandleW(std::ptr::null());
            let wc = WndClassExW {
                cb_size: size_of::<WndClassExW>() as u32,
                style: 0,
                lpfn_wnd_proc: tray_wnd_proc,
                cb_cls_extra: 0,
                cb_wnd_extra: 0,
                h_instance: hinst,
                h_icon: std::ptr::null_mut(),
                h_cursor: std::ptr::null_mut(),
                hbr_background: std::ptr::null_mut(),
                lpsz_menu_name: std::ptr::null(),
                lpsz_class_name: class_name.as_ptr(),
                h_icon_sm: std::ptr::null_mut(),
            };
            RegisterClassExW(&wc);

            let hwnd = CreateWindowExW(
                0,
                class_name.as_ptr(),
                title.as_ptr(),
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
            if hwnd.is_null() {
                return;
            }

            state.tray_hwnd.store(hwnd as u64, Ordering::SeqCst);
            let icon = load_embedded_tray_icon();
            TRAY_ICON_HANDLE.store(icon as u64, Ordering::SeqCst);

            // Install WH_KEYBOARD_LL, OSD toast, and custom dark tray popup directly on this GUI message-loop thread
            state.knob.install_on_main_thread(hwnd as usize);
            osd::init_on_main_thread();
            tray_popup::init_on_main_thread(hwnd as usize);

            let tip = build_tooltip(&state);
            set_tray_icon(hwnd, NIM_ADD, &tip);

            let mut msg = zeroed::<Msg>();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }
}

fn main() {
    updater::handle_post_update_startup_args();

    #[cfg(windows)]
    win_tray::enable_high_dpi();

    #[cfg(windows)]
    let silent_conflict = std::env::args().any(|a| a == "--from-uri" || a == "--silent");

    #[cfg(windows)]
    let _single_instance = match win_tray::acquire_single_instance(silent_conflict) {
        Some(h) => h,
        None => return,
    };

    // Register gauss-helper:// URI protocol so the Web App can auto-launch the helper on demand
    config::register_uri_protocol();

    let persisted = load_config();
    let knob = Arc::new(KnobFilterState::default());
    let gamepad = Arc::new(GamepadState::default());
    let auto_profile = Arc::new(AutoProfileState::default());
    let hid = Arc::new(HidManager::default());
    let events = Arc::new(EventHub::default());

    // Hydrate persisted HID filters, allowed dev IDs, and 1-byte travel flag
    hid.hydrate_persisted(
        &persisted.last_filters,
        &persisted.last_allowed_dev_ids,
        persisted.units_per_mm <= 10.0,
    );

    // Restore persisted Auto Profile Switching state immediately on boot
    auto_profile.set_max_profiles(persisted.max_profiles);
    auto_profile.set_active_profile(persisted.profile, false);
    auto_profile.configure(persisted.auto_profile.clone());

    // Restore persisted Knob 2:1 Filter & Global Gamepad Hotkey immediately on boot
    knob.set_has_knob(persisted.has_knob);
    let knob_vks = if persisted.knob.vks.is_empty() {
        vec![0xAE, 0xAF]
    } else {
        persisted.knob.vks.clone()
    };
    knob.configure(
        persisted.has_knob && persisted.knob.enabled,
        knob_vks,
        persisted.knob.reset_window_ms,
    );
    if let Some(ref hk) = persisted.hotkey {
        knob_filter::set_gamepad_hotkey(hk.vk, hk.mods);
    }
    let _ = gamepad.probe_driver();

    let state = Arc::new(AppState {
        hid,
        knob,
        gamepad,
        auto_profile,
        events,
        config: Mutex::new(persisted),
        web_live_stream: AtomicBool::new(false),
        tray_hwnd: AtomicU64::new(0),
        update_state: Mutex::new(updater::UpdateSnapshot::idle(env!("CARGO_PKG_VERSION"))),
        update_busy: AtomicBool::new(false),
        update_check_busy: AtomicBool::new(false),
    });

    let _ = GLOBAL_STATE.set(Arc::clone(&state));
    {
        let st_hw = Arc::clone(&state);
        state.hid.set_on_hardware_profile(Arc::new(move |p| {
            st_hw.on_hardware_profile_switched(p);
        }));
    }
    {
        let st_ap = Arc::clone(&state);
        state.auto_profile.set_callback(move |ev| {
            st_ap.handle_auto_profile_switch(ev);
        });
    }
    start_http_server(Arc::clone(&state));

    // Quietly check for Helper updates 5s after launch and every 6 hours (zero idle CPU while sleeping)
    {
        let st = Arc::clone(&state);
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(5));
            loop {
                st.check_update_async(false);
                std::thread::sleep(std::time::Duration::from_secs(6 * 3600));
            }
        });
    }

    #[cfg(windows)]
    win_tray::run_event_loop(state);
}
