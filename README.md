# Termati

Quake-style dropdown terminal for macOS — Crystal Blue / Final Fantasy menu aesthetic.

Press a global hotkey (default **F12**) and Termati slides down from the top of the screen.

## Features

- Real login shell via PTY (`zsh` by default)
- Tabs & splits, dynamic tab titles from cwd / running command
- **Crystals** — themes + optional CRT (`Cmd+Shift+C`)
- **HUD** — CPU, RAM, battery, path, git, Python env
- **Bestiary** / **Gates** — processes & listening ports (`Cmd+B` / `Cmd+G`)
- **Summon** — local Ollama or Gemini (`Cmd+Shift+S`)
- **Spellbook** — command palette, Scrolls (workflows), shell history (`Cmd+K`)
- Optional boom-bap **music mode** (`music_mode` in Save Point)

## Requirements

- macOS
- [Rust](https://rustup.rs/) (stable)
- Node.js 20+
- Xcode Command Line Tools

## Develop

```bash
npm install
. "$HOME/.cargo/env"
npm run tauri -- dev
```

## Release build

```bash
export CARGO_TARGET_DIR="$PWD/src-tauri/target"
. "$HOME/.cargo/env"
npm run tauri -- build
```

App bundle: `src-tauri/target/release/bundle/macos/Termati.app`

## Save Point

Config lives at `~/.config/termati/config.toml` (created with defaults on first launch).

Workflows (Scrolls): `~/.config/termati/workflows.toml`

Gemini API key (Summon): macOS Keychain, service `termati` / account `gemini` — never written to disk config.

## Docs for contributors

- [`AGENTS.md`](AGENTS.md) — stack, ownership, performance targets, identity
- [`docs/contracts.md`](docs/contracts.md) — Rust ↔ UI IPC contracts

## License

All rights reserved for now (add a license file when you decide to open-source).
