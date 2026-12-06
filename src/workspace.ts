import { invoke } from "@tauri-apps/api/core";
import { TerminalPane } from "./pane";
import type { Crystal } from "./themes";

export type SplitDir = "row" | "col";

type Leaf = { kind: "leaf"; pane: TerminalPane };
type Branch = {
  kind: "split";
  dir: SplitDir;
  ratio: number;
  a: Node;
  b: Node;
  el: HTMLElement;
  sash: HTMLElement;
};
type Node = Leaf | Branch;

export interface Tab {
  id: number;
  title: string;
  root: Node;
  focused: TerminalPane;
}

let tabSeq = 1;

const TITLE_MAX = 18;

function shortenTitle(raw: string): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return "shell";
  // Prefer the last path segment when OSC titles look like paths.
  const leaf = cleaned.includes("/")
    ? (cleaned.split("/").filter(Boolean).pop() ?? cleaned)
    : cleaned;
  const chars = [...leaf];
  if (chars.length <= TITLE_MAX) return leaf;
  return chars.slice(0, TITLE_MAX - 1).join("") + "…";
}

export class Workspace {
  readonly tabs: Tab[] = [];
  activeIndex = 0;
  private readonly tabBar: HTMLElement;
  private readonly stage: HTMLElement;
  private fontSize: number;
  private renderer: "dom" | "webgl";

  constructor(
    private readonly host: {
      tabBar: HTMLElement;
      stage: HTMLElement;
      fontSize: number;
      renderer: "dom" | "webgl";
      onFocusChange: () => void;
      onDataKey?: () => void;
      onLayout: () => void;
    },
  ) {
    this.tabBar = host.tabBar;
    this.stage = host.stage;
    this.fontSize = host.fontSize;
    this.renderer = host.renderer;
  }

  get active(): Tab | undefined {
    return this.tabs[this.activeIndex];
  }

  get focusedPane(): TerminalPane | undefined {
    return this.active?.focused;
  }

  async newTab(title?: string): Promise<Tab> {
    const pane = this.createPane();
    const tab: Tab = {
      id: tabSeq++,
      title: title ?? "shell",
      root: { kind: "leaf", pane },
      focused: pane,
    };
    this.tabs.push(tab);
    this.activeIndex = this.tabs.length - 1;
    this.renderTabs();
    this.mountActive();
    await pane.spawn();
    this.focusPane(pane);
    void this.refreshTabTitles();
    return tab;
  }

  private createPane(): TerminalPane {
    return new TerminalPane({
      fontSize: this.fontSize,
      renderer: this.renderer,
      onFocus: (pane) => this.focusPane(pane),
      onDataKey: () => this.host.onDataKey?.(),
      onTitle: (pane) => this.applyPaneTitle(pane),
    });
  }

  /** Refresh tab labels from foreground activity / OSC titles. */
  async refreshTabTitles(): Promise<void> {
    let changed = false;
    await Promise.all(
      this.tabs.map(async (tab) => {
        const pane = tab.focused;
        const pid = await pane.pid();
        try {
          const snap = await invoke<{ label: string; kind: string }>(
            "get_pane_activity",
            { pid },
          );
          // Busy process wins; at a prompt prefer OSC title (vim/ssh/etc.), else folder.
          const next =
            snap.kind === "command"
              ? shortenTitle(snap.label || "shell")
              : pane.oscTitle
                ? shortenTitle(pane.oscTitle)
                : shortenTitle(snap.label || "shell");
          if (tab.title !== next) {
            tab.title = next;
            changed = true;
          }
        } catch {
          if (pane.oscTitle) {
            const next = shortenTitle(pane.oscTitle);
            if (tab.title !== next) {
              tab.title = next;
              changed = true;
            }
          }
        }
      }),
    );
    if (changed) this.renderTabs();
  }

