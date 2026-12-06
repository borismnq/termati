# Termati contracts

The signatures below are registered in `src-tauri/src/lib.rs`.
Do not change names, argument names or types without the orchestrator.

## Config - `src-tauri/src/config.rs`

File: `~/.config/termati/config.toml` (literally `$HOME/.config/termati`, also on macOS). Created with defaults and comments if missing. Unknown or invalid fields fall back to defaults; a broken file must never crash the app.

```toml
# Termati - Save Point
hotkey = "F12"     # any accelerator accepted by tauri-plugin-global-shortcut, e.g. "F12", "Cmd+Shift+T"
height_percent = 45      # 20..=100, percent of the screen height
font_size = 16           # 8..=40
opacity = 0.96           # 0.3..=1.0, background opacity
# shell = "/bin/zsh"     # optional, defaults to $SHELL then /bin/zsh
beat_bpm = 90            # cursor blink tempo, 0 disables blinking
renderer = "dom"         # "dom" (lighter on RAM) or "webgl" (faster for heavy output, ~130MB more RAM)
theme = "crystal-blue"   # crystal-blue | midnight-moogle | boom-bap | matrix
intro = "always"         # "once" | "always" | "never"
intro_style = "boot"     # awakening (A) | boot (B, default) | beat (C); aliases a/b/c ok
crt = false              # scanline overlay
summon_provider = "ollama"   # ollama | gemini
summon_model = "gemma2:2b"   # ollama tag, or free Gemini Flash id e.g. gemini-3.8-flash
music_mode = false           # opt-in boom-bap bed under the cursor beat (Web Audio; off when hidden)
```

Rust:
```rust
pub struct Config {
  hotkey: String, height_percent: u8, font_size: u16, opacity: f32,
  shell: Option<String>, beat_bpm: u16, renderer: String,
  theme: String, intro: String, intro_style: String, crt: bool,
  summon_provider: String, summon_model: String,
  music_mode: bool,
}
pub struct ConfigState(pub Mutex<Config>);
pub fn load() -> Config;
pub fn intro_pending(cfg: &Config) -> bool;
#[tauri::command] fn get_config() -> Config;
#[tauri::command] fn save_config(config: Config) -> Result<Config, String>;
#[tauri::command] fn intro_should_play() -> bool;
#[tauri::command] fn mark_intro_seen() -> Result<(), String>;
#[tauri::command] fn set_theme(name: String) -> Result<(), String>;
#[tauri::command] fn set_crt(enabled: bool) -> Result<(), String>;
#[tauri::command] fn set_music_mode(enabled: bool) -> Result<(), String>;
```

- `intro`: invalid -> `"always"` (current default). `once` uses marker `~/.config/termati/.intro_seen`.
- `intro_style`: awakening|boot|beat (or a|b|c / crystal-awakening|boot-sequence|beat-opening); invalid -> `"boot"`.
- `save_config` is the settings UI path: validates/clamps every field, rewrites all managed lines in one atomic write (comments kept), updates `ConfigState`, re-registers the hotkey, resizes the visible dropdown, and syncs Summon provider/model. Invalid hotkey -> `Err` and nothing is written. Returns the sanitized config.
- `set_theme` / `set_crt` / `set_music_mode` rewrite only that line in config.toml (create from defaults if missing) and sync `ConfigState`.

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

## Phase 3 - Tabs and splits (UI-led)

Tabs and splits are managed entirely in the UI. Each pane owns one PTY via existing `pty_*` commands.

Shortcuts (meta = Cmd on macOS):
| Shortcut | Action |
| --- | --- |
| Cmd+T | New tab |
| Cmd+W | Close focused pane (or tab if last pane) |
| Cmd+1..9 | Focus tab N |
| Cmd+D | Split focused pane vertically (side by side) |
| Cmd+Shift+D | Split focused pane horizontally (stacked) |
| Cmd+[ / Cmd+] | Focus previous / next pane when a tab is split (`[` `]` = bracket keys next to P) |
| Ctrl+Tab | Next tab |

