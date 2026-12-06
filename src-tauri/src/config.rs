use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::Manager;

const DEFAULT_FILE: &str = r#"# Termati - Save Point
hotkey = "F12"           # any accelerator accepted by tauri-plugin-global-shortcut, e.g. "F12", "Cmd+Shift+T"
height_percent = 45      # 20..=100, percent of the screen height
font_size = 16           # 8..=40
opacity = 0.96           # 0.3..=1.0, background opacity
# shell = "/bin/zsh"     # optional, defaults to $SHELL then /bin/zsh
beat_bpm = 90            # cursor blink tempo, 0 disables blinking
renderer = "dom"         # "dom" (lighter on RAM) or "webgl" (faster for heavy output, ~130MB more RAM)
theme = "crystal-blue"   # crystal-blue | midnight-moogle | boom-bap | matrix (any [a-z0-9-]{1,32})
intro = "always"         # "once" (first launch only) | "always" | "never"
intro_style = "boot"     # awakening (A) | boot (B) | beat (C) — which intro animation to play
crt = false              # scanline overlay
summon_provider = "ollama"   # ollama | gemini
summon_model = "gemma2:2b"   # ollama tag, or free Gemini Flash id e.g. gemini-3.8-flash
music_mode = false           # opt-in boom-bap bed under the cursor beat (off when hidden)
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
    pub intro_style: String,
    pub crt: bool,
    pub summon_provider: String,
    pub summon_model: String,
    pub music_mode: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            hotkey: "F12".into(),
            height_percent: 45,
            font_size: 16,
            opacity: 0.96,
            shell: None,
            beat_bpm: 90,
            renderer: "dom".into(),
            theme: "crystal-blue".into(),
            intro: "always".into(),
            intro_style: "boot".into(),
            crt: false,
            summon_provider: "ollama".into(),
            summon_model: "gemma2:2b".into(),
            music_mode: false,
        }
    }
}

fn valid_intro_style(name: &str) -> bool {
    matches!(
        name,
        "awakening"
            | "boot"
            | "beat"
            | "a"
            | "b"
            | "c"
            | "crystal-awakening"
            | "boot-sequence"
            | "beat-opening"
    )
}

fn intro_pending_at(intro: &str, marker: Option<&Path>) -> bool {
    match intro {
        "always" => true,
        "never" => false,
        _ => marker.is_some_and(|m| !m.exists()),
    }
}

pub fn intro_pending(cfg: &Config) -> bool {
    intro_pending_at(&cfg.intro, intro_marker_path().as_deref())
}

#[tauri::command]
pub fn intro_should_play(state: tauri::State<'_, ConfigState>) -> bool {
    intro_pending(&state.read())
}

fn mark_intro_seen_at(marker: &Path) -> Result<(), String> {
    if let Some(dir) = marker.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    }
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(marker)
        .map(|_| ())
        .map_err(|e| format!("cannot write {}: {e}", marker.display()))
}

#[tauri::command]
pub fn mark_intro_seen() -> Result<(), String> {
    let marker = intro_marker_path().ok_or("could not resolve $HOME")?;
    mark_intro_seen_at(&marker)
}

