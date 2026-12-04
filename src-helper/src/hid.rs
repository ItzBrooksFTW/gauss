use crate::gamepad::GamepadState;
use hidapi::{HidApi, HidDevice};
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::net::TcpStream;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread::{self, JoinHandle};
use std::time::Duration;

pub const AKKO_VID: u16 = 0x3151;
pub const AKKO_PID: u16 = 0x5029;
pub const CONFIG_USAGE_PAGE: u16 = 0xffff;
pub const CONFIG_USAGE: u16 = 0x02;
pub const TELEMETRY_USAGE: u16 = 0x01;
pub const TELEMETRY_REPORT_ID: u8 = 5;

#[derive(Default)]
pub struct EventHub {
    clients: Mutex<Vec<TcpStream>>,
}

impl EventHub {
    pub fn add_client(&self, stream: TcpStream) {
        if let Ok(mut list) = self.clients.lock() {
            list.push(stream);
        }
    }

    pub fn has_clients(&self) -> bool {
        self.clients.lock().map(|l| !l.is_empty()).unwrap_or(false)
    }

    pub fn broadcast(&self, event_name: &str, payload: &serde_json::Value) {
        let frame = format!("event: {event_name}\ndata: {payload}\n\n");
        let bytes = frame.as_bytes();
        if let Ok(mut list) = self.clients.lock() {
            list.retain_mut(|stream| stream.write_all(bytes).is_ok());
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HidTransactReq {
    pub data: Vec<u8>,
    pub wait_ms: u64,
    pub expect_echo_cmd: Option<u8>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HidConnectResult {
    pub product_name: String,
    pub has_telemetry: bool,
}

#[derive(Default)]
pub struct HidManager {
    config_dev: Arc<Mutex<Option<HidDevice>>>,
    telemetry_stop: Mutex<Option<Arc<AtomicBool>>>,
    telemetry_thread: Mutex<Option<JoinHandle<()>>>,
    product_name: Mutex<String>,
    has_telemetry: AtomicBool,
    on_hardware_profile: Mutex<Option<Arc<dyn Fn(u8) + Send + Sync>>>,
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

fn send_feature_pkt(dev: &HidDevice, report_id: u8, data: &[u8]) -> Result<(), String> {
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
            Some(_) => thread::sleep(Duration::from_millis(35)),
        }
    }
    Err(format!(
        "Stale HID response for 0x{:02X}",
        expect_echo_cmd.unwrap_or(0)
    ))
}

impl HidManager {
    pub fn set_on_hardware_profile(&self, cb: Arc<dyn Fn(u8) + Send + Sync>) {
        if let Ok(mut g) = self.on_hardware_profile.lock() {
            *g = Some(cb);
        }
    }

    pub fn probe_connected() -> bool {
        let Ok(api) = HidApi::new() else {
            return false;
        };
        let found = api.device_list().any(|d| {
            d.vendor_id() == AKKO_VID
                && d.product_id() == AKKO_PID
                && d.usage_page() == CONFIG_USAGE_PAGE
                && d.usage() == CONFIG_USAGE
        });
        found
    }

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
        self.has_telemetry.store(false, Ordering::SeqCst);
    }

    /// Connect if not already open (or reconnect fresh if `force_reopen` is true).
    pub fn connect(
        &self,
        events: Arc<EventHub>,
        gamepad: Arc<GamepadState>,
        force_reopen: bool,
    ) -> Result<HidConnectResult, String> {
        if !force_reopen && self.is_open() {
            let name = self
                .product_name
                .lock()
                .map(|g| g.clone())
                .unwrap_or_default();
            return Ok(HidConnectResult {
                product_name: name,
                has_telemetry: self.has_telemetry.load(Ordering::Relaxed),
            });
        }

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
        if let Ok(mut name_g) = self.product_name.lock() {
            *name_g = product_name.clone();
        }

        let mut has_telemetry = false;
        if let Some(tel_path) = telemetry_path {
            if let Ok(tel_dev) = api.open_path(&tel_path) {
                has_telemetry = true;
                let stop_flag = Arc::new(AtomicBool::new(false));
                let stop_clone = Arc::clone(&stop_flag);
                let hw_profile_cb = self
                    .on_hardware_profile
                    .lock()
                    .ok()
                    .and_then(|g| g.clone());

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
                                        gamepad.on_travel_sample(key_idx, travel_units);
                                    } else if n >= 3 && buf[1] == 0x01 && !events.has_clients() {
                                        let new_profile = buf[2] & 3;
                                        if let Some(ref cb) = hw_profile_cb {
                                            let cb = Arc::clone(cb);
                                            thread::spawn(move || cb(new_profile));
                                        }
                                    }
                                    // Forward telemetry & hardware notifications only when a web tab is attached
                                    if events.has_clients() {
                                        let payload = serde_json::json!({
                                            "reportId": report_id,
                                            "data": &buf[1..n],
                                        });
                                        events.broadcast("hid-input-report", &payload);
                                    }
                                }
                            }
                            Ok(_) => {}
                            Err(_) => {
                                thread::sleep(Duration::from_millis(60));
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
        self.has_telemetry.store(has_telemetry, Ordering::SeqCst);

        Ok(HidConnectResult {
            product_name,
            has_telemetry,
        })
    }

    pub fn send_feature(&self, report_id: u8, data: &[u8]) -> Result<(), String> {
        let guard = self
            .config_dev
            .lock()
            .map_err(|_| "HID lock poisoned".to_string())?;
        let dev = guard
            .as_ref()
            .ok_or_else(|| "Keyboard not connected".to_string())?;
        send_feature_pkt(dev, report_id, data)
    }

    pub fn get_feature(&self, report_id: u8) -> Result<Vec<u8>, String> {
        let guard = self
            .config_dev
            .lock()
            .map_err(|_| "HID lock poisoned".to_string())?;
        let dev = guard
            .as_ref()
            .ok_or_else(|| "Keyboard not connected".to_string())?;
        get_feature_pkt(dev, report_id)
    }

    pub fn transact(
        &self,
        report_id: u8,
        data: &[u8],
        wait_ms: u64,
        expect_echo_cmd: Option<u8>,
    ) -> Result<Vec<u8>, String> {
        #[cfg(windows)]
        let _timer = WinTimerGuard::acquire();
        let guard = self
            .config_dev
            .lock()
            .map_err(|_| "HID lock poisoned".to_string())?;
        let dev = guard
            .as_ref()
            .ok_or_else(|| "Keyboard not connected".to_string())?;
        transact_one(dev, report_id, data, wait_ms, expect_echo_cmd)
    }

    pub fn transact_batch(
        &self,
        report_id: u8,
        requests: &[HidTransactReq],
    ) -> Result<Vec<Vec<u8>>, String> {
        #[cfg(windows)]
        let _timer = WinTimerGuard::acquire();
        let guard = self
            .config_dev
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
    }

    pub fn send_feature_batch(
        &self,
        report_id: u8,
        packets: &[Vec<u8>],
        inter_delay_ms: u64,
        final_delay_ms: u64,
    ) -> Result<(), String> {
        if packets.is_empty() {
            return Ok(());
        }
        #[cfg(windows)]
        let _timer = WinTimerGuard::acquire();
        let guard = self
            .config_dev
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
    }

    /// Autonomous CMD 0x1B travel stream toggle (used when toggling Gamepad Mode with browser closed)
    pub fn set_travel_stream(&self, enabled: bool) -> Result<(), String> {
        let pkt = build_akko_packet(0x1b, &[if enabled { 1 } else { 0 }]);
        self.send_feature(0, &pkt)?;
        thread::sleep(Duration::from_millis(6));
        Ok(())
    }

    /// Autonomous CMD 0x04 profile switch (used from native tray menu even when browser is closed)
    pub fn set_profile(&self, profile: u8) -> Result<(), String> {
        let pkt = build_akko_packet(0x04, &[profile & 3]);
        self.send_feature(0, &pkt)?;
        thread::sleep(Duration::from_millis(70));
        Ok(())
    }

    /// Reads the active profile's RGB mode via CMD 0x87 (returns mode byte 0..24)
    pub fn read_rgb_mode(&self) -> Result<u8, String> {
        let pkt = build_akko_packet(0x87, &[]);
        let res = self.transact(0, &pkt, 6, Some(0x87))?;
        Ok(res.get(1).copied().unwrap_or(0))
    }

    /// Writes the 384-byte per-key RGB table to slot 0 via 7-chunk CMD 0x0C batch
    pub fn write_per_key_rgb(&self, colors: &[[u8; 3]; 90]) -> Result<(), String> {
        let mut raw = [0u8; 384];
        for (idx, rgb) in colors.iter().enumerate() {
            let off = idx * 3;
            raw[off] = rgb[0];
            raw[off + 1] = rgb[1];
            raw[off + 2] = rgb[2];
        }
        let mut pkts: Vec<Vec<u8>> = Vec::with_capacity(7);
        for chunk in 0u8..7 {
            let start = (chunk as usize) * 56;
            let len: u8 = if chunk == 6 { 48 } else { 56 };
            let commit: u8 = if chunk == 6 { 1 } else { 0 };
            let mut buf = build_akko_packet(0x0c, &[0, 0xff, chunk, len, commit]);
            buf[8..8 + (len as usize)].copy_from_slice(&raw[start..start + (len as usize)]);
            pkts.push(buf.to_vec());
        }
        self.send_feature_batch(0, &pkts, 3, 55)
    }
}
