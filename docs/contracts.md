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

## Phase 2 additions: Crystals (themes), CRT, Intro

Config (also in `config.toml`, clamped/validated like the rest):
```toml
theme = "crystal-blue"   # crystal-blue | midnight-moogle | boom-bap | matrix (any [a-z0-9-]{1,32}; UI falls back to crystal-blue if unknown)
intro = "once"           # "once" (first launch only) | "always" | "never"
intro_style = "boot"     # awakening (A) | boot (B, default) | beat (C); aliases a/b/c also ok
crt = false              # scanline overlay
```
`Config` gains `theme: String`, `intro: String` ("once"|"always"|"never", invalid -> "once"), `intro_style: String` (awakening|boot|beat or a|b|c, invalid -> "boot"), `crt: bool`. TS `Config` mirrors them. For testing all intros, set `intro = "always"` and switch `intro_style`, then restart the app. Boot (B) is the default; its timeline is stretched ~22% slower than the original draft.

Rust commands (all in `config.rs`, already registered in `lib.rs`):
| Command | Args | Returns | Behaviour |
| --- | --- | --- | --- |
| `intro_should_play` | none | `bool` | `always` -> true, `never` -> false, `once` -> true while the marker file is missing |
| `mark_intro_seen` | none | `void` | creates marker `$HOME/.config/termati/.intro_seen` (idempotent) |
| `set_theme` | `{ name: string }` | `void` | validates `[a-z0-9-]{1,32}`, rewrites the `theme = ...` line of config.toml in place (append if missing), keeping all comments and other lines. Errors -> `Err(String)` |
| `set_crt` | `{ enabled: boolean }` | `void` | same for the `crt = ...` line |

`pub fn intro_pending(cfg: &Config) -> bool` is the same decision without `State`; `lib.rs` uses it to show the window automatically at the first launch.
The in-memory `ConfigState` is NOT updated by these commands: the UI is the source of truth for the live theme and re-reads nothing; the file only persists it for the next launch.

UI:
- `src/themes.ts`: registry `themes: Record<string, Crystal>`; a `Crystal` has `name` (display), `xterm: ITheme`, `cursorOff: ITheme`, `palette` (bg, surface, accent, cyan, ice, fg, muted, panelFrom, panelTo, border, glow) applied as CSS custom properties on `#panel`.
- Crystals menu: `Cmd+Shift+C` (or `Ctrl+Shift+C`) opens a Final Fantasy style menu overlay listing the crystals plus a `CRT` toggle; Up/Down moves (live preview), Enter confirms and calls `set_theme`/`set_crt`, Esc cancels and restores the previous theme. Keys never reach the shell while the menu is open.
- Intro: `playIntro(root, palette): Promise<void>` in `src/intro.ts`. Called by `main.ts` after the terminal is ready when `intro_should_play` is true and the window is shown; then `mark_intro_seen`. Rules for any intro implementation:
  - Mounts a full-size overlay inside `root` (the `#panel`), removes it when done, resolves the promise. Skippable with any key or click (resolves immediately, no leftovers). Total length 3.0-4.5s.
  - Canvas 2D / CSS only, driven by `requestAnimationFrame` while playing; no timers or listeners left after it resolves; no network, no new dependencies.
  - Uses only the palette passed in and the bundled fonts `Press Start 2P` / `Departure Mono`. Respects `prefers-reduced-motion` (shortened static version, under 1s).
  - Tone: pixel crystal forming out of blue sparks, a hint of Final Fantasy menu / victory-fanfare feel and a boom-bap beat (90 BPM, a visual pulse on each beat); ends by revealing the shell prompt (fade out of the overlay), title "TERMATI" in Press Start 2P.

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