fn valid_theme(name: &str) -> bool {
    (1..=32).contains(&name.len())
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

#[tauri::command]
pub fn set_theme(name: String, state: tauri::State<'_, ConfigState>) -> Result<(), String> {
    if !valid_theme(&name) {
        return Err(format!(
            "invalid theme name {name:?}, expected [a-z0-9-]{{1,32}}"
        ));
    }
    let path = config_path().ok_or("could not resolve $HOME")?;
    set_line_at(&path, "theme", &format!("\"{name}\""))?;
    if let Ok(mut cfg) = state.0.lock() {
        cfg.theme = name;
    }
    Ok(())
}

#[tauri::command]
pub fn set_crt(enabled: bool, state: tauri::State<'_, ConfigState>) -> Result<(), String> {
    let path = config_path().ok_or("could not resolve $HOME")?;
    set_line_at(&path, "crt", if enabled { "true" } else { "false" })?;
    if let Ok(mut cfg) = state.0.lock() {
        cfg.crt = enabled;
    }
    Ok(())
}

#[tauri::command]
pub fn set_music_mode(enabled: bool, state: tauri::State<'_, ConfigState>) -> Result<(), String> {
    let path = config_path().ok_or("could not resolve $HOME")?;
    set_line_at(&path, "music_mode", if enabled { "true" } else { "false" })?;
    if let Ok(mut cfg) = state.0.lock() {
        cfg.music_mode = enabled;
    }
    Ok(())
}

/// Byte range of the value inside a `key = value # comment` line body (no line terminator),
/// or None if the line is not an assignment of `key`.
fn value_span(line: &str, key: &str) -> Option<(usize, usize)> {
    let rest = line.trim_start().strip_prefix(key)?;
    let rest_trimmed = rest.trim_start();
    let after_eq = rest_trimmed.strip_prefix('=')?;
    let value_start = line.len() - after_eq.trim_start().len();

    let mut quote: Option<char> = None;
    let mut escaped = false;
    let mut end = line.len();
    for (i, c) in line[value_start..].char_indices() {
        match quote {
            Some('"') if escaped => escaped = false,
            Some('"') if c == '\\' => escaped = true,
            Some(q) if c == q => quote = None,
            Some(_) => {}
            None if c == '"' || c == '\'' => quote = Some(c),
            None if c == '#' => {
                end = value_start + i;
                break;
            }
            None => {}
        }
    }
    let end = value_start + line[value_start..end].trim_end().len();
    Some((value_start, end.max(value_start)))
}

/// Replaces the first `key = ...` line (keeping indentation and trailing comment) or appends one.
fn replace_or_append(text: &str, key: &str, literal: &str) -> String {
    let mut out = String::with_capacity(text.len() + key.len() + literal.len() + 8);
    let mut replaced = false;
    for raw in text.split_inclusive('\n') {
        let body = raw.trim_end_matches(['\n', '\r']);
        let eol = &raw[body.len()..];
        match value_span(body, key).filter(|_| !replaced) {
            Some((start, end)) => {
                replaced = true;
                out.push_str(&body[..start]);
                out.push_str(literal);
                let tail = &body[end..];
                if tail.trim().is_empty() {
                    // no comment: nothing to keep
                } else {
                    let ws = tail.len() - tail.trim_start().len();
                    let old_len = end - start;
                    let pad = (ws + old_len).saturating_sub(literal.len()).max(1);
                    out.push_str(&" ".repeat(pad));
                    out.push_str(tail.trim_start());
                }
                out.push_str(eol);
            }
            None => out.push_str(raw),
        }
    }
    if !replaced {
        if !out.is_empty() && !out.ends_with('\n') {
            out.push('\n');
        }
        out.push_str(&format!("{key} = {literal}\n"));
    }
    out
}

fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    let dir = path.parent().ok_or("config path has no parent")?;
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("config");
    let tmp = dir.join(format!(".{name}.{}.tmp", std::process::id()));
    let result = fs::File::create(&tmp)
        .and_then(|mut f| f.write_all(contents.as_bytes()).and_then(|_| f.sync_all()))
        .and_then(|_| fs::rename(&tmp, path));
    result.map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("cannot write {}: {e}", path.display())
    })
}

fn set_line_at(path: &Path, key: &str, literal: &str) -> Result<(), String> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if let Some(dir) = path.parent() {
                fs::create_dir_all(dir)
                    .map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
            }
            DEFAULT_FILE.to_string()
        }
        Err(e) => return Err(format!("cannot read {}: {e}", path.display())),
    };
    write_atomic(path, &replace_or_append(&text, key, literal))
}

pub struct ConfigState(pub Mutex<Config>);

impl ConfigState {
    pub fn new(cfg: Config) -> Self {
        Self(Mutex::new(cfg))
    }

    pub fn read(&self) -> Config {
        self.0
            .lock()
            .map(|cfg| cfg.clone())
            .unwrap_or_else(|poisoned| poisoned.into_inner().clone())
    }
}

pub fn config_dir() -> Option<PathBuf> {
    dirs::home_dir().map(|home| home.join(".config").join("termati"))
}

fn config_path() -> Option<PathBuf> {
    config_dir().map(|dir| dir.join("config.toml"))
}

