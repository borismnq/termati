import { invoke } from "@tauri-apps/api/core";

export interface ProcessRow {
  pid: number;
  name: string;
  cpu_pct: number;
  mem_bytes: number;
  user: string | null;
}

export interface BestiaryPanel {
  readonly isOpen: boolean;
  /** True when the search field owns keyboard focus (typing must pass through). */
  readonly filterFocused: boolean;
  toggle(): void;
  close(): void;
  /** Returns true when the key was consumed (caller should preventDefault). */
  handleKey(e: KeyboardEvent): boolean;
}

function fmtMem(n: number): string {
  if (n >= 1 << 30) return `${(n / (1 << 30)).toFixed(1)}G`;
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(0)}M`;
  return `${Math.round(n / 1024)}K`;
}

export function isBestiaryShortcut(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === "b" || e.key === "B");
}

export function createBestiary(panel: HTMLElement, onClose: () => void): BestiaryPanel {
  let root: HTMLElement | undefined;
  let listEl: HTMLElement | undefined;
  let filterEl: HTMLInputElement | undefined;
  let open = false;
  let rows: ProcessRow[] = [];
  let index = 0;
  let query = "";

  const render = () => {
    if (!listEl) return;
    listEl.replaceChildren();
    rows.forEach((row, i) => {
      const el = document.createElement("div");
      el.className = "plist-row" + (i === index ? " is-selected" : "");
      el.innerHTML = `<span class="pid">${row.pid}</span><span class="name">${escapeHtml(row.name)}</span><span class="cpu">${row.cpu_pct.toFixed(0)}%</span><span class="mem">${fmtMem(row.mem_bytes)}</span>`;
      el.addEventListener("click", () => {
        index = i;
        render();
      });
      el.addEventListener("dblclick", () => void killSelected(false));
      listEl!.appendChild(el);
      if (i === index) el.scrollIntoView({ block: "nearest" });
    });
  };

  const reload = async () => {
    try {
      rows = await invoke<ProcessRow[]>("list_processes", {
        query: query || null,
      });
      index = Math.min(index, Math.max(0, rows.length - 1));
      render();
    } catch (err) {
      console.warn("list_processes failed", err);
    }
  };

  const killSelected = async (force: boolean) => {
    const row = rows[index];
    if (!row) return;
    try {
      await invoke("kill_process", { pid: row.pid, force });
      await reload();
    } catch (err) {
      console.warn("kill_process failed", err);
    }
  };

  const build = () => {
    root = document.createElement("div");
    root.className = "side-panel";
    root.innerHTML = `
      <div class="side-panel-window" role="dialog" aria-label="Bestiary">
        <header><span class="title">BESTIARY</span><span class="hint">⌘B toggle  ESC close  ⏎/K kill  ⇧K force</span></header>
        <input class="side-filter" type="search" placeholder="search processes…" spellcheck="false" autocomplete="off" />
        <div class="plist-head"><span>PID</span><span>NAME</span><span>CPU</span><span>MEM</span></div>
        <div class="plist"></div>
      </div>`;
    filterEl = root.querySelector(".side-filter") as HTMLInputElement;
    listEl = root.querySelector(".plist") as HTMLElement;
    filterEl.addEventListener("input", () => {
      query = filterEl!.value.trim();
      void reload();
    });
    // Clicks on the list select a row without stealing the next key into the shell.
    root.addEventListener("mousedown", (e) => {
      const t = e.target as HTMLElement;
      if (t === filterEl || filterEl?.contains(t)) return;
      if (t.closest(".plist-row") || t.closest(".plist")) {
        e.preventDefault();
        filterEl?.blur();
      }
    });
    panel.appendChild(root);
  };

  const api: BestiaryPanel = {
    get isOpen() {
      return open;
    },
    get filterFocused() {
      return open && document.activeElement === filterEl;
    },
    toggle() {
      if (open) api.close();
      else {
        open = true;
        if (!root) build();
        root!.hidden = false;
        index = 0;
        query = "";
        if (filterEl) filterEl.value = "";
        void reload();
        requestAnimationFrame(() => filterEl?.focus());
      }
    },
    close() {
      if (!open) return;
      open = false;
      if (root) root.hidden = true;
      onClose();
    },
    handleKey(e: KeyboardEvent) {
      if (e.type !== "keydown") return false;
      if (e.key === "Escape") {
        api.close();
        return true;
      }
      if (document.activeElement === filterEl) {
        if (e.key === "ArrowDown") {
          filterEl?.blur();
          index = 0;
          render();
          return true;
        }
        if (e.key === "ArrowUp" || e.key === "Enter") return true;
        // Letters / backspace / etc. must reach the search field.
        return false;
      }
      if (e.key === "ArrowDown" || e.key === "j") {
        index = Math.min(rows.length - 1, index + 1);
        render();
        return true;
      }
      if (e.key === "ArrowUp") {
        index = Math.max(0, index - 1);
        render();
        return true;
      }
      if (e.key === "K") {
        void killSelected(true);
        return true;
      }
      if (e.key === "k" || e.key === "Enter") {
        void killSelected(false);
        return true;
      }
      if (e.key === "/" || e.key === "f") {
        filterEl?.focus();
        return true;
      }
      // Swallow leftover keys so they never hit the shell.
      return true;
    },
  };
  return api;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
