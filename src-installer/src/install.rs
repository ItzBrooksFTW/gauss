use std::fs;
use std::path::{Path, PathBuf};

pub static DESKTOP_PAYLOAD: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gauss_desktop.lznt1"));
pub static HELPER_PAYLOAD: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gauss_helper.lznt1"));
pub static ICON_BYTES: &[u8] = include_bytes!("../../src-tauri/icons/icon.ico");

pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

const RUN_KEY_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const STARTUP_APPROVED_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const UNINSTALL_KEY_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Gauss";
const URI_PROTOCOL_KEY: &str = r"Software\Classes\gauss-helper";

#[derive(Clone, Debug)]
pub struct InstallOptions {
    pub install_desktop: bool,
    pub install_helper: bool,
    pub start_menu_shortcuts: bool,
    pub desktop_shortcut: bool,
    pub start_with_windows: bool,
    pub launch_after: bool,
    pub tray_low_memory: bool,
}

impl Default for InstallOptions {
    fn default() -> Self {
        Self {
            install_desktop: true,
            install_helper: true,
            start_menu_shortcuts: true,
            desktop_shortcut: false,
            start_with_windows: true,
            launch_after: true,
            tray_low_memory: true,
        }
    }
}

pub fn desktop_runtime_config_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Gauss").join("desktop-runtime.json")
}

/// Reads the currently saved Desktop tray memory preference, defaulting to Low Memory (`true`).
pub fn saved_tray_low_memory() -> bool {
    if let Ok(text) = fs::read_to_string(desktop_runtime_config_path()) {
        if text.contains("\"instant-reopen\"") {
            return false;
        }
    }
    true
}

/// Persists the chosen Desktop tray memory mode into `%APPDATA%\Gauss\desktop-runtime.json`
/// without clobbering any existing user settings on upgrade.
fn write_tray_memory_preference(low_memory: bool) {
    let path = desktop_runtime_config_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let val = if low_memory {
        "low-memory"
    } else {
        "instant-reopen"
    };
    let next_json = match fs::read_to_string(&path) {
        Ok(existing) if existing.trim().starts_with('{') => {
            if existing.contains("\"trayMemoryMode\"") {
                existing
                    .replace("\"low-memory\"", &format!("\"{val}\""))
                    .replace("\"instant-reopen\"", &format!("\"{val}\""))
            } else if let Some(brace) = existing.find('{') {
                let mut out = String::with_capacity(existing.len() + 48);
                out.push_str(&existing[..=brace]);
                out.push_str(&format!("\n  \"trayMemoryMode\": \"{val}\","));
                out.push_str(&existing[brace + 1..]);
                out
            } else {
                format!("{{\n  \"trayMemoryMode\": \"{val}\"\n}}\n")
            }
        }
        _ => format!("{{\n  \"trayMemoryMode\": \"{val}\"\n}}\n"),
    };
    let _ = fs::write(&path, next_json.as_bytes());
}

pub fn install_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Gauss")
}

pub fn roaming_gauss_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Gauss")
}

pub fn roaming_helper_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("GaussHelper")
}

pub fn desktop_webview_data_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("io.github.itzbrooksftw.gauss")
}

pub fn start_menu_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Microsoft")
        .join("Windows")
        .join("Start Menu")
        .join("Programs")
        .join("Gauss")
}

pub fn desktop_dir() -> PathBuf {
    let base = std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Desktop")
}

pub fn is_already_installed() -> (bool, bool) {
    let dir = install_dir();
    (dir.join("gauss.exe").exists(), dir.join("gauss-helper.exe").exists())
}

/// Reads the currently installed version from the per-user Uninstall registry key, if present.
pub fn installed_version() -> Option<String> {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(key) = hkcu.open_subkey(UNINSTALL_KEY_PATH) {
            if let Ok(ver) = key.get_value::<String, _>("DisplayVersion") {
                let clean = ver.trim().trim_start_matches(['v', 'V']).to_string();
                if !clean.is_empty() {
                    return Some(clean);
                }
            }
        }
    }
    None
}

/// Compares two dot-separated semver strings (>0 if a > b, <0 if a < b, 0 if equal).
pub fn compare_semver(a: &str, b: &str) -> i32 {
    let parse = |s: &str| -> Vec<u32> {
        s.trim()
            .trim_start_matches(['v', 'V'])
            .split(['-', '+'])
            .next()
            .unwrap_or("")
            .split('.')
            .map(|p| p.parse::<u32>().unwrap_or(0))
            .collect()
    };
    let pa = parse(a);
    let pb = parse(b);
    let len = pa.len().max(pb.len()).max(3);
    for i in 0..len {
        let da = *pa.get(i).unwrap_or(&0);
        let db = *pb.get(i).unwrap_or(&0);
        if da != db {
            return if da > db { 1 } else { -1 };
        }
    }
    0
}

