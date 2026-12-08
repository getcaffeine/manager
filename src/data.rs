//! Reads a caffeine home, read-only: the runs (`summary.json` when they ended, `status.json` while
//! they live), their events, diff, review and logs, the inbox, the budget. Only the documented
//! formats: see https://doc.getcaffeine.dev/docs/runs.

use serde::Serialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// A run, as the lists show it.
#[derive(Serialize, Clone)]
pub struct Run {
    /// `<date>/<pipeline>/<target>/<stamp>`: where it lives under `runs/`.
    pub id: String,
    pub pipeline: String,
    pub target: String,
    /// RFC 3339, or a local time without offset (`summary.json`): the browser reads both.
    pub started: String,
    /// running | dead | ok | failed | skipped | interrupted
    pub state: &'static str,
    pub cost: f64,
    pub secs: f64,
    /// The step it is on, or failed at.
    pub step: String,
    pub error: String,
    pub pr: String,
    pub run_id: String,
    pub dry_run: bool,
}

/// No heartbeat for this long and a `running` status is a dead run.
const DEAD_AFTER_SECS: i64 = 30;

fn s(v: &Value, k: &str) -> String {
    v[k].as_str().unwrap_or_default().to_string()
}

fn read_json(p: &Path) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(p).ok()?).ok()
}

/// Sorted subfolders.
fn dirs(p: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(p).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
    v.sort();
    v
}

/// The run folder of `id`, if it is one: four plain names under `runs/`.
pub fn run_dir(data: &Path, id: &str) -> Option<PathBuf> {
    let parts: Vec<&str> = id.split('/').collect();
    let plain = |p: &&str| !p.is_empty() && !p.starts_with('.') && !p.contains('\\');
    (parts.len() == 4 && parts.iter().all(plain)).then(|| data.join("runs").join(id)).filter(|d| d.is_dir())
}

pub fn read_run(data: &Path, dir: &Path) -> Option<Run> {
    let id = dir.strip_prefix(data.join("runs")).ok()?.to_string_lossy().replace('\\', "/");
    if let Some(sum) = read_json(&dir.join("summary.json")) {
        let state = if sum["interrupted"] == true {
            "interrupted"
        } else if sum["skipped"] == true {
            "skipped"
        } else if sum["ok"] == true {
            "ok"
        } else {
            "failed"
        };
        return Some(Run {
            id,
            pipeline: s(&sum, "pipeline"),
            target: s(&sum, "target"),
            started: s(&sum, "started").replacen(' ', "T", 1),
            state,
            cost: sum["cost_usd"].as_f64().unwrap_or(0.0),
            secs: sum["secs"].as_f64().unwrap_or(0.0),
            step: s(&sum, "failed_step"),
            error: s(&sum, "error"),
            pr: s(&sum, "pr"),
            run_id: s(&sum, "run_id"),
            dry_run: sum["dry_run"] == true,
        });
    }
    let st = read_json(&dir.join("status.json"))?;
    let parse = |k: &str| chrono::DateTime::parse_from_rfc3339(st[k].as_str()?).ok();
    let (started, updated) = (parse("started"), parse("updated"));
    let now = chrono::Utc::now();
    let stale = updated.is_none_or(|u| (now - u.to_utc()).num_seconds() > DEAD_AFTER_SECS.max(6 * st["heartbeat_secs"].as_i64().unwrap_or(5)));
    let state = match st["state"].as_str() {
        Some("running") if stale => "dead",
        Some("running") => "running",
        Some("ok") => "ok",
        Some("skipped") => "skipped",
        Some("interrupted") => "interrupted",
        _ => "failed",
    };
    let end = if state == "running" { now } else { updated.map(|u| u.to_utc()).unwrap_or(now) };
    Some(Run {
        id,
        pipeline: s(&st, "pipeline"),
        target: s(&st, "target"),
        started: s(&st, "started"),
        state,
        cost: st["cost_usd"].as_f64().unwrap_or(0.0),
        secs: started.map(|t| (end - t.to_utc()).num_milliseconds().max(0) as f64 / 1000.0).unwrap_or(0.0),
        step: s(&st, "step"),
        error: if state == "dead" { "no heartbeat: the process is gone".into() } else { String::new() },
        pr: String::new(),
        run_id: s(&st, "run_id"),
        dry_run: false,
    })
}

