use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

const DEFAULT_FILE: &str = r#"# Termati - Save Point
hotkey = "Alt+Space"     # any accelerator accepted by tauri-plugin-global-shortcut, e.g. "F12", "Cmd+Shift+T"
height_percent = 45      # 20..=100, percent of the screen height
font_size = 15           # 8..=40
opacity = 0.96           # 0.3..=1.0, background opacity
# shell = "/bin/zsh"     # optional, defaults to $SHELL then /bin/zsh
beat_bpm = 90            # cursor blink tempo, 0 disables blinking
renderer = "dom"         # "dom" (lighter on RAM) or "webgl" (faster for heavy output, ~130MB more RAM)
"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    pub hotkey: String,
    pub height_percent: u8,
    pub font_size: u16,
    pub opacity: f32,
    pub shell: Option<String>,
    pub beat_bpm: u16,
    pub renderer: String,
    pub theme: String,
    pub intro: String,
    pub crt: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            hotkey: "Alt+Space".into(),
            height_percent: 45,
            font_size: 15,
            opacity: 0.96,
            shell: None,
            beat_bpm: 90,
            renderer: "dom".into(),
            theme: "crystal-blue".into(),
            intro: "once".into(),
            crt: false,
        }
    }
}

// Phase 2 stubs: implemented by the Rust Core agent against docs/contracts.md.
pub fn intro_pending(_cfg: &Config) -> bool {
    false
}

#[tauri::command]
pub fn intro_should_play(_state: tauri::State<'_, ConfigState>) -> bool {
    false
}

#[tauri::command]
pub fn mark_intro_seen() -> Result<(), String> {
    Err("not implemented".into())
}

#[tauri::command]
pub fn set_theme(_name: String) -> Result<(), String> {
    Err("not implemented".into())
}

#[tauri::command]
pub fn set_crt(_enabled: bool) -> Result<(), String> {
    Err("not implemented".into())
}

pub struct ConfigState(pub Config);

fn config_path() -> Option<PathBuf> {
    dirs::home_dir().map(|home| home.join(".config").join("termati").join("config.toml"))
}

pub fn load() -> Config {
    let Some(path) = config_path() else {
        eprintln!("termati: could not resolve $HOME, using default config");
        return Config::default();
    };

    match fs::read_to_string(&path) {
        Ok(text) => parse(&text),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            if let Some(dir) = path.parent() {
                if let Err(err) = fs::create_dir_all(dir) {
                    eprintln!("termati: cannot create {}: {err}", dir.display());
                    return Config::default();
                }
            }
            if let Err(err) = fs::write(&path, DEFAULT_FILE) {
                eprintln!("termati: cannot write {}: {err}", path.display());
            }
            Config::default()
        }
        Err(err) => {
            eprintln!("termati: cannot read {}: {err}", path.display());
            Config::default()
        }
    }
}

/// Each field is read independently so a single bad value only resets that field.
pub fn parse(text: &str) -> Config {
    let table = match text.parse::<toml::Table>() {
        Ok(table) => table,
        Err(err) => {
            eprintln!("termati: invalid config.toml, using defaults: {err}");
            return Config::default();
        }
    };

    let mut cfg = Config::default();
    let int = |key: &str| table.get(key).and_then(toml::Value::as_integer);

    if let Some(v) = table.get("hotkey").and_then(toml::Value::as_str) {
        if !v.trim().is_empty() {
            cfg.hotkey = v.trim().to_string();
        }
    }
    if let Some(v) = int("height_percent") {
        cfg.height_percent = v.clamp(20, 100) as u8;
    }
    if let Some(v) = int("font_size") {
        cfg.font_size = v.clamp(8, 40) as u16;
    }
    let opacity = table.get("opacity").and_then(|v| match v {
        toml::Value::Float(f) => Some(*f),
        toml::Value::Integer(i) => Some(*i as f64),
        _ => None,
    });
    if let Some(v) = opacity.filter(|v| v.is_finite()) {
        cfg.opacity = v.clamp(0.3, 1.0) as f32;
    }
    if let Some(v) = table.get("shell").and_then(toml::Value::as_str) {
        if !v.trim().is_empty() {
            cfg.shell = Some(v.trim().to_string());
        }
    }
    if let Some(v) = int("beat_bpm") {
        cfg.beat_bpm = v.clamp(0, u16::MAX as i64) as u16;
    }
    if let Some(v @ ("dom" | "webgl")) = table.get("renderer").and_then(toml::Value::as_str) {
        cfg.renderer = v.to_string();
    }
    cfg
}

#[tauri::command]
pub fn get_config(state: tauri::State<'_, ConfigState>) -> Config {
    state.0.clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_file_matches_defaults() {
        let cfg = parse(DEFAULT_FILE);
        let def = Config::default();
        assert_eq!(cfg.hotkey, def.hotkey);
        assert_eq!(cfg.height_percent, def.height_percent);
        assert_eq!(cfg.font_size, def.font_size);
        assert_eq!(cfg.opacity, def.opacity);
        assert_eq!(cfg.shell, None);
        assert_eq!(cfg.beat_bpm, def.beat_bpm);
        assert_eq!(cfg.renderer, def.renderer);
    }

    #[test]
    fn renderer_accepts_only_known_values() {
        assert_eq!(parse("renderer = \"webgl\"").renderer, "webgl");
        assert_eq!(parse("renderer = \"vulkan\"").renderer, "dom");
    }

    #[test]
    fn partial_and_out_of_range() {
        let cfg =
            parse("height_percent = 500\nfont_size = 2\nopacity = 0.1\nshell = \"/bin/bash\"");
        assert_eq!(cfg.height_percent, 100);
        assert_eq!(cfg.font_size, 8);
        assert_eq!(cfg.opacity, 0.3);
        assert_eq!(cfg.shell.as_deref(), Some("/bin/bash"));
        assert_eq!(cfg.hotkey, "Alt+Space");
        assert_eq!(cfg.beat_bpm, 90);
    }

    #[test]
    fn invalid_field_falls_back() {
        let cfg = parse("font_size = \"big\"\nheight_percent = 10\nopacity = 2");
        assert_eq!(cfg.font_size, 15);
        assert_eq!(cfg.height_percent, 20);
        assert_eq!(cfg.opacity, 1.0);
    }

    #[test]
    fn broken_toml_uses_defaults() {
        let cfg = parse("this is = = not toml");
        assert_eq!(cfg.height_percent, 45);
    }
}