fn intro_marker_path() -> Option<PathBuf> {
    config_dir().map(|dir| dir.join(".intro_seen"))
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
    if let Some(v) = table.get("theme").and_then(toml::Value::as_str) {
        if valid_theme(v) {
            cfg.theme = v.to_string();
        }
    }
    if let Some(v @ ("once" | "always" | "never")) =
        table.get("intro").and_then(toml::Value::as_str)
    {
        cfg.intro = v.to_string();
    }
    if let Some(v) = table.get("intro_style").and_then(toml::Value::as_str) {
        if valid_intro_style(v) {
            cfg.intro_style = v.to_string();
        }
    }
    if let Some(v) = table.get("crt").and_then(toml::Value::as_bool) {
        cfg.crt = v;
    }
    if let Some(v @ ("ollama" | "gemini")) =
        table.get("summon_provider").and_then(toml::Value::as_str)
    {
        cfg.summon_provider = v.to_string();
    }
    if let Some(v) = table.get("summon_model").and_then(toml::Value::as_str) {
        let v = v.trim();
        if !v.is_empty() && v.len() <= 64 {
            cfg.summon_model = v.to_string();
        }
    }
    if let Some(v) = table.get("music_mode").and_then(toml::Value::as_bool) {
        cfg.music_mode = v;
    }
    cfg
}

/// Persist Summon provider/model. Updates the on-disk Save Point only.
pub fn set_summon_lines(provider: &str, model: &str) -> Result<(), String> {
    let path = config_path().ok_or("could not resolve $HOME")?;
    set_line_at(&path, "summon_provider", &format!("\"{provider}\""))?;
    set_line_at(&path, "summon_model", &format!("\"{model}\""))
}

#[tauri::command]
pub fn get_config(state: tauri::State<'_, ConfigState>) -> Config {
    state.read()
}

/// Clamp and validate a config coming from the settings UI. Unknown values fall
/// back to defaults so a bad field can never produce an unusable Save Point.
fn sanitize(mut cfg: Config) -> Config {
    let def = Config::default();
    cfg.hotkey = cfg.hotkey.trim().to_string();
    if cfg.hotkey.is_empty() {
        cfg.hotkey = def.hotkey;
    }
    cfg.height_percent = cfg.height_percent.clamp(20, 100);
    cfg.font_size = cfg.font_size.clamp(8, 40);
    if !cfg.opacity.is_finite() {
        cfg.opacity = def.opacity;
    }
    cfg.opacity = cfg.opacity.clamp(0.3, 1.0);
    cfg.shell = cfg
        .shell
        .map(|shell| shell.trim().to_string())
        .filter(|shell| !shell.is_empty());
    if cfg.renderer != "dom" && cfg.renderer != "webgl" {
        cfg.renderer = def.renderer;
    }
    if !valid_theme(&cfg.theme) {
        cfg.theme = def.theme;
    }
    if !matches!(cfg.intro.as_str(), "once" | "always" | "never") {
        cfg.intro = def.intro;
    }
    if !valid_intro_style(&cfg.intro_style) {
        cfg.intro_style = def.intro_style;
    }
    if cfg.summon_provider != "ollama" && cfg.summon_provider != "gemini" {
        cfg.summon_provider = def.summon_provider;
    }
    let model = cfg.summon_model.trim();
    cfg.summon_model = if model.is_empty() || model.len() > 64 {
        def.summon_model
    } else {
        model.to_string()
    };
    cfg
}

fn toml_string(value: &str) -> String {
    toml::Value::String(value.to_string()).to_string()
}

/// Rewrites every managed line in one atomic write, keeping existing comments.
fn write_all_at(path: &Path, cfg: &Config) -> Result<(), String> {
    let mut text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if let Some(dir) = path.parent() {
                fs::create_dir_all(dir)
                    .map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
            }
            DEFAULT_FILE.to_string()
        }
        Err(e) => return Err(format!("cannot read {}: {e}", path.display())),
    };

    let shell = cfg
        .shell
        .as_deref()
        .map(toml_string)
        .unwrap_or_else(|| "\"\"".to_string());
    let lines: [(&str, String); 14] = [
        ("hotkey", toml_string(&cfg.hotkey)),
        ("height_percent", cfg.height_percent.to_string()),
        ("font_size", cfg.font_size.to_string()),
        ("opacity", format!("{:.2}", cfg.opacity)),
        ("shell", shell),
        ("beat_bpm", cfg.beat_bpm.to_string()),
        ("renderer", toml_string(&cfg.renderer)),
        ("theme", toml_string(&cfg.theme)),
        ("intro", toml_string(&cfg.intro)),
        ("intro_style", toml_string(&cfg.intro_style)),
        ("crt", cfg.crt.to_string()),
        ("summon_provider", toml_string(&cfg.summon_provider)),
        ("summon_model", toml_string(&cfg.summon_model)),
        ("music_mode", cfg.music_mode.to_string()),
    ];
    // Leave the commented `# shell = ...` template alone unless the user set or
    // cleared an active shell line.
    let write_shell =
        cfg.shell.is_some() || text.lines().any(|line| value_span(line, "shell").is_some());
    for (key, literal) in lines {
        if key == "shell" && !write_shell {
            continue;
        }
        text = replace_or_append(&text, key, &literal);
    }
    write_atomic(path, &text)
}