/// The run folders of the last `days` days (by their date folder), newest first.
fn run_dirs(data: &Path, days: i64) -> Vec<PathBuf> {
    let since = (chrono::Local::now() - chrono::Duration::days(days)).format("%Y-%m-%d").to_string();
    let mut out = Vec::new();
    for date in dirs(&data.join("runs")) {
        if date.file_name().is_none_or(|d| *d.to_string_lossy() < *since) {
            continue;
        }
        for pipe in dirs(&date) {
            for target in dirs(&pipe) {
                out.extend(dirs(&target));
            }
        }
    }
    out
}

pub fn runs(data: &Path, days: i64) -> Vec<Run> {
    let mut out: Vec<Run> = run_dirs(data, days).iter().filter_map(|d| read_run(data, d)).collect();
    // Newest first: by start, then by folder.
    out.sort_by(|a, b| b.started.cmp(&a.started).then_with(|| b.id.cmp(&a.id)));
    out
}

/// Changes when a run starts, beats or ends, or the inbox moves: what the live stream watches.
pub fn fingerprint(data: &Path) -> u64 {
    let mut h: u64 = 1469598103934665603;
    let mut mix = |p: &Path| {
        let t = std::fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
        for b in p.as_os_str().as_encoded_bytes().iter().copied().chain(t.to_le_bytes()) {
            h = (h ^ b as u64).wrapping_mul(1099511628211);
        }
    };
    for d in run_dirs(data, 2) {
        mix(&d.join("status.json"));
        mix(&d.join("summary.json"));
    }
    for i in dirs(&data.join("inbox")) {
        mix(&i.join("item.json"));
    }
    mix(&data.join("config.yaml"));
    h
}

/// `budget:` of `config.yaml`.
pub fn budget(data: &Path) -> Value {
    let cfg: serde_yaml::Value = std::fs::read_to_string(data.join("config.yaml")).ok().and_then(|t| serde_yaml::from_str(&t).ok()).unwrap_or_default();
    let cap = |k: &str| cfg.get("budget").and_then(|b| b.get(k)).and_then(|v| v.as_f64());
    json!({ "daily_usd": cap("daily_usd"), "monthly_usd": cap("monthly_usd") })
}

/// Events of a run from line `from` on, and how many lines the file had.
pub fn events(dir: &Path, from: usize) -> (Vec<Value>, usize) {
    let text = std::fs::read_to_string(dir.join("events.jsonl")).unwrap_or_default();
    // A line still being written (no newline yet) waits for the next read.
    let complete = text.rfind('\n').map(|i| &text[..=i]).unwrap_or("");
    let lines: Vec<&str> = complete.lines().collect();
    let out = lines.iter().skip(from).map(|l| serde_json::from_str(l).unwrap_or_else(|_| json!({ "event": "raw", "text": l }))).collect();
    (out, lines.len())
}

/// Everything the run page needs at once.
pub fn run_detail(data: &Path, dir: &Path) -> Option<Value> {
    let run = read_run(data, dir)?;
    let mut issues = Vec::new();
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_file()).collect();
    files.sort();
    for f in files.iter().filter(|p| p.extension().is_some_and(|x| x == "json")) {
        let Some(v) = read_json(f) else { continue };
        if v.get("verdict").is_none() {
            continue;
        }
        for i in v["issues"].as_array().into_iter().flatten() {
            issues.push(json!({ "severity": i["severity"].as_str().unwrap_or("minor"), "where": i["where"].as_str().unwrap_or_default(), "detail": i["detail"].as_str().unwrap_or_default(), "from": f.file_name().map(|n| n.to_string_lossy().to_string()) }));
        }
    }
    let logs: Vec<Value> = files
        .iter()
        .filter(|p| p.extension().is_some_and(|x| ["log", "jsonl", "json", "md", "diff", "txt"].contains(&&*x.to_string_lossy())))
        .map(|p| json!({ "name": p.file_name().map(|n| n.to_string_lossy().to_string()), "size": std::fs::metadata(p).map(|m| m.len()).unwrap_or(0) }))
        .collect();
    let (events, _) = events(dir, 0);
    Some(json!({
        "run": run,
        "summary": read_json(&dir.join("summary.json")),
        "status": read_json(&dir.join("status.json")),
        "events": events,
        "diff": std::fs::read_to_string(dir.join("changes.diff")).unwrap_or_default(),
        "issues": issues,
        "logs": logs,
    }))
}

