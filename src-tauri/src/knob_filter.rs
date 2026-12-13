use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Condvar, Mutex, OnceLock};
use tauri::AppHandle;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KnobFilterStats {
    pub enabled: bool,
    pub hook_installed: bool,
    pub hook_error: Option<String>,
    pub passed_count: u64,
    pub filtered_count: u64,
    pub tracked_vks: Vec<u32>,
    pub reset_window_ms: u32,
}

#[derive(Default)]
pub struct KnobFilterState {
    inner: Mutex<KnobFilterInner>,
}

struct KnobFilterInner {
    enabled: bool,
    has_knob: bool,
    tracked_vks: Vec<u32>,
    reset_window_ms: u32,
}

impl Default for KnobFilterInner {
    fn default() -> Self {
        Self {
            enabled: false,
            has_knob: true,
            tracked_vks: Vec::new(),
            reset_window_ms: 0,
        }
    }
}

#[cfg(windows)]
mod win_hook {
    use super::*;
    use std::ffi::c_void;
    use std::thread::JoinHandle;

    const WH_KEYBOARD_LL: i32 = 13;
    const WM_QUIT: u32 = 0x0012;
    const WM_KEYDOWN: usize = 0x0100;
    const WM_KEYUP: usize = 0x0101;
    const WM_SYSKEYDOWN: usize = 0x0104;
    const WM_SYSKEYUP: usize = 0x0105;
    const WM_HOTKEY: u32 = 0x0312;
    const WM_APPCOMMAND: u32 = 0x0319;
    const WM_APP_SYNC_HOTKEYS: u32 = 0x8002;
    const WM_APP_GP_HOTKEY: u32 = 0x8003;
    const GWLP_WNDPROC: i32 = -4;
    const LLKHF_INJECTED: u32 = 0x0000_0010;
    const THREAD_PRIORITY_HIGHEST: i32 = 2;
    const PM_NOREMOVE: u32 = 0x0000;

    // Win32 RegisterHotKey modifier flags
    const MOD_ALT: u32 = 0x0001;
    const MOD_CONTROL: u32 = 0x0002;
    const MOD_SHIFT: u32 = 0x0004;
    const MOD_WIN: u32 = 0x0008;
    const MOD_NOREPEAT: u32 = 0x4000;

    const VK_SHIFT: i32 = 0x10;
    const VK_CONTROL: i32 = 0x11;
    const VK_MENU: i32 = 0x12;
    const VK_LWIN: i32 = 0x5B;
    const VK_RWIN: i32 = 0x5C;
    const VK_LSHIFT: u32 = 0xA0;
    const VK_RSHIFT: u32 = 0xA1;
    const VK_LCONTROL: u32 = 0xA2;
    const VK_RCONTROL: u32 = 0xA3;
    const VK_LMENU: u32 = 0xA4;
    const VK_RMENU: u32 = 0xA5;

    const ID_HK_0: i32 = 0x4701;
    const ID_HK_1: i32 = 0x4702;
    const ID_HK_GP: i32 = 0x4703;

    const VK_VOLUME_MUTE: u32 = 0xAD;
    const VK_VOLUME_DOWN: u32 = 0xAE;
    const VK_VOLUME_UP: u32 = 0xAF;
    const VK_MEDIA_NEXT_TRACK: u32 = 0xB0;
    const VK_MEDIA_PREV_TRACK: u32 = 0xB1;
    const VK_MEDIA_STOP: u32 = 0xB2;
    const VK_MEDIA_PLAY_PAUSE: u32 = 0xB3;

    const APPCOMMAND_VOLUME_MUTE: u32 = 8;
    const APPCOMMAND_VOLUME_DOWN: u32 = 9;
    const APPCOMMAND_VOLUME_UP: u32 = 10;
    const APPCOMMAND_MEDIA_NEXTTRACK: u32 = 11;
    const APPCOMMAND_MEDIA_PREVIOUSTRACK: u32 = 12;
    const APPCOMMAND_MEDIA_STOP: u32 = 13;
    const APPCOMMAND_MEDIA_PLAY_PAUSE: u32 = 14;

    // Packed bitmask for single-load hot-path branching inside keyboard_proc
    const MODE_FILTER: u32 = 1 << 0;
    const MODE_SUPPRESS: u32 = 1 << 1;
    const MODE_GP_HOTKEY: u32 = 1 << 2;

    type HookProc = unsafe extern "system" fn(i32, usize, isize) -> isize;
    type WndProc = unsafe extern "system" fn(*mut c_void, u32, usize, isize) -> isize;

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