/// Persist the whole Save Point, update the in-memory config, and live-apply
/// everything the Rust side owns (global hotkey, dropdown height, Summon).
#[tauri::command]
pub fn save_config(
    app: tauri::AppHandle,
    state: tauri::State<'_, ConfigState>,
    config: Config,
) -> Result<Config, String> {
    let cfg = sanitize(config);
    if !crate::hotkey::is_valid(&cfg.hotkey) {
        return Err(format!(
            "invalid hotkey {:?} — try F12 or Cmd+Shift+T",
            cfg.hotkey
        ));
    }
    let path = config_path().ok_or("could not resolve $HOME")?;
    write_all_at(&path, &cfg)?;
    if let Ok(mut current) = state.0.lock() {
        *current = cfg.clone();
    }
    crate::hotkey::reregister(&app, &cfg.hotkey);
    crate::window::set_height(&app, cfg.height_percent);
    let summon = app.state::<crate::summon::SummonState>();
    crate::summon::apply_config(&summon, &cfg);
    Ok(cfg)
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
        assert_eq!(cfg.theme, def.theme);
        assert_eq!(cfg.intro, def.intro);
        assert_eq!(cfg.intro_style, def.intro_style);
        assert_eq!(cfg.crt, def.crt);
        assert_eq!(cfg.summon_provider, def.summon_provider);
        assert_eq!(cfg.summon_model, def.summon_model);
        assert_eq!(cfg.music_mode, def.music_mode);
    }

    #[test]
    fn new_fields_parse_and_validate() {
        let cfg = parse("theme = \"matrix\"\nintro = \"always\"\ncrt = true");
        assert_eq!(cfg.theme, "matrix");
        assert_eq!(cfg.intro, "always");
        assert!(cfg.crt);
        assert_eq!(parse("intro = \"never\"").intro, "never");

        for bad in [
            "",
            "Matrix",
            "has space",
            "under_score",
            "../etc",
            &"a".repeat(33),
        ] {
            let cfg = parse(&format!("theme = \"{bad}\""));
            assert_eq!(cfg.theme, "crystal-blue", "{bad:?}");
        }
        assert_eq!(parse("theme = 3").theme, "crystal-blue");
        assert_eq!(
            parse(&format!("theme = \"{}\"", "a".repeat(32)))
                .theme
                .len(),
            32
        );
        assert_eq!(parse("intro = \"sometimes\"").intro, "always");
        assert_eq!(parse("intro = true").intro, "always");
        assert!(!parse("crt = \"yes\"").crt);
        assert!(!parse("crt = 1").crt);
    }

    #[test]
    fn replace_existing_line() {
        let text = "a = 1\ncrt = false\nb = 2\n";
        assert_eq!(
            replace_or_append(text, "crt", "true"),
            "a = 1\ncrt = true\nb = 2\n"
        );
    }

    #[test]
    fn replace_keeps_comment_alignment() {
        let text = "theme = \"crystal-blue\"   # pick one\n";
        assert_eq!(
            replace_or_append(text, "theme", "\"matrix\""),
            "theme = \"matrix\"         # pick one\n"
        );
        let text = "crt = false              # scanline # overlay\n";
        assert_eq!(
            replace_or_append(text, "crt", "true"),
            "crt = true               # scanline # overlay\n"
        );
        let text = "theme = \"a#b\" # c\n";
        assert_eq!(
            replace_or_append(text, "theme", "\"x\""),
            "theme = \"x\"   # c\n"
        );
    }

    #[test]
    fn append_when_missing_and_ignores_lookalikes() {
        let text = "# crt = true\ncrt_extra = 1\nmycrt = 2";
        let out = replace_or_append(text, "crt", "true");
        assert_eq!(out, format!("{text}\ncrt = true\n"));
        assert_eq!(replace_or_append("", "crt", "true"), "crt = true\n");
        assert_eq!(
            replace_or_append("a = 1\n", "crt", "false"),
            "a = 1\ncrt = false\n"
        );
    }

    #[test]
    fn replace_without_trailing_newline_and_crlf() {
        assert_eq!(
            replace_or_append("a = 1\ncrt = false", "crt", "true"),
            "a = 1\ncrt = true"
        );
        assert_eq!(
            replace_or_append("crt = false\r\nb = 1\r\n", "crt", "true"),
            "crt = true\r\nb = 1\r\n"
        );
        assert_eq!(
            replace_or_append("  crt=false\n", "crt", "true"),
            "  crt=true\n"
        );
    }

    #[test]
    fn replace_touches_only_first_match_and_other_lines() {
        let text = "# Save Point\n\nhotkey = \"F12\"  # key\ncrt = false\n";
        let out = replace_or_append(text, "crt", "true");
        assert_eq!(out, "# Save Point\n\nhotkey = \"F12\"  # key\ncrt = true\n");
        assert_eq!(parse(&out).hotkey, "F12");
    }

    fn temp_dir(tag: &str) -> PathBuf {
        use std::sync::atomic::{AtomicU32, Ordering};
        static N: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "termati-test-{tag}-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn set_line_creates_file_from_defaults() {
        let dir = temp_dir("create");
        let path = dir.join("config.toml");
        set_line_at(&path, "theme", "\"matrix\"").unwrap();
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.starts_with("# Save Point") || text.starts_with("# Termati"));
        let cfg = parse(&text);
        assert_eq!(cfg.theme, "matrix");
        assert_eq!(cfg.hotkey, "F12");
        set_line_at(&path, "crt", "true").unwrap();
        assert!(parse(&fs::read_to_string(&path).unwrap()).crt);
        let leftovers = fs::read_dir(&dir).unwrap().count();
        assert_eq!(leftovers, 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn set_line_preserves_existing_file() {
        let dir = temp_dir("preserve");
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("config.toml");
        fs::write(&path, "# mine\nfont_size = 20 # big").unwrap();
        set_line_at(&path, "crt", "true").unwrap();
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            "# mine\nfont_size = 20 # big\ncrt = true\n"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn theme_name_validation() {
        assert!(valid_theme("boom-bap"));
        assert!(valid_theme("a"));
        assert!(!valid_theme(""));
        assert!(!valid_theme("Boom"));
        assert!(!valid_theme("a b"));
        assert!(!valid_theme("é"));
        assert!(!valid_theme(&"a".repeat(33)));
    }

    #[test]
    fn intro_marker_logic() {
        let dir = temp_dir("marker");
        let marker = dir.join("nested").join(".intro_seen");
        assert!(intro_pending_at("once", Some(&marker)));
        assert!(intro_pending_at("always", Some(&marker)));
        assert!(!intro_pending_at("never", Some(&marker)));
        mark_intro_seen_at(&marker).unwrap();
        mark_intro_seen_at(&marker).unwrap();
        assert!(marker.exists());
        assert!(!intro_pending_at("once", Some(&marker)));
        assert!(intro_pending_at("always", Some(&marker)));
        assert!(!intro_pending_at("never", Some(&marker)));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn mark_intro_seen_reports_io_errors() {
        let dir = temp_dir("marker-err");
        fs::create_dir_all(&dir).unwrap();
        let blocker = dir.join("file");
        fs::write(&blocker, "x").unwrap();
        assert!(mark_intro_seen_at(&blocker.join(".intro_seen")).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn renderer_accepts_only_known_values() {
        assert_eq!(parse("renderer = \"webgl\"").renderer, "webgl");
        assert_eq!(parse("renderer = \"vulkan\"").renderer, "dom");
    }

    #[test]
    fn intro_style_accepts_aliases() {
        assert_eq!(parse("intro_style = \"boot\"").intro_style, "boot");
        assert_eq!(parse("intro_style = \"c\"").intro_style, "c");
        assert_eq!(
            parse("intro_style = \"beat-opening\"").intro_style,
            "beat-opening"
        );
        assert_eq!(parse("intro_style = \"unknown\"").intro_style, "boot");
    }

    #[test]
    fn partial_and_out_of_range() {
        let cfg =
            parse("height_percent = 500\nfont_size = 2\nopacity = 0.1\nshell = \"/bin/bash\"");
        assert_eq!(cfg.height_percent, 100);
        assert_eq!(cfg.font_size, 8);
        assert_eq!(cfg.opacity, 0.3);
        assert_eq!(cfg.shell.as_deref(), Some("/bin/bash"));
        assert_eq!(cfg.hotkey, "F12");
        assert_eq!(cfg.beat_bpm, 90);
    }

    #[test]
    fn invalid_field_falls_back() {
        let cfg = parse("font_size = \"big\"\nheight_percent = 10\nopacity = 2");
        assert_eq!(cfg.font_size, 16);
        assert_eq!(cfg.height_percent, 20);
        assert_eq!(cfg.opacity, 1.0);
    }

    #[test]
    fn broken_toml_uses_defaults() {
        let cfg = parse("this is = = not toml");
        assert_eq!(cfg.height_percent, 45);
    }

    #[test]
    fn sanitize_clamps_and_falls_back() {
        let cfg = sanitize(Config {
            hotkey: "  ".into(),
            height_percent: 255,
            font_size: 2,
            opacity: f32::NAN,
            shell: Some("  ".into()),
            renderer: "vulkan".into(),
            theme: "Bad Theme".into(),
            intro: "sometimes".into(),
            intro_style: "unknown".into(),
            summon_provider: "openai".into(),
            summon_model: "  ".into(),
            ..Config::default()
        });
        assert_eq!(cfg.hotkey, "F12");
        assert_eq!(cfg.height_percent, 100);
        assert_eq!(cfg.font_size, 8);
        assert_eq!(cfg.opacity, 0.96);
        assert_eq!(cfg.shell, None);
        assert_eq!(cfg.renderer, "dom");
        assert_eq!(cfg.theme, "crystal-blue");
        assert_eq!(cfg.intro, "always");
        assert_eq!(cfg.intro_style, "boot");
        assert_eq!(cfg.summon_provider, "ollama");
        assert_eq!(cfg.summon_model, "gemma2:2b");
    }

    #[test]
    fn write_all_roundtrips_and_keeps_comments() {
        let dir = temp_dir("write-all");
        let path = dir.join("config.toml");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            &path,
            "# mine\nheight_percent = 45   # tall\nsummon_provider = \"ollama\"\n",
        )
        .unwrap();
        let cfg = Config {
            hotkey: "Cmd+Shift+T".into(),
            height_percent: 70,
            font_size: 18,
            opacity: 0.5,
            shell: Some("/bin/bash".into()),
            beat_bpm: 120,
            renderer: "webgl".into(),
            theme: "matrix".into(),
            intro: "never".into(),
            intro_style: "beat".into(),
            crt: true,
            summon_provider: "gemini".into(),
            summon_model: "gemini-2.5-flash".into(),
            music_mode: true,
        };
        write_all_at(&path, &cfg).unwrap();

        let text = fs::read_to_string(&path).unwrap();
        assert!(text.starts_with("# mine\n"));
        assert!(text.contains("height_percent = 70"));
        assert!(text.contains("# tall"));
        let got = parse(&text);
        assert_eq!(got.hotkey, "Cmd+Shift+T");
        assert_eq!(got.height_percent, 70);
        assert_eq!(got.font_size, 18);
        assert_eq!(got.opacity, 0.5);
        assert_eq!(got.shell.as_deref(), Some("/bin/bash"));
        assert_eq!(got.beat_bpm, 120);
        assert_eq!(got.renderer, "webgl");
        assert_eq!(got.theme, "matrix");
        assert_eq!(got.intro, "never");
        assert_eq!(got.intro_style, "beat");
        assert!(got.crt);
        assert_eq!(got.summon_provider, "gemini");
        assert_eq!(got.summon_model, "gemini-2.5-flash");
        assert!(got.music_mode);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_all_creates_missing_file_from_defaults() {
        let dir = temp_dir("write-all-create");
        let path = dir.join("nested").join("config.toml");
        write_all_at(&path, &Config::default()).unwrap();
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.starts_with("# Termati"));
        assert!(text.contains("# shell ="));
        assert!(!text.lines().any(|line| line.starts_with("shell =")));
        assert_eq!(parse(&text).height_percent, 45);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_all_can_clear_an_active_shell() {
        let dir = temp_dir("write-all-shell");
        let path = dir.join("config.toml");
        fs::create_dir_all(&dir).unwrap();
        fs::write(&path, "shell = \"/bin/bash\"\n").unwrap();
        write_all_at(&path, &Config::default()).unwrap();
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.lines().any(|line| line.starts_with("shell = \"\"")));
        assert_eq!(parse(&text).shell, None);
        let _ = fs::remove_dir_all(&dir);
    }
}
