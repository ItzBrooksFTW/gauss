#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod install;

use install::{
    compare_semver, install_dir, installed_version, is_already_installed, run_install,
    run_uninstall, saved_tray_low_memory, InstallOptions, APP_VERSION, ICON_BYTES,
};
use std::ffi::c_void;
use std::mem::{size_of, zeroed};
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, AtomicUsize, Ordering};
use std::sync::Mutex;

const W: f32 = 520.0;
const H: f32 = 544.0;

const ID_CLOSE: i32 = 1;
const ID_CARD_DESKTOP: i32 = 10;
const ID_CARD_HELPER: i32 = 11;
const ID_OPT_STARTMENU: i32 = 20;
const ID_OPT_DESKTOP: i32 = 21;
const ID_OPT_AUTOSTART: i32 = 22;
const ID_OPT_LAUNCH: i32 = 23;
const ID_TRAY_LOW_MEM: i32 = 24;
const ID_TRAY_FAST_OPEN: i32 = 25;
const ID_INSTALL: i32 = 30;
const ID_UNINSTALL: i32 = 31;
const ID_CONFIRM_UNINSTALL: i32 = 32;
const ID_FINISH: i32 = 33;
const ID_BACK_TO_SETUP: i32 = 34;
const ID_OPT_DELETE_DATA: i32 = 35;

const WM_DESTROY: u32 = 0x0002;
const WM_PAINT: u32 = 0x000F;
const WM_ERASEBKGND: u32 = 0x0014;
const WM_NCHITTEST: u32 = 0x0084;
const WM_MOUSEMOVE: u32 = 0x0200;
const WM_LBUTTONUP: u32 = 0x0202;
const WM_MOUSELEAVE: u32 = 0x02A3;
const WM_APP_PROGRESS: u32 = 0x8030;

const HTCAPTION: isize = 2;
const HTCLIENT: isize = 1;

const WS_POPUP: u32 = 0x8000_0000;
const WS_VISIBLE: u32 = 0x1000_0000;
const WS_MINIMIZEBOX: u32 = 0x0002_0000;
const WS_EX_APPWINDOW: u32 = 0x0004_0000;
const SPI_GETWORKAREA: u32 = 0x0030;
const TME_LEAVE: u32 = 0x0000_0002;
const CS_DROPSHADOW: usize = 0x0002_0000;
const GCL_STYLE: i32 = -26;
const SRCCOPY: u32 = 0x00CC_0020;
const DI_NORMAL: u32 = 0x0003;
const TRANSPARENT_BK: i32 = 1;
const CLEARTYPE_QUALITY: u32 = 5;
const DT_LEFT: u32 = 0x0000;
const DT_CENTER: u32 = 0x0001;
const DT_RIGHT: u32 = 0x0002;
const DT_VCENTER: u32 = 0x0004;
const DT_WORDBREAK: u32 = 0x0010;
const DT_SINGLELINE: u32 = 0x0020;
const DT_NOPREFIX: u32 = 0x0800;
const DT_END_ELLIPSIS: u32 = 0x8000;

const GLYPH_CHECK: &str = "\u{E73E}";
const GLYPH_CLOSE: &str = "\u{E8BB}";
const GLYPH_DESKTOP: &str = "\u{E7F4}";
const GLYPH_HELPER: &str = "\u{E945}";
const GLYPH_DOWNLOAD: &str = "\u{E896}";
const GLYPH_TRASH: &str = "\u{E74D}";
const GLYPH_WARN: &str = "\u{E7BA}";

#[derive(Clone, Copy, PartialEq, Eq)]
enum Stage {
    Setup,
    UninstallConfirm,
    Working,
    DoneInstall,
    DoneUninstall,
    Error,
}

struct UiState {
    stage: Stage,
    opts: InstallOptions,
    already_installed: bool,
    installed_ver: Option<String>,
    started_in_uninstall_mode: bool,
    delete_user_data: bool,
    progress: u32,
    status: String,
    error: String,
}

static STATE: Mutex<Option<UiState>> = Mutex::new(None);
static MAIN_HWND: AtomicUsize = AtomicUsize::new(0);
static HOVER: AtomicI32 = AtomicI32::new(-1);
static TRACKING: AtomicBool = AtomicBool::new(false);
static DPI: AtomicU32 = AtomicU32::new(96);
static DWM_ROUNDED: AtomicBool = AtomicBool::new(false);
static GDIP_TOKEN: AtomicUsize = AtomicUsize::new(0);
static ICON_HANDLE: AtomicUsize = AtomicUsize::new(0);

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
struct GdiplusStartupInput {
    version: u32,
    debug_cb: *mut c_void,
    suppress_bg_thread: i32,
    suppress_codecs: i32,
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn GetModuleHandleW(name: *const u16) -> *mut c_void;
    fn GetProcAddress(hmodule: *mut c_void, name: *const u8) -> *mut c_void;
    fn CreateMutexW(attrs: *mut c_void, initial_owner: i32, name: *const u16) -> *mut c_void;
    fn GetLastError() -> u32;
    fn CloseHandle(h: *mut c_void) -> i32;
}