    #[link(name = "user32")]
    extern "system" {
        fn SetWindowsHookExW(
            id_hook: i32,
            lpfn: HookProc,
            hmod: *mut c_void,
            dw_thread_id: u32,
        ) -> *mut c_void;
        fn UnhookWindowsHookEx(hhk: *mut c_void) -> i32;
        fn CallNextHookEx(hhk: *mut c_void, n_code: i32, w_param: usize, l_param: isize) -> isize;
        fn SetWindowLongPtrW(hwnd: *mut c_void, n_index: i32, dw_new_long: isize) -> isize;
        fn CallWindowProcW(
            lp_prev_wnd_func: WndProc,
            hwnd: *mut c_void,
            msg: u32,
            w_param: usize,
            l_param: isize,
        ) -> isize;
        fn DefWindowProcW(hwnd: *mut c_void, msg: u32, w_param: usize, l_param: isize) -> isize;
        fn PostMessageW(hwnd: *mut c_void, msg: u32, w_param: usize, l_param: isize) -> i32;
        fn PostThreadMessageW(id_thread: u32, msg: u32, w_param: usize, l_param: isize) -> i32;
        fn GetMessageW(
            lp_msg: *mut Msg,
            hwnd: *mut c_void,
            w_msg_filter_min: u32,
            w_msg_filter_max: u32,
        ) -> i32;
        fn PeekMessageW(
            lp_msg: *mut Msg,
            hwnd: *mut c_void,
            w_msg_filter_min: u32,
            w_msg_filter_max: u32,
            w_remove_msg: u32,
        ) -> i32;
        fn TranslateMessage(lp_msg: *const Msg) -> i32;
        fn DispatchMessageW(lp_msg: *const Msg) -> isize;
        fn RegisterHotKey(hwnd: *mut c_void, id: i32, fs_modifiers: u32, vk: u32) -> i32;
        fn UnregisterHotKey(hwnd: *mut c_void, id: i32) -> i32;
        fn GetAsyncKeyState(v_key: i32) -> i16;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(lp_module_name: *const u16) -> *mut c_void;
        fn GetCurrentThread() -> *mut c_void;
        fn GetCurrentThreadId() -> u32;
        fn SetThreadPriority(h_thread: *mut c_void, n_priority: i32) -> i32;
        fn GetLastError() -> u32;
        fn GetTickCount64() -> u64;
    }

    // Lock-free shared hook state (read by dedicated high-priority hook thread)
    pub static FILTER_ACTIVE: AtomicBool = AtomicBool::new(false);
    pub static WINDOW_FOCUSED: AtomicBool = AtomicBool::new(true);
    static HOTKEYS_ACTIVE: AtomicBool = AtomicBool::new(false);
    // 0 = strict 2:1 parity (never expires mid-turn), > 0 = optional timeout reset in ms
    pub static RESET_WINDOW_MS: AtomicU32 = AtomicU32::new(0);
    pub static PASSED_COUNT: AtomicU64 = AtomicU64::new(0);
    pub static FILTERED_COUNT: AtomicU64 = AtomicU64::new(0);
    static MAIN_HWND: AtomicU64 = AtomicU64::new(0);
    static ORIG_WNDPROC: AtomicU64 = AtomicU64::new(0);
    pub static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

    // Global Gamepad toggle hotkey (vk = 0 disables; mods: 1=Ctrl, 2=Shift, 4=Alt, 8=Win)
    pub static GP_HOTKEY_VK: AtomicU32 = AtomicU32::new(0);
    pub static GP_HOTKEY_MODS: AtomicU32 = AtomicU32::new(0);
    pub static GP_HOTKEY_SUSPENDED: AtomicBool = AtomicBool::new(false);
    // True when idle Gamepad hotkey is handled natively via Win32 RegisterHotKey (zero LL hook!)
    static GP_HOTKEY_OS_REGISTERED: AtomicBool = AtomicBool::new(false);
    static GP_HOTKEY_HELD: AtomicBool = AtomicBool::new(false);

    // Single packed active-feature mask read once per keystroke in keyboard_proc
    static HOOK_MODE_MASK: AtomicU32 = AtomicU32::new(0);

    // Physical modifier tracking (only mutated on the single dedicated hook thread -> zero atomic RMW!)
    static mut PHYS_MOD_BITS: u32 = 0;

    // Lock-free 256-bit VK suppression bitmap used by Gamepad Mode (no profile flash writes!)
    static SUPPRESS_ACTIVE: AtomicBool = AtomicBool::new(false);
    static SUPPRESS_VK_BITS: [AtomicU64; 4] = [
        AtomicU64::new(0),
        AtomicU64::new(0),
        AtomicU64::new(0),
        AtomicU64::new(0),
    ];
    static SUPPRESS_DOWN_BITS: [AtomicU64; 4] = [
        AtomicU64::new(0),
        AtomicU64::new(0),
        AtomicU64::new(0),
        AtomicU64::new(0),
    ];

