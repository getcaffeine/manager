//! caffeine manager: the runs of a caffeine home in a browser, live and read-only.
//!
//! `MANAGER_DATA` (default `/data`, else `~/.caffeine`) is the home it reads; it never writes
//! there. `MANAGER_ADDR` (default `127.0.0.1:7878`, `0.0.0.0:7878` in the image) is where it
//! listens. Every `/api` call needs the access token (`MANAGER_TOKEN`, or one made at the first
//! start and kept in `MANAGER_STATE`), sent once as `?token=` and then kept in a cookie.

mod data;

use axum::extract::{Path as UrlPath, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::Stream;
use serde::Deserialize;
use serde_json::json;
use std::convert::Infallible;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

const COOKIE: &str = "caffeine_manager";

#[derive(rust_embed::RustEmbed)]
#[folder = "web/dist/"]
#[allow_missing = true]
struct Web;

struct App {
    data: PathBuf,
    token: String,
}

type Shared = State<Arc<App>>;

fn home() -> PathBuf {
    PathBuf::from(std::env::var_os("HOME").unwrap_or_default())
}

fn data_dir() -> PathBuf {
    if let Some(d) = std::env::var_os("MANAGER_DATA").filter(|d| !d.is_empty()) {
        return PathBuf::from(d);
    }
    let docker = PathBuf::from("/data");
    if docker.join("runs").is_dir() { docker } else { home().join(".caffeine") }
}

/// `MANAGER_TOKEN`, else the one kept in the state folder, else a new one kept there.
fn token() -> String {
    if let Some(t) = std::env::var("MANAGER_TOKEN").ok().filter(|t| t.len() >= 16) {
        return t;
    }
    let state = std::env::var_os("MANAGER_STATE").map(PathBuf::from).unwrap_or_else(|| home().join(".config/caffeine-manager"));
    let file = state.join("token");
    if let Some(t) = std::fs::read_to_string(&file).ok().map(|t| t.trim().to_string()).filter(|t| t.len() >= 16) {
        return t;
    }
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).expect("no random source");
    let t: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    if std::fs::create_dir_all(&state).and_then(|_| std::fs::write(&file, &t)).is_err() {
        eprintln!("caffeine manager: cannot keep the token in {} (a new one at each start; set MANAGER_TOKEN to keep one)", state.display());
    }
    t
}

/// Constant-time equality.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn presented(headers: &HeaderMap) -> Option<String> {
    let prefix = format!("{COOKIE}=");
    let cookie = headers.get_all(header::COOKIE).iter().filter_map(|v| v.to_str().ok()).flat_map(|v| v.split(';')).find_map(|c| c.trim().strip_prefix(&prefix).map(String::from));
    let bearer = || headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")).map(String::from);
    cookie.or_else(bearer)
}

async fn auth(State(app): Shared, req: Request, next: Next) -> Response {
    match presented(req.headers()) {
        Some(t) if same(&t, &app.token) => next.run(req).await,
        _ => (StatusCode::UNAUTHORIZED, Json(json!({ "error": "token" }))).into_response(),
    }
}

fn cookie(token: &str) -> HeaderValue {
    HeaderValue::from_str(&format!("{COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000")).expect("hex token")
}

#[derive(Deserialize)]
struct Login {
    token: String,
}

async fn login(State(app): Shared, Json(l): Json<Login>) -> Response {
    if !same(l.token.trim(), &app.token) {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "token" }))).into_response();
    }
    ([(header::SET_COOKIE, cookie(&app.token))], Json(json!({ "ok": true }))).into_response()
}

#[derive(Deserialize)]
struct Days {
    days: Option<i64>,
}

fn days(d: Option<i64>) -> i64 {
    d.unwrap_or(35).clamp(1, 400)
}

/// Runs blocking file reads off the async threads.
async fn blocking<T: Send + 'static>(app: &App, f: impl FnOnce(PathBuf) -> T + Send + 'static) -> Option<T> {
    let data = app.data.clone();
    tokio::task::spawn_blocking(move || f(data)).await.ok()
}

async fn runs(State(app): Shared, Query(d): Query<Days>) -> impl IntoResponse {
    let days = days(d.days);
    let runs = blocking(&app, move |data| data::runs(&data, days)).await.unwrap_or_default();
    Json(json!({ "runs": runs, "budget": data::budget(&app.data), "days": days }))
}

type RunPath = UrlPath<(String, String, String, String)>;

fn run_id((a, b, c, d): (String, String, String, String)) -> String {
    format!("{a}/{b}/{c}/{d}")
}

fn found(v: Option<serde_json::Value>) -> Response {
    v.map_or_else(|| StatusCode::NOT_FOUND.into_response(), |v| Json(v).into_response())
}

async fn run(State(app): Shared, UrlPath(p): RunPath) -> Response {
    let id = run_id(p);
    found(blocking(&app, move |data| data::run_dir(&data, &id).and_then(|dir| data::run_detail(&data, &dir))).await.flatten())
}

async fn log(State(app): Shared, UrlPath((a, b, c, d, f)): UrlPath<(String, String, String, String, String)>) -> Response {
    let id = run_id((a, b, c, d));
    found(blocking(&app, move |data| data::run_dir(&data, &id).and_then(|dir| data::log(&dir, &f))).await.flatten())
}

#[derive(Deserialize)]
struct Offset {
    from: Option<usize>,
}

