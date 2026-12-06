use std::process::Command;
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};

use crate::config::{self, Config, ConfigState};

const KEYCHAIN_SERVICE: &str = "termati";
const KEYCHAIN_ACCOUNT: &str = "gemini";
const OLLAMA_URL: &str = "http://127.0.0.1:11434";
const OLLAMA_DEFAULT: &str = "gemma2:2b";

/// Free-tier text Flash models (generateContent). Order = preferred fallback chain.
/// IDs from https://ai.google.dev/gemini-api/docs/pricing (Free of charge input/output).
pub const GEMINI_FREE_MODELS: &[&str] = &[
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3-flash-preview",
    "gemini-3.6-flash",
    "gemini-3.8-flash",
];
const GEMINI_DEFAULT: &str = "gemini-2.5-flash";

fn normalize_gemini_model(model: &str) -> String {
    let m = model.trim();
    if m.is_empty() || m == "gemini-2.0-flash" || m == "gemini-1.5-flash" {
        return GEMINI_DEFAULT.into();
    }
    if GEMINI_FREE_MODELS.contains(&m) {
        return m.to_string();
    }
    // Unknown but non-empty: keep (user may have a paid/preview id).
    m.to_string()
}

fn gemini_fallback_order(preferred: &str) -> Vec<&'static str> {
    let mut out = Vec::with_capacity(GEMINI_FREE_MODELS.len());
    if let Some(m) = GEMINI_FREE_MODELS.iter().copied().find(|m| *m == preferred) {
        out.push(m);
    }
    for m in GEMINI_FREE_MODELS {
        if !out.contains(m) {
            out.push(*m);
        }
    }
    // If preferred is a custom id not in the free list, try it first.
    if !GEMINI_FREE_MODELS.contains(&preferred) && !preferred.is_empty() {
        // Can't push preferred as &'static str — handle in complete_gemini_with_fallback.
    }
    out
}

pub struct SummonState {
    provider: Mutex<String>,
    model: Mutex<String>,
    tokens_in: Mutex<u64>,
    tokens_out: Mutex<u64>,
    /// Cached Gemini API key so we don't block on `security` every request.
    cached_key: Mutex<Option<String>>,
}

/// Sync provider/model from a saved Save Point without touching Keychain state.
pub fn apply_config(state: &SummonState, cfg: &Config) {
    let model = if cfg.summon_provider == "gemini" {
        normalize_gemini_model(&cfg.summon_model)
    } else {
        cfg.summon_model.clone()
    };
    if let Ok(mut provider) = state.provider.lock() {
        *provider = cfg.summon_provider.clone();
    }
    if let Ok(mut current) = state.model.lock() {
        *current = model;
    }
}

