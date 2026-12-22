use hidapi::{HidApi, HidDevice};
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, AtomicU32, Ordering},
    Arc, Mutex,
};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

pub const AKKO_VID: u16 = 0x3151;
pub const AKKO_PID: u16 = 0x5029;
pub const RONGYUAN_STAGED_VID: u16 = 0x38EE;
pub const RONGYUAN_STAGED_PID: u16 = 0x0001;
pub const CONFIG_USAGE_PAGE: u16 = 0xffff;
pub const CONFIG_USAGE: u16 = 0x02;
pub const TELEMETRY_USAGE: u16 = 0x01;
pub const TELEMETRY_REPORT_ID: u8 = 5;
pub const BLE_USAGE_PAGE_1: u16 = 0xff55;
pub const BLE_USAGE_PAGE_2: u16 = 0xff66;
pub const BLE_USAGE: u16 = 0x0202;

fn is_ble_vendor_interface(usage_page: u16, usage: u16) -> bool {
    (usage_page == BLE_USAGE_PAGE_1 || usage_page == BLE_USAGE_PAGE_2) && usage == BLE_USAGE
}

const DEFAULT_DONGLE_VID_PIDS: &[(u16, u16)] = &[
    (0x3151, 0x4011),
    (0x3151, 0x4014),
    (0x3151, 0x4017),
    (0x3151, 0x4021),
    (0x3151, 0x4025),
    (0x3151, 0x4027),
    (0x3151, 0x402b),
    (0x3151, 0x402d),
    (0x3151, 0x402e),
    (0x3151, 0x4038),
    (0x3151, 0x5001),
    (0x3151, 0x5006),
    (0x3151, 0x5007),
    (0x3151, 0x5008),
    (0x3151, 0x5020),
    (0x3151, 0x5026),
    (0x3151, 0x502b),
    (0x3151, 0x5031),
    (0x3151, 0x5037),
    (0x3151, 0x5038),
    (0x3151, 0x503b),
    (0x3151, 0x503d),
    (0x3151, 0x503e),
    (0x3151, 0x503f),
    (0x3151, 0x5040),
    (0x3151, 0x5042),
    (0x3151, 0x5045),
    (0x3151, 0x504b),
    (0x3151, 0x504e),
    (0x3151, 0x5050),
    (0x3151, 0x5052),
    (0x3151, 0x5055),
    (0x3151, 0x505a),
    (0x3151, 0x5072),
    (0x38ee, 0x0000),
    (0x38ee, 0x0002),
    (0x38ee, 0x0004),
    (0x38ee, 0x0039),
    (0x38ee, 0x0052),
    (0x39ab, 0x7001),
    (0x39ab, 0x9019),
];

const DEFAULT_BLE_VID_PIDS: &[(u16, u16)] = &[
    (0x3151, 0x4012),
    (0x3151, 0x4013),
    (0x3151, 0x401c),
    (0x3151, 0x401d),
    (0x3151, 0x401f),
    (0x3151, 0x4020),
    (0x3151, 0x4023),
    (0x3151, 0x4024),
    (0x3151, 0x4028),
    (0x3151, 0x402c),
    (0x3151, 0x4037),
    (0x3151, 0x5004),
    (0x3151, 0x5027),
    (0x3151, 0x503c),
    (0x3151, 0x5051),
    (0x3151, 0x505c),
    (0x39ab, 0x6002),
];

fn is_dongle_vid_pid(vid: u16, pid: u16) -> bool {
    DEFAULT_DONGLE_VID_PIDS.contains(&(vid, pid))
}