#[cfg(windows)]
#[link(name = "user32")]
extern "system" {
    fn SetProcessDPIAware() -> i32;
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
    fn GetMessageW(msg: *mut Msg, hwnd: *mut c_void, min: u32, max: u32) -> i32;
    fn TranslateMessage(msg: *const Msg) -> i32;
    fn DispatchMessageW(msg: *const Msg) -> isize;
    fn PostQuitMessage(code: i32);
    fn DestroyWindow(hwnd: *mut c_void) -> i32;
    fn FindWindowW(class_name: *const u16, window_name: *const u16) -> *mut c_void;
    fn ShowWindow(hwnd: *mut c_void, cmd_show: i32) -> i32;
    fn SetForegroundWindow(hwnd: *mut c_void) -> i32;
    fn InvalidateRect(hwnd: *mut c_void, rect: *const Rect, erase: i32) -> i32;
    fn BeginPaint(hwnd: *mut c_void, ps: *mut PaintStruct) -> *mut c_void;
    fn EndPaint(hwnd: *mut c_void, ps: *const PaintStruct) -> i32;
    fn GetClientRect(hwnd: *mut c_void, rect: *mut Rect) -> i32;
    fn GetWindowRect(hwnd: *mut c_void, rect: *mut Rect) -> i32;
    fn FillRect(hdc: *mut c_void, rect: *const Rect, brush: *mut c_void) -> i32;
    fn DrawTextW(hdc: *mut c_void, text: *const u16, cch: i32, rect: *mut Rect, fmt: u32) -> i32;
    fn PostMessageW(hwnd: *mut c_void, msg: u32, w: usize, l: isize) -> i32;
    fn TrackMouseEvent(tme: *mut TrackMouseEventS) -> i32;
    fn SetWindowRgn(hwnd: *mut c_void, rgn: *mut c_void, redraw: i32) -> i32;
    fn LoadCursorW(inst: *mut c_void, name: *const u16) -> *mut c_void;
    fn GetClassLongPtrW(hwnd: *mut c_void, index: i32) -> usize;
    fn SetClassLongPtrW(hwnd: *mut c_void, index: i32, value: usize) -> usize;
    fn SystemParametersInfoW(action: u32, param: u32, pv: *mut c_void, winini: u32) -> i32;
    fn CreateIconFromResourceEx(
        bits: *const u8,
        size: u32,
        f_icon: i32,
        ver: u32,
        cx: i32,
        cy: i32,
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
}

#[cfg(windows)]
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

#[cfg(windows)]
#[link(name = "dwmapi")]
extern "system" {
    fn DwmSetWindowAttribute(hwnd: *mut c_void, attr: u32, pv: *const c_void, cb: u32) -> i32;
}

#[cfg(windows)]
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
    fn GdipFillRectangle(
        g: *mut c_void,
        brush: *mut c_void,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
    ) -> i32;
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[inline]
const fn cref(r: u8, g: u8, b: u8) -> u32 {
    (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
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

fn close_rect() -> R {
    R::new(W - 44.0, 16.0, 28.0, 28.0)
}
fn card_desktop_rect() -> R {
    R::new(24.0, 108.0, W - 48.0, 74.0)
}
fn card_helper_rect() -> R {
    R::new(24.0, 192.0, W - 48.0, 74.0)
}
fn opt_rect(idx: usize) -> R {
    let col = (idx % 2) as f32;
    let row = (idx / 2) as f32;
    let cw = (W - 48.0 - 12.0) / 2.0;
    R::new(24.0 + col * (cw + 12.0), 300.0 + row * 34.0, cw, 28.0)
}
fn tray_low_mem_rect() -> R {
    let bw = (W - 48.0 - 12.0) / 2.0;
    R::new(28.0, 388.0, bw, 28.0)
}
fn tray_fast_open_rect() -> R {
    let bw = (W - 48.0 - 12.0) / 2.0;
    R::new(28.0 + bw + 4.0, 388.0, bw, 28.0)
}
fn primary_btn_rect() -> R {
    R::new(W - 24.0 - 172.0, H - 62.0, 172.0, 40.0)
}
fn secondary_btn_rect() -> R {
    R::new(W - 24.0 - 172.0 - 10.0 - 92.0, H - 62.0, 92.0, 40.0)
}
fn left_btn_rect() -> R {
    R::new(24.0, H - 62.0, 114.0, 40.0)
}
fn delete_data_rect() -> R {
    R::new(24.0, 310.0, W - 48.0, 74.0)
}

#[cfg(windows)]
struct Painter {
    g: *mut c_void,
    s: f32,
}

#[cfg(windows)]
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

#[cfg(windows)]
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
        1,
        0,
        0,
        CLEARTYPE_QUALITY,
        0,
        face_w.as_ptr(),
    )
}

#[cfg(windows)]
unsafe fn draw_text_px(
    hdc: *mut c_void,
    font: *mut c_void,
    color: u32,
    text: &str,
    mut rc: Rect,
    flags: u32,
) {
    if text.is_empty() {
        return;
    }
    let w: Vec<u16> = text.encode_utf16().collect();
    SelectObject(hdc, font);
    SetTextColor(hdc, color);
    DrawTextW(hdc, w.as_ptr(), w.len() as i32, &mut rc, flags | DT_NOPREFIX);
}

#[cfg(windows)]
unsafe fn draw_text(
    hdc: *mut c_void,
    font: *mut c_void,
    color: u32,
    text: &str,
    r: R,
    s: f32,
    flags: u32,
) {
    draw_text_px(
        hdc,
        font,
        color,
        text,
        r.to_px(s),
        flags | DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS,
    );
}

#[cfg(windows)]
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

#[cfg(windows)]
unsafe fn draw_btn_label(
    hdc: *mut c_void,
    f_icon: *mut c_void,
    f_text: *mut c_void,
    glyph: Option<&str>,
    label: &str,
    color: u32,
    r: R,
    s: f32,
) {
    let px = r.to_px(s);
    if let Some(g) = glyph {
        let gw = text_width(hdc, f_icon, g);
        let tw = text_width(hdc, f_text, label);
        let gap = (7.0 * s).round() as i32;
        let left = px.left + ((px.right - px.left) - (gw + gap + tw)) / 2;
        draw_text_px(
            hdc,
            f_icon,
            color,
            g,
            Rect { left, top: px.top, right: left + gw + 2, bottom: px.bottom },
            DT_LEFT | DT_SINGLELINE | DT_VCENTER,
        );
        draw_text_px(
            hdc,
            f_text,
            color,
            label,
            Rect { left: left + gw + gap, top: px.top, right: px.right, bottom: px.bottom },
            DT_LEFT | DT_SINGLELINE | DT_VCENTER,
        );
    } else {
        draw_text_px(
            hdc,
            f_text,
            color,
            label,
            px,
            DT_CENTER | DT_SINGLELINE | DT_VCENTER,
        );
    }
}

#[cfg(windows)]
unsafe fn load_embedded_icon(target_px: i32) -> *mut c_void {
    if ICON_BYTES.len() < 22 {
        return std::ptr::null_mut();
    }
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
            let diff = w - target_px;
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
        CreateIconFromResourceEx(
            ICON_BYTES[off..].as_ptr(),
            size as u32,
            1,
            0x0003_0000,
            target_px,
            target_px,
            0,
        )
    } else {
        std::ptr::null_mut()
    }
}

fn hit_test(lx: f32, ly: f32) -> i32 {
    let guard = match STATE.lock() {
        Ok(g) => g,
        Err(_) => return -1,
    };
    let Some(st) = guard.as_ref() else {
        return -1;
    };

    if st.stage != Stage::Working && close_rect().contains(lx, ly) {
        return ID_CLOSE;
    }

    match st.stage {
        Stage::Setup => {
            if card_desktop_rect().contains(lx, ly) {
                return ID_CARD_DESKTOP;
            }
            if card_helper_rect().contains(lx, ly) {
                return ID_CARD_HELPER;
            }
            for i in 0..4 {
                if opt_rect(i).contains(lx, ly) {
                    return ID_OPT_STARTMENU + i as i32;
                }
            }
            if st.opts.install_desktop {
                if tray_low_mem_rect().contains(lx, ly) {
                    return ID_TRAY_LOW_MEM;
                }
                if tray_fast_open_rect().contains(lx, ly) {
                    return ID_TRAY_FAST_OPEN;
                }
            }
            if primary_btn_rect().contains(lx, ly) {
                return ID_INSTALL;
            }
            if secondary_btn_rect().contains(lx, ly) {
                return ID_CLOSE;
            }
            if st.already_installed && left_btn_rect().contains(lx, ly) {
                return ID_UNINSTALL;
            }
            -1
        }
        Stage::UninstallConfirm => {
            if delete_data_rect().contains(lx, ly) {
                return ID_OPT_DELETE_DATA;
            }
            if primary_btn_rect().contains(lx, ly) {
                return ID_CONFIRM_UNINSTALL;
            }
            if secondary_btn_rect().contains(lx, ly) {
                return if st.started_in_uninstall_mode {
                    ID_CLOSE
                } else {
                    ID_BACK_TO_SETUP
                };
            }
            -1
        }
        Stage::DoneInstall | Stage::DoneUninstall | Stage::Error => {
            if primary_btn_rect().contains(lx, ly) {
                return ID_FINISH;
            }
            -1
        }
        Stage::Working => -1,
    }
}

