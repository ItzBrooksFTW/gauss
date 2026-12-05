//! Zero-dependency Windows in-app self-updater shared between Gauss Desktop (`src-tauri`)
//! and Gauss Helper (`src-helper`).
//!
//! Uses native Windows WinHTTP (`winhttp.dll`) for HTTPS streaming downloads with byte-level
//! progress, Windows CNG (`bcrypt.dll`) for SHA-256 verification against `SHA256SUMS.txt`,
//! PE header sanity checks, atomic rename swap with automatic rollback, and `--wait-pid`
//! handoff so single-instance mutexes and port 47629 never race across restarts.

#![allow(dead_code)]

use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const RELEASES_LATEST_API: &str =
    "https://api.github.com/repos/ItzBrooksFTW/gauss/releases/latest";
pub const RELEASES_LIST_API: &str =
    "https://api.github.com/repos/ItzBrooksFTW/gauss/releases?per_page=5";
pub const RELEASES_PAGE_URL: &str = "https://github.com/ItzBrooksFTW/gauss/releases/latest";
const ALLOWED_DOWNLOAD_PREFIX: &str = "https://github.com/ItzBrooksFTW/gauss/releases/download/";
const MIN_VALID_EXE_BYTES: u64 = 100 * 1024;
const UNINSTALL_KEY_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Gauss";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum UpdateTarget {
    Desktop,
    Helper,
}

