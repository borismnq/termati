import "@xterm/xterm/css/xterm.css";
import "./style.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { loadConfig } from "./config";
import { applyCrystal, resolveCrystal, themes } from "./themes";
import { createMenu, isMenuShortcut } from "./menu";
import { playIntro } from "./intro";
import { createBeat } from "./beat";
import { PtySession, type PtyExit } from "./pty";

const DOUBLE_ESC_MS = 300;
const RESIZE_DEBOUNCE_MS = 30;

async function loadWebgl(term: Terminal): Promise<void> {
  try {
    const { WebglAddon } = await import("@xterm/addon-webgl");
    const webgl = new WebglAddon();
    webgl.onContextLoss(() => webgl.dispose());
    term.loadAddon(webgl);
  } catch (err) {
    console.warn("WebGL unavailable, using the DOM renderer", err);
  }
}

async function boot(): Promise<void> {
  const panel = document.getElementById("panel")!;
  const container = document.getElementById("terminal")!;

  const [config] = await Promise.all([
    loadConfig(),
    document.fonts.load('15px "Departure Mono"').catch(() => []),
  ]);
  panel.style.setProperty("--opacity", String(config.opacity));

  const term = new Terminal({
    fontFamily: '"Departure Mono", monospace',
    fontSize: config.font_size,
    lineHeight: 1.15,
    allowTransparency: true,
    cursorStyle: "block",
    cursorBlink: false,
    scrollback: 2000,
    macOptionIsMeta: true,
  });

  let crystalId = resolveCrystal(config.theme);
  let crt = config.crt;
  panel.classList.toggle("crt-on", crt);

  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(container);
  if (config.renderer === "webgl") void loadWebgl(term);
  fit.fit();

  const session = new PtySession(term);
  const beat = createBeat(term, config.beat_bpm, () => themes[crystalId]);
  const setCrystal = (id: string) => {
    crystalId = resolveCrystal(id);
    applyCrystal(panel, themes[crystalId], term);
    beat.reset();
  };
  setCrystal(crystalId);

  let introActive = false;
  const menu = createMenu({
    panel,
    getCrystalId: () => crystalId,
    setCrystal,
    getCrt: () => crt,
    setCrt: (on) => {
      crt = on;
      panel.classList.toggle("crt-on", on);
    },
    onClose: () => term.focus(),
  });

  let lastEsc = 0;
  term.attachCustomKeyEventHandler((e) => {
    if (introActive) return false;
    if (menu.isOpen) {
      menu.handleKey(e);
      return false;
    }
    if (e.type !== "keydown") return true;
    if (isMenuShortcut(e)) {
      e.preventDefault();
      menu.toggle();
      return false;
    }
    beat.kick();
    if (e.key === "Escape" && !e.repeat) {
      if (e.timeStamp - lastEsc < DOUBLE_ESC_MS) {
        lastEsc = 0;
        void invoke("hide_window");
        return false;
      }
      lastEsc = e.timeStamp;
    }
    return true;
  });

  term.onData((data) => {
    if (!introActive && !menu.isOpen) session.write(data);
  });

  let resizeTimer: number | undefined;
  const scheduleFit = () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      requestAnimationFrame(() => {
        const { cols, rows } = term;
        fit.fit();
        if (term.cols !== cols || term.rows !== rows) {
          void session.resize(term.cols, term.rows);
        }
      });
    }, RESIZE_DEBOUNCE_MS);
  };
  new ResizeObserver(scheduleFit).observe(container);

  let shown = false;
  let onFirstShown: () => void = () => {};
  const firstShown = new Promise<void>((resolve) => (onFirstShown = resolve));
  let introAbort: AbortController | null = null;

  const show = () => {
    shown = true;
    onFirstShown();
    panel.classList.remove("is-shown");
    void panel.offsetWidth;
    panel.classList.add("is-shown");
    term.focus();
    beat.start();
  };

  await Promise.all([
    listen("termati://shown", show),
    listen("termati://hidden", () => {
      panel.classList.remove("is-shown");
      menu.cancel();
      beat.stop();
      introAbort?.abort();
    }),
    listen<PtyExit>("termati://pty-exit", ({ payload }) => {
      if (payload.id !== session.currentId) return;
      term.write("\r\n\x1b[2;38;2;91;107;153m[ the party has fallen... respawning ]\x1b[0m\r\n");
      void session.spawn();
    }),
  ]);

  // First launch / --show can emit termati://shown before the webview has subscribed.
  // Ask Rust to re-emit if already visible, and also sync from the live window API.
  await invoke("frontend_ready").catch(() => undefined);
  if (!shown && (await getCurrentWindow().isVisible().catch(() => false))) {
    show();
  }

  await session.spawn();

  const shouldPlayIntro = await invoke<boolean>("intro_should_play").catch(() => false);
  if (!shouldPlayIntro) {
    if (document.hasFocus() || shown) {
      term.focus();
      beat.start();
    }
    return;
  }

  // Wait for show (event or the visibility catch-up above).
  if (!shown) await firstShown;

  introActive = true;
  introAbort = new AbortController();
  try {
    const { bg, surface, accent, cyan, ice, fg, muted } = themes[crystalId].palette;
    await playIntro(
      panel,
      { bg, surface, accent, cyan, ice, fg, muted },
      config.intro_style,
      introAbort.signal,
    );
    if (!introAbort.signal.aborted) {
      await invoke("mark_intro_seen").catch(() => undefined);
    }
  } catch (err) {
    console.warn("intro failed", err);
  } finally {
    introAbort = null;
    introActive = false;
    term.focus();
  }
}

void boot();
