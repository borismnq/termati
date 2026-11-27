use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

use serde::Serialize;

use crate::config;

const DEFAULT_SCROLLS: &str = r#"# Termati - Scrolls (saved workflows)
# Edit this file, then reopen the Spellbook (Cmd+K).

[[scroll]]
name = "status"
commands = ["git status -sb", "pwd"]

[[scroll]]
name = "typecheck"
commands = ["npm run typecheck"]
"#;

#[derive(Debug, Clone, Serialize)]
pub struct Scroll {
    pub name: String,
    pub commands: Vec<String>,
}

fn scrolls_path() -> Option<PathBuf> {
    config::config_dir().map(|d| d.join("workflows.toml"))
}

fn ensure_scrolls_file(path: &PathBuf) -> Result<(), String> {
    if path.exists() {
        return Ok(());
    }
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    }
    fs::write(path, DEFAULT_SCROLLS).map_err(|e| format!("cannot write {}: {e}", path.display()))
}

fn parse_scrolls(text: &str) -> Vec<Scroll> {
    let table = match text.parse::<toml::Table>() {
        Ok(t) => t,
        Err(err) => {
            eprintln!("termati: invalid workflows.toml: {err}");
            return Vec::new();
        }
    };
    let Some(arr) = table.get("scroll").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in arr {
        let Some(map) = item.as_table() else {
            continue;
        };
        let name = map
            .get("name")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("scroll")
            .chars()
            .take(40)
            .collect::<String>();
        let commands = map
            .get("commands")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|c| c.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty() && s.len() <= 500)
                    .take(20)
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        if commands.is_empty() {
            continue;
        }
        out.push(Scroll { name, commands });
    }
    out
}

#[tauri::command]
pub fn list_scrolls() -> Result<Vec<Scroll>, String> {
    let path = scrolls_path().ok_or("could not resolve $HOME")?;
    ensure_scrolls_file(&path)?;
    let text =
        fs::read_to_string(&path).map_err(|e| format!("cannot read {}: {e}", path.display()))?;
    Ok(parse_scrolls(&text))
}

fn history_candidates() -> Vec<PathBuf> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    vec![home.join(".zsh_history"), home.join(".bash_history")]
}

/// Strip zsh extended-history prefix `: 1710000000:0;command`.
fn normalize_history_line(line: &str) -> Option<String> {
    let line = line.trim();
    if line.is_empty() {
        return None;
    }
    let cmd = if let Some(rest) = line.strip_prefix(':') {
        rest.split_once(';').map(|(_, c)| c).unwrap_or(rest)
    } else {
        line
    };
    let cmd = cmd.trim();
    if cmd.is_empty() || cmd.len() > 500 {
        return None;
    }
    // Skip noisy meta lines.
    if cmd.starts_with('#') {
        return None;
    }
    Some(cmd.to_string())
}

fn read_history_file(path: &PathBuf) -> Vec<String> {
    let Ok(text) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let mut lines: Vec<String> = text
        .lines()
        .rev()
        .filter_map(normalize_history_line)
        .collect();
    // Already newest-first from rev(); keep order, dedupe.
    let mut seen = HashSet::new();
    lines.retain(|c| seen.insert(c.clone()));
    lines
}

#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    let url = url.trim();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("only http(s) URLs are allowed".into());
    }
    if url
        .chars()
        .any(|c| c.is_control() || c == '\n' || c == '\r')
    {
        return Err("invalid URL".into());
    }
    Command::new("open")
        .arg(url)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("open failed: {e}"))
}

#[tauri::command]
pub fn list_history(query: Option<String>, limit: Option<u32>) -> Result<Vec<String>, String> {
    let limit = limit.unwrap_or(80).clamp(1, 200) as usize;
    let q = query
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_lowercase());

    let mut merged = Vec::new();
    let mut seen = HashSet::new();
    for path in history_candidates() {
        for cmd in read_history_file(&path) {
            if !seen.insert(cmd.clone()) {
                continue;
            }
            if let Some(ref q) = q {
                if !cmd.to_lowercase().contains(q) {
                    continue;
                }
            }
            merged.push(cmd);
            if merged.len() >= limit {
                return Ok(merged);
            }
        }
    }
    Ok(merged)
}

#[cfg(test)]
mod tests {
    use super::{normalize_history_line, parse_scrolls};

    #[test]
    fn zsh_extended_history() {
        assert_eq!(
            normalize_history_line(": 1710000000:0;git status"),
            Some("git status".into())
        );
        assert_eq!(
            normalize_history_line("npm run build"),
            Some("npm run build".into())
        );
        assert_eq!(normalize_history_line(""), None);
    }

    #[test]
    fn parses_default_scrolls() {
        let scrolls = parse_scrolls(super::DEFAULT_SCROLLS);
        assert_eq!(scrolls.len(), 2);
        assert_eq!(scrolls[0].name, "status");
        assert_eq!(scrolls[0].commands.len(), 2);
    }
}