impl UpdateTarget {
    pub fn asset_name(self) -> &'static str {
        match self {
            UpdateTarget::Desktop => "gauss.exe",
            UpdateTarget::Helper => "gauss-helper.exe",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            UpdateTarget::Desktop => "Gauss Desktop",
            UpdateTarget::Helper => "Gauss Helper",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdatePhase {
    Idle,
    Checking,
    UpToDate,
    Available,
    Downloading,
    Verifying,
    Installing,
    Restarting,
    Error,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSnapshot {
    pub phase: UpdatePhase,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub release_url: Option<String>,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u8,
    pub message: Option<String>,
    pub error: Option<String>,
    pub checked_at_ms: Option<u64>,
}

impl UpdateSnapshot {
    pub fn idle(current_version: &str) -> Self {
        Self {
            phase: UpdatePhase::Idle,
            current_version: normalize_version(current_version),
            latest_version: None,
            release_url: None,
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 0,
            message: None,
            error: None,
            checked_at_ms: None,
        }
    }

    pub fn has_update(&self) -> bool {
        matches!(
            self.phase,
            UpdatePhase::Available
                | UpdatePhase::Downloading
                | UpdatePhase::Verifying
                | UpdatePhase::Installing
                | UpdatePhase::Restarting
        ) || (self.phase == UpdatePhase::Error && self.latest_version.is_some())
    }

    pub fn is_busy(&self) -> bool {
        matches!(
            self.phase,
            UpdatePhase::Downloading
                | UpdatePhase::Verifying
                | UpdatePhase::Installing
                | UpdatePhase::Restarting
        )
    }
}

#[derive(Clone, Debug)]
pub struct ReleaseInfo {
    pub version: String,
    pub tag: String,
    pub release_url: String,
    pub asset_name: String,
    pub download_url: String,
    pub checksums_url: Option<String>,
}

#[derive(Deserialize)]
struct GithubReleaseAsset {
    name: Option<String>,
    browser_download_url: Option<String>,
}

#[derive(Deserialize)]
struct GithubReleaseItem {
    tag_name: Option<String>,
    html_url: Option<String>,
    draft: Option<bool>,
    prerelease: Option<bool>,
    assets: Option<Vec<GithubReleaseAsset>>,
}

pub fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn normalize_version(raw: &str) -> String {
    let trimmed = raw
        .trim()
        .trim_start_matches(['v', 'V'])
        .split(['-', '+'])
        .next()
        .unwrap_or("");
    if trimmed.is_empty() {
        "0.0.0".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Compares two dot-separated semver strings (>0 if a > b, <0 if a < b, 0 if equal).
pub fn compare_semver(a: &str, b: &str) -> i32 {
    let parse = |s: &str| -> Vec<u32> {
        normalize_version(s)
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

fn is_allowed_download_url(url: &str) -> bool {
    let u = url.trim();
    u.starts_with(ALLOWED_DOWNLOAD_PREFIX) && !u.contains("..") && !u.contains('\r') && !u.contains('\n')
}

fn extract_release_for_target(item: &GithubReleaseItem, target: UpdateTarget) -> Option<ReleaseInfo> {
    if item.draft.unwrap_or(false) || item.prerelease.unwrap_or(false) {
        return None;
    }
    let tag = item.tag_name.as_deref()?.trim();
    if tag.is_empty() {
        return None;
    }
    let assets = item.assets.as_ref()?;
    let wanted = target.asset_name();

    let mut download_url: Option<String> = None;
    let mut checksums_url: Option<String> = None;

    for asset in assets {
        let Some(name) = asset.name.as_deref() else {
            continue;
        };
        let Some(url) = asset.browser_download_url.as_deref() else {
            continue;
        };
        if !is_allowed_download_url(url) {
            continue;
        }
        if name.eq_ignore_ascii_case(wanted) {
            download_url = Some(url.to_string());
        } else if name.eq_ignore_ascii_case("SHA256SUMS.txt") {
            checksums_url = Some(url.to_string());
        }
    }

    let download_url = download_url?;
    Some(ReleaseInfo {
        version: normalize_version(tag),
        tag: tag.to_string(),
        release_url: item
            .html_url
            .as_deref()
            .filter(|s| s.starts_with("https://github.com/"))
            .unwrap_or(RELEASES_PAGE_URL)
            .to_string(),
        asset_name: wanted.to_string(),
        download_url,
        checksums_url,
    })
}

fn parse_single_release_json(json: &str, target: UpdateTarget) -> Option<ReleaseInfo> {
    let item: GithubReleaseItem = serde_json::from_str(json).ok()?;
    extract_release_for_target(&item, target)
}

fn parse_release_list_json(json: &str, target: UpdateTarget) -> Option<ReleaseInfo> {
    let items: Vec<GithubReleaseItem> = serde_json::from_str(json).ok()?;
    for item in &items {
        if let Some(rel) = extract_release_for_target(item, target) {
            return Some(rel);
        }
    }
    None
}

/// Extracts the expected lowercase hex SHA-256 hash for `asset_name` from a standard
/// `SHA256SUMS.txt` file (`<64-hex>  <filename>` or `<64-hex> *<filename>`).
fn parse_sha256sums(contents: &str, asset_name: &str) -> Option<String> {
    for line in contents.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.splitn(2, char::is_whitespace);
        let hash = parts.next()?.trim().to_ascii_lowercase();
        let file = parts.next()?.trim().trim_start_matches('*').trim();
        let base_name = file.rsplit(['/', '\\']).next().unwrap_or(file);
        if hash.len() == 64
            && hash.chars().all(|c| c.is_ascii_hexdigit())
            && base_name.eq_ignore_ascii_case(asset_name)
        {
            return Some(hash);
        }
    }
    None
}

/// Validates that a downloaded file starts with a real Windows PE executable header (`MZ` + `PE\0\0`).
fn validate_pe_file(path: &Path) -> Result<(), String> {
    let meta = fs::metadata(path).map_err(|e| format!("Could not read downloaded file: {e}"))?;
    if meta.len() < MIN_VALID_EXE_BYTES {
        return Err(format!(
            "Downloaded file is unexpectedly small ({} bytes). Update aborted.",
            meta.len()
        ));
    }
    let bytes = fs::read(path).map_err(|e| format!("Failed to read downloaded file: {e}"))?;
    validate_pe_bytes(&bytes)
}

fn validate_pe_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() < 0x44 {
        return Err("Downloaded file is truncated (too small for PE header).".to_string());
    }
    if &bytes[0..2] != b"MZ" {
        return Err("Downloaded file is not a valid Windows executable (missing MZ header).".to_string());
    }
    let pe_off = u32::from_le_bytes([bytes[0x3c], bytes[0x3d], bytes[0x3e], bytes[0x3f]]) as usize;
    if pe_off + 4 > bytes.len() || &bytes[pe_off..pe_off + 4] != b"PE\0\0" {
        return Err("Downloaded file has an invalid PE signature. Update aborted.".to_string());
    }
    Ok(())
}

/// Parses an `https://host[:port]/path[?query]` URL without external crates.
fn parse_https_url(url: &str) -> Result<(String, u16, String), String> {
    let rest = url
        .strip_prefix("https://")
        .ok_or_else(|| "Only HTTPS update URLs are allowed.".to_string())?;
    let (authority, path) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };
    if authority.is_empty() || authority.contains('@') {
        return Err("Malformed update URL authority.".to_string());
    }
    let (host, port) = match authority.rsplit_once(':') {
        Some((h, p)) if !h.is_empty() && p.chars().all(|c| c.is_ascii_digit()) => {
            let port_num = p
                .parse::<u16>()
                .map_err(|_| "Invalid port in update URL.".to_string())?;
            (h.to_string(), port_num)
        }
        _ => (authority.to_string(), 443u16),
    };
    Ok((host, port, path.to_string()))
}

fn temp_sidecar_path(exe_path: &Path, suffix: &str) -> PathBuf {
    let mut name = exe_path
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_else(|| "gauss.exe".into());
    name.push(suffix);
    exe_path.with_file_name(name)
}

/// Checks if `dir` is writable before starting a multi-megabyte download.
fn check_dir_writable(dir: &Path) -> Result<(), String> {
    let probe = dir.join(format!(".gauss-update-probe-{}", std::process::id()));
    match File::create(&probe) {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            Ok(())
        }
        Err(e) => Err(format!(
            "Folder '{}' is not writable ({e}). Download Gauss-Setup.exe from Releases instead.",
            dir.display()
        )),
    }
}

/// Atomically swaps `exe_path` with `staged_path` by renaming the running binary to `<exe>.old`
/// first and rolling back immediately if the second rename fails.
fn atomic_replace_exe(exe_path: &Path, staged_path: &Path) -> Result<PathBuf, String> {
    let backup_path = temp_sidecar_path(exe_path, ".old");
    if backup_path.exists() {
        let _ = fs::remove_file(&backup_path);
    }

    fs::rename(exe_path, &backup_path).map_err(|e| {
        format!(
            "Could not prepare '{}' for replacement ({e}).",
            exe_path.display()
        )
    })?;

    if let Err(e) = fs::rename(staged_path, exe_path) {
        // Roll back immediately so the user is never left without a working binary
        let _ = fs::rename(&backup_path, exe_path);
        return Err(format!(
            "Failed to move updated executable into place ({e}). Previous version restored."
        ));
    }

    Ok(backup_path)
}

#[cfg(windows)]
mod win_net {
    use super::parse_https_url;
    use std::ffi::c_void;
    use std::fs::File;
    use std::io::Write;
    use std::path::Path;

    const WINHTTP_ACCESS_TYPE_DEFAULT_PROXY: u32 = 0;
    const WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY: u32 = 4;
    const WINHTTP_FLAG_SECURE: u32 = 0x0080_0000;
    const WINHTTP_QUERY_CONTENT_LENGTH: u32 = 5;
    const WINHTTP_QUERY_STATUS_CODE: u32 = 19;
    const WINHTTP_QUERY_LOCATION: u32 = 33;
    const WINHTTP_QUERY_FLAG_NUMBER: u32 = 0x2000_0000;
    const WINHTTP_OPTION_REDIRECT_POLICY: u32 = 88;
    const WINHTTP_OPTION_REDIRECT_POLICY_NEVER: u32 = 0;
    const WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP: u32 = 1;
    const WINHTTP_ADDREQ_FLAG_ADD: u32 = 0x2000_0000;
    const WINHTTP_ADDREQ_FLAG_REPLACE: u32 = 0x8000_0000;

    #[link(name = "winhttp")]
    extern "system" {
        fn WinHttpOpen(
            user_agent: *const u16,
            access_type: u32,
            proxy: *const u16,
            proxy_bypass: *const u16,
            flags: u32,
        ) -> *mut c_void;
        fn WinHttpSetTimeouts(
            handle: *mut c_void,
            resolve_ms: i32,
            connect_ms: i32,
            send_ms: i32,
            receive_ms: i32,
        ) -> i32;
        fn WinHttpConnect(
            session: *mut c_void,
            server_name: *const u16,
            server_port: u16,
            reserved: u32,
        ) -> *mut c_void;
        fn WinHttpOpenRequest(
            connect: *mut c_void,
            verb: *const u16,
            object_name: *const u16,
            version: *const u16,
            referrer: *const u16,
            accept_types: *const *const u16,
            flags: u32,
        ) -> *mut c_void;
        fn WinHttpSetOption(
            handle: *mut c_void,
            option: u32,
            buffer: *const c_void,
            buffer_len: u32,
        ) -> i32;
        fn WinHttpAddRequestHeaders(
            request: *mut c_void,
            headers: *const u16,
            headers_len: u32,
            modifiers: u32,
        ) -> i32;
        fn WinHttpSendRequest(
            request: *mut c_void,
            headers: *const u16,
            headers_len: u32,
            optional: *const c_void,
            optional_len: u32,
            total_len: u32,
            context: usize,
        ) -> i32;
        fn WinHttpReceiveResponse(request: *mut c_void, reserved: *mut c_void) -> i32;
        fn WinHttpQueryHeaders(
            request: *mut c_void,
            info_level: u32,
            name: *const u16,
            buffer: *mut c_void,
            buffer_len: *mut u32,
            index: *mut u32,
        ) -> i32;
        fn WinHttpReadData(
            request: *mut c_void,
            buffer: *mut c_void,
            num_to_read: u32,
            num_read: *mut u32,
        ) -> i32;
        fn WinHttpCloseHandle(handle: *mut c_void) -> i32;
    }

    #[link(name = "bcrypt")]
    extern "system" {
        fn BCryptOpenAlgorithmProvider(
            alg_handle: *mut *mut c_void,
            alg_id: *const u16,
            implementation: *const u16,
            flags: u32,
        ) -> i32;
        fn BCryptCloseAlgorithmProvider(alg_handle: *mut c_void, flags: u32) -> i32;
        fn BCryptGetProperty(
            obj_handle: *mut c_void,
            property: *const u16,
            output: *mut u8,
            output_len: u32,
            result_len: *mut u32,
            flags: u32,
        ) -> i32;
        fn BCryptCreateHash(
            alg_handle: *mut c_void,
            hash_handle: *mut *mut c_void,
            hash_object: *mut u8,
            hash_object_len: u32,
            secret: *mut u8,
            secret_len: u32,
            flags: u32,
        ) -> i32;
        fn BCryptHashData(
            hash_handle: *mut c_void,
            input: *mut u8,
            input_len: u32,
            flags: u32,
        ) -> i32;
        fn BCryptFinishHash(
            hash_handle: *mut c_void,
            output: *mut u8,
            output_len: u32,
            flags: u32,
        ) -> i32;
        fn BCryptDestroyHash(hash_handle: *mut c_void) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetLastError() -> u32;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    struct WinHttpHandle(*mut c_void);
    impl Drop for WinHttpHandle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    WinHttpCloseHandle(self.0);
                }
            }
        }
    }

