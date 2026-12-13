//! Custom dark Gauss tray popup for Gauss Desktop.
//! Pure Win32 + GDI+ (anti-aliased rounded cards & switches) + GDI ClearType text — zero WebView2.
//! Matches TrayMenu.tsx visually and uses WS_EX_NOACTIVATE so the Windows 11 tray overflow flyout stays open.

use crate::updater::{UpdatePhase, UpdateSnapshot};
use crate::TraySnapshot;
use std::ffi::c_void;
use std::mem::{size_of, zeroed};
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::Mutex;

pub const ID_OPEN_MAIN: usize = 2001;
pub const ID_PROFILE_0: usize = 2010;
pub const ID_PROFILE_3: usize = 2013;
pub const ID_TOGGLE_KNOB: usize = 2020;
pub const ID_TOGGLE_GAMEPAD: usize = 2021;
pub const ID_INSTALL_UPDATE: usize = 2030;
pub const ID_QUIT: usize = 2099;

#[cfg(windows)]
mod win_popup {
    use super::*;

    const WM_COMMAND: u32 = 0x0111;
    const WM_PAINT: u32 = 0x000F;
    const WM_ERASEBKGND: u32 = 0x0014;
    const WM_SETCURSOR: u32 = 0x0020;
    const WM_MOUSEACTIVATE: u32 = 0x0021;
    const IDC_ARROW: usize = 32512;
    const IDC_HAND: usize = 32649;
    const WM_TIMER: u32 = 0x0113;
    const WM_MOUSEMOVE: u32 = 0x0200;
    const WM_LBUTTONUP: u32 = 0x0202;
    const WM_MOUSELEAVE: u32 = 0x02A3;
    const WM_DPICHANGED: u32 = 0x02E0;
    const WM_APP_POPUP_REFRESH: u32 = 0x8021;
    const MA_NOACTIVATE: isize = 3;

    const WS_POPUP: u32 = 0x8000_0000;
    const WS_EX_TOPMOST: u32 = 0x0000_0008;
    const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
    const WS_EX_NOACTIVATE: u32 = 0x0800_0000;
    const SW_HIDE: i32 = 0;
    const HWND_TOPMOST: isize = -1;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_SHOWWINDOW: u32 = 0x0040;
    const MONITOR_DEFAULTTONEAREST: u32 = 2;
    const TME_LEAVE: u32 = 0x0000_0002;
    const TIMER_ID: usize = 0x6A56;
    const CS_DROPSHADOW: usize = 0x0002_0000;
    const GCL_STYLE: i32 = -26;
    const SRCCOPY: u32 = 0x00CC_0020;
    const DI_NORMAL: u32 = 0x0003;

    const VK_LBUTTON: i32 = 0x01;
    const VK_RBUTTON: i32 = 0x02;
    const VK_MBUTTON: i32 = 0x04;
    const VK_ESCAPE: i32 = 0x1B;

    const TRANSPARENT_BK: i32 = 1;
    const CLEARTYPE_QUALITY: u32 = 5;
    const DT_LEFT: u32 = 0x0000;
    const DT_CENTER: u32 = 0x0001;
    const DT_RIGHT: u32 = 0x0002;
    const DT_VCENTER: u32 = 0x0004;
    const DT_SINGLELINE: u32 = 0x0020;
    const DT_NOPREFIX: u32 = 0x0800;
    const DT_END_ELLIPSIS: u32 = 0x8000;

    // Logical layout @ 96 DPI (mirrors TrayMenu.tsx proportions)
    const W: f32 = 286.0;
    const H_BASE: f32 = 344.0;
    const KNOB_CARD_H: f32 = 64.0;
    const UPDATE_EXTRA_H: f32 = 64.0;
    const BTN_Y_BASE: f32 = 294.0;
    const QUIT_W: f32 = 94.0;

    const GLYPH_KNOB: &str = "\u{E767}"; // Volume / Knob
    const GLYPH_GAMEPAD: &str = "\u{E7FC}"; // Gamepad
    const GLYPH_DOWNLOAD: &str = "\u{E896}"; // Download
    const GLYPH_APP: &str = "\u{E737}"; // AppWindow
    const GLYPH_POWER: &str = "\u{E7E8}"; // PowerButton

    static ICON_BYTES: &[u8] = include_bytes!("../icons/icon.ico");

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    struct SizeW {
        cx: i32,
        cy: i32,
    }

    #[repr(C)]
    struct PaintStruct {
        hdc: *mut c_void,
        f_erase: i32,
        rc_paint: Rect,
        f_restore: i32,
        f_inc_update: i32,
        rgb_reserved: [u8; 32],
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
    struct TrackMouseEventS {
        cb_size: u32,
        dw_flags: u32,
        hwnd_track: *mut c_void,
        dw_hover_time: u32,
    }

    #[repr(C)]
    struct MonitorInfo {
        cb_size: u32,
        rc_monitor: Rect,
        rc_work: Rect,
        dw_flags: u32,
    }

    #[repr(C)]
    struct GdiplusStartupInput {
        version: u32,
        debug_cb: *mut c_void,
        suppress_bg_thread: i32,
        suppress_codecs: i32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(name: *const u16) -> *mut c_void;
        fn LoadLibraryW(name: *const u16) -> *mut c_void;
        fn GetProcAddress(hmodule: *mut c_void, name: *const u8) -> *mut c_void;
        fn GetTickCount64() -> u64;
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
        fn ShowWindow(hwnd: *mut c_void, cmd: i32) -> i32;
        fn SetWindowPos(
            hwnd: *mut c_void,
            after: *mut c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
        fn InvalidateRect(hwnd: *mut c_void, rect: *const Rect, erase: i32) -> i32;
        fn BeginPaint(hwnd: *mut c_void, ps: *mut PaintStruct) -> *mut c_void;
        fn EndPaint(hwnd: *mut c_void, ps: *const PaintStruct) -> i32;
        fn GetClientRect(hwnd: *mut c_void, rect: *mut Rect) -> i32;
        fn GetWindowRect(hwnd: *mut c_void, rect: *mut Rect) -> i32;
        fn FillRect(hdc: *mut c_void, rect: *const Rect, brush: *mut c_void) -> i32;
        fn DrawTextW(hdc: *mut c_void, text: *const u16, cch: i32, rect: *mut Rect, fmt: u32) -> i32;
        fn PostMessageW(hwnd: *mut c_void, msg: u32, w: usize, l: isize) -> i32;
        fn GetCursorPos(pt: *mut Point) -> i32;
        fn GetAsyncKeyState(vk: i32) -> i16;
        fn SetTimer(hwnd: *mut c_void, id: usize, ms: u32, func: *mut c_void) -> usize;
        fn KillTimer(hwnd: *mut c_void, id: usize) -> i32;
        fn TrackMouseEvent(tme: *mut TrackMouseEventS) -> i32;
        fn MonitorFromPoint(pt: Point, flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(mon: *mut c_void, info: *mut MonitorInfo) -> i32;
        fn SetWindowRgn(hwnd: *mut c_void, rgn: *mut c_void, redraw: i32) -> i32;
        fn LoadCursorW(inst: *mut c_void, name: *const u16) -> *mut c_void;
        fn SetCursor(hcursor: *mut c_void) -> *mut c_void;
        fn GetClassLongPtrW(hwnd: *mut c_void, index: i32) -> usize;
        fn SetClassLongPtrW(hwnd: *mut c_void, index: i32, value: usize) -> usize;
        fn CreateIconFromResourceEx(
            presbits: *const u8,
            dw_res_size: u32,
            f_icon: i32,
            dw_ver: u32,
            cx_desired: i32,
            cy_desired: i32,
            flags: u32,
        ) -> *mut c_void;
        fn DrawIconEx(
            hdc: *mut c_void,
            x: i32,
            y: i32,
            icon: *mut c_void,
            cx: i32,
            cy: i32,
            step: u32,
            brush: *mut c_void,
            flags: u32,
        ) -> i32;
        fn DestroyIcon(icon: *mut c_void) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn CreateCompatibleDC(hdc: *mut c_void) -> *mut c_void;
        fn CreateCompatibleBitmap(hdc: *mut c_void, w: i32, h: i32) -> *mut c_void;
        fn DeleteDC(hdc: *mut c_void) -> i32;
        fn BitBlt(
            dst: *mut c_void,
            x: i32,
            y: i32,
            w: i32,
            h: i32,
            src: *mut c_void,
            sx: i32,
            sy: i32,
            rop: u32,
        ) -> i32;
        fn SelectObject(hdc: *mut c_void, obj: *mut c_void) -> *mut c_void;
        fn DeleteObject(obj: *mut c_void) -> i32;
        fn CreateSolidBrush(color: u32) -> *mut c_void;
        fn SetBkMode(hdc: *mut c_void, mode: i32) -> i32;
        fn SetTextColor(hdc: *mut c_void, color: u32) -> u32;
        fn CreateRoundRectRgn(x1: i32, y1: i32, x2: i32, y2: i32, w: i32, h: i32) -> *mut c_void;
        fn GetTextExtentPoint32W(hdc: *mut c_void, s: *const u16, c: i32, size: *mut SizeW) -> i32;
        fn CreateFontW(
            height: i32,
            width: i32,
            esc: i32,
            orient: i32,
            weight: i32,
            italic: u32,
            underline: u32,
            strike: u32,
            charset: u32,
            out_prec: u32,
            clip_prec: u32,
            quality: u32,
            pitch_family: u32,
            face: *const u16,
        ) -> *mut c_void;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: *mut c_void,
            attr: u32,
            val: *const c_void,
            size: u32,
        ) -> i32;
    }