- Tab bar at the top (FF menu style). Titles track what each tab is doing: OSC window title when the shell/app sets one, else the foreground command, else the cwd folder name (not static `shell N`).
- Inactive panes keep their PTY alive; only the focused pane receives keys and the beat cursor.
- On `termati://pty-exit` for a pane's session id: respawn that pane's shell (same as Phase 1).

## Phase 4 - Status HUD

Rust module `src-tauri/src/status.rs` (crate `sysinfo`, macOS `pmset` for battery).

| Command | Returns |
| --- | --- |
| `get_hud` | `HudSnapshot` |
| `get_pane_activity` | `PaneActivity` — `{ label, kind: "command"|"cwd" }` for a pty shell pid |

```rust
struct HudSnapshot {
  cpu_pct: f32,           // 0..=100
  mem_used_bytes: u64,
  mem_total_bytes: u64,
  battery_pct: Option<u8>,
  battery_charging: Option<bool>,
  cwd: Option<String>,    // of the focused pty, if pid known
  git_branch: Option<String>,
  python_env: Option<String>, // VIRTUAL_ENV / CONDA_DEFAULT_ENV basename, or pyenv version
}
```

- UI shows a thin HUD under the workspace (HP/MP RPG vibe): CPU, RAM bar, battery, cwd truncated, git branch, python env, clock.
- Refresh only while the window is shown (interval ~1.5s). Stop all HUD timers on `termati://hidden`.
- `pty_spawn` stores the child pid; `get_hud` accepts optional `{ pid: number }` to resolve cwd (macOS: `proc_pidinfo` / fallback `lsof -a -p PID -d cwd`).

## Phase 5 - Bestiary (processes) and Gates (ports)

Rust modules `bestiary.rs`, `gates.rs`.

| Command | Args | Returns |
| --- | --- | --- |
| `list_processes` | `{ query?: string }` | `ProcessRow[]` |
| `kill_process` | `{ pid: number, force?: boolean }` | `void` |
| `list_gates` | none | `GateRow[]` |
| `kill_gate` | `{ pid: number }` | `void` (kills the owning process) |

```rust
struct ProcessRow { pid: u32, name: String, cpu_pct: f32, mem_bytes: u64, user: Option<String> }
struct GateRow { port: u16, proto: String, pid: Option<u32>, process: Option<String>, addr: String }
```

- Bestiary: Cmd+B toggles FF-style panel (type to search, list, Enter/k to kill, Esc close).
- Gates: Cmd+G toggles panel of listening TCP ports (from `lsof -nP -iTCP -sTCP:LISTEN` on macOS). Enter kills the process holding the gate.
- Panels pause HUD refresh while open; keys never reach the shell while a panel is open (except typing into Bestiary search).
- Bestiary, Gates, and Summon stay open across hide/show of the dropdown; Crystals menu still closes on hide.

## Phase 6 - Summon (AI)

Rust module `src-tauri/src/summon.rs`. HTTP via `ureq`. Gemini API key in macOS Keychain (`service=termati`, `account=gemini`); never written to config.toml.

Config (`~/.config/termati/config.toml`):
```toml
summon_provider = "ollama"     # "ollama" | "gemini"
summon_model = "gemma2:2b"     # ollama tag, or free Gemini Flash id e.g. "gemini-3.8-flash"
```

Free Gemini Flash models (generateContent, free tier):
`gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3-flash-preview`, `gemini-2.5-flash`,
`gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-2.5-flash-lite`.
Default Gemini model: `gemini-2.5-flash`. Thinking is disabled for speed. On 429/quota/not-found, Summon tries up to 2 free fallbacks (25s timeout each).

| Command | Args | Returns |
| --- | --- | --- |
| `summon_status` | none | `SummonStatus` |
| `summon_set_provider` | `{ provider, model? }` | `SummonStatus` |
| `summon_set_key` | `{ key }` | `void` (Keychain; Gemini) |
| `summon_clear_key` | none | `void` |
| `summon_ask` | `{ prompt, context? }` | `SummonReply` (smart: answer **or** command) |
| `summon_to_command` | `{ prompt, context? }` | `SummonCommand` (legacy; UI uses smart ask) |
| `summon_explain` | `{ output }` | `SummonReply` |

