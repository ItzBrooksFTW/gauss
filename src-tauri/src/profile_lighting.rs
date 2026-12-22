//! Both native front ends restore the same per-device settings when their UI is absent.
use super::{build_akko_packet, LightingHid, LightingIndicator};
use serde::Deserialize;
use serde_json::Value;
use std::{collections::HashMap, fs, path::PathBuf, sync::Mutex};

static RESTORE: Mutex<()> = Mutex::new(());
static FILE_IO: Mutex<()> = Mutex::new(());

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    device_id: u32,
    data: Option<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Store {
    enabled: bool,
    class_o8: bool,
    slots: HashMap<u8, Slot>,
}

#[derive(Deserialize)]
struct Color {
    r: u8,
    g: u8,
    b: u8,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Slot {
    wire: [u8; 7],
    side_wire: Option<[u8; 7]>,
    indicator_wire: [u8; 7],
    led_power_off: bool,
    per_key_rgb: HashMap<u8, Color>,
    indicator_base: Option<HashMap<u8, Color>>,
}

fn path(device_id: u32) -> Result<PathBuf, String> {
    let dir = std::env::var_os("APPDATA").ok_or("Missing APPDATA")?;
    Ok(PathBuf::from(dir)
        .join("Gauss")
        .join(format!("profile-lighting-{device_id}.json")))
}

pub fn access(request: Request) -> Result<Value, String> {
    let _guard = FILE_IO.lock().map_err(|e| e.to_string())?;
    let file = path(request.device_id)?;
    if let Some(data) = request.data {
        let _: Store = serde_json::from_value(data.clone()).map_err(|e| e.to_string())?;
        fs::create_dir_all(file.parent().unwrap()).map_err(|e| e.to_string())?;
        let temp = file.with_extension(format!("{}.tmp", std::process::id()));
        fs::write(&temp, data.to_string()).map_err(|e| e.to_string())?;
        fs::rename(temp, file).map_err(|e| e.to_string())?;
        return Ok(Value::Null);
    }
    match fs::read(file) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Value::Null),
        Err(e) => Err(e.to_string()),
    }
}

// SET_LEDPARAM uses seven payload bytes and a checksum at byte 8, unlike profile commands.
fn rgb_packet(cmd: u8, args: &[u8; 7]) -> [u8; 64] {
    let mut packet = [0; 64];
    packet[0] = cmd;
    packet[1..8].copy_from_slice(args);
    packet[8] = packet[..8]
        .iter()
        .fold(255u8, |sum, b| sum.wrapping_sub(*b));
    packet
}

fn merge_picture(
    colors: &mut [[u8; 3]; 128],
    base: &HashMap<u8, Color>,
    indicator: Option<&LightingIndicator>,
    slot: usize,
) {
    for (&idx, c) in base {
        if let Some(key) = colors.get_mut(idx as usize) {
            *key = [c.r, c.g, c.b];
        }
    }
    if let Some(ind) = indicator {
        let key = if ind.target_mode == "singleKey" {
            ind.single_key_idx
        } else {
            ind.profile_keys[slot]
        };
        if let Some(led) = colors.get_mut(key as usize) {
            *led = ind.slot_colors[slot];
        }
    }
}