#[cfg(windows)]
fn start_worker(is_uninstall: bool) {
    let (opts, delete_user_data) = {
        let mut guard = match STATE.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        let Some(st) = guard.as_mut() else { return };
        st.stage = Stage::Working;
        st.progress = 5;
        st.status = if is_uninstall {
            "Preparing uninstall…".to_string()
        } else {
            "Preparing installation…".to_string()
        };
        st.error.clear();
        (st.opts.clone(), st.delete_user_data)
    };

    let hwnd_raw = MAIN_HWND.load(Ordering::Relaxed);
    if hwnd_raw != 0 {
        unsafe {
            InvalidateRect(hwnd_raw as *mut c_void, std::ptr::null(), 0);
        }
    }

    std::thread::spawn(move || {
        let notify = |pct: u32, msg: &str| {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.progress = pct;
                    st.status = msg.to_string();
                }
            }
            let h = MAIN_HWND.load(Ordering::Relaxed);
            if h != 0 {
                unsafe {
                    PostMessageW(h as *mut c_void, WM_APP_PROGRESS, 0, 0);
                }
            }
        };

        let result = if is_uninstall {
            run_uninstall(delete_user_data, notify)
        } else {
            run_install(&opts, notify)
        };

        if let Ok(mut g) = STATE.lock() {
            if let Some(st) = g.as_mut() {
                match result {
                    Ok(()) => {
                        st.progress = 100;
                        st.stage = if is_uninstall {
                            Stage::DoneUninstall
                        } else {
                            Stage::DoneInstall
                        };
                    }
                    Err(e) => {
                        st.error = e;
                        st.stage = Stage::Error;
                    }
                }
            }
        }
        let h = MAIN_HWND.load(Ordering::Relaxed);
        if h != 0 {
            unsafe {
                PostMessageW(h as *mut c_void, WM_APP_PROGRESS, 0, 0);
            }
        }
    });
}

#[cfg(windows)]
unsafe fn handle_click(hwnd: *mut c_void, id: i32) {
    match id {
        ID_CLOSE => {
            DestroyWindow(hwnd);
        }
        ID_CARD_DESKTOP => {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.opts.install_desktop = !st.opts.install_desktop;
                }
            }
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
        ID_CARD_HELPER => {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.opts.install_helper = !st.opts.install_helper;
                }
            }
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
        ID_OPT_STARTMENU => {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.opts.start_menu_shortcuts = !st.opts.start_menu_shortcuts;
                }
            }
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
        ID_OPT_DESKTOP => {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.opts.desktop_shortcut = !st.opts.desktop_shortcut;
                }
            }
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
        ID_OPT_AUTOSTART => {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.opts.start_with_windows = !st.opts.start_with_windows;
                }
            }
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
        ID_OPT_LAUNCH => {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.opts.launch_after = !st.opts.launch_after;
                }
            }
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
        ID_TRAY_LOW_MEM => {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.opts.tray_low_memory = true;
                }
            }
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
        ID_TRAY_FAST_OPEN => {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.opts.tray_low_memory = false;
                }
            }
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
        ID_INSTALL => {
            let valid = STATE
                .lock()
                .ok()
                .and_then(|g| g.as_ref().map(|s| s.opts.install_desktop || s.opts.install_helper))
                .unwrap_or(false);
            if valid {
                start_worker(false);
            }
        }
        ID_UNINSTALL => {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.stage = Stage::UninstallConfirm;
                    st.delete_user_data = false;
                }
            }
            HOVER.store(-1, Ordering::Relaxed);
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
        ID_BACK_TO_SETUP => {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.stage = Stage::Setup;
                    st.delete_user_data = false;
                }
            }
            HOVER.store(-1, Ordering::Relaxed);
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
        ID_OPT_DELETE_DATA => {
            if let Ok(mut g) = STATE.lock() {
                if let Some(st) = g.as_mut() {
                    st.delete_user_data = !st.delete_user_data;
                }
            }
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
        ID_CONFIRM_UNINSTALL => {
            start_worker(true);
        }
        ID_FINISH => {
            let launch_opts = STATE.lock().ok().and_then(|g| {
                g.as_ref().and_then(|s| {
                    if s.stage == Stage::DoneInstall && s.opts.launch_after {
                        Some(s.opts.clone())
                    } else {
                        None
                    }
                })
            });
            if let Some(opts) = launch_opts {
                install::launch_installed(&opts);
            }
            DestroyWindow(hwnd);
        }
        _ => {}
    }
}

