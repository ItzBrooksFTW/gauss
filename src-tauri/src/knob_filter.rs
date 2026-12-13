use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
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
    hook_installed: bool,
    hook_error: Option<String>,
    tracked_vks: Vec<u32>,
    reset_window_ms: u32,
    #[cfg(windows)]
    kbd_hook_raw: usize,
}

impl Default for KnobFilterInner {
    fn default() -> Self {
        Self {
            enabled: false,
            has_knob: true,
            hook_installed: false,
            hook_error: None,
            tracked_vks: Vec::new(),
            reset_window_ms: 0,
            #[cfg(windows)]
            kbd_hook_raw: 0,
        }
    }
}

#[cfg(windows)]
mod win_hook {
    use super::*;
    use std::ffi::c_void;

    const WH_KEYBOARD_LL: i32 = 13;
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

    type HookProc = unsafe extern "system" fn(i32, usize, isize) -> isize;
    type WndProc = unsafe extern "system" fn(*mut c_void, u32, usize, isize) -> isize;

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
        fn RegisterHotKey(hwnd: *mut c_void, id: i32, fs_modifiers: u32, vk: u32) -> i32;
        fn UnregisterHotKey(hwnd: *mut c_void, id: i32) -> i32;
        fn GetAsyncKeyState(v_key: i32) -> i16;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(lp_module_name: *const u16) -> *mut c_void;
        fn GetLastError() -> u32;
        fn GetTickCount64() -> u64;
    }

    // Lock-free shared hook state (installed directly on Tauri's main Win32 UI thread)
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
    static GP_HOTKEY_HELD: AtomicBool = AtomicBool::new(false);
    // Physical modifier tracking (survives key suppression when LCtrl/LShift/LAlt is bound to Gamepad!)
    // Bits: 0=LCtrl, 1=RCtrl, 2=LShift, 3=RShift, 4=LAlt, 5=RAlt, 6=LWin, 7=RWin
    static PHYS_MOD_BITS: AtomicU32 = AtomicU32::new(0);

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

    #[repr(C)]
    struct KbdLlHookStruct {
        vk_code: u32,
        scan_code: u32,
        flags: u32,
        time: u32,
        extra_info: usize,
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
    }

    pub static VK_SLOT_0: AtomicU32 = AtomicU32::new(VK_VOLUME_DOWN);
    pub static VK_SLOT_1: AtomicU32 = AtomicU32::new(VK_VOLUME_UP);

    // Per-direction 2:1 state: false = next pulse is 1st (in-between, BLOCK), true = 2nd (detent click, PASS)
    static PASS_NEXT_0: AtomicBool = AtomicBool::new(false);
    static LAST_MS_0: AtomicU64 = AtomicU64::new(0);

    static PASS_NEXT_1: AtomicBool = AtomicBool::new(false);
    static LAST_MS_1: AtomicU64 = AtomicU64::new(0);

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
    fn track_physical_modifier(vk_code: u32, is_down: bool, is_up: bool) {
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
            PHYS_MOD_BITS.fetch_or(bit, Ordering::Relaxed);
        } else if is_up {
            PHYS_MOD_BITS.fetch_and(!bit, Ordering::Relaxed);
        }
    }

    #[inline]
    unsafe fn current_modifier_mask() -> u32 {
        let phys = PHYS_MOD_BITS.load(Ordering::Relaxed);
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

    // Matches direct Win32 WH_KEYBOARD_LL filtering on the main GUI thread:
    // 0) Global Gamepad toggle hotkey (works in-game, desktop, and tray; swallows press cleanly)
    // 1) Optional Gamepad Mode key suppression (blocks mapped keys without touching keyboard profiles)
    // 2) Rotary knob 2:1 click filter (blocks 1st in-between press, passes 2nd detent click press)
    unsafe extern "system" fn keyboard_proc(code: i32, w_param: usize, l_param: isize) -> isize {
        if code >= 0 && l_param != 0 {
            let kb = &*(l_param as *const KbdLlHookStruct);
            let vk_code = kb.vk_code;
            let is_down = w_param == WM_KEYDOWN || w_param == WM_SYSKEYDOWN;
            let is_up = w_param == WM_KEYUP || w_param == WM_SYSKEYUP;

            // Always track physical modifier keys BEFORE suppression so combos like Ctrl+Alt+G
            // still fire even when LCtrl/LShift/LAlt is bound and suppressed by Gamepad Mode.
            if (kb.flags & LLKHF_INJECTED) == 0 {
                track_physical_modifier(vk_code, is_down, is_up);
            }

            // 0. Global Gamepad Mode toggle hotkey
            if (kb.flags & LLKHF_INJECTED) == 0 && !GP_HOTKEY_SUSPENDED.load(Ordering::Relaxed) {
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
            if SUPPRESS_ACTIVE.load(Ordering::Relaxed)
                && (kb.flags & LLKHF_INJECTED) == 0
                && vk_code > 0
                && vk_code < 256
            {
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
            if FILTER_ACTIVE.load(Ordering::Relaxed)
                && (w_param == WM_KEYDOWN || w_param == WM_SYSKEYDOWN)
            {
                // When Gauss itself is focused and RegisterHotKey owns AppCommand VKs, avoid double-counting
                if !(HOTKEYS_ACTIVE.load(Ordering::Relaxed) && vk_to_appcommand(vk_code) != 0) {
                    let vk0 = VK_SLOT_0.load(Ordering::Relaxed);
                    let vk1 = VK_SLOT_1.load(Ordering::Relaxed);
                    if vk0 != 0 && vk_code == vk0 {
                        if should_block_slot(&PASS_NEXT_0, &LAST_MS_0, &PASS_NEXT_1) {
                            return 1;
                        }
                    } else if vk1 != 0 && vk_code == vk1 {
                        if should_block_slot(&PASS_NEXT_1, &LAST_MS_1, &PASS_NEXT_0) {
                            return 1;
                        }
                    }
                }
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param)
    }

    unsafe fn sync_focused_hotkeys(hwnd: *mut c_void) {
        UnregisterHotKey(hwnd, ID_HK_0);
        UnregisterHotKey(hwnd, ID_HK_1);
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
    /// (bypassing WebView2's focused media-key interception with zero flicker).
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
            if let Some(app) = APP_HANDLE.get() {
                crate::on_gamepad_hotkey_pressed(app);
            }
            return 0;
        }
        if msg == WM_HOTKEY && FILTER_ACTIVE.load(Ordering::Relaxed) {
            let id = w_param as i32;
            if id == ID_HK_0 {
                if !should_block_slot(&PASS_NEXT_0, &LAST_MS_0, &PASS_NEXT_1) {
                    let cmd = vk_to_appcommand(VK_SLOT_0.load(Ordering::Relaxed));
                    if cmd != 0 {
                        DefWindowProcW(hwnd, WM_APPCOMMAND, hwnd as usize, ((cmd as usize) << 16) as isize);
                    }
                }
                return 0;
            } else if id == ID_HK_1 {
                if !should_block_slot(&PASS_NEXT_1, &LAST_MS_1, &PASS_NEXT_0) {
                    let cmd = vk_to_appcommand(VK_SLOT_1.load(Ordering::Relaxed));
                    if cmd != 0 {
                        DefWindowProcW(hwnd, WM_APPCOMMAND, hwnd as usize, ((cmd as usize) << 16) as isize);
                    }
                }
                return 0;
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

    pub fn install_main_thread_hook() -> Result<usize, String> {
        unsafe {
            let hmod = GetModuleHandleW(std::ptr::null());
            let hook = SetWindowsHookExW(WH_KEYBOARD_LL, keyboard_proc, hmod, 0);
            if hook.is_null() {
                let err = GetLastError();
                return Err(format!(
                    "Failed to install low-level keyboard hook (Win32 error {err})"
                ));
            }
            Ok(hook as usize)
        }
    }

    pub fn uninstall_hook(hook_raw: usize) {
        if hook_raw != 0 {
            unsafe {
                UnhookWindowsHookEx(hook_raw as *mut c_void);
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
    }
    #[cfg(not(windows))]
    let _ = (vk, mods);
}

pub fn set_gamepad_hotkey_suspended(suspended: bool) {
    #[cfg(windows)]
    win_hook::GP_HOTKEY_SUSPENDED.store(suspended, Ordering::SeqCst);
    #[cfg(not(windows))]
    let _ = suspended;
}

impl KnobFilterState {
    /// Must be called once from Tauri `.setup(...)` on the main Win32 UI thread.
    pub fn install_on_main_thread(&self, app: AppHandle, main_hwnd: usize) {
        #[cfg(windows)]
        let _ = win_hook::APP_HANDLE.set(app);
        #[cfg(not(windows))]
        let _ = app;
        if let Ok(mut guard) = self.inner.lock() {
            #[cfg(windows)]
            {
                win_hook::subclass_main_window(main_hwnd);
                if guard.kbd_hook_raw != 0 {
                    return;
                }
                match win_hook::install_main_thread_hook() {
                    Ok(raw) => {
                        guard.kbd_hook_raw = raw;
                        guard.hook_installed = true;
                        guard.hook_error = None;
                    }
                    Err(e) => {
                        guard.hook_installed = false;
                        guard.hook_error = Some(e);
                    }
                }
            }
            #[cfg(not(windows))]
            {
                let _ = main_hwnd;
            }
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
                let active = guard.enabled && has_knob && guard.hook_installed;
                win_hook::FILTER_ACTIVE.store(active, Ordering::SeqCst);
                if !active {
                    win_hook::reset_parity();
                }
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
                win_hook::update_suppressed_vks(&[]);
                win_hook::GP_HOTKEY_VK.store(0, Ordering::SeqCst);
                win_hook::GP_HOTKEY_MODS.store(0, Ordering::SeqCst);
                win_hook::post_sync_hotkeys();
                win_hook::reset_parity();
                if guard.kbd_hook_raw != 0 {
                    win_hook::uninstall_hook(guard.kbd_hook_raw);
                    guard.kbd_hook_raw = 0;
                    guard.hook_installed = false;
                }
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
            win_hook::FILTER_ACTIVE.store(
                enabled && guard.has_knob && guard.hook_installed,
                Ordering::SeqCst,
            );
            win_hook::post_sync_hotkeys();
        }

        guard.enabled = enabled;
        guard.tracked_vks = clean_vks;
        guard.reset_window_ms = clamped_ms;

        #[cfg(windows)]
        let (passed_count, filtered_count) = (
            win_hook::PASSED_COUNT.load(Ordering::Relaxed),
            win_hook::FILTERED_COUNT.load(Ordering::Relaxed),
        );
        #[cfg(not(windows))]
        let (passed_count, filtered_count) = (0, 0);

        Ok(KnobFilterStats {
            enabled: guard.enabled,
            hook_installed: guard.hook_installed,
            hook_error: guard.hook_error.clone(),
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
        let (passed_count, filtered_count) = (
            win_hook::PASSED_COUNT.load(Ordering::Relaxed),
            win_hook::FILTERED_COUNT.load(Ordering::Relaxed),
        );
        #[cfg(not(windows))]
        let (passed_count, filtered_count) = (0, 0);

        if let Some(g) = guard {
            KnobFilterStats {
                enabled: g.enabled,
                hook_installed: g.hook_installed,
                hook_error: g.hook_error.clone(),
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