    pub static VK_SLOT_0: AtomicU32 = AtomicU32::new(VK_VOLUME_DOWN);
    pub static VK_SLOT_1: AtomicU32 = AtomicU32::new(VK_VOLUME_UP);

    // Per-direction 2:1 state: false = next pulse is 1st (in-between, BLOCK), true = 2nd (detent click, PASS)
    static PASS_NEXT_0: AtomicBool = AtomicBool::new(false);
    static LAST_MS_0: AtomicU64 = AtomicU64::new(0);

    static PASS_NEXT_1: AtomicBool = AtomicBool::new(false);
    static LAST_MS_1: AtomicU64 = AtomicU64::new(0);

    // Dedicated WH_KEYBOARD_LL thread manager (never touched by keyboard_proc)
    struct HookThreadState {
        thread_id: u32,
        join_handle: Option<JoinHandle<()>>,
        installed: bool,
        last_error: Option<String>,
    }

    static HOOK_MGR: OnceLock<Mutex<HookThreadState>> = OnceLock::new();

    fn hook_mgr() -> &'static Mutex<HookThreadState> {
        HOOK_MGR.get_or_init(|| {
            Mutex::new(HookThreadState {
                thread_id: 0,
                join_handle: None,
                installed: false,
                last_error: None,
            })
        })
    }

    #[repr(C)]
    struct KbdLlHookStruct {
        vk_code: u32,
        scan_code: u32,
        flags: u32,
        time: u32,
        extra_info: usize,
    }

    pub fn recompute_mode_mask() -> u32 {
        let mut mask = 0u32;
        if FILTER_ACTIVE.load(Ordering::SeqCst) {
            mask |= MODE_FILTER;
        }
        if SUPPRESS_ACTIVE.load(Ordering::SeqCst) {
            mask |= MODE_SUPPRESS;
        }
        if GP_HOTKEY_VK.load(Ordering::SeqCst) != 0
            && !GP_HOTKEY_SUSPENDED.load(Ordering::SeqCst)
            && !GP_HOTKEY_OS_REGISTERED.load(Ordering::SeqCst)
        {
            mask |= MODE_GP_HOTKEY;
        }
        HOOK_MODE_MASK.store(mask, Ordering::SeqCst);
        mask
    }

    /// Dynamically installs or uninstalls WH_KEYBOARD_LL on its dedicated high-priority thread.
    /// When no feature needs LL interception (knob filter off, gamepad suppression off, and
    /// idle gamepad hotkey either unset or handled by OS RegisterHotKey), the hook is completely
    /// uninstalled so Gauss adds literally zero per-keystroke OS overhead during gaming.
    pub fn sync_ll_hook() {
        let need_ll = recompute_mode_mask() != 0;
        let Ok(mut mgr) = hook_mgr().lock() else {
            return;
        };

        if need_ll {
            if mgr.installed && mgr.join_handle.is_some() {
                return;
            }
            // Clean up any stale exited handle
            if let Some(h) = mgr.join_handle.take() {
                let _ = h.join();
            }
            mgr.thread_id = 0;
            mgr.installed = false;

            let ready = std::sync::Arc::new((
                Mutex::new(None::<Result<u32, String>>),
                Condvar::new(),
            ));
            let ready_clone = std::sync::Arc::clone(&ready);

            let spawn_res = std::thread::Builder::new()
                .name("gauss-kbd-hook".to_string())
                .spawn(move || unsafe {
                    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
                    PHYS_MOD_BITS = 0;
                    GP_HOTKEY_HELD.store(false, Ordering::Relaxed);

                    // Ensure this thread's Win32 message queue exists before signaling ready
                    let mut msg: Msg = std::mem::zeroed();
                    PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);

                    let tid = GetCurrentThreadId();
                    let hmod = GetModuleHandleW(std::ptr::null());
                    let hook = SetWindowsHookExW(WH_KEYBOARD_LL, keyboard_proc, hmod, 0);

                    if hook.is_null() {
                        let err = GetLastError();
                        let (lock, cvar) = &*ready_clone;
                        if let Ok(mut g) = lock.lock() {
                            *g = Some(Err(format!(
                                "Failed to install low-level keyboard hook (Win32 error {err})"
                            )));
                            cvar.notify_one();
                        }
                        return;
                    }

                    {
                        let (lock, cvar) = &*ready_clone;
                        if let Ok(mut g) = lock.lock() {
                            *g = Some(Ok(tid));
                            cvar.notify_one();
                        }
                    }

                    while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                        TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }

                    UnhookWindowsHookEx(hook);
                    PHYS_MOD_BITS = 0;
                    GP_HOTKEY_HELD.store(false, Ordering::Relaxed);
                });

            match spawn_res {
                Ok(handle) => {
                    let (lock, cvar) = &*ready;
                    let result = lock
                        .lock()
                        .ok()
                        .and_then(|g| cvar.wait_while(g, |v| v.is_none()).ok())
                        .and_then(|mut g| g.take());

                    match result {
                        Some(Ok(tid)) => {
                            mgr.thread_id = tid;
                            mgr.join_handle = Some(handle);
                            mgr.installed = true;
                            mgr.last_error = None;
                        }
                        Some(Err(e)) => {
                            let _ = handle.join();
                            mgr.installed = false;
                            mgr.last_error = Some(e);
                        }
                        None => {
                            let _ = handle.join();
                            mgr.installed = false;
                            mgr.last_error = Some("Keyboard hook thread failed to initialize".to_string());
                        }
                    }
                }
                Err(e) => {
                    mgr.installed = false;
                    mgr.last_error = Some(format!("Failed to spawn keyboard hook thread: {e}"));
                }
            }
        } else {
            let tid = mgr.thread_id;
            mgr.thread_id = 0;
            mgr.installed = false;
            mgr.last_error = None;
            if tid != 0 {
                unsafe {
                    PostThreadMessageW(tid, WM_QUIT, 0, 0);
                }
            }
            if let Some(h) = mgr.join_handle.take() {
                let _ = h.join();
            }
        }
    }

    pub fn hook_status() -> (bool, Option<String>) {
        if let Ok(mgr) = hook_mgr().lock() {
            (mgr.installed, mgr.last_error.clone())
        } else {
            (false, None)
        }
    }

    pub fn update_suppressed_vks(vks: &[u32]) {
        let mut bits = [0u64; 4];
        let mut any = false;
        for &vk in vks {
            if vk > 0 && vk < 256 {
                let word = (vk >> 6) as usize;
                let bit = 1u64 << (vk & 63);
                bits[word] |= bit;
                any = true;
            }
        }
        for i in 0..4 {
            SUPPRESS_VK_BITS[i].store(bits[i], Ordering::SeqCst);
            if !any {
                SUPPRESS_DOWN_BITS[i].store(0, Ordering::SeqCst);
            }
        }
        SUPPRESS_ACTIVE.store(any, Ordering::SeqCst);
        // Re-evaluate OS RegisterHotKey vs LL fallback (when suppressing, LL must handle hotkey)
        post_sync_hotkeys();
        sync_ll_hook();
    }

    #[inline]
    fn now_ms() -> u64 {
        unsafe { GetTickCount64() }
    }

    pub fn reset_parity() {
        PASS_NEXT_0.store(false, Ordering::SeqCst);
        LAST_MS_0.store(0, Ordering::SeqCst);
        PASS_NEXT_1.store(false, Ordering::SeqCst);
        LAST_MS_1.store(0, Ordering::SeqCst);
    }

    fn should_block_slot(
        pass_next: &AtomicBool,
        last_ms: &AtomicU64,
        other_pass_next: &AtomicBool,
    ) -> bool {
        // Reversing direction resets the opposite direction's half-step parity
        other_pass_next.store(false, Ordering::Relaxed);

        let window = RESET_WINDOW_MS.load(Ordering::Relaxed) as u64;
        let expired = if window > 0 {
            let now = now_ms();
            let prev = last_ms.swap(now, Ordering::Relaxed);
            prev == 0 || now.saturating_sub(prev) > window
        } else {
            false
        };

        if expired || !pass_next.load(Ordering::Relaxed) {
            // 1st (in-between) pulse: block completely before Windows sees it
            pass_next.store(true, Ordering::Relaxed);
            FILTERED_COUNT.fetch_add(1, Ordering::Relaxed);
            true
        } else {
            // 2nd (detent click) pulse: let through cleanly
            pass_next.store(false, Ordering::Relaxed);
            PASSED_COUNT.fetch_add(1, Ordering::Relaxed);
            false
        }
    }

    fn vk_to_appcommand(vk: u32) -> u32 {
        match vk {
            VK_VOLUME_MUTE => APPCOMMAND_VOLUME_MUTE,
            VK_VOLUME_DOWN => APPCOMMAND_VOLUME_DOWN,
            VK_VOLUME_UP => APPCOMMAND_VOLUME_UP,
            VK_MEDIA_NEXT_TRACK => APPCOMMAND_MEDIA_NEXTTRACK,
            VK_MEDIA_PREV_TRACK => APPCOMMAND_MEDIA_PREVIOUSTRACK,
            VK_MEDIA_STOP => APPCOMMAND_MEDIA_STOP,
            VK_MEDIA_PLAY_PAUSE => APPCOMMAND_MEDIA_PLAY_PAUSE,
            _ => 0,
        }
    }

    #[inline]
    unsafe fn track_physical_modifier(vk_code: u32, is_down: bool, is_up: bool) {
        let bit = match vk_code {
            VK_LCONTROL => 1u32 << 0,
            VK_RCONTROL => 1u32 << 1,
            VK_LSHIFT => 1u32 << 2,
            VK_RSHIFT => 1u32 << 3,
            VK_LMENU => 1u32 << 4,
            VK_RMENU => 1u32 << 5,
            0x5B => 1u32 << 6, // VK_LWIN
            0x5C => 1u32 << 7, // VK_RWIN
            _ => return,
        };
        if is_down {
            PHYS_MOD_BITS |= bit;
        } else if is_up {
            PHYS_MOD_BITS &= !bit;
        }
    }

    #[inline]
    unsafe fn current_modifier_mask() -> u32 {
        let phys = PHYS_MOD_BITS;
        let mut m = 0u32;
        if (phys & 0b0000_0011) != 0 || (GetAsyncKeyState(VK_CONTROL) as u16 & 0x8000) != 0 {
            m |= 1;
        }
        if (phys & 0b0000_1100) != 0 || (GetAsyncKeyState(VK_SHIFT) as u16 & 0x8000) != 0 {
            m |= 2;
        }
        if (phys & 0b0011_0000) != 0 || (GetAsyncKeyState(VK_MENU) as u16 & 0x8000) != 0 {
            m |= 4;
        }
        if (phys & 0b1100_0000) != 0
            || ((GetAsyncKeyState(VK_LWIN) | GetAsyncKeyState(VK_RWIN)) as u16 & 0x8000) != 0
        {
            m |= 8;
        }
        m
    }

    // Runs exclusively on the dedicated high-priority `gauss-kbd-hook` thread (never on WebView2/UI thread):
    // - Ultra-fast path when only Rotary Knob 2:1 Filter is active (~4 instructions, zero atomic RMWs)
    // - Full path when Gamepad Mode key suppression or LL hotkey fallback is active
    unsafe extern "system" fn keyboard_proc(code: i32, w_param: usize, l_param: isize) -> isize {
        if code >= 0 && l_param != 0 {
            let mode = HOOK_MODE_MASK.load(Ordering::Relaxed);
            if mode == 0 {
                return CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param);
            }

            let kb = &*(l_param as *const KbdLlHookStruct);
            let vk_code = kb.vk_code;
            let is_down = w_param == WM_KEYDOWN || w_param == WM_SYSKEYDOWN;

            // Ultra-fast path: Knob Filter ONLY (most common competitive-gaming state on knob boards).
            // Non-knob keys (WASD, Shift, Ctrl, Space, etc.) exit in ~4 instructions with zero RMWs.
            if mode == MODE_FILTER {
                if is_down {
                    let vk0 = VK_SLOT_0.load(Ordering::Relaxed);
                    let vk1 = VK_SLOT_1.load(Ordering::Relaxed);
                    if vk_code == vk0 && vk0 != 0 {
                        if !(HOTKEYS_ACTIVE.load(Ordering::Relaxed)
                            && vk_to_appcommand(vk_code) != 0)
                            && should_block_slot(&PASS_NEXT_0, &LAST_MS_0, &PASS_NEXT_1)
                        {
                            return 1;
                        }
                    } else if vk_code == vk1 && vk1 != 0 {
                        if !(HOTKEYS_ACTIVE.load(Ordering::Relaxed)
                            && vk_to_appcommand(vk_code) != 0)
                            && should_block_slot(&PASS_NEXT_1, &LAST_MS_1, &PASS_NEXT_0)
                        {
                            return 1;
                        }
                    }
                }
                return CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param);
            }

            let is_up = w_param == WM_KEYUP || w_param == WM_SYSKEYUP;
            let is_physical = (kb.flags & LLKHF_INJECTED) == 0;

            // Track physical modifiers only when both suppression and LL hotkey are active
            if is_physical && (mode & (MODE_SUPPRESS | MODE_GP_HOTKEY)) == (MODE_SUPPRESS | MODE_GP_HOTKEY) {
                track_physical_modifier(vk_code, is_down, is_up);
            }

            // 0. Global Gamepad Mode toggle hotkey (LL path when RegisterHotKey isn't active)
            if is_physical && (mode & MODE_GP_HOTKEY) != 0 {
                let hk_vk = GP_HOTKEY_VK.load(Ordering::Relaxed);
                if hk_vk != 0 && vk_code == hk_vk {
                    if is_down {
                        let req_mods = GP_HOTKEY_MODS.load(Ordering::Relaxed);
                        if current_modifier_mask() == req_mods {
                            if !GP_HOTKEY_HELD.swap(true, Ordering::Relaxed) {
                                let hwnd = MAIN_HWND.load(Ordering::Relaxed) as usize;
                                if hwnd != 0 {
                                    PostMessageW(hwnd as *mut c_void, WM_APP_GP_HOTKEY, 0, 0);
                                }
                            }
                            return 1;
                        }
                    } else if is_up && GP_HOTKEY_HELD.swap(false, Ordering::Relaxed) {
                        return 1;
                    }
                }
            }

            // 1. Gamepad Mode key suppression (only physical non-injected keys)
            if (mode & MODE_SUPPRESS) != 0 && is_physical && vk_code > 0 && vk_code < 256 {
                let word = (vk_code >> 6) as usize;
                let bit = 1u64 << (vk_code & 63);
                if is_down && (SUPPRESS_VK_BITS[word].load(Ordering::Relaxed) & bit) != 0 {
                    SUPPRESS_DOWN_BITS[word].fetch_or(bit, Ordering::Relaxed);
                    return 1;
                } else if is_up {
                    let prev = SUPPRESS_DOWN_BITS[word].fetch_and(!bit, Ordering::Relaxed);
                    if (prev & bit) != 0 {
                        return 1;
                    }
                }
            }

            // 2. Rotary Knob 2:1 Click Filter
            if (mode & MODE_FILTER) != 0 && is_down {
                let vk0 = VK_SLOT_0.load(Ordering::Relaxed);
                let vk1 = VK_SLOT_1.load(Ordering::Relaxed);
                if vk_code == vk0 && vk0 != 0 {
                    if !(HOTKEYS_ACTIVE.load(Ordering::Relaxed) && vk_to_appcommand(vk_code) != 0)
                        && should_block_slot(&PASS_NEXT_0, &LAST_MS_0, &PASS_NEXT_1)
                    {
                        return 1;
                    }
                } else if vk_code == vk1 && vk1 != 0 {
                    if !(HOTKEYS_ACTIVE.load(Ordering::Relaxed) && vk_to_appcommand(vk_code) != 0)
                        && should_block_slot(&PASS_NEXT_1, &LAST_MS_1, &PASS_NEXT_0)
                    {
                        return 1;
                    }
                }
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param)
    }

    fn mods_to_win32_fs(mods: u32) -> u32 {
        let mut fs = MOD_NOREPEAT;
        if (mods & 1) != 0 {
            fs |= MOD_CONTROL;
        }
        if (mods & 2) != 0 {
            fs |= MOD_SHIFT;
        }
        if (mods & 4) != 0 {
            fs |= MOD_ALT;
        }
        if (mods & 8) != 0 {
            fs |= MOD_WIN;
        }
        fs
    }

    unsafe fn sync_focused_hotkeys(hwnd: *mut c_void) {
        UnregisterHotKey(hwnd, ID_HK_0);
        UnregisterHotKey(hwnd, ID_HK_1);
        UnregisterHotKey(hwnd, ID_HK_GP);

        let mut any = false;
        if FILTER_ACTIVE.load(Ordering::Relaxed) && WINDOW_FOCUSED.load(Ordering::Relaxed) {
            let vk0 = VK_SLOT_0.load(Ordering::Relaxed);
            let vk1 = VK_SLOT_1.load(Ordering::Relaxed);
            if vk_to_appcommand(vk0) != 0 && RegisterHotKey(hwnd, ID_HK_0, 0, vk0) != 0 {
                any = true;
            }
            if vk_to_appcommand(vk1) != 0
                && vk1 != vk0
                && RegisterHotKey(hwnd, ID_HK_1, 0, vk1) != 0
            {
                any = true;
            }
        }
        HOTKEYS_ACTIVE.store(any, Ordering::SeqCst);

        // Use kernel RegisterHotKey for Gamepad toggle hotkey whenever key suppression is OFF
        // so WH_KEYBOARD_LL can stay completely uninstalled during competitive gaming!
        let gp_vk = GP_HOTKEY_VK.load(Ordering::SeqCst);
        let gp_mods = GP_HOTKEY_MODS.load(Ordering::SeqCst);
        let gp_suspended = GP_HOTKEY_SUSPENDED.load(Ordering::SeqCst);
        let suppress = SUPPRESS_ACTIVE.load(Ordering::SeqCst);

        let os_ok = if gp_vk != 0 && !gp_suspended && !suppress {
            RegisterHotKey(hwnd, ID_HK_GP, mods_to_win32_fs(gp_mods), gp_vk) != 0
        } else {
            false
        };
        GP_HOTKEY_OS_REGISTERED.store(os_ok, Ordering::SeqCst);
        sync_ll_hook();
    }

    pub fn post_sync_hotkeys() {
        let hwnd = MAIN_HWND.load(Ordering::Relaxed) as usize;
        if hwnd != 0 {
            unsafe {
                PostMessageW(hwnd as *mut c_void, WM_APP_SYNC_HOTKEYS, 0, 0);
            }
        }
    }

    /// Subclass Gauss's own main HWND to handle focused-only RegisterHotKey for Volume/Media keys
    /// (bypassing WebView2's focused media-key interception with zero flicker) and idle Gamepad hotkey.
    unsafe extern "system" fn appcommand_wndproc(
        hwnd: *mut c_void,
        msg: u32,
        w_param: usize,
        l_param: isize,
    ) -> isize {
        if msg == WM_APP_SYNC_HOTKEYS {
            sync_focused_hotkeys(hwnd);
            return 0;
        }
        if msg == WM_APP_GP_HOTKEY {
            if !GP_HOTKEY_SUSPENDED.load(Ordering::Relaxed) {
                if let Some(app) = APP_HANDLE.get() {
                    crate::on_gamepad_hotkey_pressed(app);
                }
            }
            return 0;
        }
        if msg == WM_HOTKEY {
            let id = w_param as i32;
            if id == ID_HK_GP {
                if !GP_HOTKEY_SUSPENDED.load(Ordering::Relaxed) {
                    if let Some(app) = APP_HANDLE.get() {
                        crate::on_gamepad_hotkey_pressed(app);
                    }
                }
                return 0;
            }
            if FILTER_ACTIVE.load(Ordering::Relaxed) {
                if id == ID_HK_0 {
                    if !should_block_slot(&PASS_NEXT_0, &LAST_MS_0, &PASS_NEXT_1) {
                        let cmd = vk_to_appcommand(VK_SLOT_0.load(Ordering::Relaxed));
                        if cmd != 0 {
                            DefWindowProcW(
                                hwnd,
                                WM_APPCOMMAND,
                                hwnd as usize,
                                ((cmd as usize) << 16) as isize,
                            );
                        }
                    }
                    return 0;
                } else if id == ID_HK_1 {
                    if !should_block_slot(&PASS_NEXT_1, &LAST_MS_1, &PASS_NEXT_0) {
                        let cmd = vk_to_appcommand(VK_SLOT_1.load(Ordering::Relaxed));
                        if cmd != 0 {
                            DefWindowProcW(
                                hwnd,
                                WM_APPCOMMAND,
                                hwnd as usize,
                                ((cmd as usize) << 16) as isize,
                            );
                        }
                    }
                    return 0;
                }
            }
        }
        let orig = ORIG_WNDPROC.load(Ordering::Relaxed);
        if orig != 0 {
            let prev: WndProc = std::mem::transmute(orig as usize);
            CallWindowProcW(prev, hwnd, msg, w_param, l_param)
        } else {
            0
        }
    }

    pub fn subclass_main_window(hwnd_raw: usize) {
        if hwnd_raw == 0 || ORIG_WNDPROC.load(Ordering::SeqCst) != 0 {
            return;
        }
        MAIN_HWND.store(hwnd_raw as u64, Ordering::SeqCst);
        unsafe {
            let prev = SetWindowLongPtrW(
                hwnd_raw as *mut c_void,
                GWLP_WNDPROC,
                appcommand_wndproc as *const () as isize,
            );
            if prev != 0 {
                ORIG_WNDPROC.store(prev as u64, Ordering::SeqCst);
            }
        }
    }
}