    /// Streaming SHA-256 hasher backed by Windows CNG (`bcrypt.dll`).
    pub struct Sha256Hasher {
        alg: *mut c_void,
        hash: *mut c_void,
        _obj_buf: Vec<u8>,
        digest_len: usize,
    }

    impl Sha256Hasher {
        pub fn new() -> Result<Self, String> {
            unsafe {
                let alg_id = to_wide("SHA256");
                let mut alg: *mut c_void = std::ptr::null_mut();
                let st = BCryptOpenAlgorithmProvider(&mut alg, alg_id.as_ptr(), std::ptr::null(), 0);
                if st < 0 || alg.is_null() {
                    return Err(format!("CNG SHA-256 init failed ({st:#x})"));
                }

                let prop_obj = to_wide("ObjectLength");
                let mut obj_len: u32 = 0;
                let mut cb_out: u32 = 0;
                let st1 = BCryptGetProperty(
                    alg,
                    prop_obj.as_ptr(),
                    &mut obj_len as *mut u32 as *mut u8,
                    4,
                    &mut cb_out,
                    0,
                );
                let prop_digest = to_wide("HashDigestLength");
                let mut digest_len: u32 = 0;
                let st2 = BCryptGetProperty(
                    alg,
                    prop_digest.as_ptr(),
                    &mut digest_len as *mut u32 as *mut u8,
                    4,
                    &mut cb_out,
                    0,
                );
                if st1 < 0 || st2 < 0 || obj_len == 0 || digest_len != 32 {
                    BCryptCloseAlgorithmProvider(alg, 0);
                    return Err("CNG SHA-256 property query failed".to_string());
                }

                let mut obj_buf = vec![0u8; obj_len as usize];
                let mut hash: *mut c_void = std::ptr::null_mut();
                let st3 = BCryptCreateHash(
                    alg,
                    &mut hash,
                    obj_buf.as_mut_ptr(),
                    obj_len,
                    std::ptr::null_mut(),
                    0,
                    0,
                );
                if st3 < 0 || hash.is_null() {
                    BCryptCloseAlgorithmProvider(alg, 0);
                    return Err(format!("CNG SHA-256 create hash failed ({st3:#x})"));
                }

                Ok(Self {
                    alg,
                    hash,
                    _obj_buf: obj_buf,
                    digest_len: digest_len as usize,
                })
            }
        }

        pub fn update(&mut self, data: &[u8]) -> Result<(), String> {
            if data.is_empty() {
                return Ok(());
            }
            let st = unsafe {
                BCryptHashData(
                    self.hash,
                    data.as_ptr() as *mut u8,
                    data.len() as u32,
                    0,
                )
            };
            if st < 0 {
                return Err(format!("CNG SHA-256 hash update failed ({st:#x})"));
            }
            Ok(())
        }

        pub fn finish_hex(self) -> Result<String, String> {
            let mut digest = vec![0u8; self.digest_len];
            let st = unsafe {
                BCryptFinishHash(self.hash, digest.as_mut_ptr(), self.digest_len as u32, 0)
            };
            if st < 0 {
                return Err(format!("CNG SHA-256 finalize failed ({st:#x})"));
            }
            let mut hex = String::with_capacity(digest.len() * 2);
            for b in digest {
                use std::fmt::Write as _;
                let _ = write!(&mut hex, "{b:02x}");
            }
            Ok(hex)
        }
    }