impl LightingHid {
    // False means the existing standalone indicator should handle this switch.
    pub fn restore_profile_lighting(
        &self,
        profile: u8,
        indicator: Option<&LightingIndicator>,
    ) -> Result<bool, String> {
        let _guard = RESTORE.lock().map_err(|e| e.to_string())?;
        let (id, yc) = self.lighting_device();
        let data = access(Request {
            device_id: id,
            data: None,
        })?;
        if data.is_null() {
            return Ok(false);
        }
        let store: Store = serde_json::from_value(data).map_err(|e| e.to_string())?;
        if !store.enabled || profile > 3 {
            return Ok(false);
        }
        let Some(slot) = store.slots.get(&profile) else {
            return Ok(false);
        };
        // These modes require a host stream and cannot be restored as a static slot.
        if matches!(slot.wire[0], 21 | 22) {
            return Ok(false);
        }
        let read = |cmd, args: &[u8]| {
            self.transact_framed_cmd(&build_akko_packet(cmd, args), 16, Some(cmd))
        };
        // A newer tray, hardware or foreground-app switch can overtake a pending restore.
        let active = || -> Result<bool, String> {
            if self.lighting_device().0 != id {
                return Ok(false);
            }
            let p = read(if yc { 0x85 } else { 0x84 }, &[])?[1];
            Ok(p == if yc { profile * 4 } else { profile })
        };
        if !active()? {
            return Ok(true);
        }
        let indicator = indicator
            .filter(|i| i.enabled && (slot.wire[0] == 13 || slot.indicator_base.is_some()));
        let wire = if indicator.is_some() {
            slot.indicator_wire
        } else {
            slot.wire
        };
        let off = slot.led_power_off && indicator.is_none();
        let power = if yc {
            let options = read(0x86, &[profile])?;
            let flags = (options[2] & !16) | ((off as u8) << 4);
            (flags != options[2])
                .then(|| build_akko_packet(0x06, &[profile, flags, options[3], options[4]]))
        } else {
            let current = read(0x85, &[])?;
            let win_lock = current[2] & 1;
            let led = off as u8;
            if store.class_o8 {
                (current[3] != led).then(|| build_akko_packet(0x05, &[0, win_lock, led]))
            } else {
                (current[1] != led).then(|| build_akko_packet(0x05, &[led, win_lock]))
            }
        };
        if let Some(packet) = power {
            if !active()? {
                return Ok(true);
            }
            self.send_framed_cmd(&packet)?;
        }
        if wire[0] == 13 && wire[3] >> 4 == 0 {
            let mut colors = [[0; 3]; 128];
            let mut bytes = [0u8; 384];
            for chunk in 0..6u8 {
                let args = if yc {
                    vec![0, chunk]
                } else {
                    vec![0, 0xff, chunk]
                };
                let pkt = build_akko_packet(0x8c, &args);
                let data = self.transact_framed_cmd(&pkt, 16, None)?;
                let start = chunk as usize * 64;
                bytes[start..start + 64].copy_from_slice(&data[..64]);
            }
            for (key, rgb) in colors.iter_mut().zip(bytes.chunks_exact(3)) {
                key.copy_from_slice(rgb);
            }
            let before = colors;
            let base = indicator
                .and(slot.indicator_base.as_ref())
                .unwrap_or(&slot.per_key_rgb);
            merge_picture(&mut colors, base, indicator, profile as usize);
            if colors != before && active()? {
                self.write_per_key_rgb(&colors)?;
            }
        }
        for (cmd, value) in [(0x07, Some(wire)), (0x08, slot.side_wire)] {
            if let Some(args) = value {
                if read(cmd | 0x80, &[])?[1..8] != args && active()? {
                    self.send_framed_cmd(&rgb_packet(cmd, &args))?;
                }
            }
        }
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rgb_packets_preserve_blue_and_include_it_in_the_checksum() {
        let args = [1, 2, 4, 8, 255, 17, 211];
        for cmd in [0x07, 0x08] {
            let packet = rgb_packet(cmd, &args);
            assert_eq!(packet[0], cmd);
            assert_eq!(&packet[1..8], &args);
            assert_eq!(packet[..9].iter().copied().fold(0u8, u8::wrapping_add), 255);
            assert!(packet[9..].iter().all(|&b| b == 0));
        }
    }

    #[test]
    fn restore_only_replaces_mapped_keys() {
        let mut picture = [[24, 21, 17]; 128];
        let saved = HashMap::from([
            (12, Color { r: 0, g: 33, b: 55 }),
            (200, Color { r: 1, g: 2, b: 3 }),
        ]);
        merge_picture(&mut picture, &saved, None, 0);
        assert_eq!(picture[12], [0, 33, 55]);
        assert_eq!(picture.iter().filter(|&&c| c == [24, 21, 17]).count(), 127);
    }
}
