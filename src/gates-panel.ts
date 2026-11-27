import { invoke } from "@tauri-apps/api/core";

export interface GateRow {
  port: number;
  proto: string;
  pid: number | null;
  process: string | null;
  addr: string;
}

export interface GatesPanel {
  readonly isOpen: boolean;
  toggle(): void;
  close(): void;
  /** Returns true when the key was consumed (caller should preventDefault). */
  handleKey(e: KeyboardEvent): boolean;
}

export function isGatesShortcut(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === "g" || e.key === "G");
}

export function createGates(panel: HTMLElement, onClose: () => void): GatesPanel {
  let root: HTMLElement | undefined;
  let listEl: HTMLElement | undefined;
  let open = false;
  let rows: GateRow[] = [];
  let index = 0;

  const render = () => {
    if (!listEl) return;
    listEl.replaceChildren();
    rows.forEach((row, i) => {
      const el = document.createElement("div");
      el.className = "plist-row" + (i === index ? " is-selected" : "");
      el.innerHTML = `<span class="pid">:${row.port}</span><span class="name">${escapeHtml(row.process ?? "—")} <em>${escapeHtml(row.addr)}</em></span><span class="cpu">${row.proto}</span><span class="mem">${row.pid ?? "—"}</span>`;
      el.addEventListener("click", () => {
        index = i;
        render();
      });
      el.addEventListener("dblclick", () => void killSelected());
      listEl!.appendChild(el);
      if (i === index) el.scrollIntoView({ block: "nearest" });
    });
  };

  const reload = async () => {
    try {
      rows = await invoke<GateRow[]>("list_gates");
      index = Math.min(index, Math.max(0, rows.length - 1));
      render();
    } catch (err) {
      console.warn("list_gates failed", err);
    }
  };

  const killSelected = async () => {
    const row = rows[index];
    if (!row?.pid) return;
    try {
      await invoke("kill_gate", { pid: row.pid });
      await reload();
    } catch (err) {
      console.warn("kill_gate failed", err);
    }
  };

  const build = () => {
    root = document.createElement("div");
    root.className = "side-panel";
    root.innerHTML = `
      <div class="side-panel-window" role="dialog" aria-label="Gates">
        <header><span class="title">GATES</span><span class="hint">⌘G toggle  ESC close  ⏎ close gate</span></header>
        <div class="plist-head"><span>PORT</span><span>PROCESS / ADDR</span><span>PROTO</span><span>PID</span></div>
        <div class="plist"></div>
      </div>`;
    listEl = root.querySelector(".plist") as HTMLElement;
    root.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).closest(".plist-row") || (e.target as HTMLElement).closest(".plist")) {
        e.preventDefault();
      }
    });
    panel.appendChild(root);
  };

  const api: GatesPanel = {
    get isOpen() {
      return open;
    },
    toggle() {
      if (open) api.close();
      else {
        open = true;
        if (!root) build();
        root!.hidden = false;
        index = 0;
        void reload();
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
      if (e.key === "ArrowDown" || e.key === "j") {
        index = Math.min(rows.length - 1, index + 1);
        render();
        return true;
      }
      if (e.key === "ArrowUp" || e.key === "k") {
        index = Math.max(0, index - 1);
        render();
        return true;
      }
      if (e.key === "Enter") {
        void killSelected();
        return true;
      }
      if (e.key === "r") {
        void reload();
        return true;
      }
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
