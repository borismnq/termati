import { saveConfig, type Config } from "./config";
import { crystalIds, themes } from "./themes";

export interface SettingsPanel {
  readonly isOpen: boolean;
  /** True when a form control owns focus (typing must pass through). */
  readonly inputFocused: boolean;
  toggle(): void;
  close(): void;
  cancel(): void;
  /** Returns true when the key was consumed (caller should preventDefault). */
  handleKey(e: KeyboardEvent): boolean;
}

export function isSettingsShortcut(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === ",";
}

type TextKey = "hotkey" | "shell" | "summon_model";
type RangeKey = "height_percent" | "font_size" | "opacity" | "beat_bpm";
type SelectKey =
  | "renderer"
  | "theme"
  | "intro"
  | "intro_style"
  | "summon_provider";
type BoolKey = "crt" | "music_mode";

const INTRO_STYLES: [string, string][] = [
  ["awakening", "A — Awakening"],
  ["boot", "B — Boot Sequence"],
  ["beat", "C — Beat Opening"],
];

const INTRO_ALIASES: Record<string, string> = {
  a: "awakening",
  "crystal-awakening": "awakening",
  b: "boot",
  "boot-sequence": "boot",
  c: "beat",
  "beat-opening": "beat",
};

function canonicalIntroStyle(value: string): string {
  return INTRO_ALIASES[value] ?? value;
}