impl SummonState {
    pub fn from_config(cfg: &Config) -> Self {
        let model = if cfg.summon_provider == "gemini" {
            normalize_gemini_model(&cfg.summon_model)
        } else {
            cfg.summon_model.clone()
        };
        Self {
            provider: Mutex::new(cfg.summon_provider.clone()),
            model: Mutex::new(model),
            tokens_in: Mutex::new(0),
            tokens_out: Mutex::new(0),
            cached_key: Mutex::new(None),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct SummonStatus {
    pub provider: String,
    pub model: String,
    pub ready: bool,
    pub has_key: bool,
    pub ollama_ok: bool,
    pub tokens_in: u64,
    pub tokens_out: u64,
    /// Free Gemini Flash model ids the UI can pick from.
    pub gemini_models: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SummonReply {
    /// `"answer"` = chat only; `"command"` = run `command` in the shell.
    pub kind: String,
    pub text: String,
    pub command: Option<String>,
    pub tokens_in: u32,
    pub tokens_out: u32,
    pub provider: String,
    pub model: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SummonCommand {
    pub command: String,
    pub note: String,
    pub tokens_in: u32,
    pub tokens_out: u32,
    pub provider: String,
    pub model: String,
}

fn keychain_read() -> Result<String, String> {
    let out = Command::new("security")
        .args([
            "find-generic-password",
            "-s",
            KEYCHAIN_SERVICE,
            "-a",
            KEYCHAIN_ACCOUNT,
            "-w",
        ])
        .output()
        .map_err(|e| format!("keychain read failed: {e}"))?;
    if !out.status.success() {
        return Err("no Gemini API key in Keychain — set one in Summon".into());
    }
    let key = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if key.is_empty() {
        return Err("Gemini API key in Keychain is empty".into());
    }
    Ok(key)
}

fn keychain_has_key(state: &SummonState) -> bool {
    if let Ok(cache) = state.cached_key.lock() {
        if cache.as_ref().is_some_and(|k| !k.is_empty()) {
            return true;
        }
    }
    keychain_read().is_ok()
}

fn keychain_get_key(state: &SummonState) -> Result<String, String> {
    if let Ok(cache) = state.cached_key.lock() {
        if let Some(key) = cache.as_ref().filter(|k| !k.is_empty()) {
            return Ok(key.clone());
        }
    }
    let key = keychain_read()?;
    if let Ok(mut cache) = state.cached_key.lock() {
        *cache = Some(key.clone());
    }
    Ok(key)
}

fn keychain_set_key(state: &SummonState, key: &str) -> Result<(), String> {
    let _ = Command::new("security")
        .args([
            "delete-generic-password",
            "-s",
            KEYCHAIN_SERVICE,
            "-a",
            KEYCHAIN_ACCOUNT,
        ])
        .output();
    let status = Command::new("security")
        .args([
            "add-generic-password",
            "-s",
            KEYCHAIN_SERVICE,
            "-a",
            KEYCHAIN_ACCOUNT,
            "-w",
            key,
            "-U",
        ])
        .status()
        .map_err(|e| format!("keychain write failed: {e}"))?;
    if !status.success() {
        return Err("could not store Gemini key in Keychain".into());
    }
    if let Ok(mut cache) = state.cached_key.lock() {
        *cache = Some(key.to_string());
    }
    Ok(())
}

fn keychain_clear_key(state: &SummonState) -> Result<(), String> {
    let _ = Command::new("security")
        .args([
            "delete-generic-password",
            "-s",
            KEYCHAIN_SERVICE,
            "-a",
            KEYCHAIN_ACCOUNT,
        ])
        .status();
    if let Ok(mut cache) = state.cached_key.lock() {
        *cache = None;
    }
    Ok(())
}

fn ollama_ok() -> bool {
    ureq::AgentBuilder::new()
        .timeout(Duration::from_millis(400))
        .build()
        .get(&format!("{OLLAMA_URL}/api/tags"))
        .call()
        .is_ok()
}

fn agent() -> ureq::Agent {
    // Short read timeout so a stuck model fails fast and we can fall back
    // without the UI feeling frozen.
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(4))
        .timeout_read(Duration::from_secs(12))
        .build()
}

struct Completion {
    text: String,
    tokens_in: u32,
    tokens_out: u32,
}

fn complete_ollama(model: &str, system: &str, user: &str) -> Result<Completion, String> {
    let body = json!({
        "model": model,
        "stream": false,
        "messages": [
            { "role": "system", "content": system },
            { "role": "user", "content": user },
        ],
    });
    let resp = agent()
        .post(&format!("{OLLAMA_URL}/api/chat"))
        .send_json(body)
        .map_err(|e| format!("ollama request failed: {e}"))?;
    let v: Value = resp
        .into_json()
        .map_err(|e| format!("ollama response invalid: {e}"))?;
    let text = v
        .pointer("/message/content")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    if text.is_empty() {
        return Err("ollama returned an empty reply — is the model pulled?".into());
    }
    let tokens_in = v
        .get("prompt_eval_count")
        .and_then(Value::as_u64)
        .unwrap_or(0) as u32;
    let tokens_out = v.get("eval_count").and_then(Value::as_u64).unwrap_or(0) as u32;
    Ok(Completion {
        text,
        tokens_in,
        tokens_out,
    })
}

fn gemini_retryable(err: &str) -> bool {
    let e = err.to_lowercase();
    e.contains("429")
        || e.contains("resource_exhausted")
        || e.contains("rate limit")
        || e.contains("quota")
        || e.contains("503")
        || e.contains("unavailable")
        || e.contains("overloaded")
        || e.contains("not found")
        || e.contains("not_found")
        || e.contains("404")
        || e.contains("timed out")
        || e.contains("timeout")
}

fn extract_gemini_text(v: &Value) -> String {
    if let Some(parts) = v
        .pointer("/candidates/0/content/parts")
        .and_then(Value::as_array)
    {
        let text = parts
            .iter()
            .filter_map(|p| p.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("")
            .trim()
            .to_string();
        if !text.is_empty() {
            return text;
        }
    }
    v.pointer("/candidates/0/content/parts/0/text")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string()
}

/// Never leak API keys (ureq errors often embed the request URL).
fn redact_secrets(s: &str) -> String {
    let mut out = s.to_string();
    while let Some(i) = out.find("key=") {
        let start = i + 4;
        let end = out[start..]
            .find(|c: char| !c.is_ascii_alphanumeric() && c != '_' && c != '-')
            .map(|n| start + n)
            .unwrap_or(out.len());
        if end <= start {
            break;
        }
        out.replace_range(start..end, "***");
    }
    while let Some(i) = out.find("AIza") {
        let end = out[i..]
            .find(|c: char| !c.is_ascii_alphanumeric() && c != '_' && c != '-')
            .map(|n| i + n)
            .unwrap_or(out.len());
        if end <= i + 4 {
            break;
        }
        out.replace_range(i..end, "AIza***");
    }
    out
}

fn complete_gemini_once(
    state: &SummonState,
    model: &str,
    system: &str,
    user: &str,
    disable_thinking: bool,
) -> Result<Completion, String> {
    let key = keychain_get_key(state)?;
    // Put the key in a header so timeouts/errors never embed it in the URL.
    let url =
        format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent");
    let mut generation = json!({
        "temperature": 0.2,
        "maxOutputTokens": 1024,
    });
    // Disable extended thinking so a simple "hola" does not hang for minutes.
    if disable_thinking {
        generation["thinkingConfig"] = json!({ "thinkingBudget": 0 });
    }
    let body = json!({
        "systemInstruction": { "parts": [ { "text": system } ] },
        "contents": [ { "role": "user", "parts": [ { "text": user } ] } ],
        "generationConfig": generation,
    });
    let resp = match agent()
        .post(&url)
        .set("x-goog-api-key", &key)
        .set("Content-Type", "application/json")
        .send_json(body)
    {
        Ok(r) => r,
        Err(ureq::Error::Status(code, resp)) => {
            let body = resp.into_string().unwrap_or_default();
            return Err(redact_secrets(&format!("gemini HTTP {code}: {body}")));
        }
        Err(e) => {
            let msg = redact_secrets(&e.to_string());
            if msg.to_lowercase().contains("timed out") {
                return Err(format!(
                    "gemini timed out on {model} — try 2.5 FLASH or a lite model"
                ));
            }
            return Err(format!("gemini request failed: {msg}"));
        }
    };
    let v: Value = resp
        .into_json()
        .map_err(|e| redact_secrets(&format!("gemini response invalid: {e}")))?;
    if let Some(err) = v.pointer("/error/message").and_then(Value::as_str) {
        return Err(redact_secrets(&format!("gemini: {err}")));
    }
    let text = extract_gemini_text(&v);
    if text.is_empty() {
        return Err("gemini returned an empty reply".into());
    }
    let tokens_in = v
        .pointer("/usageMetadata/promptTokenCount")
        .and_then(Value::as_u64)
        .unwrap_or(0) as u32;
    let tokens_out = v
        .pointer("/usageMetadata/candidatesTokenCount")
        .and_then(Value::as_u64)
        .unwrap_or(0) as u32;
    Ok(Completion {
        text,
        tokens_in,
        tokens_out,
    })
}

fn complete_gemini_model(
    state: &SummonState,
    model: &str,
    system: &str,
    user: &str,
) -> Result<Completion, String> {
    match complete_gemini_once(state, model, system, user, true) {
        Ok(c) => Ok(c),
        Err(e) => {
            let el = e.to_lowercase();
            // Older/newer models may reject thinkingBudget — retry plain.
            if el.contains("thinking") || el.contains("unknown name") || el.contains("invalid") {
                complete_gemini_once(state, model, system, user, false)
            } else {
                Err(e)
            }
        }
    }
}

/// Try preferred model, then at most two free Flash fallbacks on rate-limit / not-found.
fn complete_gemini_with_fallback(
    state: &SummonState,
    preferred: &str,
    system: &str,
    user: &str,
) -> Result<(Completion, String), String> {
    let mut tried = Vec::new();
    let mut order: Vec<String> = Vec::new();
    if !preferred.is_empty() {
        order.push(preferred.to_string());
    }
    for m in gemini_fallback_order(preferred) {
        if !order.iter().any(|x| x == m) {
            order.push(m.to_string());
        }
        if order.len() >= 3 {
            break;
        }
    }
    let mut last_err = String::from("no Gemini models to try");
    for model in order {
        match complete_gemini_model(state, &model, system, user) {
            Ok(c) => return Ok((c, model)),
            Err(e) => {
                tried.push(format!("{model}: {e}"));
                last_err = e.clone();
                if !gemini_retryable(&e) {
                    return Err(e);
                }
            }
        }
    }
    Err(format!(
        "Gemini failed (tried {} model(s)). last: {last_err}",
        tried.len()
    ))
}

fn complete(
    state: &SummonState,
    system: &str,
    user: &str,
) -> Result<(Completion, String, String), String> {
    let provider = state
        .provider
        .lock()
        .map_err(|_| "summon state poisoned")?
        .clone();
    let preferred = state
        .model
        .lock()
        .map_err(|_| "summon state poisoned")?
        .clone();
    let (completion, model) = match provider.as_str() {
        "gemini" => {
            let (c, used) = complete_gemini_with_fallback(state, &preferred, system, user)?;
            // Stick to the model that worked if we fell back.
            if used != preferred {
                if let Ok(mut m) = state.model.lock() {
                    *m = used.clone();
                }
                let _ = config::set_summon_lines("gemini", &used);
            }
            (c, used)
        }
        _ => (complete_ollama(&preferred, system, user)?, preferred),
    };
    {
        let mut tin = state
            .tokens_in
            .lock()
            .map_err(|_| "summon state poisoned")?;
        let mut tout = state
            .tokens_out
            .lock()
            .map_err(|_| "summon state poisoned")?;
        *tin = tin.saturating_add(completion.tokens_in as u64);
        *tout = tout.saturating_add(completion.tokens_out as u64);
    }
    Ok((completion, provider, model))
}

fn build_user(prompt: &str, context: Option<&str>) -> String {
    match context.map(str::trim).filter(|c| !c.is_empty()) {
        Some(ctx) => format!("Context from the terminal:\n```\n{ctx}\n```\n\nRequest:\n{prompt}"),
        None => prompt.to_string(),
    }
}

fn parse_command_reply(text: &str) -> (String, String) {
    let mut lines = text.lines().map(str::trim).filter(|l| !l.is_empty());
    let first = lines.next().unwrap_or("").to_string();
    let command = first
        .trim_start_matches('`')
        .trim_end_matches('`')
        .trim_start_matches("$ ")
        .trim()
        .to_string();
    let note = lines.collect::<Vec<_>>().join(" ");
    (command, note)
}

fn strip_json_fence(text: &str) -> &str {
    let t = text.trim();
    let t = t
        .strip_prefix("```json")
        .or_else(|| t.strip_prefix("```"))
        .map(|s| s.trim())
        .unwrap_or(t);
    t.strip_suffix("```").map(str::trim).unwrap_or(t)
}

/// Parse smart ASK output: JSON `{kind,text,command?}` or COMMAND:/ANSWER: lines.
fn parse_smart_reply(raw: &str) -> (String, String, Option<String>) {
    let trimmed = strip_json_fence(raw);
    if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
        let kind = v
            .get("kind")
            .and_then(Value::as_str)
            .unwrap_or("answer")
            .to_lowercase();
        if kind == "command" {
            let command = v
                .get("command")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string();
            let note = v
                .get("note")
                .or_else(|| v.get("text"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string();
            if !command.is_empty() {
                return ("command".into(), note, Some(command));
            }
        }
        let text = v
            .get("text")
            .and_then(Value::as_str)
            .unwrap_or(trimmed)
            .trim()
            .to_string();
        return ("answer".into(), text, None);
    }

    let upper = trimmed.to_uppercase();
    if upper.starts_with("COMMAND:")
        || trimmed
            .lines()
            .next()
            .is_some_and(|l| l.trim().to_uppercase().starts_with("COMMAND:"))
    {
        let mut command = String::new();
        let mut note_lines = Vec::new();
        for (i, line) in trimmed.lines().enumerate() {
            let t = line.trim();
            if i == 0 && t.to_uppercase().starts_with("COMMAND:") {
                command = t[8..]
                    .trim()
                    .trim_matches('`')
                    .trim_start_matches("$ ")
                    .to_string();
            } else if t.to_uppercase().starts_with("NOTE:") {
                note_lines.push(t[5..].trim().to_string());
            } else if !t.is_empty() {
                if command.is_empty() {
                    command = t.trim_matches('`').trim_start_matches("$ ").to_string();
                } else {
                    note_lines.push(t.to_string());
                }
            }
        }
        if !command.is_empty() {
            return ("command".into(), note_lines.join(" "), Some(command));
        }
    }
    if let Some(first) = trimmed.lines().next() {
        let t = first.trim();
        if t.len() >= 7 && t[..7].eq_ignore_ascii_case("ANSWER:") {
            let rest_first = t[7..].trim();
            let mut body = String::from(rest_first);
            for line in trimmed.lines().skip(1) {
                body.push('\n');
                body.push_str(line);
            }
            return ("answer".into(), body.trim().to_string(), None);
        }
    }

    let _ = upper;
    ("answer".into(), trimmed.to_string(), None)
}

fn status_inner(state: &SummonState) -> Result<SummonStatus, String> {
    let provider = state
        .provider
        .lock()
        .map_err(|_| "summon state poisoned")?
        .clone();
    let model = state
        .model
        .lock()
        .map_err(|_| "summon state poisoned")?
        .clone();
    // Avoid probing Ollama (network) when using Gemini — that was stalling the panel.
    let has_key = keychain_has_key(state);
    let ollama = if provider == "ollama" {
        ollama_ok()
    } else {
        false
    };
    let ready = match provider.as_str() {
        "gemini" => has_key,
        _ => ollama,
    };
    Ok(SummonStatus {
        provider,
        model,
        ready,
        has_key,
        ollama_ok: ollama,
        tokens_in: *state
            .tokens_in
            .lock()
            .map_err(|_| "summon state poisoned")?,
        tokens_out: *state
            .tokens_out
            .lock()
            .map_err(|_| "summon state poisoned")?,
        gemini_models: GEMINI_FREE_MODELS
            .iter()
            .map(|s| (*s).to_string())
            .collect(),
    })
}

#[tauri::command]
pub fn summon_status(state: State<'_, SummonState>) -> Result<SummonStatus, String> {
    status_inner(&state)
}

#[tauri::command]
pub fn summon_set_provider(
    state: State<'_, SummonState>,
    config: State<'_, ConfigState>,
    provider: String,
    model: Option<String>,
) -> Result<SummonStatus, String> {
    let provider = provider.trim().to_lowercase();
    if provider != "ollama" && provider != "gemini" {
        return Err("provider must be \"ollama\" or \"gemini\"".into());
    }
    let model = model
        .map(|m| m.trim().to_string())
        .filter(|m| !m.is_empty())
        .unwrap_or_else(|| {
            if provider == "gemini" {
                GEMINI_DEFAULT.into()
            } else {
                OLLAMA_DEFAULT.into()
            }
        });
    let model = if provider == "gemini" {
        normalize_gemini_model(&model)
    } else {
        model
    };
    if model.len() > 64 {
        return Err("model name too long".into());
    }
    config::set_summon_lines(&provider, &model)?;
    *state.provider.lock().map_err(|_| "summon state poisoned")? = provider.clone();
    *state.model.lock().map_err(|_| "summon state poisoned")? = model.clone();
    if let Ok(mut cfg) = config.0.lock() {
        cfg.summon_provider = provider;
        cfg.summon_model = model;
    }
    status_inner(&state)
}

#[tauri::command]
pub fn summon_set_key(state: State<'_, SummonState>, key: String) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() || key.len() > 256 {
        return Err("invalid API key".into());
    }
    keychain_set_key(&state, key)
}

#[tauri::command]
pub fn summon_clear_key(state: State<'_, SummonState>) -> Result<(), String> {
    keychain_clear_key(&state)
}

fn ask_inner(
    state: &SummonState,
    prompt: &str,
    context: Option<&str>,
) -> Result<SummonReply, String> {
    let prompt = prompt.trim();
    // Empty prompt = explain the latest terminal buffer (merged former EXPLAIN mode).
    let prompt = if prompt.is_empty() {
        "Explain the latest terminal output: what happened, why, and the most likely fix."
    } else {
        prompt
    };
    if context.map(str::trim).unwrap_or("").is_empty()
        && prompt.starts_with("Explain the latest terminal output")
    {
        return Err("no terminal output to explain yet".into());
    }
    let system = "You are Summon inside Termati, a macOS zsh terminal.\n\
You receive optional terminal context (recent output). Decide intent:\n\
- Question / chat / \"what does X mean\" → JSON {\"kind\":\"answer\",\"text\":\"...\"}\n\
- Explain / debug / \"why did this fail\" / \"what does this error mean\" → JSON \
{\"kind\":\"answer\",\"text\":\"...\"} using the terminal context when present\n\
- Do something in the shell (list, install, git, find, run a tool) → JSON \
{\"kind\":\"command\",\"command\":\"single zsh command\",\"note\":\"brief why\"}\n\
Rules: one shell command only when kind=command; no markdown fences; no && unless needed; \
never invent destructive commands (rm -rf /, disk erase). Be concise.";
    let (c, provider, model) = complete(state, system, &build_user(prompt, context))?;
    let (kind, text, command) = parse_smart_reply(&c.text);
    Ok(SummonReply {
        kind,
        text,
        command,
        tokens_in: c.tokens_in,
        tokens_out: c.tokens_out,
        provider,
        model,
    })
}

#[tauri::command]
pub async fn summon_ask(
    app: AppHandle,
    prompt: String,
    context: Option<String>,
) -> Result<SummonReply, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<SummonState>();
        ask_inner(&state, &prompt, context.as_deref())
    })
    .await
    .map_err(|e| format!("summon task failed: {e}"))?
}

#[tauri::command]
pub async fn summon_to_command(
    app: AppHandle,
    prompt: String,
    context: Option<String>,
) -> Result<SummonCommand, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<SummonState>();
        let prompt = prompt.trim();
        if prompt.is_empty() {
            return Err("prompt is empty".into());
        }
        let system = "You turn natural language into a single macOS zsh command. \
Reply with the command on the first line only (no markdown fences). \
Optional: one short plain-language note on the following lines. Never run anything.";
        let (c, provider, model) =
            complete(&state, system, &build_user(prompt, context.as_deref()))?;
        let (command, note) = parse_command_reply(&c.text);
        if command.is_empty() {
            return Err("model did not return a command".into());
        }
        Ok(SummonCommand {
            command,
            note,
            tokens_in: c.tokens_in,
            tokens_out: c.tokens_out,
            provider,
            model,
        })
    })
    .await
    .map_err(|e| format!("summon task failed: {e}"))?
}

#[tauri::command]
pub async fn summon_explain(app: AppHandle, output: String) -> Result<SummonReply, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<SummonState>();
        let output = output.trim();
        if output.is_empty() {
            return Err("no terminal output to explain".into());
        }
        let system = "You explain terminal errors and output for a developer on macOS. \
Be brief: what failed, why, and the most likely fix. No fluff.";
        let user = format!("Explain this terminal output:\n```\n{output}\n```");
        let (c, provider, model) = complete(&state, system, &user)?;
        Ok(SummonReply {
            kind: "answer".into(),
            text: c.text,
            command: None,
            tokens_in: c.tokens_in,
            tokens_out: c.tokens_out,
            provider,
            model,
        })
    })
    .await
    .map_err(|e| format!("summon task failed: {e}"))?
}
