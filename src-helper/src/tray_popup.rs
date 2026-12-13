//! Custom dark Gauss tray popup for Gauss Helper.
//! Pure Win32 + GDI+ (anti-aliased shapes) + GDI ClearType text — no WebView2.
//! Shown without activation (WS_EX_NOACTIVATE) so the Windows 11 tray overflow flyout stays open.

use crate::config::get_autostart;
use crate::updater::{UpdatePhase, UpdateSnapshot};
use std::ffi::c_void;
use std::mem::{size_of, zeroed};
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, AtomicU64, AtomicUsize, Ordering};

pub const ID_OPEN_WEB: usize = 1001;
pub const ID_PROFILE_0: usize = 1010;
pub const ID_PROFILE_3: usize = 1013;
pub const ID_TOGGLE_KNOB: usize = 1020;
pub const ID_TOGGLE_GAMEPAD: usize = 1021;
pub const ID_TOGGLE_AUTOSTART: usize = 1022;
pub const ID_INSTALL_UPDATE: usize = 1030;
pub const ID_QUIT: usize = 1099;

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
const WM_APP_POPUP_REFRESH: u32 = 0x8020;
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
const TIMER_ID: usize = 0x6A55;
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

// Layout in logical pixels @ 96 DPI (scaled per-monitor at paint time)
const W: f32 = 304.0;
const H_BASE: f32 = 352.0;
const KNOB_ROW_H: f32 = 48.0;
const UPDATE_EXTRA_H: f32 = 58.0;
const BTN_Y_BASE: f32 = 302.0;
const QUIT_W: f32 = 104.0;

const GLYPH_KNOB: &str = "\u{E767}"; // Volume
const GLYPH_GAMEPAD: &str = "\u{E7FC}"; // Game
const GLYPH_AUTOSTART: &str = "\u{E945}"; // LightningBolt
const GLYPH_DOWNLOAD: &str = "\u{E896}"; // Download
const GLYPH_GLOBE: &str = "\u{E774}"; // Globe
const GLYPH_POWER: &str = "\u{E7E8}"; // PowerButton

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
    fn DwmSetWindowAttribute(hwnd: *mut c_void, attr: u32, pv: *const c_void, cb: u32) -> i32;
}

#[link(name = "gdiplus")]
extern "system" {
    fn GdiplusStartup(token: *mut usize, input: *const GdiplusStartupInput, output: *mut c_void) -> i32;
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
    fn GdipAddPathArc(path: *mut c_void, x: f32, y: f32, w: f32, h: f32, start: f32, sweep: f32) -> i32;
    fn GdipClosePathFigure(path: *mut c_void) -> i32;
    fn GdipFillPath(g: *mut c_void, brush: *mut c_void, path: *mut c_void) -> i32;
    fn GdipDrawPath(g: *mut c_void, pen: *mut c_void, path: *mut c_void) -> i32;
    fn GdipFillEllipse(g: *mut c_void, brush: *mut c_void, x: f32, y: f32, w: f32, h: f32) -> i32;
    fn GdipFillRectangle(g: *mut c_void, brush: *mut c_void, x: f32, y: f32, w: f32, h: f32) -> i32;
}