#[allow(dead_code)]
fn is_ble_vid_pid(vid: u16, pid: u16) -> bool {
    DEFAULT_BLE_VID_PIDS.contains(&(vid, pid))
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HidDeviceFilter {
    pub vid: u16,
    pub pid: u16,
}

fn default_hid_filters() -> Vec<HidDeviceFilter> {
    let mut out = Vec::with_capacity(2 + DEFAULT_DONGLE_VID_PIDS.len() + DEFAULT_BLE_VID_PIDS.len());
    out.push(HidDeviceFilter {
        vid: AKKO_VID,
        pid: AKKO_PID,
    });
    out.push(HidDeviceFilter {
        vid: RONGYUAN_STAGED_VID,
        pid: RONGYUAN_STAGED_PID,
    });
    for &(vid, pid) in DEFAULT_DONGLE_VID_PIDS.iter().chain(DEFAULT_BLE_VID_PIDS.iter()) {
        out.push(HidDeviceFilter { vid, pid });
    }
    out
}

/// Extracts a stable sibling-interface key from a Windows HID device path
/// (same USB VID/PID/MI + parent container prefix, stripping only the `&colXX` / `&000X` collection index).
fn hid_sibling_key(path: &str) -> Option<String> {
    let lower = path.to_ascii_lowercase();
    let mut parts = lower.split('#');
    let _prefix = parts.next()?;
    let hw = parts.next()?;
    let inst = parts.next()?;
    let base_hw = hw.split("&col").next().unwrap_or(hw);
    let base_inst = inst.rsplit_once('&').map(|(p, _)| p).unwrap_or(inst);
    if base_hw.is_empty() || base_inst.is_empty() {
        return None;
    }
    Some(format!("{base_hw}#{base_inst}"))
}

fn connection_sort_key(connection_type: &str, interface_number: i32) -> u8 {
    match connection_type {
        "usb" => {
            if interface_number == 2 {
                0
            } else {
                1
            }
        }
        "24g" => 2,
        _ => 3,
    }
}

pub struct HidState {
    config_dev: Arc<Mutex<Option<HidDevice>>>,
    telemetry_stop: Mutex<Option<Arc<AtomicBool>>>,
    telemetry_thread: Mutex<Option<JoinHandle<()>>>,
    connected_dev_id: AtomicU32,
    has_telemetry: AtomicBool,
    travel_1byte: Arc<AtomicBool>,
    dongle_legacy_fb: AtomicBool,
    connected_device_info: Mutex<Option<HidDiscoveredDevice>>,
    last_filters: Mutex<Option<Vec<HidDeviceFilter>>>,
    last_allowed_dev_ids: Mutex<Option<Vec<u32>>>,
    on_hardware_profile: Mutex<Option<Arc<dyn Fn(u8) + Send + Sync>>>,
}

impl Default for HidState {
    fn default() -> Self {
        Self {
            config_dev: Arc::new(Mutex::new(None)),
            telemetry_stop: Mutex::new(None),
            telemetry_thread: Mutex::new(None),
            connected_dev_id: AtomicU32::new(0),
            has_telemetry: AtomicBool::new(false),
            travel_1byte: Arc::new(AtomicBool::new(false)),
            dongle_legacy_fb: AtomicBool::new(false),
            connected_device_info: Mutex::new(None),
            last_filters: Mutex::new(None),
            last_allowed_dev_ids: Mutex::new(None),
            on_hardware_profile: Mutex::new(None),
        }
    }
}

fn is_yc3121_yc500_dev_id(dev_id: u32) -> bool {
    matches!(
        dev_id,
        847 | 1304
            | 1325
            | 1367
            | 1400
            | 1433
            | 1453
            | 1477
            | 1491
            | 1498
            | 1499
            | 1500
            | 1501
            | 1540
            | 1570
            | 1574
            | 1579
            | 1583
            | 1584
            | 1604
            | 1637
            | 1674
            | 1696
            | 1697
            | 1777
            | 1778
            | 1783
            | 1791
            | 1878
            | 1890
            | 1937
            | 2043
            | 3160
            | 3161
    )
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
    pub vid: u16,
    pub pid: u16,
    pub dev_id: u32,
    pub connection_type: String,
    pub battery: Option<u8>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HidDiscoveredDevice {
    pub path: String,
    pub vid: u16,
    pub pid: u16,
    pub dev_id: u32,
    pub product_name: String,
    pub interface_number: i32,
    pub has_telemetry: bool,
    pub connection_type: String,
    pub battery: Option<u8>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HidInputReportPayload {
    report_id: u8,
    data: Vec<u8>,
}

type LightingHid = HidState;
use crate::desktop_config::ProfileIndicatorSync as LightingIndicator;

#[path = "profile_lighting.rs"]
pub mod profile_lighting;

impl HidState {
    fn lighting_device(&self) -> (u32, bool) {
        let id = self.connected_dev_id.load(Ordering::SeqCst);
        (id, is_yc3121_yc500_dev_id(id) || self.travel_1byte.load(Ordering::Relaxed))
    }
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

/// Parse the HID report descriptor for the first Output report's `(report_id, payload_bytes)`.
fn detect_output_report_info(dev: &HidDevice) -> Option<(u8, usize)> {
    let mut desc = [0u8; 4096];
    let len = dev.get_report_descriptor(&mut desc).ok()?;
    let bytes = &desc[..len];
    let mut i = 0usize;
    let mut report_size = 0usize;
    let mut report_count = 0usize;
    let mut current_id = 0u8;
    let mut first_out_id: Option<u8> = None;
    let mut out_bits = 0usize;

    while i < bytes.len() {
        let b = bytes[i];
        if b == 0xfe {
            if i + 2 >= bytes.len() {
                break;
            }
            let data_size = bytes[i + 1] as usize;
            i += 3 + data_size;
            continue;
        }
        let size_code = b & 0x03;
        let size = if size_code == 3 { 4 } else { size_code as usize };
        let item_type = (b >> 2) & 0x03;
        let tag = (b >> 4) & 0x0f;
        if i + 1 + size > bytes.len() {
            break;
        }
        let mut val = 0u32;
        for k in 0..size {
            val |= (bytes[i + 1 + k] as u32) << (k * 8);
        }
        if item_type == 1 {
            match tag {
                7 => report_size = val as usize,
                8 => current_id = val as u8,
                9 => report_count = val as usize,
                _ => {}
            }
        } else if item_type == 0 && tag == 9 {
            // Main Output item
            if first_out_id.is_none() || first_out_id == Some(current_id) {
                first_out_id = Some(current_id);
                out_bits = out_bits.saturating_add(report_size.saturating_mul(report_count));
            }
        }
        i += 1 + size;
    }

    let payload_bytes = (out_bits + 7) / 8;
    first_out_id.filter(|_| payload_bytes > 0).map(|id| (id, payload_bytes))
}

fn send_output_pkt(dev: &HidDevice, report_id: u8, data: &[u8]) -> Result<(), String> {
    let (detected_id, payload_len) = detect_output_report_info(dev)
        .unwrap_or((report_id, data.len().max(64)));
    let effective_id = if report_id != 0 { report_id } else { detected_id };
    let mut pkt = vec![0u8; 1 + payload_len];
    pkt[0] = effective_id;
    let copy_len = data.len().min(payload_len);
    pkt[1..1 + copy_len].copy_from_slice(&data[..copy_len]);
    dev.write(&pkt)
        .map(|_| ())
        .map_err(|e| format!("HID write output report failed: {e}"))
}

/// Probe a 2.4 GHz dongle (`0xF7`/`0xF6`/`0xFC` or legacy `0xFD`/`0xFB`) for paired keyboard `dev_id`,
/// battery %, whether it uses legacy `0xFB` framing, and whether a keyboard is paired with the dongle.
fn probe_dongle_dev_id_and_battery(dev: &HidDevice, pkt_8f: &[u8; 64]) -> (u32, Option<u8>, bool, bool) {
    let mut f7 = [0u8; 64];
    f7[0] = 0xf7;
    if let Ok(res) = transact_one(dev, 0, &f7, 12, None) {
        if res.len() >= 9 && matches!(res[6], 1 | 2 | 3) {
            let has_kb = res[6] == 1 || res[6] == 3;
            let kb_online = has_kb && res[3] == 0;
            let kb_bat = if has_kb { Some(res[1].min(100)) } else { None };
            if !kb_online {
                return (0, kb_bat, false, has_kb);
            }
            // Select keyboard target (0xF6, 0x0A) and tunnel 0x8F
            let mut f6 = [0u8; 64];
            f6[0] = 0xf6;
            f6[1] = 0x0a;
            let _ = send_feature_pkt(dev, 0, &f6);
            thread::sleep(Duration::from_millis(10));
            if send_feature_pkt(dev, 0, pkt_8f).is_ok() {
                for _ in 0..6 {
                    thread::sleep(Duration::from_millis(25));
                    if let Ok(st) = transact_one(dev, 0, &f7, 10, None) {
                        if st.first().copied() == Some(1) {
                            let mut fc = [0u8; 64];
                            fc[0] = 0xfc;
                            let _ = send_feature_pkt(dev, 0, &fc);
                            thread::sleep(Duration::from_millis(10));
                            if let Ok(out) = get_feature_pkt(dev, 0) {
                                if out.len() >= 5 && out[0] == 0x8f {
                                    let id = u32::from_le_bytes([out[1], out[2], out[3], out[4]]);
                                    return (id, kb_bat, false, true);
                                }
                            }
                            break;
                        }
                    }
                }
            }
            return (0, kb_bat, false, has_kb);
        }
    }

    // Legacy yc3121 2.4G dongle check (0xFD -> 0xAA 0x55, status via 0xFB)
    let mut fd = [0u8; 64];
    fd[0] = 0xfd;
    if let Ok(res_fd) = transact_one(dev, 0, &fd, 12, None) {
        if res_fd.len() >= 2 && res_fd[0] == 0xaa && res_fd[1] == 0x55 {
            let mut fb = [0u8; 64];
            fb[0] = 0xfb;
            let mut bat = None;
            let mut online = false;
            if let Ok(st) = transact_one(dev, 0, &fb, 12, None) {
                if st.len() >= 4 {
                    bat = Some(st[1].min(100));
                    online = st[2] == 0;
                }
            }
            if online && send_feature_pkt(dev, 0, pkt_8f).is_ok() {
                for _ in 0..6 {
                    thread::sleep(Duration::from_millis(25));
                    if let Ok(st) = transact_one(dev, 0, &fb, 10, None) {
                        if st.first().copied() == Some(1) {
                            if let Ok(out) = get_feature_pkt(dev, 0) {
                                if out.len() >= 5 && out[0] == 0x8f {
                                    let id = u32::from_le_bytes([out[1], out[2], out[3], out[4]]);
                                    return (id, bat, true, true);
                                }
                            }
                            break;
                        }
                    }
                }
            }
            return (0, bat, true, true);
        }
    }

    (0, None, false, false)
}

/// Probe a Bluetooth vendor HID interface (`0x77` battery + `0x55` framed `0x8F`) for `dev_id` and battery %.
fn probe_ble_dev_id_and_battery(dev: &HidDevice, pkt_8f: &[u8; 64]) -> (u32, Option<u8>) {
    let mut bat = None;
    let mut poll = [0u8; 64];
    poll[0] = 0x77;
    if send_output_pkt(dev, 0, &poll).is_ok() {
        let mut rbuf = [0u8; 65];
        for _ in 0..3 {
            if let Ok(n) = dev.read_timeout(&mut rbuf, 120) {
                if n >= 3 {
                    let payload = if rbuf[0] == 0x77 { &rbuf[..n] } else { &rbuf[1..n] };
                    if payload.first().copied() == Some(0x77) && payload.len() >= 2 {
                        bat = Some(payload[1].min(100));
                        break;
                    }
                }
            }
        }
    }

    let mut framed = [0u8; 65];
    framed[0] = 0x55;
    framed[1..65].copy_from_slice(&pkt_8f[0..64]);
    if send_output_pkt(dev, 0, &framed).is_ok() {
        let mut rbuf = [0u8; 65];
        for _ in 0..4 {
            if let Ok(n) = dev.read_timeout(&mut rbuf, 180) {
                if n >= 7 {
                    let payload = if rbuf[0] == 0x55 { &rbuf[..n] } else { &rbuf[1..n] };
                    if payload.first().copied() == Some(0x55) && payload.get(1).copied() == Some(0x8f) && payload.len() >= 6 {
                        let id = u32::from_le_bytes([payload[2], payload[3], payload[4], payload[5]]);
                        return (id, bat);
                    }
                }
            }
        }
    }
    (0, bat)
}

impl HidState {
    pub fn set_on_hardware_profile(&self, cb: Arc<dyn Fn(u8) + Send + Sync>) {
        if let Ok(mut g) = self.on_hardware_profile.lock() {
            *g = Some(cb);
        }
    }

    pub fn hydrate_persisted(
        &self,
        filters: &[HidDeviceFilter],
        allowed_dev_ids: &[u32],
        travel_1byte: bool,
    ) {
        if !filters.is_empty() {
            if let Ok(mut g) = self.last_filters.lock() {
                *g = Some(filters.to_vec());
            }
        }
        if !allowed_dev_ids.is_empty() {
            if let Ok(mut g) = self.last_allowed_dev_ids.lock() {
                *g = Some(allowed_dev_ids.to_vec());
            }
        }
        self.travel_1byte.store(travel_1byte, Ordering::SeqCst);
    }

    pub fn set_travel_1byte(&self, is_1byte: bool) {
        self.travel_1byte.store(is_1byte, Ordering::SeqCst);
    }

    pub fn persisted_filters(&self) -> Option<Vec<HidDeviceFilter>> {
        self.last_filters
            .lock()
            .ok()
            .and_then(|g| g.clone())
            .filter(|f| !f.is_empty())
    }

    pub fn connection_type(&self) -> String {
        self.connected_device_info
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|d| d.connection_type.clone()))
            .unwrap_or_else(|| "usb".to_string())
    }

    pub fn is_open(&self) -> bool {
        self.config_dev
            .lock()
            .map(|g| g.is_some())
            .unwrap_or(false)
    }

    pub fn has_telemetry(&self) -> bool {
        self.has_telemetry.load(Ordering::Relaxed)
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
        if let Ok(mut info_guard) = self.connected_device_info.lock() {
            info_guard.take();
        }
        self.connected_dev_id.store(0, Ordering::SeqCst);
        self.has_telemetry.store(false, Ordering::SeqCst);
        self.dongle_legacy_fb.store(false, Ordering::SeqCst);
    }

    pub fn probe_connected_internal(&self, filters: Option<Vec<HidDeviceFilter>>) -> Result<bool, String> {
        let api = HidApi::new().map_err(|e| format!("Failed to initialize HID API: {e}"))?;
        let active = filters
            .filter(|f| !f.is_empty())
            .or_else(|| self.persisted_filters())
            .unwrap_or_else(default_hid_filters);
        let found = api.device_list().any(|d| {
            let vid_pid_ok = active
                .iter()
                .any(|f| f.vid == d.vendor_id() && f.pid == d.product_id());
            if !vid_pid_ok {
                return false;
            }
            if matches!(d.bus_type(), hidapi::BusType::Bluetooth) {
                is_ble_vendor_interface(d.usage_page(), d.usage())
            } else {
                d.usage_page() == CONFIG_USAGE_PAGE && d.usage() == CONFIG_USAGE
            }
        });
        Ok(found)
    }

    pub fn list_devices_internal(
        &self,
        filters: Option<Vec<HidDeviceFilter>>,
    ) -> Result<Vec<HidDiscoveredDevice>, String> {
        let effective_filters = filters
            .filter(|f| !f.is_empty())
            .or_else(|| self.persisted_filters())
            .unwrap_or_else(default_hid_filters);

        let api = HidApi::new().map_err(|e| format!("Failed to initialize HID API: {e}"))?;
        let active_device = if self.is_open() {
            self.connected_device_info.lock().ok().and_then(|g| g.clone())
        } else {
            None
        };

        struct RawCand {
            path_c: std::ffi::CString,
            path_str: String,
            sibling_key: Option<String>,
            serial: Option<String>,
            vid: u16,
            pid: u16,
            interface_number: i32,
            product_name: String,
            connection_type: String,
        }

        struct TelInfo {
            vid: u16,
            pid: u16,
            sibling_key: Option<String>,
            serial: Option<String>,
        }

        let mut candidates: Vec<RawCand> = Vec::new();
        let mut telemetry_infos: Vec<TelInfo> = Vec::new();

        for info in api.device_list() {
            let vid = info.vendor_id();
            let pid = info.product_id();
            if !effective_filters.iter().any(|f| f.vid == vid && f.pid == pid) {
                continue;
            }
            let serial = info
                .serial_number()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            if is_ble_vendor_interface(info.usage_page(), info.usage()) {
                let name = info
                    .product_string()
                    .map(|p| p.trim().to_string())
                    .unwrap_or_default();
                let path_str = info.path().to_string_lossy().into_owned();
                let sibling_key = hid_sibling_key(&path_str);
                candidates.push(RawCand {
                    path_c: info.path().to_owned(),
                    path_str,
                    sibling_key,
                    serial,
                    vid,
                    pid,
                    interface_number: info.interface_number(),
                    product_name: name,
                    connection_type: "bt".to_string(),
                });
            } else if info.usage_page() == CONFIG_USAGE_PAGE && info.usage() == CONFIG_USAGE {
                let name = info
                    .product_string()
                    .map(|p| p.trim().to_string())
                    .unwrap_or_default();
                let path_str = info.path().to_string_lossy().into_owned();
                let sibling_key = hid_sibling_key(&path_str);
                let conn = if is_dongle_vid_pid(vid, pid) { "24g" } else { "usb" };
                candidates.push(RawCand {
                    path_c: info.path().to_owned(),
                    path_str,
                    sibling_key,
                    serial,
                    vid,
                    pid,
                    interface_number: info.interface_number(),
                    product_name: name,
                    connection_type: conn.to_string(),
                });
            } else if info.usage_page() == CONFIG_USAGE_PAGE && info.usage() == TELEMETRY_USAGE {
                let path_str = info.path().to_string_lossy().into_owned();
                telemetry_infos.push(TelInfo {
                    vid,
                    pid,
                    sibling_key: hid_sibling_key(&path_str),
                    serial,
                });
            }
        }

        candidates.sort_by_key(|c| connection_sort_key(&c.connection_type, c.interface_number));

        let pkt_8f = build_akko_packet(0x8f, &[]);
        let mut out: Vec<HidDiscoveredDevice> = Vec::new();

        for cand in candidates {
            if let Some(ref active) = active_device {
                if active.path == cand.path_str {
                    out.push(active.clone());
                    continue;
                }
            }
            let has_telemetry = cand.connection_type == "usb"
                && (telemetry_infos.iter().any(|t| {
                    cand.sibling_key.is_some() && t.sibling_key == cand.sibling_key
                }) || telemetry_infos.iter().any(|t| {
                    cand.serial.is_some()
                        && t.serial == cand.serial
                        && t.vid == cand.vid
                        && t.pid == cand.pid
                }) || telemetry_infos
                    .iter()
                    .any(|t| t.vid == cand.vid && t.pid == cand.pid));

            if let Ok(dev) = api.open_path(&cand.path_c) {
                let (dev_id, battery, paired_sleeping_dongle) = if cand.connection_type == "bt" {
                    let (id, bat) = probe_ble_dev_id_and_battery(&dev, &pkt_8f);
                    (id, bat, false)
                } else if cand.connection_type == "24g" {
                    let (id, bat, _legacy, has_kb) = probe_dongle_dev_id_and_battery(&dev, &pkt_8f);
                    (id, bat, id == 0 && has_kb)
                } else {
                    let id = match transact_one(&dev, 0, &pkt_8f, 10, Some(0x8f)) {
                        Ok(res) if res.len() >= 5 => {
                            u32::from_le_bytes([res[1], res[2], res[3], res[4]])
                        }
                        _ => 0,
                    };
                    (id, None, false)
                };
                if dev_id > 0 || paired_sleeping_dongle {
                    out.push(HidDiscoveredDevice {
                        path: cand.path_str,
                        vid: cand.vid,
                        pid: cand.pid,
                        dev_id,
                        product_name: cand.product_name,
                        interface_number: cand.interface_number,
                        has_telemetry,
                        connection_type: cand.connection_type,
                        battery,
                    });
                }
            }
        }

        Ok(out)
    }

    pub fn connect_internal(
        &self,
        app: &AppHandle,
        filters: Option<Vec<HidDeviceFilter>>,
        allowed_dev_ids: Option<Vec<u32>>,
        target_path: Option<String>,
    ) -> Result<HidConnectResult, String> {
        self.close_all();

        let effective_filters = match filters {
            Some(f) if !f.is_empty() => {
                if let Ok(mut g) = self.last_filters.lock() {
                    *g = Some(f.clone());
                }
                f
            }
            _ => self
                .last_filters
                .lock()
                .ok()
                .and_then(|g| g.clone())
                .filter(|f| !f.is_empty())
                .unwrap_or_else(default_hid_filters),
        };

        let effective_allowed = match allowed_dev_ids {
            Some(ids) if !ids.is_empty() => {
                if let Ok(mut g) = self.last_allowed_dev_ids.lock() {
                    *g = Some(ids.clone());
                }
                Some(ids)
            }
            _ => self
                .last_allowed_dev_ids
                .lock()
                .ok()
                .and_then(|g| g.clone()),
        };

        let api = HidApi::new().map_err(|e| format!("Failed to initialize HID API: {e}"))?;

        struct Candidate {
            path: std::ffi::CString,
            sibling_key: Option<String>,
            serial: Option<String>,
            vid: u16,
            pid: u16,
            interface_number: i32,
            product_name: String,
            connection_type: String,
        }

        struct TelEntry {
            vid: u16,
            pid: u16,
            sibling_key: Option<String>,
            serial: Option<String>,
            path: std::ffi::CString,
        }

        let mut candidates: Vec<Candidate> = Vec::new();
        let mut telemetry_entries: Vec<TelEntry> = Vec::new();

        for info in api.device_list() {
            let vid = info.vendor_id();
            let pid = info.product_id();
            if !effective_filters.iter().any(|f| f.vid == vid && f.pid == pid) {
                continue;
            }
            let serial = info
                .serial_number()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            if is_ble_vendor_interface(info.usage_page(), info.usage()) {
                let name = info
                    .product_string()
                    .map(|p| p.trim().to_string())
                    .unwrap_or_default();
                let path_str = info.path().to_string_lossy().into_owned();
                candidates.push(Candidate {
                    path: info.path().to_owned(),
                    sibling_key: hid_sibling_key(&path_str),
                    serial,
                    vid,
                    pid,
                    interface_number: info.interface_number(),
                    product_name: name,
                    connection_type: "bt".to_string(),
                });
            } else if info.usage_page() == CONFIG_USAGE_PAGE && info.usage() == CONFIG_USAGE {
                let name = info
                    .product_string()
                    .map(|p| p.trim().to_string())
                    .unwrap_or_default();
                let path_str = info.path().to_string_lossy().into_owned();
                let conn = if is_dongle_vid_pid(vid, pid) { "24g" } else { "usb" };
                candidates.push(Candidate {
                    path: info.path().to_owned(),
                    sibling_key: hid_sibling_key(&path_str),
                    serial,
                    vid,
                    pid,
                    interface_number: info.interface_number(),
                    product_name: name,
                    connection_type: conn.to_string(),
                });
            } else if info.usage_page() == CONFIG_USAGE_PAGE && info.usage() == TELEMETRY_USAGE {
                let path_str = info.path().to_string_lossy().into_owned();
                telemetry_entries.push(TelEntry {
                    vid,
                    pid,
                    sibling_key: hid_sibling_key(&path_str),
                    serial,
                    path: info.path().to_owned(),
                });
            }
        }

        if candidates.is_empty() {
            return Err(
                "Could not find a supported Hall-effect keyboard (USB wired, 2.4 GHz dongle, or Bluetooth). Make sure the keyboard is awake/connected and any official vendor software (such as Akko Cloud Driver) is closed."
                    .to_string(),
            );
        }

        // Prefer USB wired (interface 2), then 2.4 GHz dongle, then Bluetooth
        candidates.sort_by_key(|c| connection_sort_key(&c.connection_type, c.interface_number));

        if let Some(ref target) = target_path {
            candidates.retain(|c| c.path.to_string_lossy() == target.as_str());
            if candidates.is_empty() {
                return Err("Selected keyboard is no longer connected.".to_string());
            }
        }

        let pkt_8f = build_akko_packet(0x8f, &[]);
        let mut chosen: Option<(HidDevice, Candidate, u32, Option<u8>, bool)> = None;
        let mut fallback: Option<(HidDevice, Candidate, u32, Option<u8>, bool)> = None;
        let mut last_open_err: Option<String> = None;

        for cand in candidates {
            match api.open_path(&cand.path) {
                Ok(dev) => {
                    let (dev_id, battery, is_legacy_fb) = if cand.connection_type == "bt" {
                        let (id, bat) = probe_ble_dev_id_and_battery(&dev, &pkt_8f);
                        (id, bat, false)
                    } else if cand.connection_type == "24g" {
                        let (id, bat, legacy, _has_kb) =
                            probe_dongle_dev_id_and_battery(&dev, &pkt_8f);
                        (id, bat, legacy)
                    } else {
                        let id = match transact_one(&dev, 0, &pkt_8f, 10, Some(0x8f)) {
                            Ok(res) if res.len() >= 5 => {
                                u32::from_le_bytes([res[1], res[2], res[3], res[4]])
                            }
                            _ => 0,
                        };
                        (id, None, false)
                    };
                    let matches_allowed = effective_allowed
                        .as_ref()
                        .map(|ids| ids.contains(&dev_id))
                        .unwrap_or(true);
                    if matches_allowed && dev_id > 0 {
                        chosen = Some((dev, cand, dev_id, battery, is_legacy_fb));
                        break;
                    }
                    if fallback.is_none() {
                        fallback = Some((dev, cand, dev_id, battery, is_legacy_fb));
                    }
                }
                Err(e) => {
                    last_open_err = Some(e.to_string());
                }
            }
        }

        let (cfg_dev, cand, dev_id, initial_battery, is_legacy_fb) = chosen.or(fallback).ok_or_else(|| {
            format!(
                "Could not open keyboard config interface ({}). Close any official vendor software (such as Akko Cloud Driver) and try again.",
                last_open_err.unwrap_or_else(|| "access denied".to_string())
            )
        })?;

        let vid = cand.vid;
        let pid = cand.pid;
        let product_name = cand.product_name;
        let connection_type = cand.connection_type;
        let connected_path_c = cand.path.clone();
        let connected_path_str = cand.path.to_string_lossy().into_owned();
        let connected_iface = cand.interface_number;
        let telemetry_path = if connection_type == "usb" {
            telemetry_entries
                .iter()
                .find(|t| cand.sibling_key.is_some() && t.sibling_key == cand.sibling_key)
                .or_else(|| {
                    telemetry_entries.iter().find(|t| {
                        cand.serial.is_some()
                            && t.serial == cand.serial
                            && t.vid == vid
                            && t.pid == pid
                    })
                })
                .or_else(|| telemetry_entries.iter().find(|t| t.vid == vid && t.pid == pid))
                .map(|t| t.path.clone())
        } else {
            None
        };

        self.dongle_legacy_fb.store(is_legacy_fb, Ordering::SeqCst);
        self.travel_1byte
            .store(is_yc3121_yc500_dev_id(dev_id), Ordering::SeqCst);

        {
            let mut guard = self
                .config_dev
                .lock()
                .map_err(|_| "HID lock poisoned".to_string())?;
            *guard = Some(cfg_dev);
        }

        let hw_profile_cb = self
            .on_hardware_profile
            .lock()
            .ok()
            .and_then(|g| g.clone());

        let mut has_telemetry = false;
        if let Some(tel_path) = telemetry_path {
            if let Ok(tel_dev) = api.open_path(&tel_path) {
                has_telemetry = true;
                let stop_flag = Arc::new(AtomicBool::new(false));
                let stop_clone = Arc::clone(&stop_flag);
                let app_clone = app.clone();
                let travel_1byte_flag = Arc::clone(&self.travel_1byte);
                let hw_cb = hw_profile_cb.clone();

                let handle = thread::spawn(move || {
                    let mut buf = [0u8; 65];
                    let mut last_ui_units = [u16::MAX; 128];
                    let mut last_ui_emit = [std::time::Instant::now() - Duration::from_secs(1); 128];
                    while !stop_clone.load(Ordering::Relaxed) {
                        match tel_dev.read_timeout(&mut buf, 250) {
                            Ok(n) if n >= 2 => {
                                let report_id = buf[0];
                                if report_id == TELEMETRY_REPORT_ID {
                                    let is_1byte = travel_1byte_flag.load(Ordering::Relaxed);
                                    let is_travel = n >= 5 && buf[1] == 0x1b;
                                    let mut should_emit_ui = true;
                                    if is_travel {
                                        let travel_units = if is_1byte {
                                            buf[2] as u16
                                        } else {
                                            u16::from_le_bytes([buf[2], buf[3]])
                                        };
                                        let key_idx = buf[4];
                                        app_clone
                                            .state::<crate::gamepad::GamepadState>()
                                            .on_travel_sample(key_idx, travel_units);
                                        // Deduplicate identical values and cap UI IPC to ~250 Hz/key (always forward 0-release immediately)
                                        let idx = key_idx as usize;
                                        if idx < 128 {
                                            let now = std::time::Instant::now();
                                            if last_ui_units[idx] == travel_units {
                                                should_emit_ui = false;
                                            } else if travel_units > 0
                                                && now.duration_since(last_ui_emit[idx]) < Duration::from_millis(4)
                                            {
                                                should_emit_ui = false;
                                            } else {
                                                last_ui_units[idx] = travel_units;
                                                last_ui_emit[idx] = now;
                                            }
                                        }
                                    } else if n >= 3 && buf[1] == 0x01 && !crate::is_main_ui_active(&app_clone) {
                                        let new_profile = if is_1byte {
                                            (buf[2] / 4) & 3
                                        } else {
                                            buf[2] & 3
                                        };
                                        if let Some(ref cb) = hw_cb {
                                            let cb = Arc::clone(cb);
                                            thread::spawn(move || cb(new_profile));
                                        }
                                    }
                                    // Only emit to frontend when main WebView exists and is visible (never wake/queue into destroyed/suspended WebView)
                                    if should_emit_ui && crate::is_main_ui_visible() {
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

        // For Bluetooth vendor HID devices, spawn an input report reader forwarding 0x55/0x77/0x88/0x66 packets
        if connection_type == "bt" {
            if let Ok(bt_reader) = api.open_path(&connected_path_c) {
                let stop_flag = Arc::new(AtomicBool::new(false));
                let stop_clone = Arc::clone(&stop_flag);
                let app_clone = app.clone();
                let travel_1byte_flag = Arc::clone(&self.travel_1byte);
                let hw_cb = hw_profile_cb;
                let handle = thread::spawn(move || {
                    let mut buf = [0u8; 65];
                    while !stop_clone.load(Ordering::Relaxed) {
                        match bt_reader.read_timeout(&mut buf, 250) {
                            Ok(n) if n >= 2 => {
                                let (report_id, data) = if matches!(buf[0], 0x55 | 0x66 | 0x77 | 0x88) {
                                    (0u8, buf[..n].to_vec())
                                } else {
                                    (buf[0], buf[1..n].to_vec())
                                };
                                if crate::is_main_ui_visible() {
                                    let payload = HidInputReportPayload { report_id, data };
                                    let _ = app_clone.emit("hid-input-report", payload);
                                } else if data.len() >= 3
                                    && data[0] == 0x66
                                    && data[1] == 0x01
                                    && !crate::is_main_ui_active(&app_clone)
                                {
                                    let is_1byte = travel_1byte_flag.load(Ordering::Relaxed);
                                    let new_profile = if is_1byte {
                                        (data[2] / 4) & 3
                                    } else {
                                        data[2] & 3
                                    };
                                    if let Some(ref cb) = hw_cb {
                                        let cb = Arc::clone(cb);
                                        thread::spawn(move || cb(new_profile));
                                    }
                                }
                            }
                            Ok(_) => {}
                            Err(_) => {
                                thread::sleep(Duration::from_millis(80));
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

        self.connected_dev_id.store(dev_id, Ordering::SeqCst);
        self.has_telemetry.store(has_telemetry, Ordering::SeqCst);
        if let Ok(mut info_guard) = self.connected_device_info.lock() {
            *info_guard = Some(HidDiscoveredDevice {
                path: connected_path_str,
                vid,
                pid,
                dev_id,
                product_name: product_name.clone(),
                interface_number: connected_iface,
                has_telemetry,
                connection_type: connection_type.clone(),
                battery: initial_battery,
            });
        }

        Ok(HidConnectResult {
            product_name,
            has_telemetry,
            vid,
            pid,
            dev_id,
            connection_type,
            battery: initial_battery,
        })
    }

    pub fn ensure_connected_background(&self, app: &AppHandle) -> Result<(), String> {
        if self.is_open() {
            return Ok(());
        }
        self.connect_internal(app, None, None, None).map(|_| ())
    }

    fn send_framed_cmd(&self, pkt: &[u8; 64]) -> Result<(), String> {
        let conn = self.connection_type();
        let legacy_fb = self.dongle_legacy_fb.load(Ordering::Relaxed);
        let guard = self
            .config_dev
            .lock()
            .map_err(|_| "HID lock poisoned".to_string())?;
        let dev = guard
            .as_ref()
            .ok_or_else(|| "Keyboard not connected".to_string())?;
        match conn.as_str() {
            "bt" => {
                let mut framed = [0u8; 65];
                framed[0] = 0x55;
                framed[1..65].copy_from_slice(pkt);
                send_output_pkt(dev, 0, &framed)
            }
            "24g" if legacy_fb => {
                let mut fb = [0u8; 64];
                fb[0] = 0xfb;
                for _ in 0..8 {
                    if let Ok(st) = transact_one(dev, 0, &fb, 10, None) {
                        if st.len() >= 4 && st[2] == 0 && st[3] == 1 {
                            break;
                        }
                    }
                    thread::sleep(Duration::from_millis(20));
                }
                send_feature_pkt(dev, 0, pkt)
            }
            "24g" => {
                let mut f6 = [0u8; 64];
                f6[0] = 0xf6;
                f6[1] = 0x0a;
                let _ = send_feature_pkt(dev, 0, &f6);
                thread::sleep(Duration::from_millis(10));
                let mut f7 = [0u8; 64];
                f7[0] = 0xf7;
                for _ in 0..8 {
                    if let Ok(st) = transact_one(dev, 0, &f7, 10, None) {
                        if st.len() >= 9 && st[3] == 0 && st[5] == 1 {
                            break;
                        }
                    }
                    thread::sleep(Duration::from_millis(20));
                }
                send_feature_pkt(dev, 0, pkt)
            }
            _ => send_feature_pkt(dev, 0, pkt),
        }
    }

    fn transact_framed_cmd(
        &self,
        pkt: &[u8; 64],
        wait_ms: u64,
        expect_echo_cmd: Option<u8>,
    ) -> Result<Vec<u8>, String> {
        let conn = self.connection_type();
        let legacy_fb = self.dongle_legacy_fb.load(Ordering::Relaxed);
        #[cfg(windows)]
        let _timer = WinTimerGuard::acquire();
        let guard = self
            .config_dev
            .lock()
            .map_err(|_| "HID lock poisoned".to_string())?;
        let dev = guard
            .as_ref()
            .ok_or_else(|| "Keyboard not connected".to_string())?;
        match conn.as_str() {
            "bt" => {
                let mut framed = [0u8; 65];
                framed[0] = 0x55;
                framed[1..65].copy_from_slice(pkt);
                send_output_pkt(dev, 0, &framed)?;
                let mut rbuf = [0u8; 65];
                for _ in 0..6 {
                    if let Ok(n) = dev.read_timeout(&mut rbuf, 160) {
                        if n >= 3 {
                            let payload = if rbuf[0] == 0x55 {
                                &rbuf[..n]
                            } else {
                                &rbuf[1..n]
                            };
                            if payload.first().copied() == Some(0x55) {
                                let body = &payload[1..];
                                let matches = expect_echo_cmd
                                    .map(|c| body.first().copied() == Some(c))
                                    .unwrap_or(true);
                                if matches {
                                    let mut out = vec![0u8; 64];
                                    let copy = body.len().min(64);
                                    out[..copy].copy_from_slice(&body[..copy]);
                                    return Ok(out);
                                }
                            }
                        }
                    }
                }
                Err("Bluetooth HID response timed out".to_string())
            }
            "24g" if legacy_fb => {
                let mut fb = [0u8; 64];
                fb[0] = 0xfb;
                send_feature_pkt(dev, 0, pkt)?;
                for _ in 0..8 {
                    thread::sleep(Duration::from_millis(25));
                    if let Ok(st) = transact_one(dev, 0, &fb, 10, None) {
                        if st.first().copied() == Some(1) {
                            let out = get_feature_pkt(dev, 0)?;
                            if expect_echo_cmd
                                .map(|c| out.first().copied() == Some(c))
                                .unwrap_or(true)
                            {
                                return Ok(out);
                            }
                        }
                    }
                }
                Err("2.4 GHz dongle response timed out".to_string())
            }
            "24g" => {
                let mut f6 = [0u8; 64];
                f6[0] = 0xf6;
                f6[1] = 0x0a;
                let _ = send_feature_pkt(dev, 0, &f6);
                thread::sleep(Duration::from_millis(10));
                send_feature_pkt(dev, 0, pkt)?;
                let mut f7 = [0u8; 64];
                f7[0] = 0xf7;
                for _ in 0..8 {
                    thread::sleep(Duration::from_millis(25));
                    if let Ok(st) = transact_one(dev, 0, &f7, 10, None) {
                        if st.first().copied() == Some(1) {
                            let mut fc = [0u8; 64];
                            fc[0] = 0xfc;
                            let _ = send_feature_pkt(dev, 0, &fc);
                            thread::sleep(Duration::from_millis(10));
                            let out = get_feature_pkt(dev, 0)?;
                            if expect_echo_cmd
                                .map(|c| out.first().copied() == Some(c))
                                .unwrap_or(true)
                            {
                                return Ok(out);
                            }
                        }
                    }
                }
                Err("2.4 GHz dongle response timed out".to_string())
            }
            _ => transact_one(dev, 0, pkt, wait_ms, expect_echo_cmd),
        }
    }

    pub fn set_profile(&self, profile: u8) -> Result<(), String> {
        let (_, is_yc500) = self.lighting_device();
        let pkt = if is_yc500 {
            build_akko_packet(0x05, &[(profile & 3) * 4])
        } else {
            build_akko_packet(0x04, &[profile & 3])
        };
        self.send_framed_cmd(&pkt)?;
        thread::sleep(Duration::from_millis(70));
        Ok(())
    }

    pub fn set_travel_stream(&self, enabled: bool) -> Result<(), String> {
        let conn = self.connection_type();
        if conn != "usb" {
            if enabled {
                return Err(
                    "Live travel stream requires a USB wired connection.".to_string(),
                );
            }
            return Ok(());
        }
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

    /// Reads the active profile's RGB mode via CMD 0x87 (returns mode byte 0..24)
    pub fn read_rgb_mode(&self) -> Result<u8, String> {
        let pkt = build_akko_packet(0x87, &[]);
        let res = self.transact_framed_cmd(&pkt, 6, Some(0x87))?;
        Ok(res.get(1).copied().unwrap_or(0))
    }

    /// Writes the 384-byte (128-key) per-key RGB table to slot 0 via 7-chunk CMD 0x0C batch
    pub fn write_per_key_rgb(&self, colors: &[[u8; 3]; 128]) -> Result<(), String> {
        let dev_id = self.connected_dev_id.load(Ordering::SeqCst);
        let is_yc500 = is_yc3121_yc500_dev_id(dev_id) || self.travel_1byte.load(Ordering::Relaxed);
        let mut raw = [0u8; 384];
        for (idx, rgb) in colors.iter().enumerate() {
            let off = idx * 3;
            raw[off] = rgb[0];
            raw[off + 1] = rgb[1];
            raw[off + 2] = rgb[2];
        }
        let conn = self.connection_type();
        let inter_ms = if conn == "usb" { 3 } else { 24 };
        let final_ms = if conn == "usb" { 55 } else { 85 };
        #[cfg(windows)]
        let _timer = WinTimerGuard::acquire();
        for chunk in 0u8..7 {
            let start = (chunk as usize) * 56;
            let len: u8 = if chunk == 6 { 48 } else { 56 };
            let commit: u8 = if chunk == 6 { 1 } else { 0 };
            let mut buf = if is_yc500 {
                build_akko_packet(0x0c, &[0, 0x80, 0x01, chunk])
            } else {
                build_akko_packet(0x0c, &[0, 0xff, chunk, len, commit])
            };
            buf[8..8 + (len as usize)].copy_from_slice(&raw[start..start + (len as usize)]);
            self.send_framed_cmd(&buf)?;
            let delay = if chunk == 6 { final_ms } else { inter_ms };
            if delay > 0 {
                thread::sleep(Duration::from_millis(delay));
            }
        }
        Ok(())
    }
}

/// Fast non-destructive probe: checks if a supported Akko/Rongyuan vendor config interface is attached
#[tauri::command]
pub fn hid_probe_connected(
    state: State<'_, HidState>,
    filters: Option<Vec<HidDeviceFilter>>,
) -> Result<bool, String> {
    state.probe_connected_internal(filters)
}

#[tauri::command]
pub fn hid_list_devices(
    state: State<'_, HidState>,
    filters: Option<Vec<HidDeviceFilter>>,
) -> Result<Vec<HidDiscoveredDevice>, String> {
    state.list_devices_internal(filters)
}

#[tauri::command]
pub fn hid_connect(
    app: AppHandle,
    state: State<'_, HidState>,
    filters: Option<Vec<HidDeviceFilter>>,
    allowed_dev_ids: Option<Vec<u32>>,
    target_path: Option<String>,
) -> Result<HidConnectResult, String> {
    if let Some(ref f) = filters {
        if !f.is_empty() {
            crate::persist_hid_filters(&app, Some(f.clone()), allowed_dev_ids.clone());
        }
    } else if let Some(ref ids) = allowed_dev_ids {
        if !ids.is_empty() {
            crate::persist_hid_filters(&app, None, Some(ids.clone()));
        }
    }
    state.connect_internal(&app, filters, allowed_dev_ids, target_path)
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

/// Write a raw HID Output Report (used for Bluetooth vendor HID `0x55` / `0x77` packets)
#[tauri::command]
pub async fn hid_send_output(
    state: State<'_, HidState>,
    report_id: u8,
    data: Vec<u8>,
) -> Result<(), String> {
    let dev_arc = Arc::clone(&state.config_dev);
    tauri::async_runtime::spawn_blocking(move || {
        let guard = dev_arc
            .lock()
            .map_err(|_| "HID lock poisoned".to_string())?;
        let dev = guard
            .as_ref()
            .ok_or_else(|| "Keyboard not connected".to_string())?;
        send_output_pkt(dev, report_id, &data)
    })
    .await
    .map_err(|e| format!("HID worker failed: {e}"))?
}
