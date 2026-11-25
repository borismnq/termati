# Termati contracts (Phase 1)

The signatures below are already stubbed in `src-tauri/src/*.rs` and registered in `src-tauri/src/lib.rs`.
Implement the bodies; do not change names, argument names or types without the orchestrator.

## Config - `src-tauri/src/config.rs`

File: `~/.config/termati/config.toml` (literally `$HOME/.config/termati`, also on macOS). Created with defaults and comments if missing. Unknown or invalid fields fall back to defaults; a broken file must never crash the app.

```toml
hotkey = "Alt+Space"     # any accelerator accepted by tauri-plugin-global-shortcut, e.g. "F12", "Cmd+Shift+T"
height_percent = 45      # 20..=100, percent of the screen height
font_size = 15           # 8..=40
opacity = 0.96           # 0.3..=1.0, background opacity
# shell = "/bin/zsh"     # optional, defaults to $SHELL then /bin/zsh
beat_bpm = 90            # cursor blink tempo, 0 disables blinking
renderer = "dom"         # "dom" (lighter on RAM) or "webgl" (faster for heavy output, ~130MB more RAM)
```

Rust:
```rust
pub struct Config { hotkey: String, height_percent: u8, font_size: u16, opacity: f32, shell: Option<String>, beat_bpm: u16, renderer: String }
pub struct ConfigState(pub Config);           // managed state
pub fn load() -> Config;                       // read or create file, clamp values
#[tauri::command] fn get_config() -> Config;  // serialized with snake_case keys
```

## PTY - `src-tauri/src/pty.rs`

| Command | Args (JS, camelCase) | Returns |
| --- | --- | --- |
| `pty_spawn` | `{ cols: number, rows: number, onData: Channel<string> }` | `number` session id |
| `pty_write` | `{ id: number, data: string }` | `void` |
| `pty_resize` | `{ id: number, cols: number, rows: number }` | `void` |
| `pty_kill` | `{ id: number }` | `void` |

- `pty_spawn` starts the shell as a login shell (`-l`) in `$HOME`, with `TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM=Termati`.
- Output is streamed through `onData` as UTF-8 strings. Multi-byte sequences split across reads must be buffered, never replaced with U+FFFD.
- Reads happen on a dedicated thread per session; no polling.
- When the shell exits the backend emits the event `termati://pty-exit` with payload `{ id: number, code: number | null }` and drops the session.

## Window - `src-tauri/src/window.rs`, `src-tauri/src/hotkey.rs`

```rust
pub fn setup(app: &mut tauri::App, cfg: &Config) -> tauri::Result<()>; // accessory activation policy, tray, initial geometry
pub fn toggle(app: &AppHandle);                                         // show <-> hide
#[tauri::command] fn hide_window(app: AppHandle);
pub fn plugin() -> TauriPlugin<Wry>;                                    // global-shortcut plugin with handler -> toggle
pub fn register(app: &AppHandle, hotkey: &str);                         // invalid hotkey: log and fall back to "Alt+Space"
```

- Show: position the window at the top of the monitor under the mouse cursor, full width, `height_percent` of its height, then show + focus.
- Hide: on hotkey again, on `hide_window`, and when the window loses focus.
- No Dock icon (`ActivationPolicy::Accessory`). Tray icon with menu items "Show / Hide" and "Quit Termati".
- Focus loss within 250ms of a show is ignored (macOS reports transient blurs while activating an accessory app).
- Launching with `--show` (e.g. `open Termati.app --args --show`) shows the window once the event loop is ready.
- `termati://pty-exit` is only emitted when the shell ends on its own, never after `pty_kill`.

Events emitted to the UI:
| Event | Payload | When |
| --- | --- | --- |
| `termati://shown` | none | right after the window is shown and focused |
| `termati://hidden` | none | right before the window is hidden |

## UI - `src/main.ts`

- On load: `get_config`, create xterm with `Departure Mono`, `fontSize`, Crystal Blue theme, WebGL addon (fall back to the DOM renderer if WebGL fails), fit addon.
- `pty_spawn` with the fitted size; write `onData` strings to xterm; send keystrokes with `pty_write`; on resize (debounced) call `pty_resize`.
- On `termati://shown`: play the slide-down animation (about 120ms) and focus the terminal. On `termati://hidden`: nothing heavy.
- Pressing `Esc` twice within 300ms calls `hide_window` (a single `Esc` still reaches the shell).
- On `termati://pty-exit` for the current session: spawn a new session.
- Background opacity comes from `opacity`; cursor blink tempo from `beat_bpm`.
