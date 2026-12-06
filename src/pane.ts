import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { invoke } from "@tauri-apps/api/core";
import { PtySession } from "./pty";
import { openExternalUrl } from "./open-url";
import type { Crystal } from "./themes";

let paneSeq = 1;

export class TerminalPane {
  readonly id = paneSeq++;
  readonly el: HTMLElement;
  readonly term: Terminal;
  readonly session: PtySession;
  /** Last OSC 0/2 title from the shell/app, if any. */
  oscTitle: string | null = null;
  private readonly fit = new FitAddon();
  private resizeObs: ResizeObserver | null = null;
  private focused = false;
  private disposed = false;

  constructor(opts: {
    fontSize: number;
    renderer: "dom" | "webgl";
    onFocus: (pane: TerminalPane) => void;
    onDataKey?: () => void;
    onTitle?: (pane: TerminalPane, title: string) => void;
  }) {
    this.el = document.createElement("div");
    this.el.className = "pane";
    this.el.dataset.paneId = String(this.id);

    this.term = new Terminal({
      fontFamily: '"Departure Mono", monospace',
      fontSize: opts.fontSize,
      lineHeight: 1.15,
      allowTransparency: true,
      cursorStyle: "block",
      cursorBlink: false,
      scrollback: 2000,
      macOptionIsMeta: true,
    });
    this.term.loadAddon(this.fit);
    this.term.loadAddon(
      new WebLinksAddon((_event, uri) => openExternalUrl(uri)),
    );
    this.term.open(this.el);
    if (opts.renderer === "webgl") void this.loadWebgl();
    this.session = new PtySession(this.term);

    this.term.onData((data) => {
      if (!this.focused) return;
      opts.onDataKey?.();
      this.session.write(data);
    });

    this.term.onTitleChange((title) => {
      const cleaned = title.replace(/\s+/g, " ").trim();
      this.oscTitle = cleaned.length > 0 ? cleaned : null;
      if (this.oscTitle) opts.onTitle?.(this, this.oscTitle);
    });

    this.el.addEventListener("mousedown", () => opts.onFocus(this));

    let resizeTimer: number | undefined;
    this.resizeObs = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        requestAnimationFrame(() => this.fitAndResize());
      }, 30);
    });
    this.resizeObs.observe(this.el);
  }

  private async loadWebgl(): Promise<void> {
    try {
      const { WebglAddon } = await import("@xterm/addon-webgl");
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      this.term.loadAddon(webgl);
    } catch (err) {
      console.warn("WebGL unavailable", err);
    }
  }

  fitAndResize(): void {
    if (this.disposed) return;
    const { cols, rows } = this.term;
    this.fit.fit();
    if (this.term.cols !== cols || this.term.rows !== rows) {
      void this.session.resize(this.term.cols, this.term.rows);
    }
  }

  async spawn(): Promise<void> {
    this.oscTitle = null;
    this.fit.fit();
    await this.session.spawn();
  }

  focus(): void {
    this.focused = true;
    this.el.classList.add("is-focused");
    this.term.focus();
  }

  blur(): void {
    this.focused = false;
    this.el.classList.remove("is-focused");
  }

  applyTheme(crystal: Crystal): void {
    this.term.options.theme = crystal.xterm;
  }

  setFontSize(size: number): void {
    this.term.options.fontSize = size;
    this.fitAndResize();
  }

  async pid(): Promise<number | null> {
    const id = this.session.currentId;
    if (id === null) return null;
    try {
      return await invoke<number | null>("pty_pid", { id });
    } catch {
      return null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObs?.disconnect();
    const id = this.session.currentId;
    if (id !== null) void invoke("pty_kill", { id }).catch(() => {});
    this.term.dispose();
    this.el.remove();
  }
}