```rust
struct SummonStatus {
  provider: String, model: String,
  ready: bool,           // can make a request right now
  has_key: bool,         // Gemini key present in Keychain
  ollama_ok: bool,       // Ollama reachable on 127.0.0.1:11434
  tokens_in: u64, tokens_out: u64,  // session totals
  gemini_models: Vec<String>, // free Flash ids for the picker
}
struct SummonReply {
  kind: String,              // "answer" | "command"
  text: String,              // chat answer, or note when kind=command
  command: Option<String>,   // set when kind=command
  tokens_in: u32, tokens_out: u32, provider: String, model: String,
}
struct SummonCommand { command: String, note: String, tokens_in: u32, tokens_out: u32, provider: String, model: String }
```

- UI: `Cmd+Shift+S` toggles Summon (single prompt — no Ask/Cmd/Explain modes).
- Smart ask uses the last ~80 lines of the focused pane as context and decides intent:
  questions → answer; “explain this / why did it fail” → answer from context; shell tasks → run command.
- Empty prompt = explain latest terminal output.
- "RUN CMD" / `Cmd+Enter` re-runs the last suggested command; "PASTE" inserts without Enter.
- Default provider is Ollama (local, no key). Gemini needs `summon_set_key` once; pick a free Flash model in the panel.

## Phase 7 - Power user (Spellbook)

Themed names: **Spellbook** = command palette; **Scrolls** = saved workflows; **music mode** = opt-in beat bed.

### Spellbook UI (`Cmd+K`)

Fuzzy-filterable palette (FF menu style). Sections:
1. **Actions** — new tab, close pane, split, Crystals, Bestiary, Gates, Summon, toggle music, hide.
2. **Scrolls** — named workflows from `~/.config/termati/workflows.toml`.
3. **History** — recent unique shell commands (zsh/bash history + session).

Enter runs the selection (actions invoke UI; scrolls/history write into the focused PTY with Enter). Esc closes. Does not stay open across hide/show (same as Crystals).

### Scrolls + history (Rust `src-tauri/src/power.rs`)

Workflows file (created with examples if missing):
```toml
[[scroll]]
name = "status"
commands = ["git status -sb", "pwd"]

[[scroll]]
name = "typecheck"
commands = ["npm run typecheck"]
```

| Command | Args | Returns |
| --- | --- | --- |
| `list_scrolls` | none | `Scroll[]` |
| `list_history` | `{ query?: string, limit?: number }` | `string[]` |
| `open_url` | `{ url }` | `void` (macOS `open`, http(s) only) |
| `set_music_mode` | `{ enabled: bool }` | `void` (Save Point line) |

```rust
struct Scroll { name: String, commands: Vec<String> }
```

- History reads `~/.zsh_history` (extended format) then `~/.bash_history`; newest-first, de-duped, max 200 returned. No write-back to the shell history file.
- Session-typed commands can be prepended by the UI before merge.

### Clickable links

`@xterm/addon-web-links` on every pane. Click opens the URL via `open` (macOS).

### Music mode

Config `music_mode` (default `false`). When on and the window is shown, a quiet Web Audio boom-bap bed follows `beat_bpm`. Stop on `termati://hidden`. Toggle from Spellbook or Crystals-adjacent action; persists via `set_music_mode`.

### Save Point (settings UI)

`Cmd+,` or the `SAVE` chrome button opens `src/settings-panel.ts`: a centered FF-style form for every Save Point field (window, terminal, appearance, ritual, Summon). `APPLY` calls `save_config`; the returned config is live-applied in the UI (opacity, font size, theme, CRT, beat BPM, music mode) while Rust applies the hotkey, height, and Summon state. Renderer and shell changes take effect on new tabs; intro changes on next launch. `CANCEL` / `Esc` restores the last saved values.

### Deferred (not in this phase)

Warp-style visual command blocks, Kitty inline images, SSH manager, plugin API, auto-update.