    impl Drop for Sha256Hasher {
        fn drop(&mut self) {
            unsafe {
                if !self.hash.is_null() {
                    BCryptDestroyHash(self.hash);
                }
                if !self.alg.is_null() {
                    BCryptCloseAlgorithmProvider(self.alg, 0);
                }
            }
        }
    }

    fn open_request(
        url: &str,
        extra_headers: Option<&str>,
        receive_timeout_ms: i32,
    ) -> Result<(WinHttpHandle, WinHttpHandle, WinHttpHandle, u32, u64), String> {
        let (host, port, path) = parse_https_url(url)?;
        let ua = to_wide(&format!("Gauss-Updater/{}", env!("CARGO_PKG_VERSION")));
        let host_w = to_wide(&host);
        let verb_w = to_wide("GET");
        let path_w = to_wide(&path);

        unsafe {
            let mut h_sess = WinHttpOpen(
                ua.as_ptr(),
                WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                std::ptr::null(),
                std::ptr::null(),
                0,
            );
            if h_sess.is_null() {
                h_sess = WinHttpOpen(
                    ua.as_ptr(),
                    WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                    std::ptr::null(),
                    std::ptr::null(),
                    0,
                );
            }
            if h_sess.is_null() {
                return Err(format!("WinHttpOpen failed (error {})", GetLastError()));
            }
            let sess = WinHttpHandle(h_sess);
            WinHttpSetTimeouts(sess.0, 15_000, 15_000, 15_000, receive_timeout_ms);

            let h_conn = WinHttpConnect(sess.0, host_w.as_ptr(), port, 0);
            if h_conn.is_null() {
                return Err(format!("WinHttpConnect failed (error {})", GetLastError()));
            }
            let conn = WinHttpHandle(h_conn);

            let h_req = WinHttpOpenRequest(
                conn.0,
                verb_w.as_ptr(),
                path_w.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                WINHTTP_FLAG_SECURE,
            );
            if h_req.is_null() {
                return Err(format!("WinHttpOpenRequest failed (error {})", GetLastError()));
            }
            let req = WinHttpHandle(h_req);

            // Follow HTTPS redirects (e.g. GitHub Releases -> objects.githubusercontent.com)
            // while forbidding any HTTPS -> HTTP downgrade.
            let redir_policy = WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP;
            WinHttpSetOption(
                req.0,
                WINHTTP_OPTION_REDIRECT_POLICY,
                &redir_policy as *const u32 as *const c_void,
                std::mem::size_of::<u32>() as u32,
            );

            if let Some(hdrs) = extra_headers {
                let hdrs_w = to_wide(hdrs);
                WinHttpAddRequestHeaders(
                    req.0,
                    hdrs_w.as_ptr(),
                    (hdrs_w.len() - 1) as u32,
                    WINHTTP_ADDREQ_FLAG_ADD | WINHTTP_ADDREQ_FLAG_REPLACE,
                );
            }

            if WinHttpSendRequest(
                req.0,
                std::ptr::null(),
                0,
                std::ptr::null(),
                0,
                0,
                0,
            ) == 0
            {
                return Err(format!(
                    "Could not reach GitHub (WinHTTP error {})",
                    GetLastError()
                ));
            }

            if WinHttpReceiveResponse(req.0, std::ptr::null_mut()) == 0 {
                return Err(format!(
                    "No response from GitHub (WinHTTP error {})",
                    GetLastError()
                ));
            }

            let mut status: u32 = 0;
            let mut status_len = std::mem::size_of::<u32>() as u32;
            if WinHttpQueryHeaders(
                req.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                std::ptr::null(),
                &mut status as *mut u32 as *mut c_void,
                &mut status_len,
                std::ptr::null_mut(),
            ) == 0
            {
                return Err(format!(
                    "Failed to read HTTP status (WinHTTP error {})",
                    GetLastError()
                ));
            }

            let mut len_buf = [0u16; 32];
            let mut len_bytes = (len_buf.len() * 2) as u32;
            let content_length = if WinHttpQueryHeaders(
                req.0,
                WINHTTP_QUERY_CONTENT_LENGTH,
                std::ptr::null(),
                len_buf.as_mut_ptr() as *mut c_void,
                &mut len_bytes,
                std::ptr::null_mut(),
            ) != 0
            {
                let chars = (len_bytes as usize) / 2;
                let s = String::from_utf16_lossy(&len_buf[..chars]);
                s.trim().parse::<u64>().unwrap_or(0)
            } else {
                0
            };

            Ok((sess, conn, req, status, content_length))
        }
    }

    pub fn http_get_text(url: &str, accept: Option<&str>, max_bytes: usize) -> Result<String, String> {
        let headers = accept.map(|a| format!("Accept: {a}\r\nCache-Control: no-cache\r\n"));
        let (_sess, _conn, req, status, _) = open_request(url, headers.as_deref(), 15_000)?;
        if status != 200 {
            return Err(format!("GitHub returned HTTP {status}"));
        }

        let mut out = Vec::with_capacity(8192);
        let mut buf = [0u8; 8192];
        loop {
            let mut read: u32 = 0;
            let ok = unsafe {
                WinHttpReadData(
                    req.0,
                    buf.as_mut_ptr() as *mut c_void,
                    buf.len() as u32,
                    &mut read,
                )
            };
            if ok == 0 {
                return Err(format!(
                    "Connection interrupted while reading response (error {})",
                    unsafe { GetLastError() }
                ));
            }
            if read == 0 {
                break;
            }
            if out.len() + read as usize > max_bytes {
                return Err("Response exceeded maximum expected size.".to_string());
            }
            out.extend_from_slice(&buf[..read as usize]);
        }

        String::from_utf8(out).map_err(|_| "Invalid UTF-8 in GitHub response.".to_string())
    }

