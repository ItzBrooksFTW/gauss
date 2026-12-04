use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

const PRESENCE_PORT: u16 = 47629;
const CLIENT_TTL: Duration = Duration::from_secs(12);

pub struct WebPresenceState {
    clients: Mutex<HashMap<String, Instant>>,
    last_active: AtomicBool,
    wake: Condvar,
}

impl Default for WebPresenceState {
    fn default() -> Self {
        Self {
            clients: Mutex::new(HashMap::new()),
            last_active: AtomicBool::new(false),
            wake: Condvar::new(),
        }
    }
}

impl WebPresenceState {
    pub fn prune_and_is_active(&self, app: &AppHandle) -> bool {
        let active = {
            let Ok(mut map) = self.clients.lock() else {
                return self.last_active.load(Ordering::Relaxed);
            };
            let now = Instant::now();
            map.retain(|_, seen| now.duration_since(*seen) <= CLIENT_TTL);
            !map.is_empty()
        };

        let prev = self.last_active.swap(active, Ordering::SeqCst);
        if prev != active {
            let _ = app.emit(
                "web-app-presence-changed",
                serde_json::json!({ "active": active }),
            );
        }
        active
    }

    fn touch(&self, app: &AppHandle, client_id: &str) {
        if client_id.is_empty() || client_id.len() > 128 {
            return;
        }
        {
            if let Ok(mut map) = self.clients.lock() {
                let was_empty = map.is_empty();
                map.insert(client_id.to_string(), Instant::now());
                if was_empty {
                    self.wake.notify_one();
                }
            }
        }
        self.prune_and_is_active(app);
    }

    fn remove(&self, app: &AppHandle, client_id: &str) {
        if client_id.is_empty() {
            return;
        }
        {
            if let Ok(mut map) = self.clients.lock() {
                map.remove(client_id);
            }
        }
        self.prune_and_is_active(app);
    }
}

#[tauri::command]
pub fn get_web_app_active(app: AppHandle, state: tauri::State<'_, WebPresenceState>) -> bool {
    state.prune_and_is_active(&app)
}

fn is_allowed_web_origin(origin: &str) -> bool {
    let o = origin.trim().trim_end_matches('/');
    o.eq_ignore_ascii_case("https://itzbrooksftw.github.io")
        || o.eq_ignore_ascii_case("http://localhost")
        || o.eq_ignore_ascii_case("http://127.0.0.1")
        || o.starts_with("http://localhost:")
        || o.starts_with("http://127.0.0.1:")
        || o.starts_with("https://localhost:")
}

fn cors_headers(origin: Option<&str>) -> String {
    let mut h = String::new();
    if let Some(orig) = origin {
        h.push_str(&format!("Access-Control-Allow-Origin: {orig}\r\n"));
        h.push_str("Vary: Origin\r\n");
    }
    h.push_str("Access-Control-Allow-Private-Network: true\r\n");
    h.push_str("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n");
    h.push_str("Access-Control-Allow-Headers: Content-Type\r\n");
    h.push_str("Access-Control-Max-Age: 600\r\n");
    h
}

fn write_response(stream: &mut TcpStream, status: &str, origin: Option<&str>, body: &str) {
    let cors = cors_headers(origin);
    let resp = format!(
        "HTTP/1.1 {status}\r\n{cors}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

fn query_param<'a>(query: &'a str, key: &str) -> Option<&'a str> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return Some(v);
            }
        }
    }
    None
}

fn handle_client(mut stream: TcpStream, app: &AppHandle) {
    let _ = stream.set_read_timeout(Some(Duration::from_millis(1000)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(1000)));

    let mut buf = [0u8; 4096];
    let n = match stream.read(&mut buf) {
        Ok(n) if n > 0 => n,
        _ => return,
    };
    let req = String::from_utf8_lossy(&buf[..n]);
    let mut lines = req.lines();
    let Some(request_line) = lines.next() else {
        return;
    };
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("/");

    let mut origin: Option<String> = None;
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("origin") {
                let val = v.trim();
                if is_allowed_web_origin(val) {
                    origin = Some(val.to_string());
                }
            }
        }
    }
    let orig_ref = origin.as_deref();

    if method.eq_ignore_ascii_case("OPTIONS") {
        let cors = cors_headers(orig_ref);
        let resp = format!("HTTP/1.1 204 No Content\r\n{cors}Content-Length: 0\r\nConnection: close\r\n\r\n");
        let _ = stream.write_all(resp.as_bytes());
        let _ = stream.flush();
        return;
    }

    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    let state = app.state::<WebPresenceState>();

    match (method, path) {
        ("GET", "/api/health") => {
            if orig_ref.is_some() && query_param(query, "client") == Some("web") {
                if let Some(id) = query_param(query, "id") {
                    state.touch(app, id);
                }
            }
            let body = serde_json::json!({
                "ok": true,
                "name": "gauss-desktop",
                "version": env!("CARGO_PKG_VERSION"),
            })
            .to_string();
            write_response(&mut stream, "200 OK", orig_ref, &body);
        }
        ("POST", "/api/web-leave") => {
            if let Some(id) = query_param(query, "id") {
                state.remove(app, id);
            }
            write_response(&mut stream, "200 OK", orig_ref, r#"{"ok":true}"#);
        }
        _ => {
            write_response(&mut stream, "404 Not Found", orig_ref, r#"{"error":"not found"}"#);
        }
    }
}

pub fn start(app: AppHandle) {
    // Reaper thread: sleeps indefinitely on Condvar when no web clients are tracked (zero idle CPU),
    // and wakes every 3s while at least one web client is active to expire crashed/closed tabs.
    let reaper_app = app.clone();
    thread::spawn(move || {
        let state = reaper_app.state::<WebPresenceState>();
        loop {
            let guard = match state.clients.lock() {
                Ok(g) => g,
                Err(_) => break,
            };
            if guard.is_empty() {
                drop(state.wake.wait(guard));
            } else {
                drop(state.wake.wait_timeout(guard, Duration::from_secs(3)));
            }
            state.prune_and_is_active(&reaper_app);
        }
    });

    // Loopback HTTP listener on 127.0.0.1:47629
    thread::spawn(move || {
        let listener = match TcpListener::bind(("127.0.0.1", PRESENCE_PORT)) {
            Ok(l) => l,
            Err(_) => {
                // Retry briefly in case gauss-helper is still releasing the socket during handoff
                let mut bound = None;
                for _ in 0..10 {
                    thread::sleep(Duration::from_millis(150));
                    if let Ok(l) = TcpListener::bind(("127.0.0.1", PRESENCE_PORT)) {
                        bound = Some(l);
                        break;
                    }
                }
                match bound {
                    Some(l) => l,
                    None => return,
                }
            }
        };

        let app = Arc::new(app);
        for conn in listener.incoming() {
            let Ok(stream) = conn else { continue };
            let app_clone = Arc::clone(&app);
            thread::spawn(move || {
                handle_client(stream, &app_clone);
            });
        }
    });
}
