import "@xterm/xterm/css/xterm.css";
import "./style.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { loadConfig } from "./config";
import { crystalBlue } from "./theme";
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
    theme: crystalBlue,
  });

  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(container);
  if (config.renderer === "webgl") void loadWebgl(term);
  fit.fit();

  const session = new PtySession(term);
  const beat = createBeat(term, config.beat_bpm);

  let lastEsc = 0;
  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== "keydown") return true;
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

  term.onData((data) => session.write(data));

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

  const show = () => {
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
      beat.stop();
    }),
    listen<PtyExit>("termati://pty-exit", ({ payload }) => {
      if (payload.id !== session.currentId) return;
      term.write("\r\n\x1b[2;38;2;91;107;153m[ the party has fallen... respawning ]\x1b[0m\r\n");
      void session.spawn();
    }),
  ]);

  await session.spawn();

  if (document.hasFocus()) {
    term.focus();
    beat.start();
  }
}

void boot();
