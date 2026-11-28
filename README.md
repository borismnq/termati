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

## Install (prebuilt)

Requires a published [GitHub Release](https://github.com/borismnq/termati/releases):

```bash
gh release download -R borismnq/termati -p 'Termati-macos-*.zip' --clobber
unzip Termati-macos-*.zip
xattr -dr com.apple.quarantine Termati.app
# then drag Termati.app to /Applications
```

Or with curl (pin a tag, e.g. `v0.1.0`):

```bash
curl -fsSL -L -o Termati-macos.zip \
  "https://github.com/borismnq/termati/releases/download/v0.1.0/Termati-macos-v0.1.0.zip"
unzip Termati-macos.zip
```

## Release build

Local only:

```bash
export CARGO_TARGET_DIR="$PWD/src-tauri/target"
. "$HOME/.cargo/env"
npm run tauri -- build
```

App bundle: `src-tauri/target/release/bundle/macos/Termati.app`

Publish a GitHub Release (build → zip → upload):

```bash
./scripts/release.sh          # uses version from package.json → v0.1.0
./scripts/release.sh v0.2.0   # explicit tag
./scripts/release.sh --skip-build  # reuse existing .app
```

## Save Point

Config lives at `~/.config/termati/config.toml` (created with defaults on first launch).

Workflows (Scrolls): `~/.config/termati/workflows.toml`

Gemini API key (Summon): macOS Keychain, service `termati` / account `gemini` — never written to disk config.

## Docs for contributors

- [`AGENTS.md`](AGENTS.md) — stack, ownership, performance targets, identity
- [`docs/contracts.md`](docs/contracts.md) — Rust ↔ UI IPC contracts

## License

All rights reserved for now (add a license file when you decide to open-source).
