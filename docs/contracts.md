# Termati contracts

The signatures below are registered in `src-tauri/src/lib.rs`.
Do not change names, argument names or types without the orchestrator.

## Config - `src-tauri/src/config.rs`

File: `~/.config/termati/config.toml` (literally `$HOME/.config/termati`, also on macOS). Created with defaults and comments if missing. Unknown or invalid fields fall back to defaults; a broken file must never crash the app.

```toml
# Termati - Save Point
hotkey = "F12"     # any accelerator accepted by tauri-plugin-global-shortcut, e.g. "F12", "Cmd+Shift+T"
height_percent = 45      # 20..=100, percent of the screen height
font_size = 15           # 8..=40
opacity = 0.96           # 0.3..=1.0, background opacity
# shell = "/bin/zsh"     # optional, defaults to $SHELL then /bin/zsh
beat_bpm = 90            # cursor blink tempo, 0 disables blinking
renderer = "dom"         # "dom" (lighter on RAM) or "webgl" (faster for heavy output, ~130MB more RAM)
theme = "crystal-blue"   # crystal-blue | midnight-moogle | boom-bap | matrix
intro = "always"         # "once" | "always" | "never"
intro_style = "boot"     # awakening (A) | boot (B, default) | beat (C); aliases a/b/c ok
crt = false              # scanline overlay
```

Rust:
```rust
pub struct Config {
  hotkey: String, height_percent: u8, font_size: u16, opacity: f32,
  shell: Option<String>, beat_bpm: u16, renderer: String,
  theme: String, intro: String, intro_style: String, crt: bool,
}
pub struct ConfigState(pub Config);
pub fn load() -> Config;
pub fn intro_pending(cfg: &Config) -> bool;
#[tauri::command] fn get_config() -> Config;
#[tauri::command] fn intro_should_play() -> bool;
#[tauri::command] fn mark_intro_seen() -> Result<(), String>;
#[tauri::command] fn set_theme(name: String) -> Result<(), String>;
#[tauri::command] fn set_crt(enabled: bool) -> Result<(), String>;
```

- `intro`: invalid -> `"always"` (current default). `once` uses marker `~/.config/termati/.intro_seen`.
- `intro_style`: awakening|boot|beat (or a|b|c / crystal-awakening|boot-sequence|beat-opening); invalid -> `"boot"`.
- `set_theme` / `set_crt` rewrite only that line in config.toml (create from defaults if missing). In-memory `ConfigState` is not updated.

## PTY - `src-tauri/src/pty.rs`

| Command | Args (JS, camelCase) | Returns |
| --- | --- | --- |
| `pty_spawn` | `{ cols, rows, onData: Channel<string> }` | `number` session id |
| `pty_write` | `{ id, data }` | `void` |
| `pty_resize` | `{ id, cols, rows }` | `void` |
| `pty_kill` | `{ id }` | `void` |

- Login shell (`-l`) in `$HOME`, env `TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM=Termati`.
- UTF-8 streamed on a dedicated reader thread; incomplete multibyte sequences buffered across reads.
- Shell exit emits `termati://pty-exit` with `{ id, code }` only when the shell ends on its own (not after `pty_kill`).

## Window - `src-tauri/src/window.rs`, `src-tauri/src/hotkey.rs`

```rust
pub fn setup(app: &mut tauri::App, cfg: &Config) -> tauri::Result<()>;
pub fn toggle(app: &AppHandle);
#[tauri::command] fn hide_window(app: AppHandle);
pub fn plugin() -> TauriPlugin<Wry>;
pub fn register(app: &AppHandle, hotkey: &str); // invalid -> fall back to "F12"
```

- Quake dropdown: top of monitor under cursor, full width, `height_percent` tall.
- Hide on hotkey again, `hide_window`, or focus loss (ignored within 250ms of show).
- No Dock icon; tray "Show / Hide" + "Quit Termati".
- `--show` or pending intro auto-shows on `RunEvent::Ready`.
- Events: `termati://shown`, `termati://hidden`.

## UI - Phase 2

- Themes in `src/themes.ts` (Crystal Blue, Midnight Moogle, Boom Bap, Matrix); `Cmd+Shift+C` opens Crystals menu with live preview + CRT toggle.
- Intro dispatcher `src/intro.ts` → `src/intros/{awakening,boot,beat}.ts`. Boot (B) is default: ~22% slower, holds on Start until Enter (Esc skips).
- `playIntro(panel, palette, intro_style)` after `intro_should_play`; then `mark_intro_seen`.