pub fn set_suppressed_vks(vks: &[u32]) {
    #[cfg(windows)]
    win_hook::update_suppressed_vks(vks);
    #[cfg(not(windows))]
    let _ = vks;
}

pub fn set_gamepad_hotkey(vk: u32, mods: u32) {
    #[cfg(windows)]
    {
        win_hook::GP_HOTKEY_VK.store(vk, Ordering::SeqCst);
        win_hook::GP_HOTKEY_MODS.store(mods, Ordering::SeqCst);
        win_hook::post_sync_hotkeys();
    }
    #[cfg(not(windows))]
    let _ = (vk, mods);
}

pub fn set_gamepad_hotkey_suspended(suspended: bool) {
    #[cfg(windows)]
    {
        win_hook::GP_HOTKEY_SUSPENDED.store(suspended, Ordering::SeqCst);
        win_hook::recompute_mode_mask();
        win_hook::post_sync_hotkeys();
    }
    #[cfg(not(windows))]
    let _ = suspended;
}

impl KnobFilterState {
    /// Must be called once from Tauri `.setup(...)` on the main Win32 UI thread.
    /// Subclasses the main HWND for RegisterHotKey dispatch; WH_KEYBOARD_LL is NOT installed
    /// until a feature actually needs it (zero OS hook overhead when idle).
    pub fn install_on_main_thread(&self, app: AppHandle, main_hwnd: usize) {
        #[cfg(windows)]
        {
            let _ = win_hook::APP_HANDLE.set(app);
            win_hook::subclass_main_window(main_hwnd);
            win_hook::post_sync_hotkeys();
        }
        #[cfg(not(windows))]
        {
            let _ = (app, main_hwnd);
        }
    }