/// A file of the run folder, its last `MAX_LOG` bytes at most. JSON lines read as what they say.
pub fn log(dir: &Path, name: &str) -> Option<Value> {
    if name.contains('/') || name.contains('\\') || name.starts_with('.') {
        return None;
    }
    const MAX_LOG: usize = 2 << 20;
    let bytes = std::fs::read(dir.join(name)).ok()?;
    let cut = bytes.len() > MAX_LOG;
    let text = String::from_utf8_lossy(&bytes[bytes.len().saturating_sub(MAX_LOG)..]).to_string();
    let json_lines = name.ends_with(".jsonl") || name.ends_with(".log");
    let lines: Vec<String> = text.lines().map(|l| if json_lines && l.starts_with('{') { readable(l) } else { l.to_string() }).collect();
    Some(json!({ "name": name, "cut": cut, "lines": lines }))
}

/// A JSON log line as what it says: an agent's text, a tool call and its result, an event.
pub fn readable(line: &str) -> String {
    let Ok(v) = serde_json::from_str::<Value>(line) else { return line.trim().to_string() };
    if let Some(t) = v["text"].as_str().or(v["msg"].as_str()) {
        return t.trim().to_string();
    }
    if let Some(event) = v["event"].as_str() {
        let what = ["last", "error", "detail", "arg", "what", "step", "why"].iter().find_map(|k| v[*k].as_str()).unwrap_or_default();
        return format!("{event}: {}", what.trim());
    }
    let parts: Vec<String> = v
        .pointer("/message/content")
        .and_then(|b| b.as_array())
        .into_iter()
        .flatten()
        .filter_map(|b| match b["type"].as_str() {
            Some("text") => b["text"].as_str().map(|t| t.trim().to_string()),
            Some("tool_use") => Some(format!("→ {} {}", b["name"].as_str().unwrap_or("?"), b["input"])),
            Some("tool_result") => Some(format!("← {}", b["content"].as_str().map(String::from).unwrap_or_else(|| b["content"].to_string()))),
            _ => None,
        })
        .collect();
    if parts.is_empty() { line.trim().to_string() } else { parts.join(" ") }
}

/// The inbox, newest first, with each item's actions and report.
pub fn inbox(data: &Path) -> Vec<Value> {
    let mut items: Vec<Value> = dirs(&data.join("inbox"))
        .iter()
        .filter_map(|d| {
            let mut it = read_json(&d.join("item.json"))?;
            it["actions_list"] = read_json(&d.join("ACTIONS.json")).map(|a| a["actions"].clone()).unwrap_or(Value::Null);
            let logdir = local_logdir(data, it["logdir"].as_str().unwrap_or_default());
            it["report"] = logdir.as_ref().and_then(|l| std::fs::read_to_string(l.join("REPORT.md")).ok()).map(Value::from).unwrap_or(Value::Null);
            it["run"] = logdir.and_then(|l| l.strip_prefix(data.join("runs")).ok().map(|p| p.to_string_lossy().replace('\\', "/"))).map(Value::from).unwrap_or(Value::Null);
            Some(it)
        })
        .collect();
    items.sort_by(|a, b| s(b, "created").cmp(&s(a, "created")));
    items
}

/// A `logdir` written on the host (`/home/you/.caffeine/runs/…`) under this data folder.
fn local_logdir(data: &Path, logdir: &str) -> Option<PathBuf> {
    let rest = logdir.rsplit_once("/runs/")?.1;
    run_dir(data, rest)
}

pub const MAX_HITS: usize = 300;

