//! Lightweight pure-Win32 GDI dark rounded OSD toast (zero WebView2 overhead, click-through, no focus steal).

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OsdKind {
    Gamepad,
    Profile,
    Battery,
}

impl Default for OsdKind {
    fn default() -> Self {
        Self::Gamepad
    }
}

impl OsdKind {
    pub fn from_str_opt(s: Option<&str>) -> Self {
        match s.map(|v| v.to_ascii_lowercase()).as_deref() {
            Some("profile") => Self::Profile,
            Some("battery") => Self::Battery,
            _ => Self::Gamepad,
        }
    }
}

#[cfg(windows)]
mod win_osd {
    use super::OsdKind;
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Mutex;

    const WS_POPUP: u32 = 0x8000_0000;
    const WS_EX_TOPMOST: u32 = 0x0000_0008;
    const WS_EX_TRANSPARENT: u32 = 0x0000_0020;
    const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
    const WS_EX_LAYERED: u32 = 0x0008_0000;
    const WS_EX_NOACTIVATE: u32 = 0x0800_0000;

    const LWA_ALPHA: u32 = 0x0000_0002;
    const SW_HIDE: i32 = 0;
    const SW_SHOWNOACTIVATE: i32 = 4;
    const HWND_TOPMOST: isize = -1;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_SHOWWINDOW: u32 = 0x0040;
    const SPI_GETWORKAREA: u32 = 0x0030;

    const WM_PAINT: u32 = 0x000F;
    const WM_ERASEBKGND: u32 = 0x0014;
    const WM_APP_SHOW_OSD: u32 = 0x8010;
    const WM_APP_HIDE_OSD: u32 = 0x8011;

    const TRANSPARENT_BK: i32 = 1;
    const PS_SOLID: i32 = 0;
    const FW_SEMIBOLD: i32 = 600;
    const FW_NORMAL: i32 = 400;
    const CLEARTYPE_QUALITY: u32 = 5;
    const DT_LEFT: u32 = 0x0000;
    const DT_CENTER: u32 = 0x0001;
    const DT_SINGLELINE: u32 = 0x0020;
    const DT_END_ELLIPSIS: u32 = 0x8000;
    const DT_VCENTER: u32 = 0x0004;
    const DT_NOPREFIX: u32 = 0x0800;

    const OSD_W: i32 = 342;
    const OSD_H: i32 = 72;