    /// Sends an HTTPS HEAD request without following redirects and returns the `Location` header
    /// if the server responded with a 3xx redirect (used as a rate-limit-free fallback for
    /// `https://github.com/ItzBrooksFTW/gauss/releases/latest`).
    pub fn http_head_redirect_location(url: &str) -> Result<Option<String>, String> {
        let (host, port, path) = parse_https_url(url)?;
        let ua = to_wide(&format!("Gauss-Updater/{}", env!("CARGO_PKG_VERSION")));
        let host_w = to_wide(&host);
        let verb_w = to_wide("HEAD");
        let path_w = to_wide(&path);

        unsafe {
            let mut h_sess = WinHttpOpen(
                ua.as_ptr(),
                WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                std::ptr::null(),
                std::ptr::null(),
                0,
            );
            if h_sess.is_null() {
                h_sess = WinHttpOpen(
                    ua.as_ptr(),
                    WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                    std::ptr::null(),
                    std::ptr::null(),
                    0,
                );
            }
            if h_sess.is_null() {
                return Err(format!("WinHttpOpen failed (error {})", GetLastError()));
            }
            let sess = WinHttpHandle(h_sess);
            WinHttpSetTimeouts(sess.0, 15_000, 15_000, 15_000, 15_000);

            let h_conn = WinHttpConnect(sess.0, host_w.as_ptr(), port, 0);
            if h_conn.is_null() {
                return Err(format!("WinHttpConnect failed (error {})", GetLastError()));
            }
            let conn = WinHttpHandle(h_conn);

            let h_req = WinHttpOpenRequest(
                conn.0,
                verb_w.as_ptr(),
                path_w.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                WINHTTP_FLAG_SECURE,
            );
            if h_req.is_null() {
                return Err(format!("WinHttpOpenRequest failed (error {})", GetLastError()));
            }
            let req = WinHttpHandle(h_req);

            let redir_policy = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
            WinHttpSetOption(
                req.0,
                WINHTTP_OPTION_REDIRECT_POLICY,
                &redir_policy as *const u32 as *const c_void,
                std::mem::size_of::<u32>() as u32,
            );

            if WinHttpSendRequest(
                req.0,
                std::ptr::null(),
                0,
                std::ptr::null(),
                0,
                0,
                0,
            ) == 0
            {
                return Err(format!(
                    "Could not reach GitHub (WinHTTP error {})",
                    GetLastError()
                ));
            }

            if WinHttpReceiveResponse(req.0, std::ptr::null_mut()) == 0 {
                return Err(format!(
                    "No response from GitHub (WinHTTP error {})",
                    GetLastError()
                ));
            }

            let mut status: u32 = 0;
            let mut status_len = std::mem::size_of::<u32>() as u32;
            if WinHttpQueryHeaders(
                req.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                std::ptr::null(),
                &mut status as *mut u32 as *mut c_void,
                &mut status_len,
                std::ptr::null_mut(),
            ) == 0
            {
                return Err(format!(
                    "Failed to read HTTP status (WinHTTP error {})",
                    GetLastError()
                ));
            }

            if !matches!(status, 301 | 302 | 303 | 307 | 308) {
                return Ok(None);
            }

            let mut loc_buf = [0u16; 512];
            let mut loc_bytes = (loc_buf.len() * 2) as u32;
            if WinHttpQueryHeaders(
                req.0,
                WINHTTP_QUERY_LOCATION,
                std::ptr::null(),
                loc_buf.as_mut_ptr() as *mut c_void,
                &mut loc_bytes,
                std::ptr::null_mut(),
            ) == 0
            {
                return Ok(None);
            }

            let chars = (loc_bytes as usize) / 2;
            let loc = String::from_utf16_lossy(&loc_buf[..chars]).trim().to_string();
            Ok(if loc.is_empty() { None } else { Some(loc) })
        }
    }

    /// Streams an HTTPS download directly to `dest_path`, computing its SHA-256 digest on the fly
    /// and reporting `(downloaded_bytes, total_bytes)` progress.
    pub fn download_file_and_hash<F: FnMut(u64, u64)>(
        url: &str,
        dest_path: &Path,
        mut on_progress: F,
    ) -> Result<(u64, String), String> {
        let (_sess, _conn, req, status, total_bytes) = open_request(url, None, 45_000)?;
        if status != 200 {
            return Err(format!("Download failed (HTTP {status})"));
        }

        let mut file = File::create(dest_path)
            .map_err(|e| format!("Could not create temp update file: {e}"))?;
        let mut hasher = Sha256Hasher::new()?;
        let mut buf = vec![0u8; 32 * 1024];
        let mut downloaded: u64 = 0;
        let mut last_reported: u64 = 0;
        on_progress(0, total_bytes);

        loop {
            let mut read: u32 = 0;
            let ok = unsafe {
                WinHttpReadData(
                    req.0,
                    buf.as_mut_ptr() as *mut c_void,
                    buf.len() as u32,
                    &mut read,
                )
            };
            if ok == 0 {
                let err = unsafe { GetLastError() };
                drop(file);
                let _ = std::fs::remove_file(dest_path);
                return Err(format!("Download interrupted (WinHTTP error {err})"));
            }
            if read == 0 {
                break;
            }
            let chunk = &buf[..read as usize];
            if let Err(e) = file.write_all(chunk) {
                drop(file);
                let _ = std::fs::remove_file(dest_path);
                return Err(format!("Failed writing update file: {e}"));
            }
            hasher.update(chunk)?;
            downloaded += read as u64;

            if downloaded - last_reported >= 64 * 1024
                || (total_bytes > 0 && downloaded >= total_bytes)
            {
                last_reported = downloaded;
                on_progress(downloaded, total_bytes);
            }
        }

        file.flush()
            .map_err(|e| format!("Failed flushing update file: {e}"))?;
        drop(file);

        if total_bytes > 0 && downloaded != total_bytes {
            let _ = std::fs::remove_file(dest_path);
            return Err(format!(
                "Incomplete download ({downloaded} of {total_bytes} bytes)."
            ));
        }

        on_progress(downloaded, total_bytes.max(downloaded));
        let digest = hasher.finish_hex()?;
        Ok((downloaded, digest))
    }
}

