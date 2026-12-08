use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::Mutex;

pub const WM_APP_GP_HOTKEY: u32 = 0x8003;

#[derive(Clone, Serialize)]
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

    const VK_VOLUME_DOWN: u32 = 0xAE;
    const VK_VOLUME_UP: u32 = 0xAF;

    type HookProc = unsafe extern "system" fn(i32, usize, isize) -> isize;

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
        fn PostMessageW(hwnd: *mut c_void, msg: u32, w_param: usize, l_param: isize) -> i32;
        fn GetAsyncKeyState(v_key: i32) -> i16;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(lp_module_name: *const u16) -> *mut c_void;
        fn GetLastError() -> u32;
        fn GetTickCount64() -> u64;
    }

    pub static FILTER_ACTIVE: AtomicBool = AtomicBool::new(false);
    pub static RESET_WINDOW_MS: AtomicU32 = AtomicU32::new(0);
    pub static PASSED_COUNT: AtomicU64 = AtomicU64::new(0);
    pub static FILTERED_COUNT: AtomicU64 = AtomicU64::new(0);
    static TARGET_HWND: AtomicU64 = AtomicU64::new(0);

    pub static GP_HOTKEY_VK: AtomicU32 = AtomicU32::new(0);
    pub static GP_HOTKEY_MODS: AtomicU32 = AtomicU32::new(0);
    pub static GP_HOTKEY_SUSPENDED: AtomicBool = AtomicBool::new(false);
    static GP_HOTKEY_HELD: AtomicBool = AtomicBool::new(false);
    static PHYS_MOD_BITS: AtomicU32 = AtomicU32::new(0);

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
    static PASS_NEXT_0: AtomicBool = AtomicBool::new(false);
    static LAST_MS_0: AtomicU64 = AtomicU64::new(0);
    static PASS_NEXT_1: AtomicBool = AtomicBool::new(false);
    static LAST_MS_1: AtomicU64 = AtomicU64::new(0);

    #[repr(C)]
    struct KbdLlHookStruct {
        vk_code: u32,
        scan_code: u32,
        flags: u32,
        time: u32,
        extra_info: usize,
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

    fn should_block_slot(
        pass_next: &AtomicBool,
        last_ms: &AtomicU64,
        other_pass_next: &AtomicBool,
    ) -> bool {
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
            pass_next.store(true, Ordering::Relaxed);
            FILTERED_COUNT.fetch_add(1, Ordering::Relaxed);
            true
        } else {
            pass_next.store(false, Ordering::Relaxed);
            PASSED_COUNT.fetch_add(1, Ordering::Relaxed);
            false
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
            0x5B => 1u32 << 6,
            0x5C => 1u32 << 7,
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

    unsafe extern "system" fn keyboard_proc(code: i32, w_param: usize, l_param: isize) -> isize {
        if code >= 0 && l_param != 0 {
            let kb = &*(l_param as *const KbdLlHookStruct);
            let vk_code = kb.vk_code;
            let is_down = w_param == WM_KEYDOWN || w_param == WM_SYSKEYDOWN;
            let is_up = w_param == WM_KEYUP || w_param == WM_SYSKEYUP;

            if (kb.flags & LLKHF_INJECTED) == 0 {
                track_physical_modifier(vk_code, is_down, is_up);
            }

            // 0. Global Gamepad toggle hotkey
            if (kb.flags & LLKHF_INJECTED) == 0 && !GP_HOTKEY_SUSPENDED.load(Ordering::Relaxed) {
                let hk_vk = GP_HOTKEY_VK.load(Ordering::Relaxed);
                if hk_vk != 0 && vk_code == hk_vk {
                    if is_down {
                        let req_mods = GP_HOTKEY_MODS.load(Ordering::Relaxed);
                        if current_modifier_mask() == req_mods {
                            if !GP_HOTKEY_HELD.swap(true, Ordering::Relaxed) {
                                let hwnd = TARGET_HWND.load(Ordering::Relaxed) as usize;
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

            // 1. Gamepad Mode keyboard key suppression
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

            // 2. Rotary knob 2:1 click filter
            if FILTER_ACTIVE.load(Ordering::Relaxed) && is_down {
                let s0 = VK_SLOT_0.load(Ordering::Relaxed);
                let s1 = VK_SLOT_1.load(Ordering::Relaxed);
                if s0 != 0 && vk_code == s0 {
                    if should_block_slot(&PASS_NEXT_0, &LAST_MS_0, &PASS_NEXT_1) {
                        return 1;
                    }
                } else if s1 != 0 && vk_code == s1 {
                    if should_block_slot(&PASS_NEXT_1, &LAST_MS_1, &PASS_NEXT_0) {
                        return 1;
                    }
                }
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param)
    }

    pub fn install_on_ui_thread(hwnd_raw: usize) -> Result<usize, String> {
        TARGET_HWND.store(hwnd_raw as u64, Ordering::SeqCst);
        unsafe {
            let hmod = GetModuleHandleW(std::ptr::null());
            let h = SetWindowsHookExW(WH_KEYBOARD_LL, keyboard_proc, hmod, 0);
            if h.is_null() {
                let err = GetLastError();
                return Err(format!(
                    "SetWindowsHookExW(WH_KEYBOARD_LL) failed (Win32 error {err})"
                ));
            }
            Ok(h as usize)
        }
    }

    pub fn uninstall(kbd_hook_raw: usize) {
        if kbd_hook_raw != 0 {
            unsafe {
                UnhookWindowsHookEx(kbd_hook_raw as *mut c_void);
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
    pub fn install_on_main_thread(&self, hwnd_raw: usize) {
        #[cfg(windows)]
        {
            if let Ok(mut guard) = self.inner.lock() {
                if guard.kbd_hook_raw != 0 {
                    return;
                }
                match win_hook::install_on_ui_thread(hwnd_raw) {
                    Ok(h) => {
                        guard.kbd_hook_raw = h;
                        guard.hook_installed = true;
                        guard.hook_error = None;
                    }
                    Err(e) => {
                        guard.hook_installed = false;
                        guard.hook_error = Some(e);
                    }
                }
            }
        }
        #[cfg(not(windows))]
        let _ = hwnd_raw;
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
            }
        }
    }

    pub fn configure(&self, enabled: bool, vks: Vec<u32>, reset_window_ms: u32) -> KnobFilterStats {
        let clean_vks: Vec<u32> = vks.into_iter().filter(|&v| v > 0 && v < 256).take(2).collect();
        let clamped_win = if reset_window_ms == 0 {
            0
        } else {
            reset_window_ms.clamp(80, 5000)
        };

        if let Ok(mut guard) = self.inner.lock() {
            guard.enabled = enabled;
            guard.tracked_vks = clean_vks.clone();
            guard.reset_window_ms = clamped_win;

            #[cfg(windows)]
            {
                win_hook::VK_SLOT_0.store(clean_vks.first().copied().unwrap_or(0), Ordering::SeqCst);
                win_hook::VK_SLOT_1.store(clean_vks.get(1).copied().unwrap_or(0), Ordering::SeqCst);
                win_hook::RESET_WINDOW_MS.store(clamped_win, Ordering::SeqCst);
                win_hook::reset_parity();
                win_hook::FILTER_ACTIVE.store(enabled && guard.has_knob, Ordering::SeqCst);
            }

            KnobFilterStats {
                enabled: guard.enabled,
                hook_installed: guard.hook_installed,
                hook_error: guard.hook_error.clone(),
                passed_count: Self::passed_count(),
                filtered_count: Self::filtered_count(),
                tracked_vks: guard.tracked_vks.clone(),
                reset_window_ms: guard.reset_window_ms,
            }
        } else {
            self.stats()
        }
    }

    pub fn stats(&self) -> KnobFilterStats {
        if let Ok(guard) = self.inner.lock() {
            KnobFilterStats {
                enabled: guard.enabled,
                hook_installed: guard.hook_installed,
                hook_error: guard.hook_error.clone(),
                passed_count: Self::passed_count(),
                filtered_count: Self::filtered_count(),
                tracked_vks: guard.tracked_vks.clone(),
                reset_window_ms: guard.reset_window_ms,
            }
        } else {
            KnobFilterStats {
                enabled: false,
                hook_installed: false,
                hook_error: Some("Lock poisoned".to_string()),
                passed_count: 0,
                filtered_count: 0,
                tracked_vks: Vec::new(),
                reset_window_ms: 0,
            }
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.inner.lock().map(|g| g.enabled).unwrap_or(false)
    }

    pub fn reset_counts(&self) {
        #[cfg(windows)]
        {
            win_hook::PASSED_COUNT.store(0, Ordering::SeqCst);
            win_hook::FILTERED_COUNT.store(0, Ordering::SeqCst);
            win_hook::reset_parity();
        }
    }

    pub fn stop(&self) {
        #[cfg(windows)]
        {
            win_hook::FILTER_ACTIVE.store(false, Ordering::SeqCst);
            win_hook::update_suppressed_vks(&[]);
            win_hook::GP_HOTKEY_VK.store(0, Ordering::SeqCst);
            if let Ok(mut guard) = self.inner.lock() {
                win_hook::uninstall(guard.kbd_hook_raw);
                guard.kbd_hook_raw = 0;
                guard.hook_installed = false;
            }
        }
    }

    fn passed_count() -> u64 {
        #[cfg(windows)]
        {
            win_hook::PASSED_COUNT.load(Ordering::Relaxed)
        }
        #[cfg(not(windows))]
        {
            0
        }
    }

    fn filtered_count() -> u64 {
        #[cfg(windows)]
        {
            win_hook::FILTERED_COUNT.load(Ordering::Relaxed)
        }
        #[cfg(not(windows))]
        {
            0
        }
    }
}