static POPUP_HWND: AtomicUsize = AtomicUsize::new(0);
static TRAY_HWND: AtomicUsize = AtomicUsize::new(0);
static VISIBLE: AtomicBool = AtomicBool::new(false);
static LAST_HIDE_MS: AtomicU64 = AtomicU64::new(0);
static HOVER: AtomicI32 = AtomicI32::new(-1);
static TRACKING: AtomicBool = AtomicBool::new(false);
static DPI: AtomicU32 = AtomicU32::new(96);
static KB_CONNECTED: AtomicBool = AtomicBool::new(false);
static AUTOSTART_ON: AtomicBool = AtomicBool::new(false);
static DWM_ROUNDED: AtomicBool = AtomicBool::new(false);
static GDIP_TOKEN: AtomicUsize = AtomicUsize::new(0);
static ICON_HANDLE: AtomicUsize = AtomicUsize::new(0);
static ICON_PX: AtomicI32 = AtomicI32::new(0);
static LAST_SHOWN_KNOB_CARD: AtomicBool = AtomicBool::new(true);
static LAST_SHOWN_UPDATE_CARD: AtomicBool = AtomicBool::new(false);
static LAST_MAX_PROFILES: AtomicU32 = AtomicU32::new(4);

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[inline]
const fn cref(r: u8, g: u8, b: u8) -> u32 {
    (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
}

#[inline]
fn now_ms() -> u64 {
    unsafe { GetTickCount64() }
}

#[derive(Clone, Copy)]
struct R {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}

impl R {
    const fn new(x: f32, y: f32, w: f32, h: f32) -> Self {
        Self { x, y, w, h }
    }
    fn contains(&self, px: f32, py: f32) -> bool {
        px >= self.x && px < self.x + self.w && py >= self.y && py < self.y + self.h
    }
    fn to_px(self, s: f32) -> Rect {
        Rect {
            left: (self.x * s).round() as i32,
            top: (self.y * s).round() as i32,
            right: ((self.x + self.w) * s).round() as i32,
            bottom: ((self.y + self.h) * s).round() as i32,
        }
    }
}

fn current_update_snapshot() -> Option<UpdateSnapshot> {
    crate::GLOBAL_STATE.get().map(|st| st.update_snapshot())
}

fn has_update_card() -> bool {
    current_update_snapshot()
        .map(|u| u.has_update())
        .unwrap_or(false)
}

fn has_knob_card() -> bool {
    crate::GLOBAL_STATE
        .get()
        .and_then(|st| st.config.lock().ok().map(|g| g.has_knob))
        .unwrap_or(true)
}

fn popup_h(show_knob: bool, show_update: bool) -> f32 {
    let mut h = H_BASE;
    if !show_knob {
        h -= KNOB_ROW_H;
    }
    if show_update {
        h += UPDATE_EXTRA_H;
    }
    h
}

fn max_profiles_count() -> usize {
    crate::GLOBAL_STATE
        .get()
        .and_then(|st| st.config.lock().ok().map(|g| g.max_profiles.clamp(1, 4) as usize))
        .unwrap_or(4)
}

fn gamepad_is_available() -> bool {
    if !KB_CONNECTED.load(Ordering::Relaxed) {
        return false;
    }
    if let Some(st) = crate::GLOBAL_STATE.get() {
        if st.hid.is_open() && !st.hid.has_telemetry() {
            return false;
        }
    }
    true
}

fn is_hit_interactive(id: i32) -> bool {
    if id < 0 {
        return false;
    }
    let idu = id as usize;
    match idu {
        ID_PROFILE_0..=ID_PROFILE_3 => {
            let max_p = LAST_MAX_PROFILES.load(Ordering::Relaxed).clamp(1, 4) as usize;
            KB_CONNECTED.load(Ordering::Relaxed) && (idu - ID_PROFILE_0) < max_p
        }
        ID_TOGGLE_GAMEPAD => gamepad_is_available(),
        ID_INSTALL_UPDATE => !current_update_snapshot().map(|u| u.is_busy()).unwrap_or(false),
        ID_TOGGLE_KNOB | ID_TOGGLE_AUTOSTART | ID_OPEN_WEB | ID_QUIT => true,
        _ => false,
    }
}

fn seg_rect(i: usize, count: usize) -> R {
    let n = count.clamp(1, 4);
    let gap = 3.0;
    let bw = (W - 28.0 - 6.0 - gap * (n.saturating_sub(1) as f32)) / (n as f32);
    R::new(17.0 + i as f32 * (bw + gap), 97.0, bw, 30.0)
}

fn row_rect(i: usize) -> R {
    R::new(8.0, 142.0 + i as f32 * 48.0, W - 16.0, 46.0)
}

fn update_card_rect(show_knob: bool) -> R {
    let y = if show_knob { 294.0 } else { 294.0 - KNOB_ROW_H };
    R::new(14.0, y, W - 28.0, 48.0)
}

fn footer_divider_y(show_knob: bool, show_update: bool) -> f32 {
    let mut y = 292.0;
    if !show_knob {
        y -= KNOB_ROW_H;
    }
    if show_update {
        y += UPDATE_EXTRA_H;
    }
    y
}

fn btn_y(show_knob: bool, show_update: bool) -> f32 {
    let mut y = BTN_Y_BASE;
    if !show_knob {
        y -= KNOB_ROW_H;
    }
    if show_update {
        y += UPDATE_EXTRA_H;
    }
    y
}

fn open_rect(show_knob: bool, show_update: bool) -> R {
    R::new(14.0, btn_y(show_knob, show_update), W - 28.0 - QUIT_W - 8.0, 36.0)
}

fn quit_rect(show_knob: bool, show_update: bool) -> R {
    R::new(W - 14.0 - QUIT_W, btn_y(show_knob, show_update), QUIT_W, 36.0)
}

fn badge_rect() -> R {
    R::new(W - 14.0 - 40.0, 22.0, 40.0, 24.0)
}

fn hit_test(lx: f32, ly: f32) -> i32 {
    let show_knob = LAST_SHOWN_KNOB_CARD.load(Ordering::Relaxed);
    let show_update = LAST_SHOWN_UPDATE_CARD.load(Ordering::Relaxed);
    let count = LAST_MAX_PROFILES.load(Ordering::Relaxed).clamp(1, 4) as usize;
    for i in 0..count {
        if seg_rect(i, count).contains(lx, ly) {
            return (ID_PROFILE_0 + i) as i32;
        }
    }
    let rows: &[usize] = if show_knob {
        &[ID_TOGGLE_KNOB, ID_TOGGLE_GAMEPAD, ID_TOGGLE_AUTOSTART]
    } else {
        &[ID_TOGGLE_GAMEPAD, ID_TOGGLE_AUTOSTART]
    };
    for (i, id) in rows.iter().enumerate() {
        if row_rect(i).contains(lx, ly) {
            return *id as i32;
        }
    }
    if show_update && update_card_rect(show_knob).contains(lx, ly) {
        return ID_INSTALL_UPDATE as i32;
    }
    if open_rect(show_knob, show_update).contains(lx, ly) {
        return ID_OPEN_WEB as i32;
    }
    if quit_rect(show_knob, show_update).contains(lx, ly) {
        return ID_QUIT as i32;
    }
    -1
}

/// Anti-aliased GDI+ shape helper (coordinates in logical px, scaled by `s`).
struct Painter {
    g: *mut c_void,
    s: f32,
}

impl Painter {
    unsafe fn round_path(&self, r: R, rad: f32) -> *mut c_void {
        let mut path: *mut c_void = std::ptr::null_mut();
        GdipCreatePath(0, &mut path);
        if path.is_null() {
            return path;
        }
        let (x, y, w, h) = (r.x * self.s, r.y * self.s, r.w * self.s, r.h * self.s);
        let d = (rad * 2.0 * self.s).min(w).min(h).max(0.5);
        GdipAddPathArc(path, x, y, d, d, 180.0, 90.0);
        GdipAddPathArc(path, x + w - d, y, d, d, 270.0, 90.0);
        GdipAddPathArc(path, x + w - d, y + h - d, d, d, 0.0, 90.0);
        GdipAddPathArc(path, x, y + h - d, d, d, 90.0, 90.0);
        GdipClosePathFigure(path);
        path
    }

    unsafe fn fill_round(&self, r: R, rad: f32, argb: u32) {
        let mut brush: *mut c_void = std::ptr::null_mut();
        GdipCreateSolidFill(argb, &mut brush);
        let path = self.round_path(r, rad);
        if !brush.is_null() && !path.is_null() {
            GdipFillPath(self.g, brush, path);
        }
        if !path.is_null() {
            GdipDeletePath(path);
        }
        if !brush.is_null() {
            GdipDeleteBrush(brush);
        }
    }

    unsafe fn stroke_round(&self, r: R, rad: f32, argb: u32, width: f32) {
        let wpx = (width * self.s).max(1.0);
        let inset = (wpx / 2.0) / self.s;
        let rr = R::new(r.x + inset, r.y + inset, r.w - inset * 2.0, r.h - inset * 2.0);
        let mut pen: *mut c_void = std::ptr::null_mut();
        GdipCreatePen1(argb, wpx, 2, &mut pen);
        let path = self.round_path(rr, (rad - inset).max(0.5));
        if !pen.is_null() && !path.is_null() {
            GdipDrawPath(self.g, pen, path);
        }
        if !path.is_null() {
            GdipDeletePath(path);
        }
        if !pen.is_null() {
            GdipDeletePen(pen);
        }
    }

    unsafe fn fill_ellipse(&self, r: R, argb: u32) {
        let mut brush: *mut c_void = std::ptr::null_mut();
        GdipCreateSolidFill(argb, &mut brush);
        if !brush.is_null() {
            GdipFillEllipse(
                self.g,
                brush,
                r.x * self.s,
                r.y * self.s,
                r.w * self.s,
                r.h * self.s,
            );
            GdipDeleteBrush(brush);
        }
    }

    unsafe fn fill_rect(&self, r: R, argb: u32) {
        let mut brush: *mut c_void = std::ptr::null_mut();
        GdipCreateSolidFill(argb, &mut brush);
        if !brush.is_null() {
            GdipFillRectangle(
                self.g,
                brush,
                r.x * self.s,
                r.y * self.s,
                r.w * self.s,
                (r.h * self.s).max(1.0),
            );
            GdipDeleteBrush(brush);
        }
    }
}

unsafe fn make_font(size: f32, weight: i32, face: &str, s: f32) -> *mut c_void {
    let face_w = wide(face);
    CreateFontW(
        -((size * s).round() as i32),
        0,
        0,
        0,
        weight,
        0,
        0,
        0,
        1, // DEFAULT_CHARSET
        0,
        0,
        CLEARTYPE_QUALITY,
        0,
        face_w.as_ptr(),
    )
}

unsafe fn draw_text_px(hdc: *mut c_void, font: *mut c_void, color: u32, text: &str, mut rc: Rect, flags: u32) {
    if text.is_empty() {
        return;
    }
    let w: Vec<u16> = text.encode_utf16().collect();
    SelectObject(hdc, font);
    SetTextColor(hdc, color);
    DrawTextW(
        hdc,
        w.as_ptr(),
        w.len() as i32,
        &mut rc,
        flags | DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX | DT_END_ELLIPSIS,
    );
}

unsafe fn draw_text(hdc: *mut c_void, font: *mut c_void, color: u32, text: &str, r: R, s: f32, flags: u32) {
    draw_text_px(hdc, font, color, text, r.to_px(s), flags);
}

unsafe fn text_width(hdc: *mut c_void, font: *mut c_void, text: &str) -> i32 {
    if text.is_empty() {
        return 0;
    }
    let w: Vec<u16> = text.encode_utf16().collect();
    SelectObject(hdc, font);
    let mut sz = SizeW { cx: 0, cy: 0 };
    GetTextExtentPoint32W(hdc, w.as_ptr(), w.len() as i32, &mut sz);
    sz.cx
}

/// Draws a glyph + label pair centered inside a button rect.
unsafe fn draw_button_content(
    hdc: *mut c_void,
    f_icon: *mut c_void,
    f_text: *mut c_void,
    glyph: &str,
    label: &str,
    color: u32,
    r: R,
    s: f32,
) {
    let px = r.to_px(s);
    let gw = text_width(hdc, f_icon, glyph);
    let tw = text_width(hdc, f_text, label);
    let gap = (7.0 * s).round() as i32;
    let total = gw + gap + tw;
    let left = px.left + ((px.right - px.left) - total) / 2;
    draw_text_px(
        hdc,
        f_icon,
        color,
        glyph,
        Rect { left, top: px.top, right: left + gw + 2, bottom: px.bottom },
        DT_LEFT,
    );
    draw_text_px(
        hdc,
        f_text,
        color,
        label,
        Rect { left: left + gw + gap, top: px.top, right: px.right, bottom: px.bottom },
        DT_LEFT,
    );
}

unsafe fn cached_icon(px: i32) -> *mut c_void {
    if ICON_PX.load(Ordering::Relaxed) == px {
        let h = ICON_HANDLE.load(Ordering::Relaxed);
        if h != 0 {
            return h as *mut c_void;
        }
    }
    let old = ICON_HANDLE.swap(0, Ordering::SeqCst);
    if old != 0 {
        DestroyIcon(old as *mut c_void);
    }
    let h = crate::win_tray::load_icon_sized(px);
    ICON_HANDLE.store(h as usize, Ordering::SeqCst);
    ICON_PX.store(px, Ordering::SeqCst);
    h
}

struct RowSpec {
    id: usize,
    glyph: &'static str,
    title: &'static str,
    sub: String,
    sub_warn: bool,
    disabled: bool,
    on: bool,
    accent: u32,
    accent_txt: u32,
}

unsafe fn paint(hwnd: *mut c_void) {
    let mut ps = zeroed::<PaintStruct>();
    let hdc = BeginPaint(hwnd, &mut ps);
    let mut rc = Rect { left: 0, top: 0, right: 0, bottom: 0 };
    GetClientRect(hwnd, &mut rc);
    let wpx = rc.right.max(1);
    let hpx = rc.bottom.max(1);

    let mem = CreateCompatibleDC(hdc);
    let bmp = CreateCompatibleBitmap(hdc, wpx, hpx);
    let old_bmp = SelectObject(mem, bmp);
    let s = DPI.load(Ordering::Relaxed).max(96) as f32 / 96.0;

    // Snapshot live state
    let mut profile = 0u8;
    let mut max_profiles = 4usize;
    let mut knob_on = false;
    let mut show_knob = true;
    let mut knob_label = String::from("Vol − / Vol +");
    let mut firmware = String::new();
    let mut polling_label = String::from("8K");
    let mut profile_names = [String::new(), String::new(), String::new(), String::new()];
    let mut gp_on = false;
    let mut driver_ok = true;
    let mut preset = String::from("Analog Movement");
    let mut hid_wireless = false;
    if let Some(st) = crate::GLOBAL_STATE.get() {
        if let Ok(g) = st.config.lock() {
            profile = g.profile & 3;
            max_profiles = g.max_profiles.clamp(1, 4) as usize;
            preset = g.preset_name.clone();
            show_knob = g.has_knob;
            if !g.knob_actions_label.trim().is_empty() {
                knob_label = g.knob_actions_label.clone();
            }
            firmware = g.firmware.clone();
            polling_label = g.polling_label.clone();
            profile_names = g.profile_names.clone();
        }
        knob_on = st.knob.is_enabled();
        gp_on = st.gamepad.is_enabled();
        driver_ok = st.gamepad.preview().driver_installed;
        hid_wireless = st.hid.is_open() && !st.hid.has_telemetry();
    }
    let kb = KB_CONNECTED.load(Ordering::Relaxed);
    let gp_disabled = !kb || hid_wireless;
    let auto_on = AUTOSTART_ON.load(Ordering::Relaxed);
    let hover = HOVER.load(Ordering::Relaxed);
    let upd_snap = current_update_snapshot();
    let show_update = LAST_SHOWN_UPDATE_CARD.load(Ordering::Relaxed);
    let h_log = popup_h(show_knob, show_update);

    let mut rows = Vec::with_capacity(3);
    if show_knob {
        rows.push(RowSpec {
            id: ID_TOGGLE_KNOB,
            glyph: GLYPH_KNOB,
            title: "Knob 2:1 Filter",
            sub: format!("1 input per detent · {knob_label}"),
            sub_warn: false,
            disabled: false,
            on: knob_on,
            accent: 0xFF2D_D4BF,
            accent_txt: cref(94, 234, 212),
        });
    }
    rows.push(RowSpec {
        id: ID_TOGGLE_GAMEPAD,
        glyph: GLYPH_GAMEPAD,
        title: "Gamepad Mode",
        sub: if !kb {
            "Keyboard offline".to_string()
        } else if hid_wireless {
            "USB wired required".to_string()
        } else if driver_ok {
            format!("{preset} · Xbox 360")
        } else {
            "ViGEmBus driver not installed".to_string()
        },
        sub_warn: kb && !hid_wireless && !driver_ok,
        disabled: gp_disabled,
        on: gp_on && !gp_disabled,
        accent: 0xFF34_D399,
        accent_txt: cref(110, 231, 183),
    });
    rows.push(RowSpec {
        id: ID_TOGGLE_AUTOSTART,
        glyph: GLYPH_AUTOSTART,
        title: "Start with Windows",
        sub: "Launch quietly on sign-in".to_string(),
        sub_warn: false,
        disabled: false,
        on: auto_on,
        accent: 0xFFF5_9E0B,
        accent_txt: cref(252, 211, 77),
    });

    // Background
    let bg = CreateSolidBrush(cref(13, 16, 23));
    FillRect(mem, &rc, bg);
    DeleteObject(bg);

    // ---- Shapes pass (GDI+ anti-aliased) ----
    let mut g: *mut c_void = std::ptr::null_mut();
    if GDIP_TOKEN.load(Ordering::Relaxed) != 0 && GdipCreateFromHDC(mem, &mut g) == 0 && !g.is_null() {
        GdipSetSmoothingMode(g, 4); // AntiAlias
        GdipSetPixelOffsetMode(g, 4); // Half
        let p = Painter { g, s };

        if !DWM_ROUNDED.load(Ordering::Relaxed) {
            p.stroke_round(R::new(0.0, 0.0, W, h_log), 12.0, 0xFF2A_2E37, 1.0);
        }

        // Logo tile
        let logo = R::new(14.0, 14.0, 40.0, 40.0);
        p.fill_round(logo, 12.0, 0x26F5_9E0B);
        p.stroke_round(logo, 12.0, 0x59F5_9E0B, 1.0);

        // Status dot
        p.fill_ellipse(
            R::new(64.0, 38.0, 7.0, 7.0),
            if kb { 0xFF34_D399 } else { 0xFF52_525B },
        );

        // Active profile badge
        if kb {
            let b = badge_rect();
            p.fill_round(b, 8.0, 0x1FF5_9E0B);
            p.stroke_round(b, 8.0, 0x4DF5_9E0B, 1.0);
        }

        // Dividers
        p.fill_rect(R::new(14.0, 64.0, W - 28.0, 1.0), 0xFF1C_2028);
        p.fill_rect(
            R::new(14.0, footer_divider_y(show_knob, show_update), W - 28.0, 1.0),
            0xFF1C_2028,
        );

        // Segmented profile switcher
        let seg_box = R::new(14.0, 94.0, W - 28.0, 36.0);
        p.fill_round(seg_box, 11.0, 0xFF08_0A0F);
        p.stroke_round(seg_box, 11.0, 0xFF23_262E, 1.0);
        for i in 0..max_profiles {
            let r = seg_rect(i, max_profiles);
            let id = (ID_PROFILE_0 + i) as i32;
            if kb && profile as usize == i {
                p.fill_round(r, 8.0, 0xFFF5_9E0B);
            } else if kb && hover == id {
                p.fill_round(r, 8.0, 0xFF19_1C24);
            }
        }

        // Toggle rows
        for (i, row) in rows.iter().enumerate() {
            let r = row_rect(i);
            if hover == row.id as i32 && !row.disabled {
                p.fill_round(r, 12.0, 0xFF15_1922);
            }
            let tile = R::new(r.x + 12.0, r.y + 9.0, 28.0, 28.0);
            if row.on {
                p.fill_round(tile, 8.0, (row.accent & 0x00FF_FFFF) | 0x2600_0000);
                p.stroke_round(tile, 8.0, (row.accent & 0x00FF_FFFF) | 0x6600_0000, 1.0);
            } else {
                p.fill_round(tile, 8.0, 0xFF15_181E);
                p.stroke_round(tile, 8.0, 0xFF26_2A31, 1.0);
            }
            let track = R::new(r.x + r.w - 12.0 - 38.0, r.y + 13.0, 38.0, 20.0);
            p.fill_round(track, 10.0, if row.on { row.accent } else { 0xFF2A_2D35 });
            let thumb_x = if row.on {
                track.x + track.w - 3.0 - 14.0
            } else {
                track.x + 3.0
            };
            p.fill_ellipse(
                R::new(thumb_x, track.y + 3.0, 14.0, 14.0),
                if row.on { 0xFF0B_0E14 } else { 0xFF8A_8A94 },
            );
        }

        // Update Available / Progress Card (shown only when a newer Helper release exists)
        if show_update {
            if let Some(ref u) = upd_snap {
                let ur = update_card_rect(show_knob);
                let is_err = u.phase == UpdatePhase::Error;
                let is_busy = u.is_busy();
                let uh = hover == ID_INSTALL_UPDATE as i32 && !is_busy;

                let (fill, border, icon_bg, icon_border) = if is_err {
                    (
                        if uh { 0x30EF_4444 } else { 0x20EF_4444 },
                        if uh { 0xB0EF_4444 } else { 0x70EF_4444 },
                        0x30EF_4444,
                        0x80EF_4444,
                    )
                } else {
                    (
                        if uh { 0x2DF5_9E0B } else { 0x1CF5_9E0B },
                        if uh { 0xB8F5_9E0B } else { 0x66F5_9E0B },
                        0x33F5_9E0B,
                        0x7AF5_9E0B,
                    )
                };
                p.fill_round(ur, 11.0, fill);
                p.stroke_round(ur, 11.0, border, 1.0);

                // Progress bar track when downloading/verifying/installing
                if is_busy {
                    let track = R::new(ur.x + 10.0, ur.y + ur.h - 7.0, ur.w - 20.0, 3.5);
                    p.fill_round(track, 2.0, 0x33F5_9E0B);
                    let pct = if u.phase == UpdatePhase::Downloading {
                        (u.percent as f32 / 100.0).clamp(0.06, 1.0)
                    } else {
                        1.0
                    };
                    let fill_w = (track.w * pct).max(6.0);
                    p.fill_round(
                        R::new(track.x, track.y, fill_w, track.h),
                        2.0,
                        0xFFF5_9E0B,
                    );
                }

                let tile = R::new(ur.x + 10.0, ur.y + 9.0, 28.0, 28.0);
                p.fill_round(tile, 8.0, icon_bg);
                p.stroke_round(tile, 8.0, icon_border, 1.0);
            }
        }

        // Footer buttons
        let o = open_rect(show_knob, show_update);
        p.fill_round(
            o,
            10.0,
            if hover == ID_OPEN_WEB as i32 { 0xFFFB_BF24 } else { 0xFFF5_9E0B },
        );
        let q = quit_rect(show_knob, show_update);
        let qh = hover == ID_QUIT as i32;
        p.fill_round(q, 10.0, if qh { 0x1FEF_4444 } else { 0xFF0F_1218 });
        p.stroke_round(q, 10.0, if qh { 0x80EF_4444 } else { 0xFF2A_2D35 }, 1.0);

        GdipDeleteGraphics(g);
    }

    // ---- App icon inside logo tile ----
    let icon_px = (24.0 * s).round() as i32;
    let icon = cached_icon(icon_px);
    if !icon.is_null() {
        let off = ((14.0 + 8.0) * s).round() as i32;
        DrawIconEx(mem, off, off, icon, icon_px, icon_px, 0, std::ptr::null_mut(), DI_NORMAL);
    }

    // ---- Text pass (GDI ClearType) ----
    SetBkMode(mem, TRANSPARENT_BK);
    let f_title = make_font(14.5, 600, "Segoe UI", s);
    let f_status = make_font(11.0, 400, "Segoe UI", s);
    let f_badge = make_font(11.0, 700, "Segoe UI", s);
    let f_label = make_font(10.0, 600, "Segoe UI", s);
    let f_seg = make_font(12.0, 700, "Segoe UI", s);
    let f_row = make_font(12.5, 600, "Segoe UI", s);
    let f_sub = make_font(11.0, 400, "Segoe UI", s);
    let f_btn = make_font(12.0, 600, "Segoe UI", s);
    let f_icon = make_font(14.0, 400, "Segoe MDL2 Assets", s);
    let f_icon_sm = make_font(13.0, 400, "Segoe MDL2 Assets", s);
    let old_font = SelectObject(mem, f_title);

    draw_text(mem, f_title, cref(244, 244, 245), "Gauss Helper", R::new(64.0, 14.0, W - 64.0 - 62.0, 22.0), s, DT_LEFT);
    let status_text = if kb {
        let fw = firmware.trim();
        let poll = polling_label.trim();
        if !fw.is_empty() && !poll.is_empty() {
            format!("{fw} · {poll}")
        } else if !fw.is_empty() {
            fw.to_string()
        } else {
            "Keyboard · Ready".to_string()
        }
    } else {
        "Waiting for keyboard".to_string()
    };
    draw_text(
        mem,
        f_status,
        if kb { cref(52, 211, 153) } else { cref(113, 113, 122) },
        &status_text,
        R::new(76.0, 33.0, W - 76.0 - 62.0, 17.0),
        s,
        DT_LEFT,
    );
    if kb {
        draw_text(mem, f_badge, cref(252, 211, 77), &format!("P{}", profile + 1), badge_rect(), s, DT_CENTER);
    }

    draw_text(mem, f_label, cref(113, 113, 122), "ONBOARD PROFILE", R::new(16.0, 72.0, 140.0, 18.0), s, DT_LEFT);
    if !kb {
        draw_text(mem, f_label, cref(82, 82, 91), "Offline", R::new(W - 16.0 - 110.0, 72.0, 110.0, 18.0), s, DT_RIGHT);
    } else {
        let preview_p = if hover >= ID_PROFILE_0 as i32
            && (hover - ID_PROFILE_0 as i32) < max_profiles as i32
        {
            (hover - ID_PROFILE_0 as i32) as usize
        } else {
            (profile as usize).min(max_profiles.saturating_sub(1))
        };
        let nick = profile_names[preview_p].trim();
        if !nick.is_empty() {
            draw_text(
                mem,
                f_label,
                cref(252, 211, 77),
                nick,
                R::new(W - 16.0 - 126.0, 72.0, 126.0, 18.0),
                s,
                DT_RIGHT,
            );
        }
    }
    for i in 0..max_profiles {
        let id = (ID_PROFILE_0 + i) as i32;
        let color = if !kb {
            cref(82, 82, 91)
        } else if profile as usize == i {
            cref(11, 14, 20)
        } else if hover == id {
            cref(228, 228, 231)
        } else {
            cref(161, 161, 170)
        };
        draw_text(mem, f_seg, color, &format!("P{}", i + 1), seg_rect(i, max_profiles), s, DT_CENTER);
    }

    for (i, row) in rows.iter().enumerate() {
        let r = row_rect(i);
        let tile = R::new(r.x + 12.0, r.y + 9.0, 28.0, 28.0);
        draw_text(
            mem,
            f_icon,
            if row.disabled {
                cref(82, 82, 91)
            } else if row.on {
                row.accent_txt
            } else {
                cref(113, 113, 122)
            },
            row.glyph,
            tile,
            s,
            DT_CENTER,
        );
        let text_w = r.w - 52.0 - 62.0;
        draw_text(
            mem,
            f_row,
            if row.disabled { cref(113, 113, 122) } else { cref(244, 244, 245) },
            row.title,
            R::new(r.x + 52.0, r.y + 6.0, text_w, 19.0),
            s,
            DT_LEFT,
        );
        draw_text(
            mem,
            f_sub,
            if row.disabled {
                cref(82, 82, 91)
            } else if row.sub_warn {
                cref(251, 191, 36)
            } else {
                cref(139, 139, 148)
            },
            &row.sub,
            R::new(r.x + 52.0, r.y + 24.0, text_w, 16.0),
            s,
            DT_LEFT,
        );
    }

    if show_update {
        if let Some(ref u) = upd_snap {
            let ur = update_card_rect(show_knob);
            let tile = R::new(ur.x + 10.0, ur.y + 9.0, 28.0, 28.0);
            let is_err = u.phase == UpdatePhase::Error;
            let ver = u.latest_version.as_deref().unwrap_or("new");
            let (title, sub, title_col, sub_col, icon_col) = match u.phase {
                UpdatePhase::Downloading => (
                    format!("Updating to v{ver}… {}%", u.percent),
                    "Downloading gauss-helper.exe".to_string(),
                    cref(254, 243, 199),
                    cref(252, 211, 77),
                    cref(252, 211, 77),
                ),
                UpdatePhase::Verifying => (
                    format!("Verifying v{ver}…"),
                    "Checking SHA-256 & PE signature".to_string(),
                    cref(254, 243, 199),
                    cref(252, 211, 77),
                    cref(252, 211, 77),
                ),
                UpdatePhase::Installing => (
                    format!("Installing v{ver}…"),
                    "Swapping Helper binary".to_string(),
                    cref(254, 243, 199),
                    cref(252, 211, 77),
                    cref(252, 211, 77),
                ),
                UpdatePhase::Restarting => (
                    format!("Restarting into v{ver}…"),
                    "Reconnecting automatically".to_string(),
                    cref(167, 243, 208),
                    cref(110, 231, 183),
                    cref(110, 231, 183),
                ),
                UpdatePhase::Error => (
                    "Update Failed · Click to retry".to_string(),
                    u.error
                        .clone()
                        .unwrap_or_else(|| "Check connection and try again".to_string()),
                    cref(254, 202, 202),
                    cref(252, 165, 165),
                    cref(252, 165, 165),
                ),
                _ => (
                    format!("Update Available · v{ver}"),
                    "Click to download & restart Helper".to_string(),
                    cref(254, 243, 199),
                    cref(252, 211, 77),
                    cref(252, 211, 77),
                ),
            };
            let _ = is_err;
            draw_text(mem, f_icon, icon_col, GLYPH_DOWNLOAD, tile, s, DT_CENTER);
            let text_w = ur.w - 46.0 - 10.0;
            draw_text(
                mem,
                f_row,
                title_col,
                &title,
                R::new(ur.x + 46.0, ur.y + 6.0, text_w, 18.0),
                s,
                DT_LEFT,
            );
            draw_text(
                mem,
                f_sub,
                sub_col,
                &sub,
                R::new(ur.x + 46.0, ur.y + 23.0, text_w, 15.0),
                s,
                DT_LEFT,
            );
        }
    }

    draw_button_content(mem, f_icon_sm, f_btn, GLYPH_GLOBE, "Open Gauss", cref(11, 14, 20), open_rect(show_knob, show_update), s);
    draw_button_content(
        mem,
        f_icon_sm,
        f_btn,
        GLYPH_POWER,
        "Quit",
        if hover == ID_QUIT as i32 { cref(252, 165, 165) } else { cref(161, 161, 170) },
        quit_rect(show_knob, show_update),
        s,
    );

    SelectObject(mem, old_font);
    for f in [f_title, f_status, f_badge, f_label, f_seg, f_row, f_sub, f_btn, f_icon, f_icon_sm] {
        DeleteObject(f);
    }

    BitBlt(hdc, 0, 0, wpx, hpx, mem, 0, 0, SRCCOPY);
    SelectObject(mem, old_bmp);
    DeleteObject(bmp);
    DeleteDC(mem);
    EndPaint(hwnd, &ps);
}

#[inline]
fn logical_from_lparam(l: isize) -> (f32, f32) {
    let x = (l & 0xffff) as i16 as f32;
    let y = ((l >> 16) & 0xffff) as i16 as f32;
    let s = DPI.load(Ordering::Relaxed).max(96) as f32 / 96.0;
    (x / s, y / s)
}

unsafe fn on_click(hwnd: *mut c_void, id: i32) {
    let tray = TRAY_HWND.load(Ordering::Relaxed) as *mut c_void;
    if id < 0 || tray.is_null() {
        return;
    }
    let idu = id as usize;
    if !is_hit_interactive(id) {
        return;
    }
    match idu {
        ID_PROFILE_0..=ID_PROFILE_3 => {
            // Optimistic highlight for instant feedback
            if let Some(st) = crate::GLOBAL_STATE.get() {
                if let Ok(mut g) = st.config.lock() {
                    g.profile = (idu - ID_PROFILE_0) as u8;
                }
            }
            InvalidateRect(hwnd, std::ptr::null(), 0);
            PostMessageW(tray, WM_COMMAND, idu, 0);
        }
        ID_OPEN_WEB | ID_QUIT => {
            hide();
            PostMessageW(tray, WM_COMMAND, idu, 0);
        }
        ID_INSTALL_UPDATE => {
            // Keep popup open so live download progress is visible right inside the card
            PostMessageW(tray, WM_COMMAND, idu, 0);
        }
        _ => {
            PostMessageW(tray, WM_COMMAND, idu, 0);
        }
    }
}

unsafe fn check_dismiss(hwnd: *mut c_void) {
    if (GetAsyncKeyState(VK_ESCAPE) as u16 & 0x8000) != 0 {
        hide();
        return;
    }
    let pressed = [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON]
        .iter()
        .any(|&vk| (GetAsyncKeyState(vk) as u16 & 0x8000) != 0);
    if !pressed {
        return;
    }
    let mut pt = Point { x: 0, y: 0 };
    GetCursorPos(&mut pt);
    let mut wr = Rect { left: 0, top: 0, right: 0, bottom: 0 };
    GetWindowRect(hwnd, &mut wr);
    let inside = pt.x >= wr.left && pt.x < wr.right && pt.y >= wr.top && pt.y < wr.bottom;
    if !inside {
        hide();
    }
}

unsafe extern "system" fn popup_wnd_proc(hwnd: *mut c_void, msg: u32, w_param: usize, l_param: isize) -> isize {
    match msg {
        WM_ERASEBKGND => 1,
        WM_PAINT => {
            paint(hwnd);
            0
        }
        WM_MOUSEACTIVATE => MA_NOACTIVATE,
        WM_SETCURSOR => {
            if (l_param & 0xFFFF) == 1 {
                let id = HOVER.load(Ordering::Relaxed);
                let cur = if is_hit_interactive(id) { IDC_HAND } else { IDC_ARROW };
                SetCursor(LoadCursorW(std::ptr::null_mut(), cur as *const u16));
                return 1;
            }
            DefWindowProcW(hwnd, msg, w_param, l_param)
        }
        WM_DPICHANGED => 0,
        WM_MOUSEMOVE => {
            if !TRACKING.swap(true, Ordering::Relaxed) {
                let mut tme = TrackMouseEventS {
                    cb_size: size_of::<TrackMouseEventS>() as u32,
                    dw_flags: TME_LEAVE,
                    hwnd_track: hwnd,
                    dw_hover_time: 0,
                };
                TrackMouseEvent(&mut tme);
            }
            let (lx, ly) = logical_from_lparam(l_param);
            let id = hit_test(lx, ly);
            if HOVER.swap(id, Ordering::Relaxed) != id {
                let cur = if is_hit_interactive(id) { IDC_HAND } else { IDC_ARROW };
                SetCursor(LoadCursorW(std::ptr::null_mut(), cur as *const u16));
                InvalidateRect(hwnd, std::ptr::null(), 0);
            }
            0
        }
        WM_MOUSELEAVE => {
            TRACKING.store(false, Ordering::Relaxed);
            if HOVER.swap(-1, Ordering::Relaxed) != -1 {
                InvalidateRect(hwnd, std::ptr::null(), 0);
            }
            0
        }
        WM_LBUTTONUP => {
            let (lx, ly) = logical_from_lparam(l_param);
            on_click(hwnd, hit_test(lx, ly));
            0
        }
        WM_TIMER => {
            if w_param == TIMER_ID {
                check_dismiss(hwnd);
            }
            0
        }
        WM_APP_POPUP_REFRESH => {
            InvalidateRect(hwnd, std::ptr::null(), 0);
            0
        }
        _ => DefWindowProcW(hwnd, msg, w_param, l_param),
    }
}

unsafe fn monitor_dpi(mon: *mut c_void) -> u32 {
    let name = wide("shcore.dll");
    let h = LoadLibraryW(name.as_ptr());
    if !h.is_null() {
        let p = GetProcAddress(h, b"GetDpiForMonitor\0".as_ptr());
        if !p.is_null() {
            let f: unsafe extern "system" fn(*mut c_void, i32, *mut u32, *mut u32) -> i32 =
                std::mem::transmute(p);
            let (mut x, mut y) = (96u32, 96u32);
            if f(mon, 0, &mut x, &mut y) >= 0 {
                return x.max(96);
            }
        }
    }
    96
}

/// Creates the hidden popup window on the tray GUI thread. Call once at startup.
pub fn init_on_main_thread(tray_hwnd: usize) {
    TRAY_HWND.store(tray_hwnd, Ordering::SeqCst);
    unsafe {
        let input = GdiplusStartupInput {
            version: 1,
            debug_cb: std::ptr::null_mut(),
            suppress_bg_thread: 0,
            suppress_codecs: 0,
        };
        let mut token: usize = 0;
        if GdiplusStartup(&mut token, &input, std::ptr::null_mut()) == 0 {
            GDIP_TOKEN.store(token.max(1), Ordering::SeqCst);
        }

        let class_name = wide("GaussHelperTrayPopup");
        let title = wide("Gauss Helper");
        let hinst = GetModuleHandleW(std::ptr::null());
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
            lpsz_class_name: class_name.as_ptr(),
            h_icon_sm: std::ptr::null_mut(),
        };
        RegisterClassExW(&wc);

        let hwnd = CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            class_name.as_ptr(),
            title.as_ptr(),
            WS_POPUP,
            0,
            0,
            1,
            1,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            hinst,
            std::ptr::null_mut(),
        );
        if hwnd.is_null() {
            return;
        }

        // Windows 11: native anti-aliased rounded corners + system shadow + subtle border
        let corner_pref: u32 = 2; // DWMWCP_ROUND
        let hr = DwmSetWindowAttribute(hwnd, 33, &corner_pref as *const u32 as *const c_void, 4);
        if hr >= 0 {
            DWM_ROUNDED.store(true, Ordering::SeqCst);
            let border: u32 = cref(42, 46, 55);
            DwmSetWindowAttribute(hwnd, 34, &border as *const u32 as *const c_void, 4);
        } else {
            // Windows 10 fallback: classic drop shadow + region-clipped rounded corners
            let style = GetClassLongPtrW(hwnd, GCL_STYLE);
            SetClassLongPtrW(hwnd, GCL_STYLE, style | CS_DROPSHADOW);
        }

        POPUP_HWND.store(hwnd as usize, Ordering::SeqCst);
    }
}