    #[link(name = "gdiplus")]
    extern "system" {
        fn GdiplusStartup(
            token: *mut usize,
            input: *const GdiplusStartupInput,
            output: *mut c_void,
        ) -> i32;
        fn GdipCreateFromHDC(hdc: *mut c_void, g: *mut *mut c_void) -> i32;
        fn GdipDeleteGraphics(g: *mut c_void) -> i32;
        fn GdipSetSmoothingMode(g: *mut c_void, mode: i32) -> i32;
        fn GdipSetPixelOffsetMode(g: *mut c_void, mode: i32) -> i32;
        fn GdipCreateSolidFill(color: u32, brush: *mut *mut c_void) -> i32;
        fn GdipDeleteBrush(brush: *mut c_void) -> i32;
        fn GdipCreatePen1(color: u32, width: f32, unit: i32, pen: *mut *mut c_void) -> i32;
        fn GdipDeletePen(pen: *mut c_void) -> i32;
        fn GdipCreatePath(fill_mode: i32, path: *mut *mut c_void) -> i32;
        fn GdipDeletePath(path: *mut c_void) -> i32;
        fn GdipAddPathArc(
            path: *mut c_void,
            x: f32,
            y: f32,
            w: f32,
            h: f32,
            start: f32,
            sweep: f32,
        ) -> i32;
        fn GdipClosePathFigure(path: *mut c_void) -> i32;
        fn GdipFillPath(g: *mut c_void, brush: *mut c_void, path: *mut c_void) -> i32;
        fn GdipDrawPath(g: *mut c_void, pen: *mut c_void, path: *mut c_void) -> i32;
        fn GdipFillEllipse(
            g: *mut c_void,
            brush: *mut c_void,
            x: f32,
            y: f32,
            w: f32,
            h: f32,
        ) -> i32;
        fn GdipDrawLine(
            g: *mut c_void,
            pen: *mut c_void,
            x1: f32,
            y1: f32,
            x2: f32,
            y2: f32,
        ) -> i32;
    }

    static OWNER_HWND: AtomicUsize = AtomicUsize::new(0);
    static POPUP_HWND: AtomicUsize = AtomicUsize::new(0);
    static VISIBLE: AtomicBool = AtomicBool::new(false);
    static TRACKING: AtomicBool = AtomicBool::new(false);
    static HOVER: AtomicI32 = AtomicI32::new(-1);
    static DPI: AtomicU32 = AtomicU32::new(96);
    static DWM_ROUNDED: AtomicBool = AtomicBool::new(false);
    static LAST_HIDE_MS: AtomicU64 = AtomicU64::new(0);
    static GDIP_TOKEN: AtomicUsize = AtomicUsize::new(0);
    static PREV_MOUSE_DOWN: AtomicBool = AtomicBool::new(false);
    static LAST_SHOWN_KNOB_CARD: AtomicBool = AtomicBool::new(true);
    static LAST_SHOWN_UPDATE_CARD: AtomicBool = AtomicBool::new(false);
    static LAST_MAX_PROFILES: AtomicU32 = AtomicU32::new(4);

    struct PopupData {
        snap: TraySnapshot,
        update: UpdateSnapshot,
    }

    static POPUP_DATA: Mutex<Option<PopupData>> = Mutex::new(None);

    #[inline]
    const fn argb(a: u8, r: u8, g: u8, b: u8) -> u32 {
        ((a as u32) << 24) | ((r as u32) << 16) | ((g as u32) << 8) | (b as u32)
    }

