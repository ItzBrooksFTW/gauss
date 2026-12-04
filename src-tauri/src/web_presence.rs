use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

const PRESENCE_PORT: u16 = 47629;
const CLIENT_TTL: Duration = Duration::from_secs(6);

struct LiveStream {
    client_id: String,
    stream: TcpStream,
}

#[derive(Default)]
struct WebPresenceInner {
    ttl_clients: HashMap<String, Instant>,
    live_streams: HashMap<u64, LiveStream>,
}

pub struct WebPresenceState {
    inner: Mutex<WebPresenceInner>,
    next_conn_id: AtomicU64,
    last_active: AtomicBool,
    wake: Condvar,
}

impl Default for WebPresenceState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(WebPresenceInner::default()),
            next_conn_id: AtomicU64::new(0),
            last_active: AtomicBool::new(false),
            wake: Condvar::new(),
        }
    }
}

struct StreamGuard {
    app: AppHandle,
    conn_id: u64,
    client_id: String,
}

impl Drop for StreamGuard {
    fn drop(&mut self) {
        let state = self.app.state::<WebPresenceState>();
        state.remove_stream(&self.app, self.conn_id, &self.client_id);
    }
}

impl WebPresenceState {
    pub fn prune_and_is_active(&self, app: &AppHandle, probe_streams: bool) -> bool {
        let active = {
            let Ok(mut inner) = self.inner.lock() else {
                return self.last_active.load(Ordering::Relaxed);
            };

            if probe_streams && !inner.live_streams.is_empty() {
                let mut dead: Vec<(u64, String)> = Vec::new();
                for (&conn_id, live) in inner.live_streams.iter_mut() {
                    if live.stream.write_all(b": ping\n\n").is_err() || live.stream.flush().is_err() {
                        dead.push((conn_id, live.client_id.clone()));
                    }
                }
                for (conn_id, client_id) in dead {
                    if let Some(live) = inner.live_streams.remove(&conn_id) {
                        let _ = live.stream.shutdown(Shutdown::Both);
                    }
                    if !inner.live_streams.values().any(|s| s.client_id == client_id) {
                        inner.ttl_clients.remove(&client_id);
                    }
                }
            }

            let now = Instant::now();
            inner
                .ttl_clients
                .retain(|_, seen| now.duration_since(*seen) <= CLIENT_TTL);
            !inner.live_streams.is_empty() || !inner.ttl_clients.is_empty()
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
            if let Ok(mut inner) = self.inner.lock() {
                if inner.live_streams.values().any(|s| s.client_id == client_id) {
                    return;
                }
                let was_empty = inner.ttl_clients.is_empty();
                inner
                    .ttl_clients
                    .insert(client_id.to_string(), Instant::now());
                if was_empty {
                    self.wake.notify_one();
                }
            }
        }
        self.prune_and_is_active(app, false);
    }

    fn remove(&self, app: &AppHandle, client_id: &str) {
        if client_id.is_empty() {
            return;
        }
        {
            if let Ok(mut inner) = self.inner.lock() {
                inner.ttl_clients.remove(client_id);
                let matching: Vec<u64> = inner
                    .live_streams
                    .iter()
                    .filter(|(_, s)| s.client_id == client_id)
                    .map(|(&id, _)| id)
                    .collect();
                for conn_id in matching {
                    if let Some(live) = inner.live_streams.remove(&conn_id) {
                        let _ = live.stream.shutdown(Shutdown::Both);
                    }
                }
            }
        }
        self.prune_and_is_active(app, false);
    }

    fn add_stream(&self, app: &AppHandle, client_id: &str, stream: TcpStream) -> u64 {
        let conn_id = self.next_conn_id.fetch_add(1, Ordering::Relaxed) + 1;
        {
            if let Ok(mut inner) = self.inner.lock() {
                inner.live_streams.insert(
                    conn_id,
                    LiveStream {
                        client_id: client_id.to_string(),
                        stream,
                    },
                );
                inner.ttl_clients.remove(client_id);
            }
        }
        self.prune_and_is_active(app, false);
        conn_id
    }

    fn remove_stream(&self, app: &AppHandle, conn_id: u64, client_id: &str) {
        {
            if let Ok(mut inner) = self.inner.lock() {
                inner.live_streams.remove(&conn_id);
                if !inner.live_streams.values().any(|s| s.client_id == client_id) {
                    inner.ttl_clients.remove(client_id);
                }
            }
        }
        self.prune_and_is_active(app, false);
    }
}

#[tauri::command]
pub fn get_web_app_active(app: AppHandle, state: tauri::State<'_, WebPresenceState>) -> bool {
    state.prune_and_is_active(&app, true)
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
        h.push_str("Access-Control-Allow-Credentials: true\r\n");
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
        ("GET", "/api/web-presence") => {
            if orig_ref.is_none() {
                write_response(&mut stream, "403 Forbidden", orig_ref, r#"{"error":"forbidden"}"#);
                return;
            }
            let Some(id) = query_param(query, "id").filter(|s| !s.is_empty() && s.len() <= 128)
            else {
                write_response(&mut stream, "400 Bad Request", orig_ref, r#"{"error":"missing id"}"#);
                return;
            };
            let _ = stream.set_nodelay(true);
            let cors = cors_headers(orig_ref);
            let hdr = format!(
                "HTTP/1.1 200 OK\r\n{cors}Content-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n\r\n: connected\n\n"
            );
            if stream.write_all(hdr.as_bytes()).is_err() || stream.flush().is_err() {
                return;
            }
            let Ok(write_clone) = stream.try_clone() else {
                return;
            };
            let _ = write_clone.set_write_timeout(Some(Duration::from_millis(250)));
            let conn_id = state.add_stream(app, id, write_clone);
            let _guard = StreamGuard {
                app: app.clone(),
                conn_id,
                client_id: id.to_string(),
            };
            let _ = stream.set_read_timeout(None);
            let mut drain = [0u8; 64];
            loop {
                match stream.read(&mut drain) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {}
                }
            }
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
    // Reaper thread: sleeps indefinitely on Condvar when no TTL-only web clients are tracked
    // (zero idle CPU, including while live TCP presence streams are open), and wakes every 1s
    // while a short-lived TTL handshake entry is pending.
    let reaper_app = app.clone();
    thread::spawn(move || {
        let state = reaper_app.state::<WebPresenceState>();
        loop {
            let guard = match state.inner.lock() {
                Ok(g) => g,
                Err(_) => break,
            };
            if guard.ttl_clients.is_empty() {
                drop(state.wake.wait(guard));
            } else {
                drop(state.wake.wait_timeout(guard, Duration::from_secs(1)));
            }
            state.prune_and_is_active(&reaper_app, false);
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
