import { invoke } from "@tauri-apps/api/core";

export interface Scroll {
  name: string;
  commands: string[];
}

type Kind = "action" | "scroll" | "history";

interface Entry {
  kind: Kind;
  id: string;
  label: string;
  hint: string;
  run: () => void | Promise<void>;
}

export interface SpellbookHost {
  panel: HTMLElement;
  runInShell: (cmd: string) => void;
  runScroll: (commands: string[]) => void;
  getMusicOn: () => boolean;
  setMusicOn: (on: boolean) => void;
  actions: {
    newTab: () => void;
    closePane: () => void;
    splitRow: () => void;
    splitCol: () => void;
    crystals: () => void;
    bestiary: () => void;
    gates: () => void;
    summon: () => void;
    settings: () => void;
    hide: () => void;
  };
  onClose: () => void;
}

export interface Spellbook {
  readonly isOpen: boolean;
  readonly inputFocused: boolean;
  toggle(): void;
  close(): void;
  handleKey(e: KeyboardEvent): boolean;
  /** Prepend a command the user just ran this session. */
  remember(cmd: string): void;
}

export function isSpellbookShortcut(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === "k" || e.key === "K");
}

function fuzzy(hay: string, needle: string): boolean {
  if (!needle) return true;
  const h = hay.toLowerCase();
  const n = needle.toLowerCase();
  if (h.includes(n)) return true;
  let i = 0;
  for (const ch of h) {
    if (ch === n[i]) i += 1;
    if (i >= n.length) return true;
  }
  return false;
}

