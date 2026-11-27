# Termati - agent guide

Termati is a Quake-style dropdown terminal for macOS: a global hotkey slides it down from the top of the screen.
Read `docs/contracts.md` before touching any code - it is the source of truth for the Rust <-> UI boundary.

## Stack
- Rust core: Tauri 2 (`src-tauri/`), `portable-pty` for the shell, `tauri-plugin-global-shortcut` for the hotkey.
- UI: Vite + vanilla TypeScript (no framework) + `@xterm/xterm` with `@xterm/addon-webgl` and `@xterm/addon-fit`.
- Run Rust tooling with `. "$HOME/.cargo/env"` first.

## File ownership
| Owner | Files |
| --- | --- |
| Orchestrator | `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `package.json`, `AGENTS.md`, `docs/` |
| Rust Core agent | `src-tauri/src/pty.rs`, `src-tauri/src/config.rs` |
| Window agent | `src-tauri/src/hotkey.rs`, `src-tauri/src/window.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/` |
| UI agent | `index.html`, `src/**` (TypeScript, CSS, fonts) |

Do not edit files you do not own. If you need a change in a shared file (for example a new crate), say so in your final summary instead.

## Performance targets (do not regress)
- RAM under 80MB with one session.
- Window visible within 50ms of the hotkey.
- Release `.app` binary under 10MB.
- No polling loops, no timers when hidden, no frameworks in the UI.

## Identity: "Crystal Blue"
- Background `#070b1a`, surface `#0d1530`, accent `#3b82f6`, cyan `#5cc8ff`, ice `#e0f2ff`, foreground `#c9d6ff`, muted `#5b6b99`.
- Panels use a Final Fantasy menu-style blue gradient (`#1e3a8a` to `#0b1640`) with a thin light pixel border.
- Terminal font: `Departure Mono`. Display/titles font: `Press Start 2P`. Both bundled under `src/assets/fonts/`, never loaded from the network.
- Cursor blinks on the beat (`beat_bpm` in config, default 90 - boom bap).
- Default Save Point: `hotkey = "F12"`, `intro = "always"`, `intro_style = "boot"` (Boot Sequence, holds on Start until Enter).
- Crystals menu: `Cmd+Shift+C`. Themes: crystal-blue, midnight-moogle, boom-bap, matrix. Optional CRT scanlines.
- Summon (AI): `Cmd+Shift+S`. Providers: Ollama (default) or Gemini (Keychain). One smart prompt (answer / explain output / run shell).
- Spellbook (palette): `Cmd+K` — actions, Scrolls (workflows), shell history. Music mode: opt-in beat bed (`music_mode` in Save Point).
- Themed vocabulary: processes = Bestiary, ports = Gates, AI = Summon, themes = Crystals, config = Save Point, palette = Spellbook, workflows = Scrolls.

## Conventions
- Rust: `cargo fmt`, no `unwrap()` on user/IO data in commands - return `Result<_, String>`.
- TypeScript: strict mode, `npm run typecheck` must pass.
- Comments only for constraints the code cannot express.

## Definition of done
- `cargo check` in `src-tauri/` and `npm run typecheck` both clean.
- A short summary of what changed and anything the orchestrator must do.