#[cfg(windows)]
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

    let (
        stage,
        opts,
        already_installed,
        installed_ver,
        started_in_uninstall_mode,
        delete_user_data,
        progress,
        status,
        error_msg,
    ) = match STATE.lock() {
        Ok(g) => match g.as_ref() {
            Some(st) => (
                st.stage,
                st.opts.clone(),
                st.already_installed,
                st.installed_ver.clone(),
                st.started_in_uninstall_mode,
                st.delete_user_data,
                st.progress,
                st.status.clone(),
                st.error.clone(),
            ),
            None => (
                Stage::Setup,
                InstallOptions::default(),
                false,
                None,
                false,
                false,
                0,
                String::new(),
                String::new(),
            ),
        },
        Err(_) => (
            Stage::Setup,
            InstallOptions::default(),
            false,
            None,
            false,
            false,
            0,
            String::new(),
            String::new(),
        ),
    };
    let hover = HOVER.load(Ordering::Relaxed);
    let can_install = opts.install_desktop || opts.install_helper;

    // Version comparison state for header pill, subtitle, and button text
    let cmp_ver = installed_ver
        .as_deref()
        .map(|cur| compare_semver(APP_VERSION, cur));
    let (pill_text, pill_w, pill_fill, pill_stroke, pill_txt_color) = match (&installed_ver, cmp_ver) {
        (Some(cur), Some(c)) if c > 0 => (
            format!("v{cur} \u{2192} v{APP_VERSION}"),
            126.0f32,
            0x2234_D399u32,
            0x6634_D399u32,
            cref(110, 231, 183),
        ),
        (Some(cur), Some(c)) if c < 0 => (
            format!("v{cur} \u{2192} v{APP_VERSION}"),
            126.0f32,
            0x22F5_9E0Bu32,
            0x66F5_9E0Bu32,
            cref(252, 211, 77),
        ),
        (Some(_), Some(0)) => (
            format!("v{APP_VERSION} · Installed"),
            122.0f32,
            0x1F2D_D4BFu32,
            0x552D_D4BFu32,
            cref(94, 234, 212),
        ),
        _ => (
            format!("v{APP_VERSION}"),
            54.0f32,
            0x1FF5_9E0Bu32,
            0x4DF5_9E0Bu32,
            cref(252, 211, 77),
        ),
    };
    let pill_r = R::new(182.0, 20.0, pill_w, 21.0);

    let bg = CreateSolidBrush(cref(11, 14, 21));
    FillRect(mem, &rc, bg);
    DeleteObject(bg);

    // ---- Shapes pass (GDI+ anti-aliased) ----
    let mut g: *mut c_void = std::ptr::null_mut();
    if GDIP_TOKEN.load(Ordering::Relaxed) != 0 && GdipCreateFromHDC(mem, &mut g) == 0 && !g.is_null() {
        GdipSetSmoothingMode(g, 4);
        GdipSetPixelOffsetMode(g, 4);
        let p = Painter { g, s };

        if !DWM_ROUNDED.load(Ordering::Relaxed) {
            p.stroke_round(R::new(0.0, 0.0, W, H), 14.0, 0xFF2A_2E37, 1.0);
        }

        // Top subtle header backdrop & divider
        p.fill_rect(R::new(0.0, 0.0, W, 78.0), 0xFF0E_121B);
        p.fill_rect(R::new(0.0, 78.0, W, 1.0), 0xFF1E_232D);
        p.fill_rect(R::new(0.0, H - 78.0, W, 1.0), 0xFF1E_232D);

        // Logo tile
        let logo = R::new(24.0, 18.0, 42.0, 42.0);
        p.fill_round(logo, 12.0, 0x26F5_9E0B);
        p.stroke_round(logo, 12.0, 0x59F5_9E0B, 1.0);

        // Version pill
        p.fill_round(pill_r, 10.5, pill_fill);
        p.stroke_round(pill_r, 10.5, pill_stroke, 1.0);

        // Close button
        if stage != Stage::Working {
            let cr = close_rect();
            if hover == ID_CLOSE {
                p.fill_round(cr, 8.0, 0x26EF_4444);
            }
        }

        match stage {
            Stage::Setup => {
                // Component cards
                for (id, rect, checked, accent) in [
                    (ID_CARD_DESKTOP, card_desktop_rect(), opts.install_desktop, 0xFFF5_9E0Bu32),
                    (ID_CARD_HELPER, card_helper_rect(), opts.install_helper, 0xFF2D_D4BFu32),
                ] {
                    let is_h = hover == id;
                    let fill = if checked {
                        0xFF12_1722
                    } else if is_h {
                        0xFF10_141E
                    } else {
                        0xFF0D_1018
                    };
                    let border = if checked {
                        (accent & 0x00FF_FFFF) | 0x8000_0000
                    } else if is_h {
                        0xFF34_3946
                    } else {
                        0xFF20_2530
                    };
                    p.fill_round(rect, 13.0, fill);
                    p.stroke_round(rect, 13.0, border, if checked { 1.3 } else { 1.0 });

                    // Icon badge
                    let tile = R::new(rect.x + 14.0, rect.y + 18.0, 38.0, 38.0);
                    if checked {
                        p.fill_round(tile, 10.0, (accent & 0x00FF_FFFF) | 0x2400_0000);
                        p.stroke_round(tile, 10.0, (accent & 0x00FF_FFFF) | 0x6000_0000, 1.0);
                    } else {
                        p.fill_round(tile, 10.0, 0xFF15_1922);
                        p.stroke_round(tile, 10.0, 0xFF27_2B35, 1.0);
                    }

                    // Checkbox circle on right
                    let cb = R::new(rect.x + rect.w - 36.0, rect.y + 26.0, 22.0, 22.0);
                    if checked {
                        p.fill_round(cb, 6.0, accent);
                    } else {
                        p.fill_round(cb, 6.0, 0xFF0A_0D14);
                        p.stroke_round(cb, 6.0, 0xFF3A_3F4B, 1.2);
                    }
                }

                // 2x2 Options checkboxes
                let opt_vals = [
                    opts.start_menu_shortcuts,
                    opts.desktop_shortcut,
                    opts.start_with_windows,
                    opts.launch_after,
                ];
                for (i, &val) in opt_vals.iter().enumerate() {
                    let r = opt_rect(i);
                    let id = ID_OPT_STARTMENU + i as i32;
                    if hover == id {
                        p.fill_round(r, 8.0, 0xFF14_1924);
                    }
                    let box_r = R::new(r.x + 6.0, r.y + 5.0, 18.0, 18.0);
                    if val {
                        p.fill_round(box_r, 5.0, 0xFFF5_9E0B);
                    } else {
                        p.fill_round(box_r, 5.0, 0xFF0A_0D14);
                        p.stroke_round(box_r, 5.0, 0xFF3A_3F4B, 1.2);
                    }
                }

                // Desktop Tray Memory Mode selector (active when Desktop App is selected)
                let seg_bg = R::new(24.0, 384.0, W - 48.0, 36.0);
                p.fill_round(seg_bg, 9.0, 0xFF09_0B11);
                p.stroke_round(
                    seg_bg,
                    9.0,
                    if opts.install_desktop { 0xFF23_2834 } else { 0xFF18_1C25 },
                    1.0,
                );
                let low_r = tray_low_mem_rect();
                let fast_r = tray_fast_open_rect();
                if opts.install_desktop {
                    if opts.tray_low_memory {
                        p.fill_round(low_r, 7.0, 0xFFF5_9E0B);
                        if hover == ID_TRAY_FAST_OPEN {
                            p.fill_round(fast_r, 7.0, 0xFF14_1924);
                        }
                    } else {
                        if hover == ID_TRAY_LOW_MEM {
                            p.fill_round(low_r, 7.0, 0xFF14_1924);
                        }
                        p.fill_round(fast_r, 7.0, 0xFFF5_9E0B);
                    }
                }

                // Install path bar
                let path_r = R::new(24.0, 430.0, W - 48.0, 28.0);
                p.fill_round(path_r, 8.0, 0xFF09_0B11);
                p.stroke_round(path_r, 8.0, 0xFF1C_212B, 1.0);

                // Footer buttons
                if already_installed {
                    let lr = left_btn_rect();
                    let lh = hover == ID_UNINSTALL;
                    p.fill_round(lr, 10.0, if lh { 0x26EF_4444 } else { 0xFF11_151F });
                    p.stroke_round(lr, 10.0, if lh { 0x80EF_4444 } else { 0xFF28_2D38 }, 1.0);
                }
                let sr = secondary_btn_rect();
                p.fill_round(sr, 10.0, if hover == ID_CLOSE { 0xFF1A_1F2B } else { 0xFF11_151F });
                p.stroke_round(sr, 10.0, 0xFF28_2D38, 1.0);

                let pr = primary_btn_rect();
                let pfill = if !can_install {
                    0xFF27_2B35
                } else if hover == ID_INSTALL {
                    0xFFFB_BF24
                } else {
                    0xFFF5_9E0B
                };
                p.fill_round(pr, 10.0, pfill);
            }
            Stage::UninstallConfirm => {
                let card = R::new(24.0, 114.0, W - 48.0, 180.0);
                p.fill_round(card, 14.0, 0xFF13_1621);
                p.stroke_round(card, 14.0, 0x55EF_4444, 1.0);

                let badge = R::new(W / 2.0 - 26.0, 134.0, 52.0, 52.0);
                p.fill_ellipse(badge, 0x22EF_4444);

                let del_r = delete_data_rect();
                let del_h = hover == ID_OPT_DELETE_DATA;
                let del_fill = if delete_user_data {
                    0xFF1A_1318
                } else if del_h {
                    0xFF13_1824
                } else {
                    0xFF0E_121C
                };
                let del_stroke = if delete_user_data {
                    0x80EF_4444
                } else if del_h {
                    0xFF34_3946
                } else {
                    0xFF22_2734
                };
                p.fill_round(del_r, 12.0, del_fill);
                p.stroke_round(del_r, 12.0, del_stroke, if delete_user_data { 1.2 } else { 1.0 });

                let cb = R::new(del_r.x + 16.0, del_r.y + 27.0, 20.0, 20.0);
                if delete_user_data {
                    p.fill_round(cb, 5.0, 0xFFEF_4444);
                } else {
                    p.fill_round(cb, 5.0, 0xFF0A_0D14);
                    p.stroke_round(cb, 5.0, 0xFF3A_3F4B, 1.2);
                }

                let sr = secondary_btn_rect();
                let cancel_h = if started_in_uninstall_mode {
                    hover == ID_CLOSE
                } else {
                    hover == ID_BACK_TO_SETUP
                };
                p.fill_round(sr, 10.0, if cancel_h { 0xFF1A_1F2B } else { 0xFF11_151F });
                p.stroke_round(sr, 10.0, 0xFF28_2D38, 1.0);

                let pr = primary_btn_rect();
                p.fill_round(
                    pr,
                    10.0,
                    if hover == ID_CONFIRM_UNINSTALL { 0xFFF8_7171 } else { 0xFFEF_4444 },
                );
            }
            Stage::Working => {
                let card = R::new(24.0, 150.0, W - 48.0, 148.0);
                p.fill_round(card, 14.0, 0xFF11_1520);
                p.stroke_round(card, 14.0, 0xFF23_2834, 1.0);

                let track = R::new(48.0, 232.0, W - 96.0, 12.0);
                p.fill_round(track, 6.0, 0xFF1B_202C);
                let fill_w = ((W - 96.0) * (progress.min(100) as f32 / 100.0)).max(12.0);
                p.fill_round(R::new(48.0, 232.0, fill_w, 12.0), 6.0, 0xFF2D_D4BF);
            }
            Stage::DoneInstall | Stage::DoneUninstall => {
                let card = R::new(24.0, 120.0, W - 48.0, 186.0);
                p.fill_round(card, 14.0, 0xFF11_1721);
                p.stroke_round(card, 14.0, 0x5534_D399, 1.0);

                let circle = R::new(W / 2.0 - 28.0, 144.0, 56.0, 56.0);
                p.fill_ellipse(circle, 0x2434_D399);

                let pr = primary_btn_rect();
                p.fill_round(
                    pr,
                    10.0,
                    if hover == ID_FINISH { 0xFFFB_BF24 } else { 0xFFF5_9E0B },
                );
            }
            Stage::Error => {
                let card = R::new(24.0, 120.0, W - 48.0, 186.0);
                p.fill_round(card, 14.0, 0xFF17_1218);
                p.stroke_round(card, 14.0, 0x66EF_4444, 1.0);

                let pr = primary_btn_rect();
                p.fill_round(pr, 10.0, if hover == ID_FINISH { 0xFF27_2D3B } else { 0xFF1A_1F2B });
                p.stroke_round(pr, 10.0, 0xFF34_3946, 1.0);
            }
        }

        GdipDeleteGraphics(g);
    }

    // ---- Logo icon ----
    let icon_px = (26.0 * s).round() as i32;
    let ih = ICON_HANDLE.load(Ordering::Relaxed) as *mut c_void;
    if !ih.is_null() {
        let ix = ((24.0 + 8.0) * s).round() as i32;
        let iy = ((18.0 + 8.0) * s).round() as i32;
        DrawIconEx(mem, ix, iy, ih, icon_px, icon_px, 0, std::ptr::null_mut(), DI_NORMAL);
    }

    // ---- Text pass (GDI ClearType) ----
    SetBkMode(mem, TRANSPARENT_BK);
    let f_h1 = make_font(17.0, 700, "Segoe UI", s);
    let f_h2 = make_font(14.0, 600, "Segoe UI", s);
    let f_pill = make_font(10.5, 700, "Segoe UI", s);
    let f_label = make_font(10.0, 700, "Segoe UI", s);
    let f_body = make_font(12.5, 600, "Segoe UI", s);
    let f_sub = make_font(11.0, 400, "Segoe UI", s);
    let f_mono = make_font(10.5, 400, "Consolas", s);
    let f_icon = make_font(15.0, 400, "Segoe MDL2 Assets", s);
    let f_icon_sm = make_font(12.0, 400, "Segoe MDL2 Assets", s);
    let f_icon_lg = make_font(22.0, 400, "Segoe MDL2 Assets", s);
    let old_font = SelectObject(mem, f_h1);

    draw_text(mem, f_h1, cref(244, 244, 245), "Gauss Setup", R::new(76.0, 17.0, 106.0, 26.0), s, DT_LEFT);
    draw_text(mem, f_pill, pill_txt_color, &pill_text, pill_r, s, DT_CENTER);
    let header_sub = match (&installed_ver, cmp_ver) {
        (Some(cur), Some(c)) if c > 0 => format!("Updating installed v{cur} to v{APP_VERSION} · Desktop App & Web Companion"),
        (Some(cur), Some(c)) if c < 0 => format!("Changing installed v{cur} to v{APP_VERSION} · Desktop App & Web Companion"),
        (Some(cur), Some(0)) => format!("Current v{cur} installed · Reinstall or modify components"),
        _ => "Hall-Effect Configurator · Desktop App & Web Companion".to_string(),
    };
    draw_text(
        mem,
        f_sub,
        cref(148, 152, 164),
        &header_sub,
        R::new(76.0, 42.0, 392.0, 18.0),
        s,
        DT_LEFT,
    );

    if stage != Stage::Working {
        draw_text(
            mem,
            f_icon_sm,
            if hover == ID_CLOSE { cref(252, 165, 165) } else { cref(148, 152, 164) },
            GLYPH_CLOSE,
            close_rect(),
            s,
            DT_CENTER,
        );
    }

    match stage {
        Stage::Setup => {
            draw_text(mem, f_label, cref(113, 113, 122), "CHOOSE COMPONENTS", R::new(26.0, 86.0, 220.0, 18.0), s, DT_LEFT);

            let d_mb = env!("GAUSS_DESKTOP_RAW_BYTES").parse::<f32>().unwrap_or(10_400_000.0) / 1_048_576.0;
            let h_kb = env!("GAUSS_HELPER_RAW_BYTES").parse::<f32>().unwrap_or(670_000.0) / 1024.0;

            for (rect, checked, glyph, title, size_lbl, desc, acc_txt) in [
                (
                    card_desktop_rect(),
                    opts.install_desktop,
                    GLYPH_DESKTOP,
                    "Gauss Desktop App",
                    format!("{d_mb:.1} MB"),
                    "Standalone Windows app with tray, Knob 2:1 Filter & Gamepad Mode",
                    cref(252, 211, 77),
                ),
                (
                    card_helper_rect(),
                    opts.install_helper,
                    GLYPH_HELPER,
                    "Gauss Helper (Web Companion)",
                    format!("{h_kb:.0} KB"),
                    "Ultra-light tray service for fast HID, Knob Filter & Gamepad in browser",
                    cref(94, 234, 212),
                ),
            ] {
                let tile = R::new(rect.x + 14.0, rect.y + 18.0, 38.0, 38.0);
                draw_text(
                    mem,
                    f_icon,
                    if checked { acc_txt } else { cref(113, 113, 122) },
                    glyph,
                    tile,
                    s,
                    DT_CENTER,
                );
                draw_text(mem, f_body, cref(244, 244, 245), title, R::new(rect.x + 64.0, rect.y + 15.0, 260.0, 20.0), s, DT_LEFT);
                draw_text(mem, f_mono, cref(130, 134, 146), &size_lbl, R::new(rect.x + rect.w - 116.0, rect.y + 16.0, 72.0, 18.0), s, DT_RIGHT);
                draw_text(mem, f_sub, cref(156, 160, 172), desc, R::new(rect.x + 64.0, rect.y + 38.0, rect.w - 112.0, 18.0), s, DT_LEFT);

                if checked {
                    let cb = R::new(rect.x + rect.w - 36.0, rect.y + 26.0, 22.0, 22.0);
                    draw_text(mem, f_icon_sm, cref(11, 14, 21), GLYPH_CHECK, cb, s, DT_CENTER);
                }
            }

            draw_text(mem, f_label, cref(113, 113, 122), "OPTIONS", R::new(26.0, 278.0, 140.0, 18.0), s, DT_LEFT);
            let opt_items = [
                ("Start Menu shortcuts", opts.start_menu_shortcuts),
                ("Desktop shortcut", opts.desktop_shortcut),
                ("Start with Windows", opts.start_with_windows),
                ("Launch after install", opts.launch_after),
            ];
            for (i, (lbl, val)) in opt_items.iter().enumerate() {
                let r = opt_rect(i);
                if *val {
                    draw_text(mem, f_icon_sm, cref(11, 14, 21), GLYPH_CHECK, R::new(r.x + 6.0, r.y + 5.0, 18.0, 18.0), s, DT_CENTER);
                }
                draw_text(mem, f_sub, cref(228, 228, 231), lbl, R::new(r.x + 32.0, r.y, r.w - 36.0, r.h), s, DT_LEFT);
            }

            // Desktop Tray Memory Mode selector labels
            draw_text(
                mem,
                f_label,
                if opts.install_desktop { cref(113, 113, 122) } else { cref(72, 75, 84) },
                "DESKTOP TRAY MEMORY",
                R::new(26.0, 364.0, 180.0, 18.0),
                s,
                DT_LEFT,
            );
            let mode_hint = if !opts.install_desktop {
                "Helper only (<5 MB)"
            } else if opts.tray_low_memory {
                "Unloads UI in tray (~400 ms reopen)"
            } else {
                "Keeps UI warm in tray (<50 ms reopen)"
            };
            draw_text(
                mem,
                f_sub,
                if opts.install_desktop { cref(148, 152, 164) } else { cref(72, 75, 84) },
                mode_hint,
                R::new(206.0, 364.0, W - 232.0, 18.0),
                s,
                DT_RIGHT,
            );
            let low_tc = if !opts.install_desktop {
                cref(82, 82, 91)
            } else if opts.tray_low_memory {
                cref(11, 14, 21)
            } else if hover == ID_TRAY_LOW_MEM {
                cref(244, 244, 245)
            } else {
                cref(161, 161, 170)
            };
            let fast_tc = if !opts.install_desktop {
                cref(82, 82, 91)
            } else if !opts.tray_low_memory {
                cref(11, 14, 21)
            } else if hover == ID_TRAY_FAST_OPEN {
                cref(244, 244, 245)
            } else {
                cref(161, 161, 170)
            };
            draw_text(mem, f_body, low_tc, "Low Memory (~5 MB)", tray_low_mem_rect(), s, DT_CENTER);
            draw_text(mem, f_body, fast_tc, "Instant Reopen (~80 MB)", tray_fast_open_rect(), s, DT_CENTER);

            // Install path display
            let dir_str = install_dir().to_string_lossy().to_string();
            draw_text(mem, f_mono, cref(148, 152, 164), &dir_str, R::new(34.0, 430.0, W - 166.0, 28.0), s, DT_LEFT);
            draw_text(mem, f_pill, cref(52, 211, 153), "No admin needed", R::new(W - 134.0, 430.0, 102.0, 28.0), s, DT_RIGHT);

            if already_installed {
                draw_btn_label(
                    mem,
                    f_icon_sm,
                    f_body,
                    Some(GLYPH_TRASH),
                    "Uninstall",
                    if hover == ID_UNINSTALL { cref(252, 165, 165) } else { cref(161, 161, 170) },
                    left_btn_rect(),
                    s,
                );
            }
            draw_btn_label(mem, f_icon_sm, f_body, None, "Cancel", cref(212, 212, 216), secondary_btn_rect(), s);
            let install_lbl = match cmp_ver {
                Some(c) if c > 0 => format!("Update to v{APP_VERSION}"),
                Some(0) => "Reinstall / Apply".to_string(),
                _ if already_installed => format!("Update to v{APP_VERSION}"),
                _ => format!("Install v{APP_VERSION}"),
            };
            draw_btn_label(
                mem,
                f_icon_sm,
                f_body,
                Some(GLYPH_DOWNLOAD),
                &install_lbl,
                if can_install { cref(11, 14, 21) } else { cref(113, 113, 122) },
                primary_btn_rect(),
                s,
            );
        }
        Stage::UninstallConfirm => {
            draw_text(mem, f_icon_lg, cref(248, 113, 113), GLYPH_WARN, R::new(W / 2.0 - 26.0, 134.0, 52.0, 52.0), s, DT_CENTER);
            draw_text(mem, f_h2, cref(244, 244, 245), "Uninstall Gauss?", R::new(40.0, 196.0, W - 80.0, 24.0), s, DT_CENTER);
            draw_text_px(
                mem,
                f_sub,
                cref(161, 161, 170),
                "This removes Gauss Desktop, Gauss Helper, shortcuts, and startup entries. Your keyboard's onboard flash profiles will not be touched.",
                R::new(48.0, 226.0, W - 96.0, 54.0).to_px(s),
                DT_CENTER | DT_WORDBREAK,
            );

            let del_r = delete_data_rect();
            if delete_user_data {
                draw_text(
                    mem,
                    f_icon_sm,
                    cref(255, 255, 255),
                    GLYPH_CHECK,
                    R::new(del_r.x + 16.0, del_r.y + 27.0, 20.0, 20.0),
                    s,
                    DT_CENTER,
                );
            }
            draw_text(
                mem,
                f_body,
                if delete_user_data { cref(254, 202, 202) } else { cref(244, 244, 245) },
                "Also delete user settings & saved profiles",
                R::new(del_r.x + 48.0, del_r.y + 13.0, del_r.w - 64.0, 20.0),
                s,
                DT_LEFT,
            );
            let del_sub = if delete_user_data {
                "Permanently deletes %APPDATA%\\Gauss, GaussHelper & Desktop WebView data."
            } else {
                "Kept by default in %APPDATA%\\Gauss so reinstalling restores your settings."
            };
            draw_text_px(
                mem,
                f_sub,
                if delete_user_data { cref(248, 113, 113) } else { cref(148, 152, 164) },
                del_sub,
                R::new(del_r.x + 48.0, del_r.y + 36.0, del_r.w - 64.0, 30.0).to_px(s),
                DT_LEFT | DT_WORDBREAK,
            );

            draw_btn_label(mem, f_icon_sm, f_body, None, "Cancel", cref(212, 212, 216), secondary_btn_rect(), s);
            draw_btn_label(mem, f_icon_sm, f_body, Some(GLYPH_TRASH), "Uninstall", cref(255, 255, 255), primary_btn_rect(), s);
        }
        Stage::Working => {
            draw_text(mem, f_h2, cref(244, 244, 245), &status, R::new(48.0, 184.0, W - 96.0, 26.0), s, DT_CENTER);
            draw_text(mem, f_mono, cref(94, 234, 212), &format!("{progress}%"), R::new(48.0, 254.0, W - 96.0, 22.0), s, DT_CENTER);
        }
        Stage::DoneInstall => {
            draw_text(mem, f_icon_lg, cref(52, 211, 153), GLYPH_CHECK, R::new(W / 2.0 - 28.0, 144.0, 56.0, 56.0), s, DT_CENTER);
            let done_title = match (&installed_ver, cmp_ver) {
                (Some(_), Some(c)) if c > 0 => "Update Complete",
                _ => "Installation Complete",
            };
            draw_text(mem, f_h2, cref(244, 244, 245), done_title, R::new(40.0, 212.0, W - 80.0, 24.0), s, DT_CENTER);
            let detail = match (&installed_ver, cmp_ver, opts.install_desktop, opts.install_helper) {
                (Some(cur), Some(c), _, _) if c > 0 => format!(
                    "Updated Gauss from v{cur} to v{APP_VERSION}. Your saved settings and onboard profiles were preserved."
                ),
                (_, _, true, true) => format!(
                    "Installed Gauss Desktop App and Gauss Helper v{APP_VERSION}. You can launch either from the Start Menu."
                ),
                (_, _, true, false) => format!(
                    "Installed Gauss Desktop App v{APP_VERSION} to your Start Menu and AppData folder."
                ),
                _ => format!(
                    "Installed Gauss Helper v{APP_VERSION}! Open the Gauss Web App to use fast native HID, Knob Filter & Gamepad Mode."
                ),
            };
            draw_text_px(
                mem,
                f_sub,
                cref(161, 161, 170),
                &detail,
                R::new(48.0, 242.0, W - 96.0, 48.0).to_px(s),
                DT_CENTER | DT_WORDBREAK,
            );
            let btn_lbl = if opts.launch_after { "Launch & Close" } else { "Finish" };
            draw_btn_label(mem, f_icon_sm, f_body, None, btn_lbl, cref(11, 14, 21), primary_btn_rect(), s);
        }
        Stage::DoneUninstall => {
            draw_text(mem, f_icon_lg, cref(52, 211, 153), GLYPH_CHECK, R::new(W / 2.0 - 28.0, 144.0, 56.0, 56.0), s, DT_CENTER);
            draw_text(mem, f_h2, cref(244, 244, 245), "Uninstall Complete", R::new(40.0, 212.0, W - 80.0, 24.0), s, DT_CENTER);
            let done_uninstall_msg = if delete_user_data {
                "Gauss Desktop, Gauss Helper, and all local user settings and profiles have been removed from your PC."
            } else {
                "Gauss Desktop and Gauss Helper have been cleanly removed. Your saved settings and profiles were kept."
            };
            draw_text_px(
                mem,
                f_sub,
                cref(161, 161, 170),
                done_uninstall_msg,
                R::new(48.0, 242.0, W - 96.0, 48.0).to_px(s),
                DT_CENTER | DT_WORDBREAK,
            );
            draw_btn_label(mem, f_icon_sm, f_body, None, "Close", cref(11, 14, 21), primary_btn_rect(), s);
        }
        Stage::Error => {
            draw_text(mem, f_h2, cref(248, 113, 113), "Installation Failed", R::new(40.0, 154.0, W - 80.0, 26.0), s, DT_CENTER);
            draw_text_px(
                mem,
                f_sub,
                cref(252, 165, 165),
                &error_msg,
                R::new(44.0, 190.0, W - 88.0, 96.0).to_px(s),
                DT_CENTER | DT_WORDBREAK,
            );
            draw_btn_label(mem, f_icon_sm, f_body, None, "Close", cref(244, 244, 245), primary_btn_rect(), s);
        }
    }

    SelectObject(mem, old_font);
    for f in [f_h1, f_h2, f_pill, f_label, f_body, f_sub, f_mono, f_icon, f_icon_sm, f_icon_lg] {
        DeleteObject(f);
    }

    BitBlt(hdc, 0, 0, wpx, hpx, mem, 0, 0, SRCCOPY);
    SelectObject(mem, old_bmp);
    DeleteObject(bmp);
    DeleteDC(mem);
    EndPaint(hwnd, &ps);
}