  private applyPaneTitle(pane: TerminalPane): void {
    const tab = this.tabs.find(
      (t) => t.focused === pane || this.collectPanes(t.root).includes(pane),
    );
    if (!tab || !pane.oscTitle) return;
    // Prefer the focused pane's OSC; ignore background split panes.
    if (tab.focused !== pane) return;
    const next = shortenTitle(pane.oscTitle);
    if (tab.title === next) return;
    tab.title = next;
    this.renderTabs();
  }

  focusPane(pane: TerminalPane): void {
    const tab = this.active;
    if (!tab) return;
    for (const p of this.collectPanes(tab.root)) {
      if (p === pane) p.focus();
      else p.blur();
    }
    tab.focused = pane;
    this.host.onFocusChange();
  }

  focusTab(index: number): void {
    if (index < 0 || index >= this.tabs.length) return;
    this.activeIndex = index;
    this.renderTabs();
    this.mountActive();
    this.active?.focused.focus();
    this.host.onFocusChange();
    this.host.onLayout();
  }

  nextTab(delta: number): void {
    if (this.tabs.length === 0) return;
    const next = (this.activeIndex + delta + this.tabs.length) % this.tabs.length;
    this.focusTab(next);
  }

  async split(dir: SplitDir): Promise<void> {
    const tab = this.active;
    if (!tab) return;
    const focused = tab.focused;
    const parent = this.findParent(tab.root, focused);
    const newbie = this.createPane();
    const branch: Branch = {
      kind: "split",
      dir,
      ratio: 0.5,
      a: { kind: "leaf", pane: focused },
      b: { kind: "leaf", pane: newbie },
      el: document.createElement("div"),
      sash: document.createElement("div"),
    };
    branch.el.className = `split split-${dir}`;
    branch.sash.className = "sash";
    this.wireSash(branch);

    if (!parent) {
      tab.root = branch;
    } else if (parent.kind === "split") {
      if (parent.a.kind === "leaf" && parent.a.pane === focused) parent.a = branch;
      else parent.b = branch;
    }

    this.mountActive();
    await newbie.spawn();
    this.focusPane(newbie);
    this.host.onLayout();
  }

  closeFocused(): void {
    const tab = this.active;
    if (!tab) return;
    const pane = tab.focused;
    const panes = this.collectPanes(tab.root);
    if (panes.length === 1) {
      this.closeTab(this.activeIndex);
      return;
    }
    tab.root = this.removePane(tab.root, pane) ?? tab.root;
    pane.dispose();
    const remaining = this.collectPanes(tab.root);
    tab.focused = remaining[0]!;
    this.mountActive();
    this.focusPane(tab.focused);
    this.host.onLayout();
  }

  closeTab(index: number): void {
    const tab = this.tabs[index];
    if (!tab) return;
    for (const p of this.collectPanes(tab.root)) p.dispose();
    this.tabs.splice(index, 1);
    if (this.tabs.length === 0) {
      void this.newTab();
      return;
    }
    this.activeIndex = Math.min(index, this.tabs.length - 1);
    this.renderTabs();
    this.mountActive();
    this.active?.focused.focus();
    this.host.onFocusChange();
    this.host.onLayout();
  }

  focusNeighbor(delta: number): void {
    const tab = this.active;
    if (!tab) return;
    const panes = this.collectPanes(tab.root);
    const i = panes.indexOf(tab.focused);
    if (i < 0) return;
    const next = panes[(i + delta + panes.length) % panes.length]!;
    this.focusPane(next);
  }

  applyTheme(crystal: Crystal): void {
    for (const tab of this.tabs) {
      for (const p of this.collectPanes(tab.root)) p.applyTheme(crystal);
    }
  }

  setFontSize(size: number): void {
    this.fontSize = size;
    for (const tab of this.tabs) {
      for (const p of this.collectPanes(tab.root)) p.setFontSize(size);
    }
    this.fitAll();
  }

  setRenderer(renderer: "dom" | "webgl"): void {
    // WebGL cannot be removed from a live pane; new tabs pick this up.
    this.renderer = renderer;
  }

  fitAll(): void {
    const tab = this.active;
    if (!tab) return;
    for (const p of this.collectPanes(tab.root)) p.fitAndResize();
  }