export function createSpellbook(host: SpellbookHost): Spellbook {
  let root: HTMLElement | undefined;
  let filterEl: HTMLInputElement | undefined;
  let listEl: HTMLElement | undefined;
  let open = false;
  let index = 0;
  let entries: Entry[] = [];
  const sessionHistory: string[] = [];

  const remember = (cmd: string) => {
    const c = cmd.replace(/\n+$/, "").trim();
    if (!c || c.length > 500) return;
    const i = sessionHistory.indexOf(c);
    if (i >= 0) sessionHistory.splice(i, 1);
    sessionHistory.unshift(c);
    if (sessionHistory.length > 80) sessionHistory.length = 80;
  };

  const close = () => {
    if (!open) return;
    open = false;
    root?.setAttribute("hidden", "");
    filterEl?.blur();
    host.onClose();
  };

  const paint = () => {
    if (!listEl) return;
    listEl.replaceChildren();
    entries.forEach((entry, i) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "spell-row" + (i === index ? " is-selected" : "");
      row.innerHTML =
        '<span class="spell-kind"></span><span class="spell-label"></span><span class="spell-hint"></span>';
      row.querySelector(".spell-kind")!.textContent =
        entry.kind === "action" ? "ACT" : entry.kind === "scroll" ? "SCR" : "HX";
      row.querySelector(".spell-label")!.textContent = entry.label;
      row.querySelector(".spell-hint")!.textContent = entry.hint;
      row.addEventListener("mouseenter", () => {
        index = i;
        paint();
      });
      row.addEventListener("click", () => void activate(i));
      listEl!.appendChild(row);
    });
    const sel = listEl.children[index] as HTMLElement | undefined;
    sel?.scrollIntoView({ block: "nearest" });
  };

  const activate = async (i: number) => {
    const entry = entries[i];
    if (!entry) return;
    close();
    await entry.run();
  };

  const build = async () => {
    const q = filterEl?.value.trim() ?? "";
    const actDefs: Entry[] = [
      {
        kind: "action",
        id: "new-tab",
        label: "New tab",
        hint: "Cmd+T",
        run: () => host.actions.newTab(),
      },
      {
        kind: "action",
        id: "close",
        label: "Close pane",
        hint: "Cmd+W",
        run: () => host.actions.closePane(),
      },
      {
        kind: "action",
        id: "split-row",
        label: "Split side by side",
        hint: "Cmd+D",
        run: () => host.actions.splitRow(),
      },
      {
        kind: "action",
        id: "split-col",
        label: "Split stacked",
        hint: "Cmd+Shift+D",
        run: () => host.actions.splitCol(),
      },
      {
        kind: "action",
        id: "crystals",
        label: "Crystals",
        hint: "Cmd+Shift+C",
        run: () => host.actions.crystals(),
      },
      {
        kind: "action",
        id: "bestiary",
        label: "Bestiary",
        hint: "Cmd+B",
        run: () => host.actions.bestiary(),
      },
      {
        kind: "action",
        id: "gates",
        label: "Gates",
        hint: "Cmd+G",
        run: () => host.actions.gates(),
      },
      {
        kind: "action",
        id: "summon",
        label: "Summon",
        hint: "Cmd+Shift+S",
        run: () => host.actions.summon(),
      },
      {
        kind: "action",
        id: "settings",
        label: "Save Point",
        hint: "Cmd+,",
        run: () => host.actions.settings(),
      },
      {
        kind: "action",
        id: "music",
        label: host.getMusicOn() ? "Music mode off" : "Music mode on",
        hint: "beat bed",
        run: () => host.setMusicOn(!host.getMusicOn()),
      },
      {
        kind: "action",
        id: "hide",
        label: "Hide Termati",
        hint: "Esc Esc",
        run: () => host.actions.hide(),
      },
    ];
    const acts = actDefs.filter((a) =>
      fuzzy(`${a.label} ${a.hint} ${a.id}`, q),
    );

    let scrolls: Entry[] = [];
    try {
      const rows = await invoke<Scroll[]>("list_scrolls");
      scrolls = rows
        .filter((s) => fuzzy(`${s.name} ${s.commands.join(" ")}`, q))
        .map((s) => ({
          kind: "scroll" as const,
          id: `scroll:${s.name}`,
          label: s.name,
          hint: s.commands.join(" · "),
          run: () => host.runScroll(s.commands),
        }));
    } catch (err) {
      console.warn("list_scrolls failed", err);
    }

    let history: Entry[] = [];
    try {
      const fromDisk = await invoke<string[]>("list_history", {
        query: q || null,
        limit: 60,
      });
      const merged: string[] = [];
      const seen = new Set<string>();
      for (const c of [...sessionHistory, ...fromDisk]) {
        if (seen.has(c)) continue;
        if (q && !fuzzy(c, q)) continue;
        seen.add(c);
        merged.push(c);
        if (merged.length >= 60) break;
      }
      history = merged.map((c, i) => ({
        kind: "history" as const,
        id: `hx:${i}`,
        label: c.length > 48 ? c.slice(0, 47) + "…" : c,
        hint: "run",
        run: () => host.runInShell(c),
      }));
    } catch (err) {
      console.warn("list_history failed", err);
    }

    entries = [...acts, ...scrolls, ...history];
    index = Math.min(index, Math.max(0, entries.length - 1));
    paint();
  };

  const ensure = () => {
    if (root) return;
    root = document.createElement("div");
    root.id = "spellbook";
    root.className = "side-panel";
    root.setAttribute("hidden", "");
    root.innerHTML = `
      <div class="side-panel-window spellbook-window" role="dialog" aria-label="Spellbook">
        <header>
          <span class="title">SPELLBOOK</span>
          <span class="hint">Cmd+K · Esc</span>
        </header>
        <input class="side-filter" type="text" spellcheck="false" placeholder="cast a spell…" autocomplete="off" />
        <div class="spell-list" role="listbox"></div>
      </div>
    `;
    filterEl = root.querySelector(".side-filter") as HTMLInputElement;
    listEl = root.querySelector(".spell-list") as HTMLElement;
    filterEl.addEventListener("input", () => {
      index = 0;
      void build();
    });
    root.addEventListener("mousedown", (e) => {
      if (e.target === root) close();
    });
    host.panel.appendChild(root);
  };

  const openBook = () => {
    ensure();
    open = true;
    root!.removeAttribute("hidden");
    if (filterEl) {
      filterEl.value = "";
      filterEl.focus();
    }
    index = 0;
    void build();
  };

  return {
    get isOpen() {
      return open;
    },
    get inputFocused() {
      return open && document.activeElement === filterEl;
    },
    toggle() {
      if (open) close();
      else openBook();
    },
    close,
    remember,
    handleKey(e: KeyboardEvent): boolean {
      if (!open || e.type !== "keydown") return false;
      if (e.key === "Escape") {
        close();
        return true;
      }
      if (e.key === "ArrowDown") {
        index = Math.min(entries.length - 1, index + 1);
        paint();
        return true;
      }
      if (e.key === "ArrowUp") {
        index = Math.max(0, index - 1);
        paint();
        return true;
      }
      if (e.key === "Enter") {
        void activate(index);
        return true;
      }
      return false;
    },
  };
}