    #[inline]
    const fn cref(r: u8, g: u8, b: u8) -> u32 {
        (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
    }

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn now_ms() -> u64 {
        unsafe { GetTickCount64() }
    }

    fn has_update_card_for(snap: &TraySnapshot, upd: &UpdateSnapshot) -> bool {
        let is_updating = matches!(
            upd.phase,
            UpdatePhase::Checking
                | UpdatePhase::Downloading
                | UpdatePhase::Verifying
                | UpdatePhase::Installing
                | UpdatePhase::Restarting
        );
        let has_err = upd.phase == UpdatePhase::Error && upd.error.is_some();
        snap.update_available_version.is_some() || upd.has_update() || is_updating || has_err
    }

    fn popup_h(show_knob: bool, show_update: bool) -> f32 {
        let mut h = H_BASE;
        if !show_knob {
            h -= KNOB_CARD_H;
        }
        if show_update {
            h += UPDATE_EXTRA_H;
        }
        h
    }

    unsafe fn load_icon_sized(target_px: i32) -> *mut c_void {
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
        std::ptr::null_mut()
    }

    unsafe fn monitor_dpi(hmon: *mut c_void) -> u32 {
        let shcore = LoadLibraryW(to_wide("shcore.dll").as_ptr());
        if !shcore.is_null() {
            let proc = GetProcAddress(shcore, b"GetDpiForMonitor\0".as_ptr());
            if !proc.is_null() {
                let f: unsafe extern "system" fn(*mut c_void, u32, *mut u32, *mut u32) -> i32 =
                    std::mem::transmute(proc);
                let mut dx = 96u32;
                let mut dy = 96u32;
                if f(hmon, 0, &mut dx, &mut dy) == 0 && dx >= 96 {
                    return dx;
                }
            }
        }
        96
    }

    #[derive(Clone, Copy)]
    struct FRect {
        x: f32,
        y: f32,
        w: f32,
        h: f32,
    }

    impl FRect {
        const fn new(x: f32, y: f32, w: f32, h: f32) -> Self {
            Self { x, y, w, h }
        }
        fn contains(&self, px: f32, py: f32) -> bool {
            px >= self.x && px < self.x + self.w && py >= self.y && py < self.y + self.h
        }
        fn to_rect(&self, s: f32) -> Rect {
            Rect {
                left: (self.x * s).round() as i32,
                top: (self.y * s).round() as i32,
                right: ((self.x + self.w) * s).round() as i32,
                bottom: ((self.y + self.h) * s).round() as i32,
            }
        }
    }

    // Hit-test IDs: 0..3 = P1..P4, 4 = Knob, 5 = Gamepad, 6 = Update, 7 = Open Gauss, 8 = Quit
    fn hit_zones(show_knob: bool, show_update: bool, max_profiles: u8) -> Vec<(i32, FRect)> {
        let count = max_profiles.clamp(1, 4) as usize;
        let mut zones = Vec::with_capacity(5 + count);
        // Profile segmented bar: x=14..272 (w=258), inner pad 4 -> 1..4 buttons
        let bar_x = 18.0;
        let gap = 4.0;
        let btn_w = (250.0 - gap * (count.saturating_sub(1) as f32)) / (count as f32);
        for i in 0..count {
            zones.push((
                i as i32,
                FRect::new(bar_x + (i as f32) * (btn_w + gap), 97.0, btn_w, 28.0),
            ));
        }
        // Toggle cards
        let mut next_y = 144.0;
        if show_knob {
            zones.push((4, FRect::new(14.0, next_y, 258.0, 56.0))); // Knob 2:1 Filter
            next_y += KNOB_CARD_H;
        }
        zones.push((5, FRect::new(14.0, next_y, 258.0, 56.0))); // Gamepad Mode
        next_y += 64.0;
        if show_update {
            zones.push((6, FRect::new(14.0, next_y, 258.0, 56.0))); // Update card
        }
        let mut by = BTN_Y_BASE;
        if !show_knob {
            by -= KNOB_CARD_H;
        }
        if show_update {
            by += UPDATE_EXTRA_H;
        }
        let open_w = W - 28.0 - 8.0 - QUIT_W;
        zones.push((7, FRect::new(14.0, by, open_w, 36.0))); // Open Gauss
        zones.push((8, FRect::new(14.0 + open_w + 8.0, by, QUIT_W, 36.0))); // Quit
        zones
    }

    fn hit_test(
        px_logical: f32,
        py_logical: f32,
        show_knob: bool,
        show_update: bool,
        max_profiles: u8,
    ) -> i32 {
        for (id, r) in hit_zones(show_knob, show_update, max_profiles) {
            if r.contains(px_logical, py_logical) {
                return id;
            }
        }
        -1
    }

    unsafe fn build_round_path(x: f32, y: f32, w: f32, h: f32, r: f32) -> *mut c_void {
        let mut path: *mut c_void = std::ptr::null_mut();
        GdipCreatePath(0, &mut path);
        let d = (r * 2.0).min(w).min(h).max(1.0);
        GdipAddPathArc(path, x, y, d, d, 180.0, 90.0);
        GdipAddPathArc(path, x + w - d, y, d, d, 270.0, 90.0);
        GdipAddPathArc(path, x + w - d, y + h - d, d, d, 0.0, 90.0);
        GdipAddPathArc(path, x, y + h - d, d, d, 90.0, 90.0);
        GdipClosePathFigure(path);
        path
    }

    unsafe fn draw_round_box(
        g: *mut c_void,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        r: f32,
        fill: Option<u32>,
        stroke: Option<(u32, f32)>,
    ) {
        let path = build_round_path(x, y, w, h, r);
        if let Some(c) = fill {
            let mut b: *mut c_void = std::ptr::null_mut();
            GdipCreateSolidFill(c, &mut b);
            if !b.is_null() {
                GdipFillPath(g, b, path);
                GdipDeleteBrush(b);
            }
        }
        if let Some((c, pw)) = stroke {
            let mut p: *mut c_void = std::ptr::null_mut();
            GdipCreatePen1(c, pw, 2, &mut p);
            if !p.is_null() {
                GdipDrawPath(g, p, path);
                GdipDeletePen(p);
            }
        }
        GdipDeletePath(path);
    }

    unsafe fn fill_circle(g: *mut c_void, cx: f32, cy: f32, r: f32, color: u32) {
        let mut b: *mut c_void = std::ptr::null_mut();
        GdipCreateSolidFill(color, &mut b);
        if !b.is_null() {
            GdipFillEllipse(g, b, cx - r, cy - r, r * 2.0, r * 2.0);
            GdipDeleteBrush(b);
        }
    }

    unsafe fn draw_line(g: *mut c_void, x1: f32, y1: f32, x2: f32, y2: f32, color: u32, w: f32) {
        let mut p: *mut c_void = std::ptr::null_mut();
        GdipCreatePen1(color, w, 2, &mut p);
        if !p.is_null() {
            GdipDrawLine(g, p, x1, y1, x2, y2);
            GdipDeletePen(p);
        }
    }

    unsafe fn make_font(pt_px: f32, s: f32, weight: i32, face: &str) -> *mut c_void {
        let h = -((pt_px * s).round() as i32).max(9);
        CreateFontW(
            h,
            0,
            0,
            0,
            weight,
            0,
            0,
            0,
            1,
            0,
            0,
            CLEARTYPE_QUALITY,
            0,
            to_wide(face).as_ptr(),
        )
    }

    unsafe fn draw_text(
        hdc: *mut c_void,
        font: *mut c_void,
        color: u32,
        text: &str,
        mut rect: Rect,
        flags: u32,
    ) {
        let old = SelectObject(hdc, font);
        SetTextColor(hdc, color);
        let w = to_wide(text);
        DrawTextW(
            hdc,
            w.as_ptr(),
            (w.len() - 1) as i32,
            &mut rect,
            flags | DT_NOPREFIX | DT_SINGLELINE,
        );
        SelectObject(hdc, old);
    }

    unsafe fn measure_text_w(hdc: *mut c_void, font: *mut c_void, text: &str) -> i32 {
        let old = SelectObject(hdc, font);
        let w = to_wide(text);
        let mut sz = SizeW { cx: 0, cy: 0 };
        GetTextExtentPoint32W(hdc, w.as_ptr(), (w.len() - 1) as i32, &mut sz);
        SelectObject(hdc, old);
        sz.cx
    }

    unsafe fn draw_glyph_centered(
        hdc: *mut c_void,
        font: *mut c_void,
        color: u32,
        glyph: &str,
        rect: Rect,
    ) {
        draw_text(hdc, font, color, glyph, rect, DT_CENTER | DT_VCENTER);
    }

    unsafe fn paint_popup(hwnd: *mut c_void) {
        let mut ps = zeroed::<PaintStruct>();
        let hdc_screen = BeginPaint(hwnd, &mut ps);
        if hdc_screen.is_null() {
            return;
        }
        let mut rc = zeroed::<Rect>();
        GetClientRect(hwnd, &mut rc);
        let cw = (rc.right - rc.left).max(1);
        let ch = (rc.bottom - rc.top).max(1);

        let mem_dc = CreateCompatibleDC(hdc_screen);
        let mem_bmp = CreateCompatibleBitmap(hdc_screen, cw, ch);
        let old_bmp = SelectObject(mem_dc, mem_bmp);
        SetBkMode(mem_dc, TRANSPARENT_BK);

        let dpi = DPI.load(Ordering::Relaxed).max(96);
        let s = dpi as f32 / 96.0;
        let hover = HOVER.load(Ordering::Relaxed);

        let (snap, upd) = POPUP_DATA
            .lock()
            .ok()
            .and_then(|g| {
                g.as_ref()
                    .map(|d| (d.snap.clone(), d.update.clone()))
            })
            .unwrap_or_else(|| {
                (
                    TraySnapshot::default(),
                    UpdateSnapshot::idle(env!("CARGO_PKG_VERSION")),
                )
            });

        let show_knob = snap.has_knob;
        let show_update = has_update_card_for(&snap, &upd);
        let is_updating = matches!(
            upd.phase,
            UpdatePhase::Checking
                | UpdatePhase::Downloading
                | UpdatePhase::Verifying
                | UpdatePhase::Installing
                | UpdatePhase::Restarting
        );
        let update_error = if upd.phase == UpdatePhase::Error {
            upd.error.clone()
        } else {
            None
        };
        let update_ver = snap
            .update_available_version
            .clone()
            .or_else(|| upd.latest_version.clone());

        // Base background (#0b0e15)
        let bg_brush = CreateSolidBrush(cref(11, 14, 21));
        FillRect(mem_dc, &rc, bg_brush);
        DeleteObject(bg_brush);

        let mut g: *mut c_void = std::ptr::null_mut();
        GdipCreateFromHDC(mem_dc, &mut g);
        GdipSetSmoothingMode(g, 4); // AntiAlias
        GdipSetPixelOffsetMode(g, 4); // Half

        // Subtle outer border (for Win10 / crisp frame) + top inset highlight
        if !DWM_ROUNDED.load(Ordering::Relaxed) {
            draw_round_box(
                g,
                0.5,
                0.5,
                cw as f32 - 1.0,
                ch as f32 - 1.0,
                14.0 * s,
                None,
                Some((argb(245, 39, 39, 42), 1.0 * s)),
            );
        }
        draw_line(
            g,
            12.0 * s,
            1.0 * s,
            cw as f32 - 12.0 * s,
            1.0 * s,
            argb(18, 255, 255, 255),
            1.0 * s,
        );

        // Fonts
        let f_title = make_font(13.5, s, 700, "Segoe UI");
        let f_sub_mono = make_font(10.5, s, 500, "Consolas");
        let f_section = make_font(10.0, s, 700, "Segoe UI");
        let f_nick = make_font(10.5, s, 600, "Segoe UI");
        let f_pill = make_font(11.5, s, 700, "Consolas");
        let f_card_title = make_font(12.0, s, 600, "Segoe UI");
        let f_card_sub = make_font(10.0, s, 400, "Consolas");
        let f_btn = make_font(11.5, s, 600, "Segoe UI");
        let f_icon = make_font(13.0, s, 400, "Segoe Fluent Icons");
        let f_icon_sm = make_font(11.5, s, 400, "Segoe Fluent Icons");

        // ===== HEADER (y=14..52) =====
        // Amber icon tile (32x32)
        draw_round_box(
            g,
            14.0 * s,
            14.0 * s,
            32.0 * s,
            32.0 * s,
            9.0 * s,
            Some(argb(38, 245, 158, 11)),
            Some((argb(102, 245, 158, 11), 1.0 * s)),
        );
        let icon_px = (18.0 * s).round() as i32;
        let h_icon = load_icon_sized(icon_px);
        if !h_icon.is_null() {
            let ix = ((14.0 + 16.0) * s).round() as i32 - icon_px / 2;
            let iy = ((14.0 + 16.0) * s).round() as i32 - icon_px / 2;
            DrawIconEx(
                mem_dc,
                ix,
                iy,
                h_icon,
                icon_px,
                icon_px,
                0,
                std::ptr::null_mut(),
                DI_NORMAL,
            );
            DestroyIcon(h_icon);
        }

        // Title "Gauss"
        draw_text(
            mem_dc,
            f_title,
            cref(244, 244, 245),
            "Gauss",
            FRect::new(56.0, 13.0, 165.0, 18.0).to_rect(s),
            DT_LEFT | DT_VCENTER,
        );

        // Status dot + firmware/polling text
        let (dot_argb, status_cref, status_str) = if snap.connected {
            if snap.is_simulator {
                (
                    argb(255, 56, 189, 248),
                    cref(125, 211, 252),
                    format!("Demo · {}", snap.polling_label),
                )
            } else {
                let fw = if snap.firmware.trim().is_empty() {
                    "Connected"
                } else {
                    snap.firmware.trim()
                };
                (
                    argb(255, 52, 211, 153),
                    cref(52, 211, 153),
                    format!("{fw} · {}", snap.polling_label),
                )
            }
        } else {
            (
                argb(255, 82, 82, 91),
                cref(113, 113, 122),
                "Not Connected".to_string(),
            )
        };
        fill_circle(g, 59.5 * s, 39.5 * s, 3.0 * s, dot_argb);
        draw_text(
            mem_dc,
            f_sub_mono,
            status_cref,
            &status_str,
            FRect::new(67.0, 32.0, 160.0, 15.0).to_rect(s),
            DT_LEFT | DT_VCENTER | DT_END_ELLIPSIS,
        );

        // Active profile badge (P1..P4) on right of header when connected
        if snap.connected {
            draw_round_box(
                g,
                240.0 * s,
                19.0 * s,
                32.0 * s,
                21.0 * s,
                6.0 * s,
                Some(argb(28, 245, 158, 11)),
                Some((argb(80, 245, 158, 11), 1.0 * s)),
            );
            draw_text(
                mem_dc,
                f_sub_mono,
                cref(252, 211, 77),
                &format!("P{}", (snap.profile & 3) + 1),
                FRect::new(240.0, 19.0, 32.0, 21.0).to_rect(s),
                DT_CENTER | DT_VCENTER,
            );
        }

        // Header divider
        draw_line(
            g,
            14.0 * s,
            58.0 * s,
            (W - 14.0) * s,
            58.0 * s,
            argb(200, 39, 39, 42),
            1.0 * s,
        );

        // ===== ONBOARD PROFILE SECTION (y=68..130) =====
        draw_text(
            mem_dc,
            f_section,
            cref(113, 113, 122),
            "ONBOARD PROFILE",
            FRect::new(15.0, 69.0, 130.0, 15.0).to_rect(s),
            DT_LEFT | DT_VCENTER,
        );

        // Right-side profile nickname (shows hovered profile nickname if hovering P1..P4, else active profile)
        if !snap.connected {
            draw_text(
                mem_dc,
                f_nick,
                cref(82, 82, 91),
                "Offline",
                FRect::new(150.0, 69.0, 121.0, 15.0).to_rect(s),
                DT_RIGHT | DT_VCENTER,
            );
        } else {
            let preview_p = if (0..=3).contains(&hover) {
                hover as usize
            } else {
                (snap.profile & 3) as usize
            };
            let nick = snap.profile_names[preview_p].trim();
            if !nick.is_empty() {
                draw_text(
                    mem_dc,
                    f_nick,
                    cref(252, 211, 77),
                    nick,
                    FRect::new(145.0, 69.0, 126.0, 15.0).to_rect(s),
                    DT_RIGHT | DT_VCENTER | DT_END_ELLIPSIS,
                );
            }
        }

        // Segmented container (x=14, y=93, w=258, h=36)
        draw_round_box(
            g,
            14.0 * s,
            93.0 * s,
            258.0 * s,
            36.0 * s,
            11.0 * s,
            Some(argb(255, 9, 9, 11)),
            Some((argb(255, 39, 39, 42), 1.0 * s)),
        );

        let max_p = snap.max_profiles.clamp(1, 4) as usize;
        let bar_x = 18.0;
        let gap = 4.0;
        let btn_w = (250.0 - gap * (max_p.saturating_sub(1) as f32)) / (max_p as f32);
        for i in 0..max_p {
            let bx = bar_x + (i as f32) * (btn_w + gap);
            let active = snap.connected && (snap.profile & 3) == i as u8;
            let hovered = snap.connected && hover == i as i32;
            if active {
                draw_round_box(
                    g,
                    bx * s,
                    97.0 * s,
                    btn_w * s,
                    28.0 * s,
                    7.5 * s,
                    Some(argb(255, 245, 158, 11)),
                    None,
                );
                draw_text(
                    mem_dc,
                    f_pill,
                    cref(9, 9, 11),
                    &format!("P{}", i + 1),
                    FRect::new(bx, 97.0, btn_w, 28.0).to_rect(s),
                    DT_CENTER | DT_VCENTER,
                );
            } else {
                if hovered {
                    draw_round_box(
                        g,
                        bx * s,
                        97.0 * s,
                        btn_w * s,
                        28.0 * s,
                        7.5 * s,
                        Some(argb(190, 24, 24, 27)),
                        None,
                    );
                }
                let tc = if !snap.connected {
                    cref(82, 82, 91)
                } else if hovered {
                    cref(228, 228, 231)
                } else {
                    cref(161, 161, 170)
                };
                draw_text(
                    mem_dc,
                    f_pill,
                    tc,
                    &format!("P{}", i + 1),
                    FRect::new(bx, 97.0, btn_w, 28.0).to_rect(s),
                    DT_CENTER | DT_VCENTER,
                );
            }
        }

        // ===== TOGGLE CARDS =====
        // Helper closure to paint a StudioSwitch card
        let paint_toggle_card = |y: f32,
                                 hovered: bool,
                                 enabled: bool,
                                 disabled: bool,
                                 accent_rgb: (u8, u8, u8),
                                 glyph: &str,
                                 title: &str,
                                 subtitle: &str| {
            let (ar, ag, ab) = accent_rgb;
            let border = if hovered && !disabled {
                argb(115, ar, ag, ab)
            } else {
                argb(255, 39, 39, 42)
            };
            let bg = if disabled {
                argb(130, 9, 9, 11)
            } else {
                argb(225, 9, 9, 11)
            };
            draw_round_box(
                g,
                14.0 * s,
                y * s,
                258.0 * s,
                56.0 * s,
                11.0 * s,
                Some(bg),
                Some((border, 1.0 * s)),
            );

            // Icon badge (28x28)
            let (ib_bg, ib_bd, ic_col) = if enabled && !disabled {
                (
                    argb(40, ar, ag, ab),
                    argb(110, ar, ag, ab),
                    cref(ar, ag, ab),
                )
            } else {
                (
                    argb(255, 24, 24, 27),
                    argb(255, 39, 39, 42),
                    if disabled {
                        cref(82, 82, 91)
                    } else {
                        cref(113, 113, 122)
                    },
                )
            };
            draw_round_box(
                g,
                25.0 * s,
                (y + 14.0) * s,
                28.0 * s,
                28.0 * s,
                7.5 * s,
                Some(ib_bg),
                Some((ib_bd, 1.0 * s)),
            );
            draw_glyph_centered(
                mem_dc,
                f_icon,
                ic_col,
                glyph,
                FRect::new(25.0, y + 14.0, 28.0, 28.0).to_rect(s),
            );

            // Title & subtitle
            let title_col = if disabled {
                cref(113, 113, 122)
            } else {
                cref(244, 244, 245)
            };
            let sub_col = if disabled {
                cref(82, 82, 91)
            } else {
                cref(161, 161, 170)
            };
            draw_text(
                mem_dc,
                f_card_title,
                title_col,
                title,
                FRect::new(63.0, y + 11.0, 152.0, 17.0).to_rect(s),
                DT_LEFT | DT_VCENTER | DT_END_ELLIPSIS,
            );
            draw_text(
                mem_dc,
                f_card_sub,
                sub_col,
                subtitle,
                FRect::new(63.0, y + 30.0, 152.0, 15.0).to_rect(s),
                DT_LEFT | DT_VCENTER | DT_END_ELLIPSIS,
            );

            // StudioSwitch pill (w=34, h=18)
            let sx = 226.0;
            let sy = y + 19.0;
            let (sw_bg, sw_bd, knob_x, knob_col) = if enabled && !disabled {
                (
                    argb(255, ar, ag, ab),
                    argb(220, ar, ag, ab),
                    sx + 25.0,
                    argb(255, 9, 9, 11),
                )
            } else {
                (
                    argb(255, 24, 24, 27),
                    argb(255, 63, 63, 70),
                    sx + 9.0,
                    argb(if disabled { 120 } else { 255 }, 161, 161, 170),
                )
            };
            draw_round_box(
                g,
                sx * s,
                sy * s,
                34.0 * s,
                18.0 * s,
                9.0 * s,
                Some(sw_bg),
                Some((sw_bd, 1.0 * s)),
            );
            fill_circle(g, knob_x * s, (sy + 9.0) * s, 6.0 * s, knob_col);
        };

        let mut next_card_y = 144.0;
        if show_knob {
            let knob_sub = if snap.knob_actions_label.trim().is_empty() {
                "Vol - / Vol +"
            } else {
                snap.knob_actions_label.trim()
            };
            paint_toggle_card(
                next_card_y,
                hover == 4,
                snap.knob_filter_enabled,
                false,
                (45, 212, 191), // teal-400
                GLYPH_KNOB,
                "Knob 2:1 Filter",
                knob_sub,
            );
            next_card_y += KNOB_CARD_H;
        }

        let gp_sub = if snap.gamepad_preset_label.trim().is_empty() {
            "Xbox 360 Analog"
        } else {
            snap.gamepad_preset_label.trim()
        };
        let gp_disabled = !snap.connected || snap.is_simulator;
        paint_toggle_card(
            next_card_y,
            hover == 5,
            snap.gamepad_enabled,
            gp_disabled,
            (52, 211, 153), // emerald-400
            GLYPH_GAMEPAD,
            "Gamepad Mode",
            gp_sub,
        );
        next_card_y += 64.0;

        // ===== OPTIONAL UPDATE CARD =====
        if show_update {
            let uy = next_card_y;
            let hovered = hover == 6 && !is_updating;
            let (u_bg, u_bd, u_ib_bg, u_ib_bd, u_ic, u_title_col, u_sub_col) =
                if update_error.is_some() {
                    (
                        argb(if hovered { 48 } else { 32 }, 239, 68, 68),
                        argb(if hovered { 185 } else { 120 }, 239, 68, 68),
                        argb(54, 239, 68, 68),
                        argb(120, 239, 68, 68),
                        cref(252, 165, 165),
                        cref(254, 202, 202),
                        cref(252, 165, 165),
                    )
                } else {
                    (
                        argb(if hovered { 50 } else { 32 }, 245, 158, 11),
                        argb(if hovered { 205 } else { 120 }, 245, 158, 11),
                        argb(54, 245, 158, 11),
                        argb(120, 245, 158, 11),
                        cref(252, 211, 77),
                        cref(254, 243, 199),
                        cref(252, 211, 77),
                    )
                };

            draw_round_box(
                g,
                14.0 * s,
                uy * s,
                258.0 * s,
                56.0 * s,
                11.0 * s,
                Some(u_bg),
                Some((u_bd, 1.0 * s)),
            );
            draw_round_box(
                g,
                25.0 * s,
                (uy + 11.0) * s,
                28.0 * s,
                28.0 * s,
                7.5 * s,
                Some(u_ib_bg),
                Some((u_ib_bd, 1.0 * s)),
            );
            draw_glyph_centered(
                mem_dc,
                f_icon,
                u_ic,
                GLYPH_DOWNLOAD,
                FRect::new(25.0, uy + 11.0, 28.0, 28.0).to_rect(s),
            );

            let ver_s = update_ver.as_deref().unwrap_or("");
            let u_title = match upd.phase {
                UpdatePhase::Downloading => format!("Updating to v{ver_s}… {}%", upd.percent),
                UpdatePhase::Verifying => format!("Verifying v{ver_s}…"),
                UpdatePhase::Installing => format!("Installing v{ver_s}…"),
                UpdatePhase::Restarting => format!("Restarting into v{ver_s}…"),
                UpdatePhase::Error => "Update Failed · Click to retry".to_string(),
                _ => format!("Update Available · v{ver_s}"),
            };
            let u_sub = if let Some(err) = update_error {
                err
            } else if is_updating {
                upd.message
                    .clone()
                    .unwrap_or_else(|| "Downloading gauss.exe".to_string())
            } else {
                "Click to download & restart".to_string()
            };

            draw_text(
                mem_dc,
                f_card_title,
                u_title_col,
                &u_title,
                FRect::new(63.0, uy + 9.0, 198.0, 16.0).to_rect(s),
                DT_LEFT | DT_VCENTER | DT_END_ELLIPSIS,
            );
            draw_text(
                mem_dc,
                f_card_sub,
                u_sub_col,
                &u_sub,
                FRect::new(63.0, uy + 26.0, 198.0, 14.0).to_rect(s),
                DT_LEFT | DT_VCENTER | DT_END_ELLIPSIS,
            );

            if is_updating {
                let py = uy + 45.0;
                draw_round_box(
                    g,
                    25.0 * s,
                    py * s,
                    236.0 * s,
                    4.0 * s,
                    2.0 * s,
                    Some(argb(55, 245, 158, 11)),
                    None,
                );
                let pct = match upd.phase {
                    UpdatePhase::Verifying
                    | UpdatePhase::Installing
                    | UpdatePhase::Restarting => 100.0,
                    _ => (upd.percent as f32).clamp(8.0, 100.0),
                };
                draw_round_box(
                    g,
                    25.0 * s,
                    py * s,
                    (236.0 * pct / 100.0) * s,
                    4.0 * s,
                    2.0 * s,
                    Some(argb(255, 251, 191, 36)),
                    None,
                );
            }
        }

        // ===== BOTTOM ACTION BUTTONS =====
        let mut by = BTN_Y_BASE;
        if !show_knob {
            by -= KNOB_CARD_H;
        }
        if show_update {
            by += UPDATE_EXTRA_H;
        }
        draw_line(
            g,
            14.0 * s,
            (by - 12.0) * s,
            (W - 14.0) * s,
            (by - 12.0) * s,
            argb(200, 39, 39, 42),
            1.0 * s,
        );

        let open_w = W - 28.0 - 8.0 - QUIT_W;
        let open_hov = hover == 7;
        draw_round_box(
            g,
            14.0 * s,
            by * s,
            open_w * s,
            36.0 * s,
            10.0 * s,
            Some(if open_hov {
                argb(255, 39, 39, 42)
            } else {
                argb(255, 24, 24, 27)
            }),
            Some((
                if open_hov {
                    argb(140, 245, 158, 11)
                } else {
                    argb(255, 63, 63, 70)
                },
                1.0 * s,
            )),
        );
        {
            let label = "Open Gauss";
            let tw = measure_text_w(mem_dc, f_btn, label);
            let icon_w = (14.0 * s).round() as i32;
            let gap_px = (6.0 * s).round() as i32;
            let total = icon_w + gap_px + tw;
            let rx = (14.0 * s).round() as i32 + ((open_w * s).round() as i32 - total) / 2;
            let ry = (by * s).round() as i32;
            let rh = (36.0 * s).round() as i32;
            draw_glyph_centered(
                mem_dc,
                f_icon_sm,
                cref(251, 191, 36),
                GLYPH_APP,
                Rect {
                    left: rx,
                    top: ry,
                    right: rx + icon_w,
                    bottom: ry + rh,
                },
            );
            draw_text(
                mem_dc,
                f_btn,
                cref(244, 244, 245),
                label,
                Rect {
                    left: rx + icon_w + gap_px,
                    top: ry,
                    right: rx + total + 4,
                    bottom: ry + rh,
                },
                DT_LEFT | DT_VCENTER,
            );
        }

        let quit_x = 14.0 + open_w + 8.0;
        let quit_hov = hover == 8;
        draw_round_box(
            g,
            quit_x * s,
            by * s,
            QUIT_W * s,
            36.0 * s,
            10.0 * s,
            Some(if quit_hov {
                argb(46, 239, 68, 68)
            } else {
                argb(255, 24, 24, 27)
            }),
            Some((
                if quit_hov {
                    argb(135, 239, 68, 68)
                } else {
                    argb(255, 63, 63, 70)
                },
                1.0 * s,
            )),
        );
        {
            let label = "Quit";
            let tw = measure_text_w(mem_dc, f_btn, label);
            let icon_w = (14.0 * s).round() as i32;
            let gap_px = (5.0 * s).round() as i32;
            let total = icon_w + gap_px + tw;
            let rx = (quit_x * s).round() as i32 + ((QUIT_W * s).round() as i32 - total) / 2;
            let ry = (by * s).round() as i32;
            let rh = (36.0 * s).round() as i32;
            let qcol = if quit_hov {
                cref(252, 165, 165)
            } else {
                cref(212, 212, 216)
            };
            draw_glyph_centered(
                mem_dc,
                f_icon_sm,
                qcol,
                GLYPH_POWER,
                Rect {
                    left: rx,
                    top: ry,
                    right: rx + icon_w,
                    bottom: ry + rh,
                },
            );
            draw_text(
                mem_dc,
                f_btn,
                qcol,
                label,
                Rect {
                    left: rx + icon_w + gap_px,
                    top: ry,
                    right: rx + total + 4,
                    bottom: ry + rh,
                },
                DT_LEFT | DT_VCENTER,
            );
        }

        // Cleanup GDI+ & fonts
        GdipDeleteGraphics(g);
        for f in [
            f_title,
            f_sub_mono,
            f_section,
            f_nick,
            f_pill,
            f_card_title,
            f_card_sub,
            f_btn,
            f_icon,
            f_icon_sm,
        ] {
            DeleteObject(f);
        }

        BitBlt(hdc_screen, 0, 0, cw, ch, mem_dc, 0, 0, SRCCOPY);
        SelectObject(mem_dc, old_bmp);
        DeleteObject(mem_bmp);
        DeleteDC(mem_dc);
        EndPaint(hwnd, &ps);
    }

    fn is_hit_interactive(hit: i32) -> bool {
        if hit < 0 {
            return false;
        }
        let (connected, is_sim, is_updating) = POPUP_DATA
            .lock()
            .ok()
            .and_then(|g| {
                g.as_ref().map(|d| {
                    let busy = matches!(
                        d.update.phase,
                        UpdatePhase::Checking
                            | UpdatePhase::Downloading
                            | UpdatePhase::Verifying
                            | UpdatePhase::Installing
                            | UpdatePhase::Restarting
                    );
                    (d.snap.connected, d.snap.is_simulator, busy)
                })
            })
            .unwrap_or((false, false, false));
        let max_p = LAST_MAX_PROFILES.load(Ordering::Relaxed).clamp(1, 4) as i32;
        match hit {
            0..=3 => connected && hit < max_p,
            4 => true,
            5 => connected && !is_sim,
            6 => !is_updating,
            7 | 8 => true,
            _ => false,
        }
    }

    unsafe extern "system" fn popup_wnd_proc(
        hwnd: *mut c_void,
        msg: u32,
        w: usize,
        l: isize,
    ) -> isize {
        match msg {
            WM_ERASEBKGND => 1,
            WM_MOUSEACTIVATE => MA_NOACTIVATE,
            WM_SETCURSOR => {
                if (l & 0xFFFF) == 1 {
                    let hit = HOVER.load(Ordering::Relaxed);
                    let cur = if is_hit_interactive(hit) {
                        IDC_HAND
                    } else {
                        IDC_ARROW
                    };
                    SetCursor(LoadCursorW(std::ptr::null_mut(), cur as *const u16));
                    return 1;
                }
                DefWindowProcW(hwnd, msg, w, l)
            }
            WM_PAINT => {
                paint_popup(hwnd);
                0
            }
            WM_APP_POPUP_REFRESH => {
                refresh_on_gui_thread();
                0
            }
            WM_DPICHANGED => {
                let new_dpi = (w & 0xFFFF) as u32;
                if new_dpi >= 96 {
                    DPI.store(new_dpi, Ordering::SeqCst);
                    InvalidateRect(hwnd, std::ptr::null(), 0);
                }
                0
            }
            WM_MOUSEMOVE => {
                if !TRACKING.swap(true, Ordering::SeqCst) {
                    let mut tme = TrackMouseEventS {
                        cb_size: size_of::<TrackMouseEventS>() as u32,
                        dw_flags: TME_LEAVE,
                        hwnd_track: hwnd,
                        dw_hover_time: 0,
                    };
                    TrackMouseEvent(&mut tme);
                }
                let px = (l & 0xFFFF) as i16 as f32;
                let py = ((l >> 16) & 0xFFFF) as i16 as f32;
                let s = DPI.load(Ordering::Relaxed).max(96) as f32 / 96.0;
                let show_knob = LAST_SHOWN_KNOB_CARD.load(Ordering::Relaxed);
                let show_upd = LAST_SHOWN_UPDATE_CARD.load(Ordering::Relaxed);
                let max_p = LAST_MAX_PROFILES.load(Ordering::Relaxed).clamp(1, 4) as u8;
                let hit = hit_test(px / s, py / s, show_knob, show_upd, max_p);
                if HOVER.swap(hit, Ordering::SeqCst) != hit {
                    let cur = if is_hit_interactive(hit) {
                        IDC_HAND
                    } else {
                        IDC_ARROW
                    };
                    SetCursor(LoadCursorW(std::ptr::null_mut(), cur as *const u16));
                    InvalidateRect(hwnd, std::ptr::null(), 0);
                }
                0
            }
            WM_MOUSELEAVE => {
                TRACKING.store(false, Ordering::SeqCst);
                if HOVER.swap(-1, Ordering::SeqCst) != -1 {
                    InvalidateRect(hwnd, std::ptr::null(), 0);
                }
                0
            }
            WM_LBUTTONUP => {
                let px = (l & 0xFFFF) as i16 as f32;
                let py = ((l >> 16) & 0xFFFF) as i16 as f32;
                let s = DPI.load(Ordering::Relaxed).max(96) as f32 / 96.0;
                let show_knob = LAST_SHOWN_KNOB_CARD.load(Ordering::Relaxed);
                let show_upd = LAST_SHOWN_UPDATE_CARD.load(Ordering::Relaxed);
                let max_p = LAST_MAX_PROFILES.load(Ordering::Relaxed).clamp(1, 4) as u8;
                let hit = hit_test(px / s, py / s, show_knob, show_upd, max_p);
                let owner = OWNER_HWND.load(Ordering::Relaxed) as *mut c_void;
                if !owner.is_null() {
                    let (connected, is_sim) = POPUP_DATA
                        .lock()
                        .ok()
                        .and_then(|g| g.as_ref().map(|d| (d.snap.connected, d.snap.is_simulator)))
                        .unwrap_or((false, false));
                    match hit {
                        0..=3 if connected && (hit as u8) < max_p => {
                            PostMessageW(owner, WM_COMMAND, ID_PROFILE_0 + hit as usize, 0);
                        }
                        4 => {
                            PostMessageW(owner, WM_COMMAND, ID_TOGGLE_KNOB, 0);
                        }
                        5 if connected && !is_sim => {
                            PostMessageW(owner, WM_COMMAND, ID_TOGGLE_GAMEPAD, 0);
                        }
                        6 => {
                            PostMessageW(owner, WM_COMMAND, ID_INSTALL_UPDATE, 0);
                        }
                        7 => {
                            hide();
                            PostMessageW(owner, WM_COMMAND, ID_OPEN_MAIN, 0);
                        }
                        8 => {
                            hide();
                            PostMessageW(owner, WM_COMMAND, ID_QUIT, 0);
                        }
                        _ => {}
                    }
                }
                0
            }
            WM_TIMER if w == TIMER_ID => {
                if !VISIBLE.load(Ordering::Relaxed) {
                    KillTimer(hwnd, TIMER_ID);
                    return 0;
                }
                if (GetAsyncKeyState(VK_ESCAPE) as u16 & 0x8000) != 0 {
                    hide();
                    return 0;
                }
                let down = ((GetAsyncKeyState(VK_LBUTTON)
                    | GetAsyncKeyState(VK_RBUTTON)
                    | GetAsyncKeyState(VK_MBUTTON)) as u16
                    & 0x8000)
                    != 0;
                let prev = PREV_MOUSE_DOWN.swap(down, Ordering::SeqCst);
                if down && !prev {
                    let mut pt = Point { x: 0, y: 0 };
                    let mut wr = zeroed::<Rect>();
                    if GetCursorPos(&mut pt) != 0 && GetWindowRect(hwnd, &mut wr) != 0 {
                        let inside = pt.x >= wr.left
                            && pt.x < wr.right
                            && pt.y >= wr.top
                            && pt.y < wr.bottom;
                        if !inside {
                            hide();
                        }
                    }
                }
                0
            }
            _ => DefWindowProcW(hwnd, msg, w, l),
        }
    }

    pub fn init_on_main_thread(owner_hwnd: usize) {
        OWNER_HWND.store(owner_hwnd, Ordering::SeqCst);
        unsafe {
            if GDIP_TOKEN.load(Ordering::Relaxed) == 0 {
                let mut token: usize = 0;
                let input = GdiplusStartupInput {
                    version: 1,
                    debug_cb: std::ptr::null_mut(),
                    suppress_bg_thread: 0,
                    suppress_codecs: 0,
                };
                if GdiplusStartup(&mut token, &input, std::ptr::null_mut()) == 0 {
                    GDIP_TOKEN.store(token, Ordering::SeqCst);
                }
            }

            let hinst = GetModuleHandleW(std::ptr::null());
            let class_w = to_wide("GaussDesktopTrayPopup");
            let wc = WndClassExW {
                cb_size: size_of::<WndClassExW>() as u32,
                style: 0,
                lpfn_wnd_proc: popup_wnd_proc,
                cb_cls_extra: 0,
                cb_wnd_extra: 0,
                h_instance: hinst,
                h_icon: std::ptr::null_mut(),
                h_cursor: LoadCursorW(std::ptr::null_mut(), 32512usize as *const u16),
                hbr_background: std::ptr::null_mut(),
                lpsz_menu_name: std::ptr::null(),
                lpsz_class_name: class_w.as_ptr(),
                h_icon_sm: std::ptr::null_mut(),
            };
            RegisterClassExW(&wc);

            let hwnd = CreateWindowExW(
                WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                class_w.as_ptr(),
                to_wide("Gauss Tray").as_ptr(),
                WS_POPUP,
                0,
                0,
                W as i32,
                H_BASE as i32,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                hinst,
                std::ptr::null_mut(),
            );
            if hwnd.is_null() {
                return;
            }

            let corner_pref: u32 = 2; // DWMWCP_ROUND
            let hr = DwmSetWindowAttribute(
                hwnd,
                33,
                &corner_pref as *const u32 as *const c_void,
                4,
            );
            if hr >= 0 {
                DWM_ROUNDED.store(true, Ordering::SeqCst);
                let border: u32 = cref(42, 46, 55);
                DwmSetWindowAttribute(hwnd, 34, &border as *const u32 as *const c_void, 4);
            } else {
                let style = GetClassLongPtrW(hwnd, GCL_STYLE);
                SetClassLongPtrW(hwnd, GCL_STYLE, style | CS_DROPSHADOW);
            }

            POPUP_HWND.store(hwnd as usize, Ordering::SeqCst);
        }
    }

    pub fn update_state(snap: TraySnapshot, upd: UpdateSnapshot) {
        if let Ok(mut g) = POPUP_DATA.lock() {
            *g = Some(PopupData { snap, update: upd });
        }
        let hwnd = POPUP_HWND.load(Ordering::Relaxed);
        if hwnd != 0 && VISIBLE.load(Ordering::Relaxed) {
            unsafe {
                PostMessageW(hwnd as *mut c_void, WM_APP_POPUP_REFRESH, 0, 0);
            }
        }
    }

    unsafe fn refresh_on_gui_thread() {
        let hwnd = POPUP_HWND.load(Ordering::Relaxed) as *mut c_void;
        if hwnd.is_null() || !VISIBLE.load(Ordering::Relaxed) {
            return;
        }
        let (want_knob, want_update, max_p) = POPUP_DATA
            .lock()
            .ok()
            .and_then(|g| {
                g.as_ref().map(|d| {
                    (
                        d.snap.has_knob,
                        has_update_card_for(&d.snap, &d.update),
                        d.snap.max_profiles.clamp(1, 4) as u32,
                    )
                })
            })
            .unwrap_or((true, false, 4));
        LAST_MAX_PROFILES.store(max_p, Ordering::SeqCst);
        let prev_knob = LAST_SHOWN_KNOB_CARD.swap(want_knob, Ordering::SeqCst);
        let prev_update = LAST_SHOWN_UPDATE_CARD.swap(want_update, Ordering::SeqCst);
        if prev_knob != want_knob || prev_update != want_update {
            let s = DPI.load(Ordering::Relaxed).max(96) as f32 / 96.0;
            let w = (W * s).round() as i32;
            let h = (popup_h(want_knob, want_update) * s).round() as i32;
            let mut wr = zeroed::<Rect>();
            GetWindowRect(hwnd, &mut wr);
            let new_y = (wr.bottom - h).max(8);
            if !DWM_ROUNDED.load(Ordering::Relaxed) {
                let r = (24.0 * s).round() as i32;
                let rgn = CreateRoundRectRgn(0, 0, w + 1, h + 1, r, r);
                if !rgn.is_null() {
                    SetWindowRgn(hwnd, rgn, 0);
                }
            }
            SetWindowPos(
                hwnd,
                HWND_TOPMOST as *mut c_void,
                wr.left,
                new_y,
                w,
                h,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
        InvalidateRect(hwnd, std::ptr::null(), 0);
    }

    pub fn hide() {
        let hwnd = POPUP_HWND.load(Ordering::Relaxed) as *mut c_void;
        if hwnd.is_null() {
            return;
        }
        unsafe {
            KillTimer(hwnd, TIMER_ID);
            ShowWindow(hwnd, SW_HIDE);
        }
        if VISIBLE.swap(false, Ordering::SeqCst) {
            LAST_HIDE_MS.store(now_ms(), Ordering::SeqCst);
        }
        TRACKING.store(false, Ordering::Relaxed);
        HOVER.store(-1, Ordering::Relaxed);
    }

    pub fn toggle_at(cx: i32, cy: i32, snap: TraySnapshot, upd: UpdateSnapshot) {
        if VISIBLE.load(Ordering::Relaxed) {
            hide();
            return;
        }
        if now_ms().saturating_sub(LAST_HIDE_MS.load(Ordering::Relaxed)) < 220 {
            return;
        }
        let show_knob = snap.has_knob;
        let show_update = has_update_card_for(&snap, &upd);
        let max_p = snap.max_profiles.clamp(1, 4) as u32;
        if let Ok(mut g) = POPUP_DATA.lock() {
            *g = Some(PopupData { snap, update: upd });
        }
        LAST_SHOWN_KNOB_CARD.store(show_knob, Ordering::SeqCst);
        LAST_SHOWN_UPDATE_CARD.store(show_update, Ordering::SeqCst);
        LAST_MAX_PROFILES.store(max_p, Ordering::SeqCst);

        let hwnd = POPUP_HWND.load(Ordering::Relaxed) as *mut c_void;
        if hwnd.is_null() {
            return;
        }
        unsafe {
            let pt = Point { x: cx, y: cy };
            let mon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
            let mut mi = zeroed::<MonitorInfo>();
            mi.cb_size = size_of::<MonitorInfo>() as u32;
            let work = if !mon.is_null() && GetMonitorInfoW(mon, &mut mi) != 0 {
                mi.rc_work
            } else {
                Rect {
                    left: 0,
                    top: 0,
                    right: 1920,
                    bottom: 1040,
                }
            };
            let dpi = if mon.is_null() { 96 } else { monitor_dpi(mon) };
            DPI.store(dpi, Ordering::SeqCst);
            let s = dpi as f32 / 96.0;

            let w = (W * s).round() as i32;
            let h = (popup_h(show_knob, show_update) * s).round() as i32;
            let pad = (8.0 * s).round() as i32;
            let gap = (12.0 * s).round() as i32;

            let max_x = (work.right - w - pad).max(work.left + pad);
            let x = (pt.x - w / 2).clamp(work.left + pad, max_x);
            let mid_y = work.top + (work.bottom - work.top) / 2;
            let desired_y = if pt.y >= mid_y {
                (pt.y - h - gap).min(work.bottom - h - pad)
            } else {
                (pt.y + gap).max(work.top + pad)
            };
            let max_y = (work.bottom - h - pad).max(work.top + pad);
            let y = desired_y.clamp(work.top + pad, max_y);

            if !DWM_ROUNDED.load(Ordering::Relaxed) {
                let r = (24.0 * s).round() as i32;
                let rgn = CreateRoundRectRgn(0, 0, w + 1, h + 1, r, r);
                if !rgn.is_null() {
                    SetWindowRgn(hwnd, rgn, 0);
                }
            }

            HOVER.store(-1, Ordering::SeqCst);
            TRACKING.store(false, Ordering::SeqCst);
            PREV_MOUSE_DOWN.store(true, Ordering::SeqCst); // ignore opening right-click release
            SetWindowPos(
                hwnd,
                HWND_TOPMOST as *mut c_void,
                x,
                y,
                w,
                h,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
            VISIBLE.store(true, Ordering::SeqCst);
            InvalidateRect(hwnd, std::ptr::null(), 0);
            SetTimer(hwnd, TIMER_ID, 30, std::ptr::null_mut());
        }
    }
}

pub fn init_on_main_thread(owner_hwnd: usize) {
    #[cfg(windows)]
    win_popup::init_on_main_thread(owner_hwnd);
    #[cfg(not(windows))]
    let _ = owner_hwnd;
}

pub fn update_state(snap: TraySnapshot, upd: UpdateSnapshot) {
    #[cfg(windows)]
    win_popup::update_state(snap, upd);
    #[cfg(not(windows))]
    let _ = (snap, upd);
}

pub fn hide() {
    #[cfg(windows)]
    win_popup::hide();
}

pub fn toggle_at(cx: i32, cy: i32, snap: TraySnapshot, upd: UpdateSnapshot) {
    #[cfg(windows)]
    win_popup::toggle_at(cx, cy, snap, upd);
    #[cfg(not(windows))]
    let _ = (cx, cy, snap, upd);
}