    pub fn set_focused(&self, focused: bool) {
        #[cfg(windows)]
        {
            win_hook::WINDOW_FOCUSED.store(focused, Ordering::SeqCst);
            win_hook::post_sync_hotkeys();
        }
        #[cfg(not(windows))]
        {
            let _ = focused;
        }
    }

    pub fn set_has_knob(&self, has_knob: bool) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.has_knob = has_knob;
            #[cfg(windows)]
            {
                let active = guard.enabled && has_knob;
                win_hook::FILTER_ACTIVE.store(active, Ordering::SeqCst);
                if !active {
                    win_hook::reset_parity();
                }
                win_hook::sync_ll_hook();
                win_hook::post_sync_hotkeys();
            }
        }
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.enabled = false;
            #[cfg(windows)]
            {
                win_hook::FILTER_ACTIVE.store(false, Ordering::SeqCst);
                win_hook::WINDOW_FOCUSED.store(false, Ordering::SeqCst);
                win_hook::GP_HOTKEY_VK.store(0, Ordering::SeqCst);
                win_hook::GP_HOTKEY_MODS.store(0, Ordering::SeqCst);
                win_hook::update_suppressed_vks(&[]);
                win_hook::reset_parity();
                win_hook::post_sync_hotkeys();
                win_hook::sync_ll_hook();
            }
        }
    }

    pub fn configure(
        &self,
        enabled: bool,
        vks: Vec<u32>,
        reset_window_ms: u32,
    ) -> Result<KnobFilterStats, String> {
        let clean_vks: Vec<u32> = vks.into_iter().filter(|&v| v > 0 && v < 256).take(2).collect();
        let clamped_ms = if reset_window_ms == 0 {
            0
        } else {
            reset_window_ms.clamp(80, 5000)
        };
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Knob filter lock poisoned".to_string())?;

        #[cfg(windows)]
        {
            let vk0 = clean_vks.first().copied().unwrap_or(0);
            let vk1 = clean_vks.get(1).copied().unwrap_or(0);
            win_hook::VK_SLOT_0.store(vk0, Ordering::SeqCst);
            win_hook::VK_SLOT_1.store(vk1, Ordering::SeqCst);
            win_hook::RESET_WINDOW_MS.store(clamped_ms, Ordering::SeqCst);
            win_hook::reset_parity();
            win_hook::FILTER_ACTIVE.store(enabled && guard.has_knob, Ordering::SeqCst);
            win_hook::sync_ll_hook();
            win_hook::post_sync_hotkeys();
        }

        guard.enabled = enabled;
        guard.tracked_vks = clean_vks;
        guard.reset_window_ms = clamped_ms;

        #[cfg(windows)]
        let (hook_installed, hook_error, passed_count, filtered_count) = {
            let (inst, err) = win_hook::hook_status();
            (
                inst,
                err,
                win_hook::PASSED_COUNT.load(Ordering::Relaxed),
                win_hook::FILTERED_COUNT.load(Ordering::Relaxed),
            )
        };
        #[cfg(not(windows))]
        let (hook_installed, hook_error, passed_count, filtered_count) = (false, None, 0, 0);

        Ok(KnobFilterStats {
            enabled: guard.enabled,
            hook_installed,
            hook_error,
            passed_count,
            filtered_count,
            tracked_vks: guard.tracked_vks.clone(),
            reset_window_ms: guard.reset_window_ms,
        })
    }

    pub fn reset_counts(&self) {
        #[cfg(windows)]
        {
            win_hook::PASSED_COUNT.store(0, Ordering::SeqCst);
            win_hook::FILTERED_COUNT.store(0, Ordering::SeqCst);
            win_hook::reset_parity();
        }
    }

    pub fn stats(&self) -> KnobFilterStats {
        let guard = self.inner.lock().ok();
        #[cfg(windows)]
        let (hook_installed, hook_error, passed_count, filtered_count) = {
            let (inst, err) = win_hook::hook_status();
            (
                inst,
                err,
                win_hook::PASSED_COUNT.load(Ordering::Relaxed),
                win_hook::FILTERED_COUNT.load(Ordering::Relaxed),
            )
        };
        #[cfg(not(windows))]
        let (hook_installed, hook_error, passed_count, filtered_count) = (false, None, 0, 0);

        if let Some(g) = guard {
            KnobFilterStats {
                enabled: g.enabled,
                hook_installed,
                hook_error,
                passed_count,
                filtered_count,
                tracked_vks: g.tracked_vks.clone(),
                reset_window_ms: g.reset_window_ms,
            }
        } else {
            KnobFilterStats {
                enabled: false,
                hook_installed: false,
                hook_error: None,
                passed_count,
                filtered_count,
                tracked_vks: vec![],
                reset_window_ms: 0,
            }
        }
    }
}