/// Looks for `q` (case ignored) in the logs, events, diffs and reports of the window, newest
/// runs first.
pub fn search(data: &Path, q: &str, days: i64) -> Value {
    let q = q.to_lowercase();
    let mut hits = Vec::new();
    let mut dirs = run_dirs(data, days);
    dirs.sort_by(|a, b| b.cmp(a));
    'runs: for dir in dirs {
        let mut files: Vec<PathBuf> = std::fs::read_dir(&dir)
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.is_file() && p.extension().is_some_and(|x| ["log", "jsonl", "diff", "md"].contains(&&*x.to_string_lossy())))
            .collect();
        files.sort();
        for f in files {
            let Ok(text) = std::fs::read_to_string(&f) else { continue };
            for (i, l) in text.lines().enumerate() {
                if l.to_lowercase().contains(&q) {
                    let id = dir.strip_prefix(data.join("runs")).map(|p| p.to_string_lossy().replace('\\', "/")).unwrap_or_default();
                    let mut text = readable(l);
                    if text.chars().count() > 400 {
                        text = text.chars().take(400).collect();
                    }
                    hits.push(json!({ "run": id, "file": f.file_name().map(|n| n.to_string_lossy().to_string()), "line": i + 1, "text": text }));
                    if hits.len() >= MAX_HITS {
                        break 'runs;
                    }
                }
            }
        }
    }
    json!({ "hits": hits, "cut": hits.len() >= MAX_HITS })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("manager-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_run_reads_from_its_summary_or_its_status() {
        let d = home("runs");
        let a = d.join("runs/2099-01-02/p/t/101010");
        std::fs::create_dir_all(&a).unwrap();
        std::fs::write(a.join("summary.json"), r#"{"pipeline":"p","target":"t","started":"2099-01-02 10:10:10","ok":false,"failed_step":"fix","error":"boom","cost_usd":0.5,"secs":12}"#).unwrap();
        let b = d.join("runs/2099-01-02/q/t/111111");
        std::fs::create_dir_all(&b).unwrap();
        let now = chrono::Utc::now().to_rfc3339();
        std::fs::write(b.join("status.json"), json!({"state": "running", "pipeline": "q", "target": "t", "started": now, "updated": now, "step": "build"}).to_string()).unwrap();
        let c = d.join("runs/2099-01-02/q/t/121212");
        std::fs::create_dir_all(&c).unwrap();
        std::fs::write(c.join("status.json"), json!({"state": "running", "pipeline": "q", "target": "t", "started": "2020-01-01T00:00:00Z", "updated": "2020-01-01T00:01:00Z"}).to_string()).unwrap();
        let r = runs(&d, 100_000);
        let by = |id: &str| r.iter().find(|x| x.id.ends_with(id)).unwrap();
        assert_eq!((by("101010").state, by("101010").step.as_str(), by("101010").started.as_str()), ("failed", "fix", "2099-01-02T10:10:10"));
        assert_eq!((by("111111").state, by("111111").step.as_str()), ("running", "build"));
        assert_eq!(by("121212").state, "dead", "no heartbeat");
        assert!(run_dir(&d, "2099-01-02/p/t/101010").is_some());
        assert!(run_dir(&d, "../x/y/z").is_none() && run_dir(&d, "2099-01-02/p/t").is_none());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn events_wait_for_the_end_of_a_line() {
        let d = home("events");
        std::fs::write(d.join("events.jsonl"), "{\"event\":\"a\"}\n{\"event\":\"b\"}\n{\"event\":\"c\"").unwrap();
        let (ev, n) = events(&d, 0);
        assert_eq!((ev.len(), n), (2, 2));
        assert_eq!(events(&d, 1).0[0]["event"], "b");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn logs_read_as_text_and_stay_in_their_folder() {
        assert_eq!(readable(r#"{"type":"assistant","message":{"content":[{"type":"text","text":"done"},{"type":"tool_use","name":"Bash","input":{"command":"ls"}}]}}"#), "done → Bash {\"command\":\"ls\"}");
        assert_eq!(readable(r#"{"event":"ran","last":"exit 1"}"#), "ran: exit 1");
        assert!(log(Path::new("/tmp"), "../etc/passwd").is_none());
    }
}