/// Constructs a `ReleaseInfo` from a `github.com/ItzBrooksFTW/gauss/releases/tag/<tag>`
/// redirect `Location` header (rate-limit-free fallback when `api.github.com` returns 403/429).
fn release_from_redirect_location(location: &str, target: UpdateTarget) -> Option<ReleaseInfo> {
    const FULL_PREFIX: &str = "https://github.com/ItzBrooksFTW/gauss/releases/tag/";
    const REL_PREFIX: &str = "/ItzBrooksFTW/gauss/releases/tag/";

    let trimmed = location.trim();
    let rest = trimmed
        .strip_prefix(FULL_PREFIX)
        .or_else(|| trimmed.strip_prefix(REL_PREFIX))?;
    let tag = rest
        .split(['?', '#'])
        .next()?
        .trim_end_matches('/')
        .trim();
    if tag.is_empty() || tag.contains('/') || tag.contains("..") || tag.contains('\r') || tag.contains('\n') {
        return None;
    }

    let wanted = target.asset_name();
    let download_url = format!("{ALLOWED_DOWNLOAD_PREFIX}{tag}/{wanted}");
    if !is_allowed_download_url(&download_url) {
        return None;
    }
    let checksums_url = format!("{ALLOWED_DOWNLOAD_PREFIX}{tag}/SHA256SUMS.txt");

    Some(ReleaseInfo {
        version: normalize_version(tag),
        tag: tag.to_string(),
        release_url: format!("{FULL_PREFIX}{tag}"),
        asset_name: wanted.to_string(),
        download_url,
        checksums_url: Some(checksums_url),
    })
}

/// Checks GitHub Releases for the latest downloadable release containing `target.asset_name()`.
#[cfg(windows)]
pub fn check_latest_release(target: UpdateTarget) -> Result<ReleaseInfo, String> {
    let accept = Some("application/vnd.github+json");
    let latest_res = win_net::http_get_text(RELEASES_LATEST_API, accept, 512 * 1024);
    match &latest_res {
        Ok(body) => {
            if let Some(rel) = parse_single_release_json(body, target) {
                return Ok(rel);
            }
        }
        Err(err) if err.contains("HTTP 403") || err.contains("HTTP 429") => {
            if let Ok(Some(loc)) = win_net::http_head_redirect_location(RELEASES_PAGE_URL) {
                if let Some(rel) = release_from_redirect_location(&loc, target) {
                    return Ok(rel);
                }
            }
            return Err("GitHub API rate limit reached — try again in a few minutes.".to_string());
        }
        Err(_) => {}
    }

    // Fallback: newest published release that actually has the target binary attached
    // (handles the brief window while CI is still uploading assets to a freshly tagged release).
    match win_net::http_get_text(RELEASES_LIST_API, accept, 1024 * 1024) {
        Ok(list_body) => parse_release_list_json(&list_body, target)
            .ok_or_else(|| format!("No published release found with {}.", target.asset_name())),
        Err(err) if err.contains("HTTP 403") || err.contains("HTTP 429") => {
            if let Ok(Some(loc)) = win_net::http_head_redirect_location(RELEASES_PAGE_URL) {
                if let Some(rel) = release_from_redirect_location(&loc, target) {
                    return Ok(rel);
                }
            }
            Err("GitHub API rate limit reached — try again in a few minutes.".to_string())
        }
        Err(err) if err.contains("HTTP 404") => {
            Err("No public GitHub release found (HTTP 404).".to_string())
        }
        Err(err) => Err(err),
    }
}

#[cfg(not(windows))]
pub fn check_latest_release(_target: UpdateTarget) -> Result<ReleaseInfo, String> {
    Err("In-app updates are only supported on Windows.".to_string())
}

/// Updates `HKCU\...\Uninstall\Gauss\DisplayVersion` if the updated binary lives inside
/// `%LOCALAPPDATA%\Gauss` and the new version is higher than the recorded version.
#[cfg(windows)]
fn update_uninstall_display_version(exe_path: &Path, new_version: &str) {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE};
    use winreg::RegKey;

    let Some(local_app_data) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) else {
        return;
    };
    let install_dir = local_app_data.join("Gauss");
    let in_install_dir = exe_path
        .parent()
        .map(|p| p.to_string_lossy().eq_ignore_ascii_case(&install_dir.to_string_lossy()))
        .unwrap_or(false);
    if !in_install_dir {
        return;
    }

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok(key) = hkcu.open_subkey_with_flags(UNINSTALL_KEY_PATH, KEY_READ | KEY_SET_VALUE) {
        let existing = key.get_value::<String, _>("DisplayVersion").unwrap_or_default();
        if existing.is_empty() || compare_semver(new_version, &existing) > 0 {
            let _ = key.set_value("DisplayVersion", &normalize_version(new_version));
        }
    }
}

/// Downloads, verifies (PE header + SHA-256 when `SHA256SUMS.txt` is published), and atomically
/// replaces ONLY the currently running executable (`gauss.exe` or `gauss-helper.exe`).
///
/// On `Ok(release)`, the new binary is already in place at `current_exe()` and ready for
/// `spawn_updated_self(...)` followed by clean process exit.
#[cfg(windows)]
pub fn download_and_apply_update<F>(
    target: UpdateTarget,
    current_version: &str,
    mut on_progress: F,
) -> Result<ReleaseInfo, String>
where
    F: FnMut(UpdateSnapshot),
{
    let norm_cur = normalize_version(current_version);
    let mut snap = UpdateSnapshot {
        phase: UpdatePhase::Checking,
        current_version: norm_cur.clone(),
        latest_version: None,
        release_url: None,
        downloaded_bytes: 0,
        total_bytes: 0,
        percent: 0,
        message: Some("Checking latest release…".to_string()),
        error: None,
        checked_at_ms: Some(now_epoch_ms()),
    };
    on_progress(snap.clone());

    let exe_path = std::env::current_exe()
        .map_err(|e| format!("Could not determine current executable path: {e}"))?;
    let exe_dir = exe_path
        .parent()
        .ok_or_else(|| "Could not determine executable directory.".to_string())?;
    check_dir_writable(exe_dir)?;

    let release = check_latest_release(target)?;
    snap.latest_version = Some(release.version.clone());
    snap.release_url = Some(release.release_url.clone());

    if compare_semver(&release.version, &norm_cur) <= 0 {
        snap.phase = UpdatePhase::UpToDate;
        snap.message = Some(format!(
            "{} v{norm_cur} is already up to date.",
            target.display_name()
        ));
        on_progress(snap);
        return Err(format!(
            "{} v{norm_cur} is already up to date.",
            target.display_name()
        ));
    }

    let staged_path = temp_sidecar_path(&exe_path, ".update");
    let _ = fs::remove_file(&staged_path);

    snap.phase = UpdatePhase::Downloading;
    snap.message = Some(format!("Downloading {} v{}…", target.display_name(), release.version));
    on_progress(snap.clone());

    let mut last_pct: u8 = 255;
    let (_bytes, actual_sha256) = win_net::download_file_and_hash(
        &release.download_url,
        &staged_path,
        |downloaded, total| {
            let pct = if total > 0 {
                ((downloaded.saturating_mul(100)) / total).min(100) as u8
            } else {
                0
            };
            if pct != last_pct || downloaded == 0 {
                last_pct = pct;
                snap.downloaded_bytes = downloaded;
                snap.total_bytes = total;
                snap.percent = pct;
                on_progress(snap.clone());
            }
        },
    )?;

    snap.phase = UpdatePhase::Verifying;
    snap.percent = 100;
    snap.message = Some("Verifying download integrity…".to_string());
    on_progress(snap.clone());

    if let Err(e) = validate_pe_file(&staged_path) {
        let _ = fs::remove_file(&staged_path);
        return Err(e);
    }

    if let Some(ref sums_url) = release.checksums_url {
        let sums_text = win_net::http_get_text(sums_url, None, 64 * 1024).map_err(|e| {
            let _ = fs::remove_file(&staged_path);
            format!("Could not fetch SHA256SUMS.txt to verify update ({e}).")
        })?;
        if let Some(expected_sha256) = parse_sha256sums(&sums_text, &release.asset_name) {
            if actual_sha256 != expected_sha256 {
                let _ = fs::remove_file(&staged_path);
                return Err(format!(
                    "SHA-256 verification failed for {}. Update aborted for safety.",
                    release.asset_name
                ));
            }
        }
    }

    snap.phase = UpdatePhase::Installing;
    snap.message = Some(format!("Installing v{}…", release.version));
    on_progress(snap.clone());

    if let Err(e) = atomic_replace_exe(&exe_path, &staged_path) {
        let _ = fs::remove_file(&staged_path);
        return Err(e);
    }

    update_uninstall_display_version(&exe_path, &release.version);

    snap.phase = UpdatePhase::Restarting;
    snap.message = Some(format!("Restarting into v{}…", release.version));
    on_progress(snap);

    Ok(release)
}

