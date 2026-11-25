import { invoke } from "@tauri-apps/api/core";
import { themes, crystalIds } from "./themes";

export interface MenuHost {
  panel: HTMLElement;
  getCrystalId(): string;
  /** Live-applies a crystal (no persistence). */
  setCrystal(id: string): void;
  getCrt(): boolean;
  /** Live-applies the CRT overlay (no persistence). */
  setCrt(on: boolean): void;
  /** Called after the menu closes so the terminal regains focus. */
  onClose(): void;
}

export interface CrystalsMenu {
  readonly isOpen: boolean;
  toggle(): void;
  cancel(): void;
  /** Feed a key event while open. Always swallows it. */
  handleKey(e: KeyboardEvent): void;
}

export function isMenuShortcut(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "C" || e.key === "c");
}

export function createMenu(host: MenuHost): CrystalsMenu {
  const ids = crystalIds();
  const crtRow = ids.length;
  const total = ids.length + 1;

  let root: HTMLElement | undefined;
  let rows: HTMLElement[] = [];
  let crtValue!: HTMLElement;
  let open = false;
  let index = 0;
  // Last persisted state, restored on cancel.
  let savedId = "";
  let savedCrt = false;

  const persist = (cmd: string, args: Record<string, unknown>) => {
    invoke(cmd, args).catch((err) => console.warn(`${cmd} failed`, err));
  };

  const render = () => {
    rows.forEach((row, i) => {
      const selected = i === index;
      row.classList.toggle("is-selected", selected);
      row.setAttribute("aria-selected", String(selected));
      if (i < ids.length) {
        const mark = row.querySelector(".check");
        if (mark) mark.textContent = ids[i] === host.getCrystalId() ? "*" : "";
      }
    });
    crtValue.textContent = host.getCrt() ? "[ON ]" : "[OFF]";
    root?.setAttribute("aria-activedescendant", rows[index]?.id ?? "");
  };

  const build = (): HTMLElement => {
    const el = document.createElement("div");
    el.id = "crystals-menu";
    el.hidden = true;
    el.setAttribute("role", "listbox");
    el.setAttribute("aria-label", "Crystals");

    const title = document.createElement("h2");
    title.textContent = "CRYSTALS";
    el.append(title);

    const list = document.createElement("ul");
    list.setAttribute("role", "presentation");
    ids.forEach((id, i) => {
      const li = document.createElement("li");
      li.id = `crystal-row-${i}`;
      li.setAttribute("role", "option");
      li.style.setProperty("--swatch", themes[id].palette.accent);
      li.innerHTML = '<span class="swatch"></span><span class="label"></span><span class="check"></span>';
      li.querySelector(".label")!.textContent = themes[id].name.toUpperCase();
      li.addEventListener("click", () => {
        move(i);
        confirm();
      });
      list.append(li);
      rows.push(li);
    });

    const sep = document.createElement("hr");
    list.append(sep);

    const crt = document.createElement("li");
    crt.id = "crystal-row-crt";
    crt.setAttribute("role", "option");
    crt.innerHTML = '<span class="label">CRT</span><span class="value"></span>';
    crtValue = crt.querySelector(".value")!;
    crt.addEventListener("click", () => {
      index = crtRow;
      toggleCrt();
      persistCrt();
    });
    list.append(crt);
    rows.push(crt);

    el.append(list);

    const hint = document.createElement("div");
    hint.className = "hint";
    hint.textContent = "ENTER save  ESC back";
    el.append(hint);

    // Keep keyboard focus on the terminal's textarea so keys keep reaching handleKey.
    el.addEventListener("mousedown", (e) => e.preventDefault());
    host.panel.append(el);
    return el;
  };

  const move = (to: number) => {
    index = (to + total) % total;
    if (index < ids.length) host.setCrystal(ids[index]);
    render();
  };

  const toggleCrt = () => {
    host.setCrt(!host.getCrt());
    render();
  };

  const persistCrt = () => {
    if (host.getCrt() === savedCrt) return;
    savedCrt = host.getCrt();
    persist("set_crt", { enabled: savedCrt });
  };

  const close = () => {
    if (!open || !root) return;
    open = false;
    root.hidden = true;
    root.classList.remove("is-open");
    host.onClose();
  };

  const confirm = () => {
    const id = host.getCrystalId();
    if (id !== savedId) {
      savedId = id;
      persist("set_theme", { name: id });
    }
    persistCrt();
    close();
  };

  const cancel = () => {
    if (!open) return;
    host.setCrystal(savedId);
    host.setCrt(savedCrt);
    close();
  };

  const openMenu = () => {
    if (open) return;
    root ??= build();
    savedId = host.getCrystalId();
    savedCrt = host.getCrt();
    index = Math.max(0, ids.indexOf(savedId));
    open = true;
    root.hidden = false;
    render();
    root.classList.remove("is-open");
    void root.offsetWidth;
    root.classList.add("is-open");
  };

  const handleKey = (e: KeyboardEvent) => {
    e.preventDefault();
    if (e.type !== "keydown") return;
    if (isMenuShortcut(e)) return cancel();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.key) {
      case "ArrowUp":
      case "k":
        return move(index - 1);
      case "ArrowDown":
      case "j":
        return move(index + 1);
      case "ArrowLeft":
      case "ArrowRight":
      case " ":
        if (index === crtRow) toggleCrt();
        return;
      case "Enter":
        if (index === crtRow) {
          toggleCrt();
          persistCrt();
        } else {
          confirm();
        }
        return;
      case "Escape":
        return cancel();
    }
  };

  return {
    get isOpen() {
      return open;
    },
    toggle: () => (open ? cancel() : openMenu()),
    cancel,
    handleKey,
  };
}