export function createSettings(host: {
  panel: HTMLElement;
  getConfig: () => Config;
  /** Live-apply a saved config to the running UI. */
  apply: (cfg: Config) => void;
  onClose: () => void;
}): SettingsPanel {
  let root: HTMLElement | undefined;
  let scrollEl: HTMLElement | undefined;
  let statusEl: HTMLElement | undefined;
  let open = false;
  let busy = false;
  let saved: Config | null = null;

  const textInputs = new Map<TextKey, HTMLInputElement>();
  const rangeInputs = new Map<RangeKey, HTMLInputElement>();
  const rangePainters = new Map<RangeKey, () => void>();
  const choiceValues = new Map<SelectKey, string>();
  const choicePainters = new Map<SelectKey, () => void>();
  const choiceContainers = new Map<SelectKey, HTMLElement>();
  const boolInputs = new Map<BoolKey, HTMLInputElement>();

  const readForm = (): Config => {
    const base = saved ?? host.getConfig();
    const text = (key: TextKey): string =>
      textInputs.get(key)?.value.trim() ?? "";
    const range = (key: RangeKey): number => {
      const raw = rangeInputs.get(key)?.value;
      return raw === undefined ? base[key] : Number(raw);
    };
    const choice = (key: SelectKey): string =>
      choiceValues.get(key) ?? String(base[key]);
    const bool = (key: BoolKey): boolean =>
      boolInputs.get(key)?.checked ?? base[key];

    return {
      hotkey: text("hotkey"),
      height_percent: range("height_percent"),
      font_size: range("font_size"),
      opacity: range("opacity"),
      shell: text("shell") || null,
      beat_bpm: range("beat_bpm"),
      renderer: choice("renderer") === "webgl" ? "webgl" : "dom",
      theme: choice("theme"),
      intro: choice("intro") as Config["intro"],
      intro_style: choice("intro_style"),
      crt: bool("crt"),
      summon_provider: choice("summon_provider"),
      summon_model: text("summon_model"),
      music_mode: bool("music_mode"),
    };
  };

  const setChoice = (key: SelectKey, value: string) => {
    choiceValues.set(key, value);
    const wrap = choiceContainers.get(key);
    if (
      wrap &&
      !Array.from(wrap.querySelectorAll("button")).some(
        (button) => button.dataset.value === value,
      )
    ) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.value = value;
      button.textContent = value.toUpperCase();
      button.addEventListener("click", () => {
        setChoice(key, value);
        wrap.dispatchEvent(new Event("input", { bubbles: true }));
      });
      wrap.append(button);
    }
    choicePainters.get(key)?.();
  };

  const writeForm = (cfg: Config) => {
    textInputs.get("hotkey")!.value = cfg.hotkey;
    textInputs.get("shell")!.value = cfg.shell ?? "";
    textInputs.get("summon_model")!.value = cfg.summon_model;

    for (const [key, input] of rangeInputs) {
      input.value = String(cfg[key]);
      rangePainters.get(key)?.();
    }

    setChoice("renderer", cfg.renderer);
    setChoice("theme", cfg.theme);
    setChoice("intro", cfg.intro);
    setChoice("intro_style", canonicalIntroStyle(cfg.intro_style));
    setChoice("summon_provider", cfg.summon_provider);

    boolInputs.get("crt")!.checked = cfg.crt;
    boolInputs.get("music_mode")!.checked = cfg.music_mode;
  };

  const apply = async () => {
    if (!root || !statusEl || busy) return;
    busy = true;
    statusEl.classList.remove("is-error");
    statusEl.textContent = "SAVING…";
    try {
      const next = await saveConfig(readForm());
      saved = next;
      writeForm(next);
      host.apply(next);
      statusEl.textContent = "SAVED";
    } catch (err) {
      statusEl.textContent = String(err);
      statusEl.classList.add("is-error");
    } finally {
      busy = false;
    }
  };

  const close = () => {
    if (!open) return;
    open = false;
    if (root) root.hidden = true;
    host.onClose();
  };

  const cancel = () => {
    if (!open) return;
    if (saved) writeForm(saved);
    close();
  };

  const makeRow = (
    label: string,
    control: HTMLElement,
    hint?: string,
    asLabel = true,
  ): HTMLElement => {
    const row = document.createElement(asLabel ? "label" : "div");
    row.className = "settings-row";
    const name = document.createElement("span");
    name.className = "settings-label";
    name.textContent = label;
    const wrap = document.createElement("span");
    wrap.className = "settings-control";
    wrap.append(control);
    row.append(name, wrap);
    if (hint) {
      const note = document.createElement("span");
      note.className = "settings-hint";
      note.textContent = hint;
      row.append(note);
    }
    return row;
  };

  const section = (title: string): HTMLElement => {
    const el = document.createElement("section");
    el.className = "settings-section";
    const heading = document.createElement("h3");
    heading.textContent = title;
    el.append(heading);
    return el;
  };

  const addText = (
    parent: HTMLElement,
    label: string,
    key: TextKey,
    placeholder: string,
    hint?: string,
  ) => {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "settings-input";
    input.placeholder = placeholder;
    input.spellcheck = false;
    input.autocomplete = "off";
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void apply();
      }
    });
    textInputs.set(key, input);
    parent.append(makeRow(label, input, hint));
  };

  const addChoice = (
    parent: HTMLElement,
    label: string,
    key: SelectKey,
    options: [string, string][],
    hint?: string,
  ) => {
    const wrap = document.createElement("span");
    wrap.className = "settings-choice";
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", label);

    const paint = () => {
      const value = choiceValues.get(key);
      wrap.querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
        const active = button.dataset.value === value;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      });
    };

    for (const [value, text] of options) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.value = value;
      button.textContent = text;
      button.addEventListener("click", () => {
        setChoice(key, value);
        wrap.dispatchEvent(new Event("input", { bubbles: true }));
      });
      wrap.append(button);
    }

    choiceContainers.set(key, wrap);
    choicePainters.set(key, paint);
    parent.append(makeRow(label, wrap, hint, false));
  };

  const addRange = (
    parent: HTMLElement,
    label: string,
    key: RangeKey,
    min: number,
    max: number,
    step: number,
    hint?: string,
  ) => {
    const input = document.createElement("input");
    input.type = "range";
    input.className = "settings-range";
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);

    const output = document.createElement("output");
    output.className = "settings-value";

    const paint = () => {
      output.textContent =
        key === "opacity"
          ? Number(input.value).toFixed(2)
          : String(Math.round(Number(input.value)));
    };
    input.addEventListener("input", paint);
    rangeInputs.set(key, input);
    rangePainters.set(key, paint);

    const wrap = document.createElement("span");
    wrap.className = "settings-range-wrap";
    wrap.append(input, output);
    parent.append(makeRow(label, wrap, hint));
  };

  const addBool = (
    parent: HTMLElement,
    label: string,
    key: BoolKey,
    hint?: string,
  ) => {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "settings-check";
    boolInputs.set(key, input);
    parent.append(makeRow(label, input, hint));
  };

  const build = () => {
    root = document.createElement("div");
    root.className = "side-panel settings-panel";
    root.hidden = true;
    root.innerHTML = `
      <div class="side-panel-window settings-window" role="dialog" aria-modal="true" aria-label="Save Point">
        <header>
          <span class="title">SAVE POINT</span>
          <span class="hint">⌘, toggle · ESC cancel · ⌘⏎ apply</span>
        </header>
        <div class="settings-scroll"></div>
        <div class="settings-actions">
          <button type="button" data-act="apply">APPLY</button>
          <button type="button" data-act="cancel">CANCEL</button>
          <span class="settings-status" role="status"></span>
        </div>
      </div>`;
    scrollEl = root.querySelector(".settings-scroll") as HTMLElement;
    statusEl = root.querySelector(".settings-status") as HTMLElement;

    const markDirty = () => {
      if (!statusEl || statusEl.textContent === "SAVING…") return;
      statusEl.textContent = "UNSAVED";
      statusEl.classList.remove("is-error");
    };
    scrollEl.addEventListener("input", markDirty);
    scrollEl.addEventListener("change", markDirty);

    const windowSec = section("WINDOW");
    addRange(
      windowSec,
      "HEIGHT",
      "height_percent",
      20,
      100,
      1,
      "percent of the screen height · applies immediately",
    );
    addRange(
      windowSec,
      "OPACITY",
      "opacity",
      0.3,
      1,
      0.01,
      "background opacity · applies immediately",
    );

    const termSec = section("TERMINAL");
    addRange(
      termSec,
      "FONT SIZE",
      "font_size",
      8,
      40,
      1,
      "applies to open panes immediately",
    );
    addText(
      termSec,
      "SHELL",
      "shell",
      "$SHELL (default)",
      "optional · new tabs and respawned shells",
    );
    addChoice(
      termSec,
      "RENDERER",
      "renderer",
      [
        ["dom", "DOM — lighter on RAM"],
        ["webgl", "WebGL — faster, more RAM"],
      ],
      "applies to new tabs",
    );

    const lookSec = section("APPEARANCE");
    addChoice(
      lookSec,
      "CRYSTAL",
      "theme",
      crystalIds().map((id) => [id, themes[id].name]),
      "applies immediately",
    );
    addBool(lookSec, "CRT SCANLINES", "crt", "applies immediately");
    addChoice(
      lookSec,
      "INTRO",
      "intro",
      [
        ["always", "Always"],
        ["once", "First launch only"],
        ["never", "Never"],
      ],
      "next launch",
    );
    addChoice(
      lookSec,
      "INTRO STYLE",
      "intro_style",
      INTRO_STYLES,
      "next launch",
    );

    const ritualSec = section("RITUAL");
    addText(
      ritualSec,
      "HOTKEY",
      "hotkey",
      "F12",
      "e.g. F12 or Cmd+Shift+T · applies immediately",
    );
    addRange(
      ritualSec,
      "BEAT BPM",
      "beat_bpm",
      0,
      240,
      1,
      "cursor blink tempo · 0 disables",
    );
    addBool(ritualSec, "MUSIC MODE", "music_mode", "boom-bap bed while shown");

    const summonSec = section("SUMMON");
    addChoice(
      summonSec,
      "PROVIDER",
      "summon_provider",
      [
        ["ollama", "Ollama — local"],
        ["gemini", "Gemini — Keychain key"],
      ],
      "applies immediately",
    );
    addText(
      summonSec,
      "MODEL",
      "summon_model",
      "gemma2:2b",
      "Ollama tag or free Gemini Flash id",
    );

    scrollEl.append(windowSec, termSec, lookSec, ritualSec, summonSec);

    root
      .querySelector<HTMLButtonElement>('[data-act="apply"]')!
      .addEventListener("click", () => void apply());
    root
      .querySelector<HTMLButtonElement>('[data-act="cancel"]')!
      .addEventListener("click", cancel);
    root.addEventListener("mousedown", (e) => {
      if (e.target === root) cancel();
    });

    host.panel.append(root);
  };

  const openPanel = () => {
    if (open) return;
    if (!root) build();
    saved = { ...host.getConfig() };
    writeForm(saved);
    if (statusEl) {
      statusEl.textContent = "";
      statusEl.classList.remove("is-error");
    }
    open = true;
    root!.hidden = false;
    root!.classList.remove("is-open");
    void root!.offsetWidth;
    root!.classList.add("is-open");
    requestAnimationFrame(() => textInputs.get("hotkey")?.focus());
  };

  return {
    get isOpen() {
      return open;
    },
    get inputFocused() {
      return (
        open &&
        !!root &&
        !!document.activeElement &&
        root.contains(document.activeElement)
      );
    },
    toggle() {
      if (open) cancel();
      else openPanel();
    },
    close,
    cancel,
    handleKey(e: KeyboardEvent) {
      if (!open || e.type !== "keydown") return false;
      if (e.key === "Escape") {
        cancel();
        return true;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        void apply();
        return true;
      }
      return false;
    },
  };
}