#[cfg(not(windows))]
pub fn download_and_apply_update<F>(
    _target: UpdateTarget,
    _current_version: &str,
    _on_progress: F,
) -> Result<ReleaseInfo, String>
where
    F: FnMut(UpdateSnapshot),
{
    Err("In-app updates are only supported on Windows.".to_string())
}

/// Spawns the newly swapped executable at `current_exe()` with `--wait-pid <our_pid>` so it
/// waits for our process to release single-instance mutexes, HID handles, and port 47629 before
/// initializing.
#[cfg(windows)]
pub fn spawn_updated_self(extra_args: &[&str]) -> Result<(), String> {
    let exe_path = std::env::current_exe()
        .map_err(|e| format!("Could not resolve executable path for restart: {e}"))?;
    let mut cmd = std::process::Command::new(&exe_path);
    cmd.arg("--wait-pid").arg(std::process::id().to_string());
    for arg in extra_args {
        cmd.arg(arg);
    }
    if let Some(dir) = exe_path.parent() {
        cmd.current_dir(dir);
    }
    cmd.spawn()
        .map_err(|e| format!("Failed to relaunch updated app: {e}"))?;
    Ok(())
}

#[cfg(not(windows))]
pub fn spawn_updated_self(_extra_args: &[&str]) -> Result<(), String> {
    Err("In-app updates are only supported on Windows.".to_string())
}

