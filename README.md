<p align="center">
  <img src="src-tauri/icons/128x128.png" alt="Termati" width="96" height="96">
</p>

<h1 align="center">Termati</h1>

<p align="center">
  <strong>Quake-style dropdown terminal for macOS</strong><br>
  Crystal Blue aesthetic · Final Fantasy menus · one hotkey away
</p>

<p align="center">
  <a href="https://github.com/borismnq/termati/releases/latest"><img src="https://img.shields.io/github/v/release/borismnq/termati?style=flat-square&color=3b82f6" alt="Release"></a>
  <img src="https://img.shields.io/badge/platform-macOS-black?style=flat-square" alt="macOS">
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri 2">
  <img src="https://img.shields.io/badge/Rust-%23000000.svg?style=flat-square&logo=rust&logoColor=white" alt="Rust">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#features">Features</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="#configuration">Config</a> ·
  <a href="#develop">Develop</a>
</p>

---

<p align="center">
  <img src="docs/screenshots/intro.png" alt="Termati boot intro — Crystal Shell // 90 BPM" width="860">
</p>

Press a global hotkey (default **F12**) and Termati slides down from the top of the screen. Press it again and it’s gone. Real login shell, tabs, splits, and a themed HUD — without the weight of Electron.

Built with **Tauri 2** + **Rust** + vanilla TypeScript and `@xterm/xterm`. Tuned for sub-80 MB RAM with one session and a visible window within ~50 ms of the hotkey.

---

## Features

| | |
| --- | --- |
| **Dropdown shell** | Global hotkey, full-width panel, hide on focus loss or hotkey again. Menu-bar tray for Show / Hide / Quit — no Dock icon. |
| **Real PTY** | Login shell (`zsh` by default), truecolor, UTF-8 streaming. Tabs and splits with titles from cwd / running command. |
| **Crystals** | Themes: Crystal Blue, Midnight Moogle, Boom Bap, Matrix. Optional CRT scanlines. `Cmd+Shift+C` |
| **HUD** | Live CPU, RAM, battery, path, git branch, and Python env — Final Fantasy–style panels. |
| **Bestiary** | Process browser: inspect and manage what’s running. `Cmd+B` |
| **Gates** | Listening ports at a glance. `Cmd+G` |
| **Summon** | In-terminal AI: answer, explain output, or run shell. Ollama locally, or Gemini via Keychain. `Cmd+Shift+S` |
| **Spellbook** | Command palette: actions, Scrolls (workflows), shell history. `Cmd+K` |
| **Save Point** | In-app settings for every config field: window, terminal, appearance, hotkey, Summon. `Cmd+,` |
| **Beat & music** | Cursor blinks on the beat (`beat_bpm`, default 90). Optional boom-bap bed when `music_mode` is on. |
| **Intros** | Boot Sequence (default), Awakening, or Beat — `once` / `always` / `never`. |

<p align="center">
  <img src="docs/screenshots/terminal.png" alt="Termati Crystal Blue terminal" width="860">
</p>

---

## Install

### Prebuilt (recommended)

Download the latest `.zip` from [Releases](https://github.com/borismnq/termati/releases/latest), or:

```bash
gh release download -R borismnq/termati -p 'Termati-macos-*.zip' --clobber
unzip Termati-macos-*.zip
xattr -dr com.apple.quarantine Termati.app
# drag Termati.app → /Applications
```

With curl (pin a tag):

```bash
curl -fsSL -o Termati-macos.zip \
  "https://github.com/borismnq/termati/releases/download/v0.1.0/Termati-macos-v0.1.0.zip"
unzip Termati-macos.zip
xattr -dr com.apple.quarantine Termati.app
```

> Builds may not be notarized yet. On first open: **System Settings → Privacy & Security → Open Anyway**.

### From source

**Requirements:** macOS · [Rust](https://rustup.rs/) (stable) · Node.js 20+ · Xcode Command Line Tools

```bash
git clone https://github.com/borismnq/termati.git
cd termati
npm install
. "$HOME/.cargo/env"
npm run tauri -- build
```

App bundle: `src-tauri/target/release/bundle/macos/Termati.app`

---

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `F12` (configurable) | Show / hide Termati |
| `Cmd+T` | New tab |
| `Cmd+W` | Close pane |
| `Cmd+D` | Split side by side |
| `Cmd+Shift+D` | Split stacked |
| `Cmd+K` | Spellbook (palette) |
| `Cmd+,` | Save Point (settings) |
| `Cmd+Shift+C` | Crystals (themes + CRT) |
| `Cmd+B` | Bestiary (processes) |
| `Cmd+G` | Gates (ports) |
| `Cmd+Shift+S` | Summon (AI) |

---

## Configuration

Save Point lives at `~/.config/termati/config.toml` (created with defaults on first launch). Edit it in-app with `Cmd+,` — the file stays the source of truth and comments are preserved:

```toml
# Termati - Save Point
hotkey = "F12"
height_percent = 45
font_size = 16
opacity = 0.96
beat_bpm = 90
renderer = "dom"          # "dom" | "webgl"
theme = "crystal-blue"    # crystal-blue | midnight-moogle | boom-bap | matrix
intro = "always"          # once | always | never
intro_style = "boot"      # awakening | boot | beat
crt = false
summon_provider = "ollama"
summon_model = "gemma2:2b"
music_mode = false
```

| Path | Purpose |
| --- | --- |
| `~/.config/termati/config.toml` | Save Point (settings) |
| `~/.config/termati/workflows.toml` | Scrolls (workflows) |
| Keychain `termati` / `gemini` | Gemini API key for Summon — never written to disk |

---

## Develop

```bash
npm install
. "$HOME/.cargo/env"
npm run tauri -- dev
```

Typecheck / Rust check:

```bash
npm run typecheck
. "$HOME/.cargo/env" && (cd src-tauri && cargo check)
```

### Release

```bash
./scripts/release.sh              # version from package.json → v0.1.0
./scripts/release.sh v0.2.0       # explicit tag
./scripts/release.sh --skip-build # reuse existing .app
```

### Stack

| Layer | Tech |
| --- | --- |
| Shell / window | Rust, Tauri 2, `portable-pty`, global shortcut plugin |
| UI | Vite, vanilla TypeScript, `@xterm/xterm` (+ WebGL / Fit addons) |
| Fonts | Departure Mono (terminal), Press Start 2P (UI) — bundled, no CDN |

### Docs for contributors

- [`AGENTS.md`](AGENTS.md) — stack, ownership, performance targets, identity
- [`docs/contracts.md`](docs/contracts.md) — Rust ↔ UI IPC contracts

---

## Vocabulary

Termati speaks in themed terms on purpose:

| Term | Meaning |
| --- | --- |
| **Crystals** | Themes |
| **Save Point** | Config |
| **Spellbook** | Command palette |
| **Scrolls** | Workflows |
| **Bestiary** | Processes |
| **Gates** | Listening ports |
| **Summon** | AI assistant |

---

## License

All rights reserved for now. A license file will be added when the project is formally open-sourced.