  paneBySessionId(id: number): TerminalPane | undefined {
    for (const tab of this.tabs) {
      for (const p of this.collectPanes(tab.root)) {
        if (p.session.currentId === id) return p;
      }
    }
    return undefined;
  }

  private collectPanes(node: Node): TerminalPane[] {
    if (node.kind === "leaf") return [node.pane];
    return [...this.collectPanes(node.a), ...this.collectPanes(node.b)];
  }

  private findParent(node: Node, pane: TerminalPane): Branch | null {
    if (node.kind === "leaf") return null;
    if (
      (node.a.kind === "leaf" && node.a.pane === pane) ||
      (node.b.kind === "leaf" && node.b.pane === pane)
    ) {
      return node;
    }
    return this.findParent(node.a, pane) ?? this.findParent(node.b, pane);
  }

  private removePane(node: Node, pane: TerminalPane): Node | null {
    if (node.kind === "leaf") {
      return node.pane === pane ? null : node;
    }
    const a = this.removePane(node.a, pane);
    const b = this.removePane(node.b, pane);
    if (!a) return b;
    if (!b) return a;
    node.a = a;
    node.b = b;
    return node;
  }

  private wireSash(branch: Branch): void {
    let dragging = false;
    branch.sash.addEventListener("mousedown", (e) => {
      e.preventDefault();
      dragging = true;
      const onMove = (ev: MouseEvent) => {
        if (!dragging) return;
        const rect = branch.el.getBoundingClientRect();
        if (branch.dir === "row") {
          branch.ratio = Math.min(0.85, Math.max(0.15, (ev.clientX - rect.left) / rect.width));
          branch.el.style.gridTemplateColumns = `${branch.ratio}fr 4px ${1 - branch.ratio}fr`;
        } else {
          branch.ratio = Math.min(0.85, Math.max(0.15, (ev.clientY - rect.top) / rect.height));
          branch.el.style.gridTemplateRows = `${branch.ratio}fr 4px ${1 - branch.ratio}fr`;
        }
        this.fitAll();
      };
      const onUp = () => {
        dragging = false;
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }

  private mountNode(node: Node, into: HTMLElement): void {
    if (node.kind === "leaf") {
      into.appendChild(node.pane.el);
      return;
    }
    node.el.replaceChildren();
    if (node.dir === "row") {
      node.el.style.gridTemplateColumns = `${node.ratio}fr 4px ${1 - node.ratio}fr`;
      node.el.style.gridTemplateRows = "1fr";
    } else {
      node.el.style.gridTemplateRows = `${node.ratio}fr 4px ${1 - node.ratio}fr`;
      node.el.style.gridTemplateColumns = "1fr";
    }
    const aWrap = document.createElement("div");
    aWrap.className = "split-cell";
    const bWrap = document.createElement("div");
    bWrap.className = "split-cell";
    this.mountNode(node.a, aWrap);
    this.mountNode(node.b, bWrap);
    node.el.append(aWrap, node.sash, bWrap);
    into.appendChild(node.el);
  }

  private mountActive(): void {
    this.stage.replaceChildren();
    const tab = this.active;
    if (!tab) return;
    this.mountNode(tab.root, this.stage);
    requestAnimationFrame(() => this.fitAll());
  }

  private renderTabs(): void {
    this.tabBar.replaceChildren();
    this.tabs.forEach((tab, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab" + (i === this.activeIndex ? " is-active" : "");
      btn.textContent = tab.title;
      btn.addEventListener("click", () => this.focusTab(i));
      btn.addEventListener("auxclick", (e) => {
        if (e.button === 1) {
          e.preventDefault();
          this.closeTab(i);
        }
      });
      this.tabBar.appendChild(btn);
    });
    const add = document.createElement("button");
    add.type = "button";
    add.className = "tab tab-add";
    add.textContent = "+";
    add.title = "New tab (Cmd+T)";
    add.addEventListener("click", () => void this.newTab());
    this.tabBar.appendChild(add);
  }
}