/// The events of a run as they are written: each batch of new lines of `events.jsonl` is one
/// `events` message, after a `ready` with the line count when nothing new is there yet.
async fn run_events(State(app): Shared, UrlPath(p): RunPath, Query(o): Query<Offset>) -> Response {
    let Some(dir) = data::run_dir(&app.data, &run_id(p)) else { return StatusCode::NOT_FOUND.into_response() };
    let stream = futures::stream::unfold((dir, o.from.unwrap_or(0), true), |(dir, mut at, first)| async move {
        loop {
            if !first {
                tokio::time::sleep(Duration::from_millis(400)).await;
            }
            let d = dir.clone();
            let (lines, n) = tokio::task::spawn_blocking(move || data::events(&d, at)).await.unwrap_or_default();
            if !lines.is_empty() {
                at = n;
                let ev = Event::default().event("events").json_data(&lines).unwrap_or_default();
                return Some((Ok::<_, Infallible>(ev), (dir, at, false)));
            }
            if first {
                return Some((Ok(Event::default().event("ready").data(at.to_string())), (dir, at, false)));
            }
        }
    });
    Sse::new(stream).keep_alive(KeepAlive::default()).into_response()
}

/// `changed` whenever a run starts, beats or ends, or the inbox moves.
async fn live(State(app): Shared) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let stream = futures::stream::unfold((app, 0u64), |(app, last)| async move {
        loop {
            let now = blocking(&app, |data| data::fingerprint(&data)).await.unwrap_or(0);
            if now != last {
                return Some((Ok(Event::default().event("changed").data(now.to_string())), (app, now)));
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    });
    Sse::new(stream).keep_alive(KeepAlive::default())
}

async fn inbox(State(app): Shared) -> impl IntoResponse {
    Json(blocking(&app, |data| data::inbox(&data)).await.unwrap_or_default())
}

#[derive(Deserialize)]
struct Search {
    q: String,
    days: Option<i64>,
}

async fn search(State(app): Shared, Query(s): Query<Search>) -> Response {
    let q = s.q.trim().to_string();
    if q.chars().count() < 2 {
        return Json(json!({ "hits": [], "cut": false })).into_response();
    }
    let days = days(s.days);
    Json(blocking(&app, move |data| data::search(&data, &q, days)).await.unwrap_or_default()).into_response()
}

#[derive(Deserialize)]
struct TokenQuery {
    token: Option<String>,
}

/// The app: any path that is not a file is the page (the router is in the browser). A valid
/// `?token=` sets the cookie and comes back without it.
async fn web(State(app): Shared, uri: Uri, Query(q): Query<TokenQuery>) -> Response {
    if q.token.is_some_and(|t| same(&t, &app.token)) {
        // The same page, its other parameters kept, the token gone from the address bar.
        let rest: Vec<&str> = uri.query().unwrap_or_default().split('&').filter(|p| !p.is_empty() && !p.starts_with("token=")).collect();
        let to = if rest.is_empty() { uri.path().to_string() } else { format!("{}?{}", uri.path(), rest.join("&")) };
        let mut r = Redirect::to(&to).into_response();
        r.headers_mut().insert(header::SET_COOKIE, cookie(&app.token));
        return r;
    }
    let path = uri.path().trim_start_matches('/');
    let (file, name) = match Web::get(path).filter(|_| !path.is_empty()) {
        Some(f) => (f, path),
        None => match Web::get("index.html") {
            Some(f) => (f, "index.html"),
            None => return (StatusCode::NOT_FOUND, "the web app was not built: cd web && npm run build").into_response(),
        },
    };
    let cache = if name.starts_with("assets/") { "public, max-age=31536000, immutable" } else { "no-cache" };
    let mime = HeaderValue::from_str(file.metadata.mimetype()).unwrap_or(HeaderValue::from_static("application/octet-stream"));
    (
        [
            (header::CONTENT_TYPE, mime),
            (header::CACHE_CONTROL, HeaderValue::from_static(cache)),
            (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")),
            (header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")),
            (header::REFERRER_POLICY, HeaderValue::from_static("no-referrer")),
        ],
        file.data,
    )
        .into_response()
}

#[tokio::main]
async fn main() {
    let app = Arc::new(App { data: data_dir(), token: token() });
    let addr = std::env::var("MANAGER_ADDR").unwrap_or_else(|_| "127.0.0.1:7878".into());
    if !app.data.join("runs").is_dir() {
        eprintln!("caffeine manager: no runs/ in {} yet (mount your ~/.caffeine there, read-only)", app.data.display());
    }
    let api = Router::new()
        .route("/runs", get(runs))
        .route("/run/{a}/{b}/{c}/{d}", get(run))
        .route("/run/{a}/{b}/{c}/{d}/events", get(run_events))
        .route("/run/{a}/{b}/{c}/{d}/log/{f}", get(log))
        .route("/live", get(live))
        .route("/inbox", get(inbox))
        .route("/search", get(search))
        .route("/me", get(|| async { Json(json!({ "ok": true })) }))
        .layer(middleware::from_fn_with_state(app.clone(), auth))
        // After the layer: the one call that needs no token.
        .route("/login", post(login));
    let router = Router::new().nest("/api", api).fallback(get(web)).with_state(app.clone());
    let listener = tokio::net::TcpListener::bind(&addr).await.unwrap_or_else(|e| panic!("cannot listen on {addr}: {e}"));
    let shown = std::env::var("MANAGER_URL").unwrap_or_else(|_| format!("http://{}", addr.replace("0.0.0.0", "127.0.0.1")));
    println!("caffeine manager · reading {} (read-only)", app.data.display());
    println!("open {shown}/?token={}", app.token);
    axum::serve(listener, router).await.expect("server");
}
