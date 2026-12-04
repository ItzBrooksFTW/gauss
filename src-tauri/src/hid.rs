use hidapi::{HidApi, HidDevice};
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

pub const AKKO_VID: u16 = 0x3151;
pub const AKKO_PID: u16 = 0x5029;
pub const CONFIG_USAGE_PAGE: u16 = 0xffff;
pub const CONFIG_USAGE: u16 = 0x02;
pub const TELEMETRY_USAGE: u16 = 0x01;
pub const TELEMETRY_REPORT_ID: u8 = 5;

#[derive(Default)]
pub struct HidState {
    config_dev: Arc<Mutex<Option<HidDevice>>>,
    telemetry_stop: Mutex<Option<Arc<AtomicBool>>>,
    telemetry_thread: Mutex<Option<JoinHandle<()>>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HidTransactReq {
    pub data: Vec<u8>,
    pub wait_ms: u64,
    pub expect_echo_cmd: Option<u8>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HidConnectResult {
    pub product_name: String,
    pub has_telemetry: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HidInputReportPayload {
    report_id: u8,
    data: Vec<u8>,
}

fn build_akko_packet(cmd: u8, args: &[u8]) -> [u8; 64] {
    let mut buf = [0u8; 64];
    buf[0] = cmd;
    let n = args.len().min(6);
    buf[1..1 + n].copy_from_slice(&args[..n]);
    let sum: u32 = buf[0..7].iter().map(|&b| b as u32).sum();
    buf[7] = (255u32.wrapping_sub(sum & 0xff)) as u8;
    buf
}

impl HidState {
    pub fn is_open(&self) -> bool {
        self.config_dev
            .lock()
            .map(|g| g.is_some())
            .unwrap_or(false)
    }

    pub fn close_all(&self) {
        if let Ok(mut stop_guard) = self.telemetry_stop.lock() {
            if let Some(flag) = stop_guard.take() {
                flag.store(true, Ordering::SeqCst);
            }
        }
        if let Ok(mut thread_guard) = self.telemetry_thread.lock() {
            if let Some(handle) = thread_guard.take() {
                let _ = handle.join();
            }
        }
        if let Ok(mut dev_guard) = self.config_dev.lock() {
            dev_guard.take();
        }
    }

    pub fn connect_internal(&self, app: &AppHandle) -> Result<HidConnectResult, String> {
        self.close_all();

        let api = HidApi::new().map_err(|e| format!("Failed to initialize HID API: {e}"))?;

        let mut config_path = None;
        let mut telemetry_path = None;
        let mut product_name = String::new();

        for info in api.device_list() {
            if info.vendor_id() != AKKO_VID || info.product_id() != AKKO_PID {
                continue;
            }
            if info.usage_page() == CONFIG_USAGE_PAGE && info.usage() == CONFIG_USAGE {
                config_path = Some(info.path().to_owned());
                if let Some(p) = info.product_string() {
                    if !p.trim().is_empty() {
                        product_name = p.trim().to_string();
                    }
                }
            } else if info.usage_page() == CONFIG_USAGE_PAGE && info.usage() == TELEMETRY_USAGE {
                telemetry_path = Some(info.path().to_owned());
            }
        }

        let cfg_path = config_path.ok_or_else(|| {
            "Could not find Akko MOD007S V3 HE (VID 3151 / PID 5029). Make sure the keyboard is plugged in and the official Akko Cloud Driver is closed.".to_string()
        })?;

        let cfg_dev = api.open_path(&cfg_path).map_err(|e| {
            format!("Could not open keyboard config interface ({e}). Close the Akko Cloud Driver and try again.")
        })?;

        {
            let mut guard = self
                .config_dev
                .lock()
                .map_err(|_| "HID lock poisoned".to_string())?;
            *guard = Some(cfg_dev);
        }

        let mut has_telemetry = false;
        if let Some(tel_path) = telemetry_path {
            if let Ok(tel_dev) = api.open_path(&tel_path) {
                has_telemetry = true;
                let stop_flag = Arc::new(AtomicBool::new(false));
                let stop_clone = Arc::clone(&stop_flag);
                let app_clone = app.clone();

                let handle = thread::spawn(move || {
                    let mut buf = [0u8; 65];
                    while !stop_clone.load(Ordering::Relaxed) {
                        match tel_dev.read_timeout(&mut buf, 12) {
                            Ok(n) if n >= 2 => {
                                let report_id = buf[0];
                                if report_id == TELEMETRY_REPORT_ID {
                                    let is_travel = n >= 5 && buf[1] == 0x1b;
                                    if is_travel {
                                        let travel_units = u16::from_le_bytes([buf[2], buf[3]]);
                                        let key_idx = buf[4];
                                        app_clone
                                            .state::<crate::gamepad::GamepadState>()
                                            .on_travel_sample(key_idx, travel_units);
                                    }
                                    // Only emit to frontend when main WebView exists and is visible (never wake/queue into destroyed/suspended WebView)
                                    let main_active = app_clone
                                        .get_webview_window("main")
                                        .and_then(|w| w.is_visible().ok())
                                        .unwrap_or(false);
                                    if main_active {
                                        let payload = HidInputReportPayload {
                                            report_id,
                                            data: buf[1..n].to_vec(),
                                        };
                                        let _ = app_clone.emit("hid-input-report", payload);
                                    }
                                }
                            }
                            Ok(_) => {}
                            Err(_) => {
                                thread::sleep(std::time::Duration::from_millis(60));
                            }
                        }
                    }
                });

                if let Ok(mut g) = self.telemetry_stop.lock() {
                    *g = Some(stop_flag);
                }
                if let Ok(mut g) = self.telemetry_thread.lock() {
                    *g = Some(handle);
                }
            }
        }

        Ok(HidConnectResult {
            product_name,
            has_telemetry,
        })
    }

    pub fn ensure_connected_background(&self, app: &AppHandle) -> Result<(), String> {
        if self.is_open() {
            return Ok(());
        }
        self.connect_internal(app).map(|_| ())
    }

    pub fn set_profile(&self, profile: u8) -> Result<(), String> {
        let pkt = build_akko_packet(0x04, &[profile & 3]);
        {
            let guard = self
                .config_dev
                .lock()
                .map_err(|_| "HID lock poisoned".to_string())?;
            let dev = guard
                .as_ref()
                .ok_or_else(|| "Keyboard not connected".to_string())?;
            send_feature_pkt(dev, 0, &pkt)?;
        }
        thread::sleep(Duration::from_millis(70));
        Ok(())
    }

    pub fn set_travel_stream(&self, enabled: bool) -> Result<(), String> {
        let pkt = build_akko_packet(0x1b, &[if enabled { 1 } else { 0 }]);
        {
            let guard = self
                .config_dev
                .lock()
                .map_err(|_| "HID lock poisoned".to_string())?;
            let dev = guard
                .as_ref()
                .ok_or_else(|| "Keyboard not connected".to_string())?;
            send_feature_pkt(dev, 0, &pkt)?;
        }
        thread::sleep(Duration::from_millis(6));
        Ok(())
    }
}

/// Fast non-destructive probe: checks if an Akko MOD007S V3 HE vendor config interface is attached
#[tauri::command]
pub fn hid_probe_connected() -> Result<bool, String> {
    let api = HidApi::new().map_err(|e| format!("Failed to initialize HID API: {e}"))?;
    let found = api.device_list().any(|d| {
        d.vendor_id() == AKKO_VID
            && d.product_id() == AKKO_PID
            && d.usage_page() == CONFIG_USAGE_PAGE
            && d.usage() == CONFIG_USAGE
    });
    Ok(found)
}

#[tauri::command]
pub fn hid_connect(
    app: AppHandle,
    state: State<'_, HidState>,
) -> Result<HidConnectResult, String> {
    state.connect_internal(&app)
}

#[tauri::command]
pub fn hid_disconnect(state: State<'_, HidState>) -> Result<(), String> {
    state.close_all();
    Ok(())
}

fn send_feature_pkt(dev: &HidDevice, report_id: u8, data: &[u8]) -> Result<(), String> {
    // Windows HID requires 1-byte report ID prefix + 64-byte payload = 65 bytes
    let mut pkt = [0u8; 65];
    pkt[0] = report_id;
    let copy_len = data.len().min(64);
    pkt[1..1 + copy_len].copy_from_slice(&data[..copy_len]);
    dev.send_feature_report(&pkt)
        .map_err(|e| format!("HID send_feature_report failed: {e}"))
}

fn get_feature_pkt(dev: &HidDevice, report_id: u8) -> Result<Vec<u8>, String> {
    let mut buf = [0u8; 65];
    buf[0] = report_id;

    let n = dev
        .get_feature_report(&mut buf)
        .map_err(|e| format!("HID get_feature_report failed: {e}"))?;

    // Strip leading 1-byte report ID returned by Windows HID (65B -> 64B)
    if n >= 65 {
        Ok(buf[1..65].to_vec())
    } else if n >= 64 {
        Ok(buf[0..64].to_vec())
    } else if n > 1 {
        let mut out = vec![0u8; 64];
        let copy = (n - 1).min(64);
        out[..copy].copy_from_slice(&buf[1..1 + copy]);
        Ok(out)
    } else {
        Ok(vec![0u8; 64])
    }
}

#[cfg(windows)]
struct WinTimerGuard(bool);

#[cfg(windows)]
impl WinTimerGuard {
    fn acquire() -> Self {
        #[link(name = "winmm")]
        extern "system" {
            fn timeBeginPeriod(u_period: u32) -> u32;
        }
        let ok = unsafe { timeBeginPeriod(1) == 0 };
        Self(ok)
    }
}

#[cfg(windows)]
impl Drop for WinTimerGuard {
    fn drop(&mut self) {
        if self.0 {
            #[link(name = "winmm")]
            extern "system" {
                fn timeEndPeriod(u_period: u32) -> u32;
            }
            unsafe {
                timeEndPeriod(1);
            }
        }
    }
}

fn transact_one(
    dev: &HidDevice,
    report_id: u8,
    data: &[u8],
    wait_ms: u64,
    expect_echo_cmd: Option<u8>,
) -> Result<Vec<u8>, String> {
    let max_attempts: usize = if expect_echo_cmd.is_some() { 4 } else { 1 };
    for attempt in 1..=max_attempts {
        send_feature_pkt(dev, report_id, data)?;
        let delay = if attempt == 1 {
            wait_ms
        } else {
            25 + (attempt as u64 - 2) * 15
        };
        if delay > 0 {
            thread::sleep(Duration::from_millis(delay));
        }
        let out = get_feature_pkt(dev, report_id)?;
        match expect_echo_cmd {
            None => return Ok(out),
            Some(cmd) if out.first().copied() == Some(cmd) => return Ok(out),
            Some(_) => {
                // Firmware was likely busy committing flash and returned a stale feature report; back off and retry
                thread::sleep(Duration::from_millis(35));
            }
        }
    }
    Err(format!(
        "Stale HID response for 0x{:02X}",
        expect_echo_cmd.unwrap_or(0)
    ))
}

#[tauri::command]
pub fn hid_send_feature(
    state: State<'_, HidState>,
    report_id: u8,
    data: Vec<u8>,
) -> Result<(), String> {
    let guard = state
        .config_dev
        .lock()
        .map_err(|_| "HID lock poisoned".to_string())?;
    let dev = guard
        .as_ref()
        .ok_or_else(|| "Keyboard not connected".to_string())?;
    send_feature_pkt(dev, report_id, &data)
}

#[tauri::command]
pub fn hid_get_feature(state: State<'_, HidState>, report_id: u8) -> Result<Vec<u8>, String> {
    let guard = state
        .config_dev
        .lock()
        .map_err(|_| "HID lock poisoned".to_string())?;
    let dev = guard
        .as_ref()
        .ok_or_else(|| "Keyboard not connected".to_string())?;
    get_feature_pkt(dev, report_id)
}

/// Single-IPC send + exact native sleep + get with echo verification & retry (runs off main UI thread)
#[tauri::command]
pub async fn hid_transact(
    state: State<'_, HidState>,
    report_id: u8,
    data: Vec<u8>,
    wait_ms: u64,
    expect_echo_cmd: Option<u8>,
) -> Result<Vec<u8>, String> {
    let dev_arc = Arc::clone(&state.config_dev);
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        let _timer = WinTimerGuard::acquire();
        let guard = dev_arc
            .lock()
            .map_err(|_| "HID lock poisoned".to_string())?;
        let dev = guard
            .as_ref()
            .ok_or_else(|| "Keyboard not connected".to_string())?;
        transact_one(dev, report_id, &data, wait_ms, expect_echo_cmd)
    })
    .await
    .map_err(|e| format!("HID worker failed: {e}"))?
}

/// Single-IPC batched send+sleep+get sequence for fast full-snapshot / layer / live-poll reads
#[tauri::command]
pub async fn hid_transact_batch(
    state: State<'_, HidState>,
    report_id: u8,
    requests: Vec<HidTransactReq>,
) -> Result<Vec<Vec<u8>>, String> {
    let dev_arc = Arc::clone(&state.config_dev);
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        let _timer = WinTimerGuard::acquire();
        let guard = dev_arc
            .lock()
            .map_err(|_| "HID lock poisoned".to_string())?;
        let dev = guard
            .as_ref()
            .ok_or_else(|| "Keyboard not connected".to_string())?;
        let mut results = Vec::with_capacity(requests.len());
        for req in requests {
            let out = transact_one(dev, report_id, &req.data, req.wait_ms, req.expect_echo_cmd)?;
            results.push(out);
        }
        Ok(results)
    })
    .await
    .map_err(|e| format!("HID worker failed: {e}"))?
}

/// Single-IPC batched write sequence: tight inter_delay_ms between RAM packets, final_delay_ms after commit
#[tauri::command]
pub async fn hid_send_feature_batch(
    state: State<'_, HidState>,
    report_id: u8,
    packets: Vec<Vec<u8>>,
    inter_delay_ms: u64,
    final_delay_ms: u64,
) -> Result<(), String> {
    if packets.is_empty() {
        return Ok(());
    }
    let dev_arc = Arc::clone(&state.config_dev);
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        let _timer = WinTimerGuard::acquire();
        let guard = dev_arc
            .lock()
            .map_err(|_| "HID lock poisoned".to_string())?;
        let dev = guard
            .as_ref()
            .ok_or_else(|| "Keyboard not connected".to_string())?;
        let last_idx = packets.len() - 1;
        for (i, pkt) in packets.iter().enumerate() {
            send_feature_pkt(dev, report_id, pkt)?;
            let delay = if i == last_idx {
                final_delay_ms
            } else {
                inter_delay_ms
            };
            if delay > 0 {
                thread::sleep(Duration::from_millis(delay));
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("HID worker failed: {e}"))?
}