#[cfg(windows)]
fn decompress_lznt1(framed: &[u8]) -> Result<Vec<u8>, String> {
    use std::ffi::c_void;

    const COMPRESSION_FORMAT_LZNT1: u16 = 0x0002;

    #[link(name = "ntdll")]
    extern "system" {
        fn RtlDecompressBuffer(
            format: u16,
            uncompressed_buf: *mut u8,
            uncompressed_size: u32,
            compressed_buf: *const u8,
            compressed_size: u32,
            final_uncompressed_size: *mut u32,
        ) -> i32;
    }

    if framed.len() < 4 {
        return Err("Corrupt installer payload".to_string());
    }
    let expected_len = u32::from_le_bytes([framed[0], framed[1], framed[2], framed[3]]) as usize;
    let compressed = &framed[4..];
    let mut out = vec![0u8; expected_len];
    let mut final_size: u32 = 0;

    unsafe {
        let _ = std::ptr::null::<c_void>();
        let st = RtlDecompressBuffer(
            COMPRESSION_FORMAT_LZNT1,
            out.as_mut_ptr(),
            expected_len as u32,
            compressed.as_ptr(),
            compressed.len() as u32,
            &mut final_size,
        );
        if st < 0 || final_size as usize != expected_len {
            return Err(format!("Decompression failed (status {st:#x})"));
        }
    }
    Ok(out)
}

#[cfg(not(windows))]
fn decompress_lznt1(framed: &[u8]) -> Result<Vec<u8>, String> {
    if framed.len() < 4 {
        return Err("Corrupt payload".to_string());
    }
    Ok(framed[4..].to_vec())
}

#[cfg(windows)]
fn stop_process(exe_name: &str) {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let _ = Command::new("taskkill")
        .args(["/F", "/T", "/IM", exe_name])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}