pub fn is_visible() -> bool {
    VISIBLE.load(Ordering::Relaxed)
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

/// Opens the popup at the cursor (or closes it if already open).
pub fn toggle_at_cursor() {
    if is_visible() {
        hide();
        return;
    }
    // The same click that dismissed the popup (on the tray icon) must not instantly reopen it
    if now_ms().saturating_sub(LAST_HIDE_MS.load(Ordering::Relaxed)) < 250 {
        return;
    }
    show_at_cursor();
}

/// Re-reads cached state (autostart, update availability) and repaints/resizes if visible.
/// Call on the tray GUI thread.
pub fn refresh() {
    AUTOSTART_ON.store(get_autostart().enabled, Ordering::Relaxed);
    LAST_MAX_PROFILES.store(max_profiles_count() as u32, Ordering::SeqCst);
    if let Some(st) = crate::GLOBAL_STATE.get() {
        if st.hid.is_open_and_present() {
            KB_CONNECTED.store(true, Ordering::Relaxed);
        } else {
            KB_CONNECTED.store(false, Ordering::Relaxed);
            let hid = std::sync::Arc::clone(&st.hid);
            std::thread::spawn(move || {
                let ok = hid.probe_connected_self(None);
                KB_CONNECTED.store(ok, Ordering::Relaxed);
                let h = POPUP_HWND.load(Ordering::Relaxed);
                if h != 0 && VISIBLE.load(Ordering::Relaxed) {
                    unsafe {
                        PostMessageW(h as *mut c_void, WM_APP_POPUP_REFRESH, 0, 0);
                    }
                }
            });
        }
    }
    let hwnd = POPUP_HWND.load(Ordering::Relaxed) as *mut c_void;
    if !hwnd.is_null() && is_visible() {
        let want_knob = has_knob_card();
        let want_update = has_update_card();
        let prev_knob = LAST_SHOWN_KNOB_CARD.swap(want_knob, Ordering::SeqCst);
        let prev_update = LAST_SHOWN_UPDATE_CARD.swap(want_update, Ordering::SeqCst);
        unsafe {
            if prev_knob != want_knob || prev_update != want_update {
                let s = DPI.load(Ordering::Relaxed).max(96) as f32 / 96.0;
                let w = (W * s).round() as i32;
                let h = (popup_h(want_knob, want_update) * s).round() as i32;
                let mut wr = Rect { left: 0, top: 0, right: 0, bottom: 0 };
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
    }
}

fn show_at_cursor() {
    let hwnd = POPUP_HWND.load(Ordering::Relaxed) as *mut c_void;
    if hwnd.is_null() {
        return;
    }
    if let Some(st) = crate::GLOBAL_STATE.get() {
        st.check_update_async(false);
    }
    let show_knob = has_knob_card();
    let show_update = has_update_card();
    LAST_SHOWN_KNOB_CARD.store(show_knob, Ordering::SeqCst);
    LAST_SHOWN_UPDATE_CARD.store(show_update, Ordering::SeqCst);
    LAST_MAX_PROFILES.store(max_profiles_count() as u32, Ordering::SeqCst);

    unsafe {
        let mut pt = Point { x: 0, y: 0 };
        GetCursorPos(&mut pt);
        let mon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        let mut mi = zeroed::<MonitorInfo>();
        mi.cb_size = size_of::<MonitorInfo>() as u32;
        let work = if !mon.is_null() && GetMonitorInfoW(mon, &mut mi) != 0 {
            mi.rc_work
        } else {
            Rect { left: 0, top: 0, right: 1920, bottom: 1040 }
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

        // Refresh cached state before first paint
        AUTOSTART_ON.store(get_autostart().enabled, Ordering::Relaxed);
        let hid_open = crate::GLOBAL_STATE
            .get()
            .map(|st| st.hid.is_open_and_present())
            .unwrap_or(false);
        if hid_open {
            KB_CONNECTED.store(true, Ordering::Relaxed);
        } else {
            KB_CONNECTED.store(false, Ordering::Relaxed);
            if let Some(st) = crate::GLOBAL_STATE.get() {
                let hid = std::sync::Arc::clone(&st.hid);
                std::thread::spawn(move || {
                    let ok = hid.probe_connected_self(None);
                    KB_CONNECTED.store(ok, Ordering::Relaxed);
                    let h = POPUP_HWND.load(Ordering::Relaxed);
                    if h != 0 {
                        PostMessageW(h as *mut c_void, WM_APP_POPUP_REFRESH, 0, 0);
                    }
                });
            }
        }

        if !DWM_ROUNDED.load(Ordering::Relaxed) {
            let r = (24.0 * s).round() as i32;
            let rgn = CreateRoundRectRgn(0, 0, w + 1, h + 1, r, r);
            if !rgn.is_null() {
                SetWindowRgn(hwnd, rgn, 0);
            }
        }

        HOVER.store(-1, Ordering::Relaxed);
        TRACKING.store(false, Ordering::Relaxed);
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