    #[repr(C)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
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

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(lp_module_name: *const u16) -> *mut c_void;
        fn GetProcAddress(hmodule: *mut c_void, lp_proc_name: *const u8) -> *mut c_void;
    }

    unsafe fn window_dpi(hwnd: *mut c_void) -> i32 {
        let user32_w: Vec<u16> = "user32.dll\0".encode_utf16().collect();
        let hmod = GetModuleHandleW(user32_w.as_ptr());
        if !hmod.is_null() {
            let proc = GetProcAddress(hmod, b"GetDpiForWindow\0".as_ptr());
            if !proc.is_null() {
                let f: unsafe extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(proc);
                let d = f(hwnd) as i32;
                if d >= 96 {
                    return d;
                }
            }
        }
        96
    }

    #[inline]
    fn scale_px(px: i32, dpi: i32) -> i32 {
        ((px * dpi) + 48) / 96
    }

    #[link(name = "user32")]
    extern "system" {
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
        fn SetLayeredWindowAttributes(hwnd: *mut c_void, cr_key: u32, alpha: u8, flags: u32) -> i32;
        fn SetWindowRgn(hwnd: *mut c_void, hrgn: *mut c_void, redraw: i32) -> i32;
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
        fn DrawTextW(
            hdc: *mut c_void,
            text: *const u16,
            cch: i32,
            rect: *mut Rect,
            format: u32,
        ) -> i32;
        fn PostMessageW(hwnd: *mut c_void, msg: u32, w: usize, l: isize) -> i32;
        fn SystemParametersInfoW(
            ui_action: u32,
            ui_param: u32,
            pv_param: *mut c_void,
            f_win_ini: u32,
        ) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn CreateRoundRectRgn(x1: i32, y1: i32, x2: i32, y2: i32, w: i32, h: i32) -> *mut c_void;
        fn CreateSolidBrush(color: u32) -> *mut c_void;
        fn CreatePen(style: i32, width: i32, color: u32) -> *mut c_void;
        fn SelectObject(hdc: *mut c_void, obj: *mut c_void) -> *mut c_void;
        fn DeleteObject(obj: *mut c_void) -> i32;
        fn RoundRect(
            hdc: *mut c_void,
            left: i32,
            top: i32,
            right: i32,
            bottom: i32,
            w: i32,
            h: i32,
        ) -> i32;
        fn SetBkMode(hdc: *mut c_void, mode: i32) -> i32;
        fn SetTextColor(hdc: *mut c_void, color: u32) -> u32;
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

    #[inline]
    const fn rgb(r: u8, g: u8, b: u8) -> u32 {
        (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
    }

    #[derive(Clone, Default)]
    struct OsdContent {
        title: String,
        subtitle: String,
        active: bool,
        kind: OsdKind,
        badge_text: Option<String>,
    }

    static OSD_HWND: AtomicU64 = AtomicU64::new(0);
    static OSD_GEN: AtomicU64 = AtomicU64::new(0);
    static OSD_DATA: Mutex<Option<OsdContent>> = Mutex::new(None);

    unsafe extern "system" fn osd_wnd_proc(
        hwnd: *mut c_void,
        msg: u32,
        w_param: usize,
        l_param: isize,
    ) -> isize {
        match msg {
            WM_ERASEBKGND => 1,
            WM_APP_SHOW_OSD => {
                let dpi = window_dpi(hwnd);
                let w = scale_px(OSD_W, dpi);
                let h = scale_px(OSD_H, dpi);
                let r = scale_px(18, dpi);
                let pad = scale_px(16, dpi);
                let mut wa = Rect {
                    left: 0,
                    top: 0,
                    right: 1920,
                    bottom: 1040,
                };
                SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut wa as *mut Rect as *mut c_void, 0);
                let x = (wa.right - w - pad).max(wa.left + pad);
                let y = (wa.bottom - h - pad).max(wa.top + pad);
                SetWindowPos(
                    hwnd,
                    HWND_TOPMOST as *mut c_void,
                    x,
                    y,
                    w,
                    h,
                    SWP_NOACTIVATE | SWP_SHOWWINDOW,
                );
                let rgn = CreateRoundRectRgn(0, 0, w + 1, h + 1, r, r);
                if !rgn.is_null() {
                    SetWindowRgn(hwnd, rgn, 0);
                }
                ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                InvalidateRect(hwnd, std::ptr::null(), 1);
                0
            }
            WM_APP_HIDE_OSD => {
                ShowWindow(hwnd, SW_HIDE);
                0
            }
            WM_PAINT => {
                let mut ps = zeroed::<PaintStruct>();
                let hdc = BeginPaint(hwnd, &mut ps);
                let dpi = window_dpi(hwnd);
                let s = |v: i32| scale_px(v, dpi);
                let w = s(OSD_W);
                let h = s(OSD_H);
                let content = OSD_DATA
                    .lock()
                    .ok()
                    .and_then(|g| g.clone())
                    .unwrap_or_default();

                let bg_brush = CreateSolidBrush(rgb(13, 16, 23));
                let (border_color, badge_bg_col, accent_col, pill_bg_col, pill_txt_col, glyph, default_badge) =
                    match content.kind {
                        OsdKind::Battery => (
                            rgb(245, 158, 11),
                            rgb(69, 39, 10),
                            rgb(252, 211, 77),
                            rgb(251, 191, 36),
                            rgb(9, 9, 11),
                            "\u{E850}", // BatteryLow
                            "LOW",
                        ),
                        OsdKind::Profile => (
                            rgb(56, 189, 248),
                            rgb(12, 54, 78),
                            rgb(125, 211, 252),
                            rgb(56, 189, 248),
                            rgb(9, 9, 11),
                            "\u{E81E}", // Layers / MapLayers
                            "AUTO",
                        ),
                        OsdKind::Gamepad => {
                            if content.active {
                                (
                                    rgb(52, 211, 153),
                                    rgb(19, 78, 74),
                                    rgb(52, 211, 153),
                                    rgb(52, 211, 153),
                                    rgb(9, 9, 11),
                                    "\u{E7FC}", // Game
                                    "ON",
                                )
                            } else {
                                (
                                    rgb(63, 63, 70),
                                    rgb(30, 32, 40),
                                    rgb(161, 161, 170),
                                    rgb(24, 24, 27),
                                    rgb(161, 161, 170),
                                    "\u{E7FC}", // Game
                                    "OFF",
                                )
                            }
                        }
                    };
                let border_pen = CreatePen(PS_SOLID, s(2).max(1), border_color);
                let old_brush = SelectObject(hdc, bg_brush);
                let old_pen = SelectObject(hdc, border_pen);
                RoundRect(hdc, 1, 1, w - 1, h - 1, s(16), s(16));

                // Left accent badge circle
                let badge_bg = CreateSolidBrush(badge_bg_col);
                let badge_pen = CreatePen(PS_SOLID, 1, border_color);
                SelectObject(hdc, badge_bg);
                SelectObject(hdc, badge_pen);
                RoundRect(hdc, s(15), s(17), s(53), s(55), s(12), s(12));

                // Right status pill
                let pill_w = s(50);
                let pill_l = w - s(14) - pill_w;
                let pill_r = w - s(14);
                let pill_t = s(25);
                let pill_b = s(47);
                let pill_bg = CreateSolidBrush(pill_bg_col);
                let pill_pen = CreatePen(PS_SOLID, 1, border_color);
                SelectObject(hdc, pill_bg);
                SelectObject(hdc, pill_pen);
                RoundRect(hdc, pill_l, pill_t, pill_r, pill_b, s(18), s(18));

                // Text & icon glyphs
                SetBkMode(hdc, TRANSPARENT_BK);
                let face: Vec<u16> = "Segoe UI\0".encode_utf16().collect();
                let icon_face: Vec<u16> = "Segoe MDL2 Assets\0".encode_utf16().collect();
                let font_title = CreateFontW(
                    -s(15),
                    0,
                    0,
                    0,
                    FW_SEMIBOLD,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    CLEARTYPE_QUALITY,
                    0,
                    face.as_ptr(),
                );
                let font_sub = CreateFontW(
                    -s(12),
                    0,
                    0,
                    0,
                    FW_NORMAL,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    CLEARTYPE_QUALITY,
                    0,
                    face.as_ptr(),
                );
                let font_badge = CreateFontW(
                    -s(11),
                    0,
                    0,
                    0,
                    700,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    CLEARTYPE_QUALITY,
                    0,
                    face.as_ptr(),
                );
                let font_icon = CreateFontW(
                    -s(16),
                    0,
                    0,
                    0,
                    FW_NORMAL,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    CLEARTYPE_QUALITY,
                    0,
                    icon_face.as_ptr(),
                );

                let old_font = SelectObject(hdc, font_icon);
                SetTextColor(hdc, accent_col);
                let glyph_w: Vec<u16> = glyph.encode_utf16().chain(std::iter::once(0)).collect();
                let mut rc_icon = Rect {
                    left: s(15),
                    top: s(17),
                    right: s(53),
                    bottom: s(55),
                };
                DrawTextW(
                    hdc,
                    glyph_w.as_ptr(),
                    (glyph_w.len() - 1) as i32,
                    &mut rc_icon,
                    DT_CENTER | DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX,
                );

                let text_right = pill_l - s(10);
                SelectObject(hdc, font_title);
                SetTextColor(hdc, rgb(244, 244, 245));
                if !content.title.is_empty() {
                    let title_w: Vec<u16> = content
                        .title
                        .encode_utf16()
                        .chain(std::iter::once(0))
                        .collect();
                    let mut rc_title = Rect {
                        left: s(64),
                        top: s(15),
                        right: text_right,
                        bottom: s(37),
                    };
                    DrawTextW(
                        hdc,
                        title_w.as_ptr(),
                        (title_w.len() - 1) as i32,
                        &mut rc_title,
                        DT_LEFT | DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS | DT_NOPREFIX,
                    );
                }

                SelectObject(hdc, font_sub);
                SetTextColor(hdc, rgb(161, 161, 170));
                if !content.subtitle.is_empty() {
                    let sub_w: Vec<u16> = content
                        .subtitle
                        .encode_utf16()
                        .chain(std::iter::once(0))
                        .collect();
                    let mut rc_sub = Rect {
                        left: s(64),
                        top: s(37),
                        right: text_right,
                        bottom: s(57),
                    };
                    DrawTextW(
                        hdc,
                        sub_w.as_ptr(),
                        (sub_w.len() - 1) as i32,
                        &mut rc_sub,
                        DT_LEFT | DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS | DT_NOPREFIX,
                    );
                }

                let badge_label = content
                    .badge_text
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(default_badge);
                SelectObject(hdc, font_badge);
                SetTextColor(hdc, pill_txt_col);
                let badge_w: Vec<u16> = badge_label
                    .encode_utf16()
                    .chain(std::iter::once(0))
                    .collect();
                let mut rc_pill = Rect {
                    left: pill_l,
                    top: pill_t,
                    right: pill_r,
                    bottom: pill_b,
                };
                DrawTextW(
                    hdc,
                    badge_w.as_ptr(),
                    (badge_w.len() - 1) as i32,
                    &mut rc_pill,
                    DT_CENTER | DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX,
                );

                SelectObject(hdc, old_font);
                SelectObject(hdc, old_brush);
                SelectObject(hdc, old_pen);
                DeleteObject(font_title);
                DeleteObject(font_sub);
                DeleteObject(font_badge);
                DeleteObject(font_icon);
                DeleteObject(pill_bg);
                DeleteObject(pill_pen);
                DeleteObject(badge_bg);
                DeleteObject(badge_pen);
                DeleteObject(bg_brush);
                DeleteObject(border_pen);

                EndPaint(hwnd, &ps);
                0
            }
            _ => DefWindowProcW(hwnd, msg, w_param, l_param),
        }
    }

    pub fn init_on_main_thread() {
        let class_name: Vec<u16> = "GaussHelperOsdToast\0".encode_utf16().collect();
        let title_w: Vec<u16> = "Gauss OSD\0".encode_utf16().collect();
        unsafe {
            let hinst = GetModuleHandleW(std::ptr::null());
            let wc = WndClassExW {
                cb_size: size_of::<WndClassExW>() as u32,
                style: 0,
                lpfn_wnd_proc: osd_wnd_proc,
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
                WS_EX_TOPMOST
                    | WS_EX_TRANSPARENT
                    | WS_EX_TOOLWINDOW
                    | WS_EX_LAYERED
                    | WS_EX_NOACTIVATE,
                class_name.as_ptr(),
                title_w.as_ptr(),
                WS_POPUP,
                0,
                0,
                OSD_W,
                OSD_H,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                hinst,
                std::ptr::null_mut(),
            );
            if !hwnd.is_null() {
                SetLayeredWindowAttributes(hwnd, 0, 242, LWA_ALPHA);
                let rgn = CreateRoundRectRgn(0, 0, OSD_W + 1, OSD_H + 1, 18, 18);
                if !rgn.is_null() {
                    SetWindowRgn(hwnd, rgn, 0);
                }
                OSD_HWND.store(hwnd as u64, Ordering::SeqCst);
            }
        }
    }

    pub fn show(
        title: String,
        subtitle: String,
        active: bool,
        kind: OsdKind,
        badge_text: Option<String>,
    ) {
        let hwnd = OSD_HWND.load(Ordering::Relaxed) as usize;
        if hwnd == 0 {
            return;
        }
        if let Ok(mut g) = OSD_DATA.lock() {
            *g = Some(OsdContent {
                title,
                subtitle,
                active,
                kind,
                badge_text,
            });
        }
        let seq = OSD_GEN.fetch_add(1, Ordering::SeqCst) + 1;
        unsafe {
            PostMessageW(hwnd as *mut c_void, WM_APP_SHOW_OSD, 0, 0);
        }
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(1900));
            if OSD_GEN.load(Ordering::SeqCst) == seq {
                unsafe {
                    PostMessageW(hwnd as *mut c_void, WM_APP_HIDE_OSD, 0, 0);
                }
            }
        });
    }
}

pub fn init_on_main_thread() {
    #[cfg(windows)]
    win_osd::init_on_main_thread();
}

pub fn show(title: String, subtitle: String, active: bool) {
    show_with_kind(title, subtitle, active, OsdKind::Gamepad, None);
}

pub fn show_with_kind(
    title: String,
    subtitle: String,
    active: bool,
    kind: OsdKind,
    badge_text: Option<String>,
) {
    #[cfg(windows)]
    win_osd::show(title, subtitle, active, kind, badge_text);
    #[cfg(not(windows))]
    let _ = (title, subtitle, active, kind, badge_text);
}