#[cfg(windows)]
fn create_shortcut(
    lnk_path: &Path,
    target_path: &Path,
    working_dir: &Path,
    description: &str,
    icon_path: &Path,
) -> Result<(), String> {
    use std::ffi::c_void;

    #[repr(C)]
    struct Guid {
        d1: u32,
        d2: u16,
        d3: u16,
        d4: [u8; 8],
    }

    const CLSID_SHELL_LINK: Guid = Guid {
        d1: 0x00021401,
        d2: 0x0000,
        d3: 0x0000,
        d4: [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46],
    };
    const IID_ISHELL_LINK_W: Guid = Guid {
        d1: 0x000214F9,
        d2: 0x0000,
        d3: 0x0000,
        d4: [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46],
    };
    const IID_IPERSIST_FILE: Guid = Guid {
        d1: 0x0000010B,
        d2: 0x0000,
        d3: 0x0000,
        d4: [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46],
    };

    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(reserved: *mut c_void, coinit: u32) -> i32;
        fn CoUninitialize();
        fn CoCreateInstance(
            rclsid: *const Guid,
            outer: *mut c_void,
            clsctx: u32,
            riid: *const Guid,
            ppv: *mut *mut c_void,
        ) -> i32;
    }

    fn to_w(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    if let Some(parent) = lnk_path.parent() {
        let _ = fs::create_dir_all(parent);
    }

    unsafe {
        let hr_init = CoInitializeEx(std::ptr::null_mut(), 2); // COINIT_APARTMENTTHREADED
        let should_uninit = hr_init >= 0;

        let mut link: *mut c_void = std::ptr::null_mut();
        let hr = CoCreateInstance(
            &CLSID_SHELL_LINK,
            std::ptr::null_mut(),
            1, // CLSCTX_INPROC_SERVER
            &IID_ISHELL_LINK_W,
            &mut link,
        );
        if hr < 0 || link.is_null() {
            if should_uninit {
                CoUninitialize();
            }
            return Err(format!("CoCreateInstance(IShellLinkW) failed: {hr:#x}"));
        }

        let vtbl = *(link as *const *const usize);
        let set_desc: unsafe extern "system" fn(*mut c_void, *const u16) -> i32 =
            std::mem::transmute(*vtbl.add(7));
        let set_workdir: unsafe extern "system" fn(*mut c_void, *const u16) -> i32 =
            std::mem::transmute(*vtbl.add(9));
        let set_icon: unsafe extern "system" fn(*mut c_void, *const u16, i32) -> i32 =
            std::mem::transmute(*vtbl.add(17));
        let set_path: unsafe extern "system" fn(*mut c_void, *const u16) -> i32 =
            std::mem::transmute(*vtbl.add(20));
        let query_iface: unsafe extern "system" fn(*mut c_void, *const Guid, *mut *mut c_void) -> i32 =
            std::mem::transmute(*vtbl.add(0));
        let release_link: unsafe extern "system" fn(*mut c_void) -> u32 =
            std::mem::transmute(*vtbl.add(2));

        let target_w = to_w(&target_path.to_string_lossy());
        let dir_w = to_w(&working_dir.to_string_lossy());
        let desc_w = to_w(description);
        let icon_w = to_w(&icon_path.to_string_lossy());
        let lnk_w = to_w(&lnk_path.to_string_lossy());

        set_path(link, target_w.as_ptr());
        set_workdir(link, dir_w.as_ptr());
        set_desc(link, desc_w.as_ptr());
        set_icon(link, icon_w.as_ptr(), 0);

        let mut persist: *mut c_void = std::ptr::null_mut();
        let hr_qi = query_iface(link, &IID_IPERSIST_FILE, &mut persist);
        let res = if hr_qi >= 0 && !persist.is_null() {
            let pvtbl = *(persist as *const *const usize);
            let save: unsafe extern "system" fn(*mut c_void, *const u16, i32) -> i32 =
                std::mem::transmute(*pvtbl.add(6));
            let release_p: unsafe extern "system" fn(*mut c_void) -> u32 =
                std::mem::transmute(*pvtbl.add(2));
            let hr_save = save(persist, lnk_w.as_ptr(), 1);
            release_p(persist);
            if hr_save >= 0 {
                Ok(())
            } else {
                Err(format!("IPersistFile::Save failed: {hr_save:#x}"))
            }
        } else {
            Err(format!("QueryInterface(IPersistFile) failed: {hr_qi:#x}"))
        };

        release_link(link);
        if should_uninit {
            CoUninitialize();
        }
        res
    }
}

#[cfg(windows)]
fn set_startup_entry(value_name: &str, cmd: Option<&str>) {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE, REG_BINARY};
    use winreg::{RegKey, RegValue};

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok((run_key, _)) = hkcu.create_subkey_with_flags(RUN_KEY_PATH, KEY_SET_VALUE) {
        if let Some(c) = cmd {
            let _ = run_key.set_value(value_name, &c);
            if let Ok((app_key, _)) =
                hkcu.create_subkey_with_flags(STARTUP_APPROVED_PATH, KEY_SET_VALUE)
            {
                let val = RegValue {
                    vtype: REG_BINARY,
                    bytes: vec![0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0].into(),
                };
                let _ = app_key.set_raw_value(value_name, &val);
            }
        } else {
            let _ = run_key.delete_value(value_name);
        }
    }
}

#[cfg(windows)]
fn register_helper_uri_protocol(helper_exe: &Path, icon_path: &Path) {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok((root, _)) = hkcu.create_subkey_with_flags(URI_PROTOCOL_KEY, KEY_SET_VALUE) {
        let _ = root.set_value("", &"URL:Gauss Helper Protocol");
        let _ = root.set_value("URL Protocol", &"");
        if let Ok((icon_key, _)) = root.create_subkey_with_flags("DefaultIcon", KEY_SET_VALUE) {
            let _ = icon_key.set_value("", &icon_path.to_string_lossy().to_string());
        }
        if let Ok((cmd_key, _)) =
            root.create_subkey_with_flags(r"shell\open\command", KEY_SET_VALUE)
        {
            let _ = cmd_key.set_value(
                "",
                &format!("\"{}\" --from-uri", helper_exe.to_string_lossy()),
            );
        }
    }
}