/// Call at the very beginning of `main()` / `run()` BEFORE acquiring any single-instance mutex:
/// 1. If launched with `--wait-pid <pid>`, waits for the old process to exit cleanly.
/// 2. Cleans up any leftover `<exe>.old` or `<exe>.update` sidecar files.
pub fn handle_post_update_startup_args() {
    let mut args = std::env::args().skip(1);
    let mut wait_pid: Option<u32> = None;
    while let Some(arg) = args.next() {
        if arg == "--wait-pid" {
            if let Some(val) = args.next() {
                wait_pid = val.parse::<u32>().ok();
            }
        }
    }

    #[cfg(windows)]
    if let Some(pid) = wait_pid {
        use std::ffi::c_void;
        const SYNCHRONIZE: u32 = 0x0010_0000;

        #[link(name = "kernel32")]
        extern "system" {
            fn OpenProcess(desired_access: u32, inherit: i32, process_id: u32) -> *mut c_void;
            fn WaitForSingleObject(handle: *mut c_void, timeout_ms: u32) -> u32;
            fn CloseHandle(handle: *mut c_void) -> i32;
        }

        unsafe {
            let h = OpenProcess(SYNCHRONIZE, 0, pid);
            if !h.is_null() {
                WaitForSingleObject(h, 15_000);
                CloseHandle(h);
            }
        }
        std::thread::sleep(Duration::from_millis(120));
    }

    if let Ok(exe_path) = std::env::current_exe() {
        let old_path = temp_sidecar_path(&exe_path, ".old");
        let staged_path = temp_sidecar_path(&exe_path, ".update");
        let _ = fs::remove_file(&staged_path);

        if old_path.exists() {
            let attempts = if wait_pid.is_some() { 6 } else { 1 };
            for i in 0..attempts {
                if fs::remove_file(&old_path).is_ok() {
                    break;
                }
                if i + 1 < attempts {
                    std::thread::sleep(Duration::from_millis(150));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compare_semver() {
        assert_eq!(compare_semver("1.0.8", "1.0.7"), 1);
        assert_eq!(compare_semver("v1.0.7", "1.0.7"), 0);
        assert_eq!(compare_semver("1.0.7", "1.0.8"), -1);
        assert_eq!(compare_semver("1.10.0", "1.2.9"), 1);
        assert_eq!(compare_semver("2.0.0-beta.1", "1.9.9"), 1);
    }

    #[test]
    fn test_parse_github_release_and_fallback() {
        let single_json = r#"{
            "tag_name": "v1.0.8",
            "html_url": "https://github.com/ItzBrooksFTW/gauss/releases/tag/v1.0.8",
            "draft": false,
            "prerelease": false,
            "assets": [
                {"name": "gauss.exe", "browser_download_url": "https://github.com/ItzBrooksFTW/gauss/releases/download/v1.0.8/gauss.exe"},
                {"name": "gauss-helper.exe", "browser_download_url": "https://github.com/ItzBrooksFTW/gauss/releases/download/v1.0.8/gauss-helper.exe"},
                {"name": "SHA256SUMS.txt", "browser_download_url": "https://github.com/ItzBrooksFTW/gauss/releases/download/v1.0.8/SHA256SUMS.txt"}
            ]
        }"#;

        let desktop = parse_single_release_json(single_json, UpdateTarget::Desktop).unwrap();
        assert_eq!(desktop.version, "1.0.8");
        assert!(desktop.download_url.ends_with("/gauss.exe"));
        assert!(desktop
            .checksums_url
            .as_deref()
            .unwrap()
            .ends_with("/SHA256SUMS.txt"));

        let helper = parse_single_release_json(single_json, UpdateTarget::Helper).unwrap();
        assert_eq!(helper.version, "1.0.8");
        assert!(helper.download_url.ends_with("/gauss-helper.exe"));

        // Reject untrusted download host
        let evil_json = r#"{
            "tag_name": "v9.9.9",
            "assets": [
                {"name": "gauss.exe", "browser_download_url": "https://evil.example.com/gauss.exe"}
            ]
        }"#;
        assert!(parse_single_release_json(evil_json, UpdateTarget::Desktop).is_none());

        // Fallback when latest release is mid-upload without assets
        let list_json = r#"[
            {"tag_name": "v1.0.9", "draft": false, "prerelease": false, "assets": []},
            {"tag_name": "v1.0.8", "draft": false, "prerelease": false, "assets": [
                {"name": "gauss-helper.exe", "browser_download_url": "https://github.com/ItzBrooksFTW/gauss/releases/download/v1.0.8/gauss-helper.exe"}
            ]}
        ]"#;
        let fallback = parse_release_list_json(list_json, UpdateTarget::Helper).unwrap();
        assert_eq!(fallback.version, "1.0.8");
    }

    #[test]
    fn test_release_from_redirect_location() {
        let desktop = release_from_redirect_location(
            "https://github.com/ItzBrooksFTW/gauss/releases/tag/v1.1.0",
            UpdateTarget::Desktop,
        )
        .unwrap();
        assert_eq!(desktop.version, "1.1.0");
        assert_eq!(desktop.tag, "v1.1.0");
        assert_eq!(
            desktop.download_url,
            "https://github.com/ItzBrooksFTW/gauss/releases/download/v1.1.0/gauss.exe"
        );
        assert_eq!(
            desktop.checksums_url.as_deref(),
            Some("https://github.com/ItzBrooksFTW/gauss/releases/download/v1.1.0/SHA256SUMS.txt")
        );

        let helper = release_from_redirect_location(
            "/ItzBrooksFTW/gauss/releases/tag/v1.2.3?utm=test",
            UpdateTarget::Helper,
        )
        .unwrap();
        assert_eq!(helper.version, "1.2.3");
        assert!(helper.download_url.ends_with("/v1.2.3/gauss-helper.exe"));

        // Reject untrusted hosts or malformed tags
        assert!(release_from_redirect_location(
            "https://evil.example.com/ItzBrooksFTW/gauss/releases/tag/v9.9.9",
            UpdateTarget::Desktop,
        )
        .is_none());
        assert!(release_from_redirect_location(
            "https://github.com/ItzBrooksFTW/gauss/releases/tag/v1.0.0/../evil",
            UpdateTarget::Desktop,
        )
        .is_none());
    }

    #[test]
    fn test_parse_sha256sums() {
        let sums = "\
aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  Gauss-Setup.exe\n\
bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb *gauss.exe\r\n\
CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC  gauss-helper.exe\n";
        assert_eq!(
            parse_sha256sums(sums, "gauss.exe").as_deref(),
            Some("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
        );
        assert_eq!(
            parse_sha256sums(sums, "gauss-helper.exe").as_deref(),
            Some("cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc")
        );
        assert!(parse_sha256sums(sums, "missing.exe").is_none());
    }

    #[test]
    fn test_validate_pe_bytes() {
        let mut pe = vec![0u8; 128];
        pe[0] = b'M';
        pe[1] = b'Z';
        pe[0x3c..0x40].copy_from_slice(&0x40u32.to_le_bytes());
        pe[0x40..0x44].copy_from_slice(b"PE\0\0");
        assert!(validate_pe_bytes(&pe).is_ok());

        let mut bad = pe.clone();
        bad[0] = b'X';
        assert!(validate_pe_bytes(&bad).is_err());

        let mut bad_sig = pe;
        bad_sig[0x40] = b'N';
        assert!(validate_pe_bytes(&bad_sig).is_err());
    }

    #[test]
    fn test_parse_https_url() {
        let (h, p, path) =
            parse_https_url("https://api.github.com/repos/ItzBrooksFTW/gauss/releases?per_page=5")
                .unwrap();
        assert_eq!(h, "api.github.com");
        assert_eq!(p, 443);
        assert_eq!(path, "/repos/ItzBrooksFTW/gauss/releases?per_page=5");
        assert!(parse_https_url("http://github.com/foo").is_err());
    }

    #[test]
    fn test_atomic_replace_exe_and_rollback() {
        let dir = std::env::temp_dir().join(format!("gauss-updater-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let exe = dir.join("gauss-test.exe");
        let staged = dir.join("gauss-test.exe.update");
        fs::write(&exe, b"OLD_BINARY").unwrap();
        fs::write(&staged, b"NEW_BINARY").unwrap();

        let backup = atomic_replace_exe(&exe, &staged).unwrap();
        assert_eq!(fs::read(&exe).unwrap(), b"NEW_BINARY");
        assert_eq!(fs::read(&backup).unwrap(), b"OLD_BINARY");
        assert!(!staged.exists());

        // Missing staged file must roll back cleanly and keep exe intact
        let missing = dir.join("does-not-exist.update");
        assert!(atomic_replace_exe(&exe, &missing).is_err());
        assert_eq!(fs::read(&exe).unwrap(), b"NEW_BINARY");

        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn test_cng_sha256_known_vector() {
        let mut h = win_net::Sha256Hasher::new().unwrap();
        h.update(b"abc").unwrap();
        let digest = h.finish_hex().unwrap();
        assert_eq!(
            digest,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