#[cfg(windows)]
unsafe extern "system" fn wnd_proc(
    hwnd: *mut c_void,
    msg: u32,
    w_param: usize,
    l_param: isize,
) -> isize {
    match msg {
        WM_ERASEBKGND => 1,
        WM_PAINT => {
            paint(hwnd);
            0
        }
        WM_NCHITTEST => {
            let sx = (l_param & 0xffff) as i16 as i32;
            let sy = ((l_param >> 16) & 0xffff) as i16 as i32;
            let mut wr = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            GetWindowRect(hwnd, &mut wr);
            let s = DPI.load(Ordering::Relaxed).max(96) as f32 / 96.0;
            let lx = (sx - wr.left) as f32 / s;
            let ly = (sy - wr.top) as f32 / s;
            if ly < 78.0 && !close_rect().contains(lx, ly) {
                return HTCAPTION;
            }
            HTCLIENT
        }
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
            let s = DPI.load(Ordering::Relaxed).max(96) as f32 / 96.0;
            let lx = ((l_param & 0xffff) as i16 as f32) / s;
            let ly = (((l_param >> 16) & 0xffff) as i16 as f32) / s;
            let id = hit_test(lx, ly);
            if HOVER.swap(id, Ordering::Relaxed) != id {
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
            let s = DPI.load(Ordering::Relaxed).max(96) as f32 / 96.0;
            let lx = ((l_param & 0xffff) as i16 as f32) / s;
            let ly = (((l_param >> 16) & 0xffff) as i16 as f32) / s;
            let id = hit_test(lx, ly);
            if id >= 0 {
                handle_click(hwnd, id);
            }
            0
        }
        WM_APP_PROGRESS => {
            InvalidateRect(hwnd, std::ptr::null(), 0);
            0
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            0
        }
        _ => DefWindowProcW(hwnd, msg, w_param, l_param),
    }
}