#[cfg(windows)]
fn register_uninstall_entry(
    dir: &Path,
    uninstaller_exe: &Path,
    icon_path: &Path,
    opts: &InstallOptions,
    size_kb: u32,
) {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
    use winreg::RegKey;

    let display_name = match (opts.install_desktop, opts.install_helper) {
        (true, true) => "Gauss (Desktop + Helper)",
        (true, false) => "Gauss Desktop",
        (false, true) => "Gauss Helper",
        (false, false) => "Gauss",
    };

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok((key, _)) = hkcu.create_subkey_with_flags(UNINSTALL_KEY_PATH, KEY_SET_VALUE) {
        let _ = key.set_value("DisplayName", &display_name);
        let _ = key.set_value("DisplayVersion", &APP_VERSION);
        let _ = key.set_value("Publisher", &"Gauss (ItzBrooksFTW)");
        let _ = key.set_value("InstallLocation", &dir.to_string_lossy().to_string());
        let _ = key.set_value("DisplayIcon", &icon_path.to_string_lossy().to_string());
        let _ = key.set_value(
            "UninstallString",
            &format!("\"{}\" --uninstall", uninstaller_exe.to_string_lossy()),
        );
        let _ = key.set_value("EstimatedSize", &size_kb);
        let _ = key.set_value("NoModify", &1u32);
        let _ = key.set_value("NoRepair", &1u32);
    }
}

#[cfg(windows)]
pub fn launch_installed(opts: &InstallOptions) {
    use std::ffi::c_void;
    const SW_SHOWNORMAL: i32 = 1;

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut c_void,
            op: *const u16,
            file: *const u16,
            params: *const u16,
            dir: *const u16,
            show: i32,
        ) -> *mut c_void;
    }

    fn to_w(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    let dir = install_dir();
    // Never auto-launch both at once so WH_KEYBOARD_LL hooks never stack:
    // if Desktop App was installed, launch Desktop App; otherwise launch Gauss Helper!
    let target = if opts.install_desktop {
        dir.join("gauss.exe")
    } else if opts.install_helper {
        dir.join("gauss-helper.exe")
    } else {
        return;
    };
    if !target.exists() {
        return;
    }
    let op = to_w("open");
    let file = to_w(&target.to_string_lossy());
    let cwd = to_w(&dir.to_string_lossy());
    unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            op.as_ptr(),
            file.as_ptr(),
            std::ptr::null(),
            cwd.as_ptr(),
            SW_SHOWNORMAL,
        );
    }
}

pub fn run_install<F: Fn(u32, &str)>(opts: &InstallOptions, on_progress: F) -> Result<(), String> {
    if !opts.install_desktop && !opts.install_helper {
        return Err("Select at least one component to install.".to_string());
    }

    on_progress(10, "Stopping running Gauss processes…");
    #[cfg(windows)]
    {
        stop_process("gauss.exe");
        stop_process("gauss-helper.exe");
        std::thread::sleep(std::time::Duration::from_millis(250));
    }

    let dir = install_dir();
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not create install directory {}: {e}", dir.display()))?;

    let icon_path = dir.join("gauss.ico");
    let _ = fs::write(&icon_path, ICON_BYTES);

    let mut total_bytes: usize = ICON_BYTES.len();

    if opts.install_desktop {
        on_progress(30, "Extracting Gauss Desktop App…");
        let raw = decompress_lznt1(DESKTOP_PAYLOAD)?;
        total_bytes += raw.len();
        fs::write(dir.join("gauss.exe"), &raw)
            .map_err(|e| format!("Failed to write gauss.exe (is it still open?): {e}"))?;
        write_tray_memory_preference(opts.tray_low_memory);
    }

    if opts.install_helper {
        on_progress(58, "Extracting Gauss Helper (Web Companion)…");
        let raw = decompress_lznt1(HELPER_PAYLOAD)?;
        total_bytes += raw.len();
        let helper_path = dir.join("gauss-helper.exe");
        fs::write(&helper_path, &raw)
            .map_err(|e| format!("Failed to write gauss-helper.exe: {e}"))?;
        #[cfg(windows)]
        register_helper_uri_protocol(&helper_path, &icon_path);
    }

    on_progress(74, "Registering Windows uninstaller…");
    let uninstaller = dir.join("Gauss-Setup.exe");
    if let Ok(cur_exe) = std::env::current_exe() {
        if cur_exe != uninstaller {
            let _ = fs::copy(&cur_exe, &uninstaller);
        }
    }
    #[cfg(windows)]
    register_uninstall_entry(
        &dir,
        &uninstaller,
        &icon_path,
        opts,
        ((total_bytes / 1024).max(1)) as u32,
    );

    on_progress(86, "Creating shortcuts…");
    #[cfg(windows)]
    {
        let sm = start_menu_dir();
        if opts.start_menu_shortcuts {
            if opts.install_desktop {
                let _ = create_shortcut(
                    &sm.join("Gauss.lnk"),
                    &dir.join("gauss.exe"),
                    &dir,
                    "Gauss — Hall-Effect Keyboard Configurator",
                    &icon_path,
                );
            }
            if opts.install_helper {
                let _ = create_shortcut(
                    &sm.join("Gauss Helper.lnk"),
                    &dir.join("gauss-helper.exe"),
                    &dir,
                    "Gauss Helper — Background Companion for Gauss Web App",
                    &icon_path,
                );
            }
        }
        if opts.desktop_shortcut {
            let desk = desktop_dir();
            if opts.install_desktop {
                let _ = create_shortcut(
                    &desk.join("Gauss.lnk"),
                    &dir.join("gauss.exe"),
                    &dir,
                    "Gauss — Hall-Effect Keyboard Configurator",
                    &icon_path,
                );
            } else if opts.install_helper {
                let _ = create_shortcut(
                    &desk.join("Gauss Helper.lnk"),
                    &dir.join("gauss-helper.exe"),
                    &dir,
                    "Gauss Helper — Background Companion for Gauss Web App",
                    &icon_path,
                );
            }
        }
    }

    on_progress(94, "Configuring Windows startup…");
    #[cfg(windows)]
    {
        if opts.start_with_windows {
            // Only register ONE startup entry so both apps never run concurrently & stack hooks:
            // prefer lightweight Gauss Helper if installed, otherwise Gauss Desktop (--minimized).
            if opts.install_helper {
                let cmd = format!("\"{}\"", dir.join("gauss-helper.exe").to_string_lossy());
                set_startup_entry("GaussHelper", Some(&cmd));
                set_startup_entry("Gauss", None);
            } else if opts.install_desktop {
                let cmd = format!("\"{}\" --minimized", dir.join("gauss.exe").to_string_lossy());
                set_startup_entry("Gauss", Some(&cmd));
                set_startup_entry("GaussHelper", None);
            }
        } else {
            set_startup_entry("Gauss", None);
            set_startup_entry("GaussHelper", None);
        }
    }

    on_progress(100, "Installation complete!");
    Ok(())
}