#[cfg(windows)]
fn enable_high_dpi() {
    unsafe {
        let user32_w = wide("user32.dll");
        let hmod = GetModuleHandleW(user32_w.as_ptr());
        if !hmod.is_null() {
            let proc = GetProcAddress(hmod, b"SetProcessDpiAwarenessContext\0".as_ptr());
            if !proc.is_null() {
                let f: unsafe extern "system" fn(isize) -> i32 = std::mem::transmute(proc);
                if f(-4) != 0 || f(-3) != 0 {
                    return;
                }
            }
        }
        SetProcessDPIAware();
    }
}

#[cfg(windows)]
fn primary_dpi() -> u32 {
    unsafe {
        let user32_w = wide("user32.dll");
        let hmod = GetModuleHandleW(user32_w.as_ptr());
        if !hmod.is_null() {
            let proc = GetProcAddress(hmod, b"GetDpiForSystem\0".as_ptr());
            if !proc.is_null() {
                let f: unsafe extern "system" fn() -> u32 = std::mem::transmute(proc);
                return f().max(96);
            }
        }
    }
    96
}

#[cfg(windows)]
struct SetupInstanceGuard(*mut c_void);

#[cfg(windows)]
impl Drop for SetupInstanceGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}

#[cfg(windows)]
fn acquire_setup_instance_guard() -> Option<SetupInstanceGuard> {
    const ERROR_ALREADY_EXISTS: u32 = 183;
    const SW_RESTORE: i32 = 9;
    let mutex_name = wide("Local\\GaussSetupSingleInstance");
    let class_name = wide("GaussSetupWindow");
    unsafe {
        let handle = CreateMutexW(std::ptr::null_mut(), 0, mutex_name.as_ptr());
        if handle.is_null() {
            return Some(SetupInstanceGuard(std::ptr::null_mut()));
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            CloseHandle(handle);
            let existing = FindWindowW(class_name.as_ptr(), std::ptr::null());
            if !existing.is_null() {
                ShowWindow(existing, SW_RESTORE);
                SetForegroundWindow(existing);
            }
            return None;
        }
        Some(SetupInstanceGuard(handle))
    }
}