pub fn run_uninstall<F: Fn(u32, &str)>(
    delete_user_data: bool,
    on_progress: F,
) -> Result<(), String> {
    on_progress(15, "Stopping Gauss processes…");
    #[cfg(windows)]
    {
        stop_process("gauss.exe");
        stop_process("gauss-helper.exe");
        std::thread::sleep(std::time::Duration::from_millis(300));
    }

    on_progress(40, "Removing startup & uninstall entries…");
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        set_startup_entry("Gauss", None);
        set_startup_entry("GaussHelper", None);
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let _ = hkcu.delete_subkey_all(UNINSTALL_KEY_PATH);
        let _ = hkcu.delete_subkey_all(URI_PROTOCOL_KEY);
    }

    on_progress(65, "Removing shortcuts…");
    let _ = fs::remove_dir_all(start_menu_dir());
    let desk = desktop_dir();
    let _ = fs::remove_file(desk.join("Gauss.lnk"));
    let _ = fs::remove_file(desk.join("Gauss Helper.lnk"));

    on_progress(82, "Removing installed files…");
    let dir = install_dir();
    let _ = fs::remove_file(dir.join("gauss.exe"));
    let _ = fs::remove_file(dir.join("gauss-helper.exe"));
    let _ = fs::remove_file(dir.join("gauss.ico"));

    if delete_user_data {
        on_progress(92, "Removing user settings and profiles…");
        let _ = fs::remove_dir_all(roaming_gauss_dir());
        let _ = fs::remove_dir_all(roaming_helper_dir());
        let _ = fs::remove_dir_all(desktop_webview_data_dir());
    }

    // If running from inside the install dir, schedule delayed cleanup of the folder after exit
    let self_in_dir = std::env::current_exe()
        .ok()
        .map(|p| p.starts_with(&dir))
        .unwrap_or(false);
    if !self_in_dir {
        let _ = fs::remove_dir_all(&dir);
    } else {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            use std::process::Command;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let cmd = format!(
                "ping 127.0.0.1 -n 3 >nul & rmdir /s /q \"{}\"",
                dir.to_string_lossy()
            );
            let _ = Command::new("cmd.exe")
                .args(["/C", &cmd])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
        }
    }

    on_progress(100, "Gauss has been uninstalled.");
    Ok(())
}