fn main() {
    #[cfg(windows)]
    {
        let Some(_instance_guard) = acquire_setup_instance_guard() else {
            return;
        };

        enable_high_dpi();
        let dpi = primary_dpi();
        DPI.store(dpi, Ordering::SeqCst);
        let s = dpi as f32 / 96.0;

        let args: Vec<String> = std::env::args().collect();
        let uninstall_mode = args.iter().any(|a| a.eq_ignore_ascii_case("--uninstall"));
        let helper_only = args.iter().any(|a| a.eq_ignore_ascii_case("--helper"));
        let (has_desk, has_help) = is_already_installed();
        let installed_ver = if has_desk || has_help {
            installed_version()
        } else {
            None
        };

        let mut opts = InstallOptions::default();
        opts.tray_low_memory = saved_tray_low_memory();
        if helper_only {
            opts.install_desktop = false;
            opts.install_helper = true;
        } else if has_desk || has_help {
            opts.install_desktop = has_desk;
            opts.install_helper = has_help;
        }

        if let Ok(mut g) = STATE.lock() {
            *g = Some(UiState {
                stage: if uninstall_mode {
                    Stage::UninstallConfirm
                } else {
                    Stage::Setup
                },
                opts,
                already_installed: has_desk || has_help,
                installed_ver,
                started_in_uninstall_mode: uninstall_mode,
                delete_user_data: false,
                progress: 0,
                status: String::new(),
                error: String::new(),
            });
        }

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

            let icon_px = (26.0 * s).round() as i32;
            let icon_h = load_embedded_icon(icon_px);
            ICON_HANDLE.store(icon_h as usize, Ordering::SeqCst);
            let big_icon = load_embedded_icon((48.0 * s).round() as i32);

            let class_name = wide("GaussSetupWindow");
            let title = wide("Gauss Setup");
            let hinst = GetModuleHandleW(std::ptr::null());
            let wc = WndClassExW {
                cb_size: size_of::<WndClassExW>() as u32,
                style: 0,
                lpfn_wnd_proc: wnd_proc,
                cb_cls_extra: 0,
                cb_wnd_extra: 0,
                h_instance: hinst,
                h_icon: big_icon,
                h_cursor: LoadCursorW(std::ptr::null_mut(), 32512usize as *const u16),
                hbr_background: std::ptr::null_mut(),
                lpsz_menu_name: std::ptr::null(),
                lpsz_class_name: class_name.as_ptr(),
                h_icon_sm: icon_h,
            };
            RegisterClassExW(&wc);

            let mut wa = Rect { left: 0, top: 0, right: 1920, bottom: 1040 };
            SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut wa as *mut Rect as *mut c_void, 0);
            let w = (W * s).round() as i32;
            let h = (H * s).round() as i32;
            let x = wa.left + ((wa.right - wa.left) - w) / 2;
            let y = wa.top + ((wa.bottom - wa.top) - h) / 2;

            let hwnd = CreateWindowExW(
                WS_EX_APPWINDOW,
                class_name.as_ptr(),
                title.as_ptr(),
                WS_POPUP | WS_VISIBLE | WS_MINIMIZEBOX,
                x,
                y,
                w,
                h,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                hinst,
                std::ptr::null_mut(),
            );
            if hwnd.is_null() {
                return;
            }
            MAIN_HWND.store(hwnd as usize, Ordering::SeqCst);

            let corner_pref: u32 = 2; // DWMWCP_ROUND
            let hr = DwmSetWindowAttribute(hwnd, 33, &corner_pref as *const u32 as *const c_void, 4);
            if hr >= 0 {
                DWM_ROUNDED.store(true, Ordering::SeqCst);
                let border: u32 = cref(42, 46, 55);
                DwmSetWindowAttribute(hwnd, 34, &border as *const u32 as *const c_void, 4);
            } else {
                let style = GetClassLongPtrW(hwnd, GCL_STYLE);
                SetClassLongPtrW(hwnd, GCL_STYLE, style | CS_DROPSHADOW);
                let r = (28.0 * s).round() as i32;
                let rgn = CreateRoundRectRgn(0, 0, w + 1, h + 1, r, r);
                if !rgn.is_null() {
                    SetWindowRgn(hwnd, rgn, 0);
                }
            }

            let mut msg = zeroed::<Msg>();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }
}
