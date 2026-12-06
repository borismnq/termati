import { invoke } from "@tauri-apps/api/core";

export interface SummonStatus {
  provider: string;
  model: string;
  ready: boolean;
  has_key: boolean;
  ollama_ok: boolean;
  tokens_in: number;
  tokens_out: number;
  gemini_models: string[];
}

export interface SummonReply {
  kind: "answer" | "command" | string;
  text: string;
  command: string | null;
  tokens_in: number;
  tokens_out: number;
  provider: string;
  model: string;
}

export interface SummonPanel {
  readonly isOpen: boolean;
  readonly inputFocused: boolean;
  toggle(): void;
  close(): void;
  handleKey(e: KeyboardEvent): boolean;
}

export function isSummonShortcut(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "S" || e.key === "s");
}

export function createSummon(
  panel: HTMLElement,
  host: {
    getContext: () => string;
    /** Insert into the shell without Enter. */
    pasteCommand: (cmd: string) => void;
    /** Type the command and press Enter in the focused shell. */
    runCommand: (cmd: string) => void;
    /** Keep the local Save Point copy in sync when the panel changes provider/model. */
    onProviderChange?: (provider: string, model: string) => void;
    onClose: () => void;
  },
): SummonPanel {
  let root: HTMLElement | undefined;
  let promptEl: HTMLTextAreaElement | undefined;
  let outEl: HTMLElement | undefined;
  let metaEl: HTMLElement | undefined;
  let statusEl: HTMLElement | undefined;
  let keyRow: HTMLElement | undefined;
  let keySavedEl: HTMLElement | undefined;
  let keyEditEl: HTMLElement | undefined;
  let keyInput: HTMLInputElement | undefined;
  let modelsEl: HTMLElement | undefined;
  let open = false;
  let busy = false;
  let lastCommand = "";
  let status: SummonStatus | null = null;
  /** When true, show the key input even if a key is already saved. */
  let editingKey = false;

  const shortModel = (id: string) =>
    id
      .replace(/^gemini-/, "")
      .replace(/-preview$/, "")
      .replace(/-flash-lite$/, " lite")
      .replace(/-flash$/, "");

  const paintModels = () => {
    if (!modelsEl || !status) return;
    const gemini = status.provider === "gemini";
    modelsEl.hidden = !gemini;
    if (!gemini) return;
    modelsEl.replaceChildren();
    for (const id of status.gemini_models ?? []) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.model = id;
      btn.textContent = shortModel(id).toUpperCase();
      btn.title = id;
      btn.classList.toggle("is-active", id === status.model);
      btn.addEventListener("click", () => {
        void invoke<SummonStatus>("summon_set_provider", {
          provider: "gemini",
          model: id,
        })
          .then((s) => {
            status = s;
            paintStatus();
            host.onProviderChange?.(s.provider, s.model);
          })
          .catch((err) => showOut(String(err), "error"));
      });
      modelsEl.appendChild(btn);
    }
  };

  const paintKeyRow = (focusInput = false) => {
    if (!keyRow || !keySavedEl || !keyEditEl || !status) return;
    const gemini = status.provider === "gemini";
    keyRow.hidden = !gemini;
    if (!gemini) {
      editingKey = false;
      keySavedEl.hidden = true;
      keyEditEl.hidden = true;
      return;
    }
    const needKey = !status.has_key || editingKey;
    keySavedEl.hidden = needKey;
    keyEditEl.hidden = !needKey;
    if (needKey && focusInput) {
      requestAnimationFrame(() => keyInput?.focus());
    }
  };

  const paintStatus = () => {
    if (!statusEl || !status) return;
    const ready = status.ready ? "READY" : "WAIT";
    const keyBit =
      status.provider === "gemini"
        ? status.has_key
          ? " · key ok"
          : " · need key"
        : "";
    statusEl.textContent = `${status.provider} · ${status.model} · ${ready}${keyBit} · in ${status.tokens_in} / out ${status.tokens_out}`;
    root?.querySelectorAll<HTMLButtonElement>("[data-provider]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.provider === status?.provider);
    });
    paintKeyRow();
    paintModels();
  };

  const refreshStatus = async () => {
    try {
      status = await invoke<SummonStatus>("summon_status");
      paintStatus();
    } catch (err) {
      console.warn("summon_status failed", err);
    }
  };

  const showOut = (text: string, meta: string) => {
    if (outEl) outEl.textContent = text;
    if (metaEl) metaEl.textContent = meta;
  };

  const run = async () => {
    if (busy) return;
    busy = true;
    const modelHint = status?.model ? ` via ${status.model}` : "";
    showOut(`…summoning${modelHint}…`, "Esc closes · request runs in background");
    try {
      const typed = promptEl?.value.trim() ?? "";
      const context = host.getContext() || null;
      // Empty prompt → explain latest terminal output (former EXPLAIN mode).
      if (!typed && !context?.trim()) {
        showOut("Type a question, a shell request, or “explain this” after some output.", "");
        return;
      }
      const reply = await invoke<SummonReply>("summon_ask", {
        prompt: typed,
        context,
      });
      if (reply.kind === "command" && reply.command?.trim()) {
        lastCommand = reply.command.trim();
        const body = reply.text.trim()
          ? `$ ${lastCommand}\n\n${reply.text}`
          : `$ ${lastCommand}`;
        showOut(body, `${reply.provider}/${reply.model} · running in shell…`);
        host.runCommand(lastCommand);
      } else {
        lastCommand = "";
        showOut(
          reply.text,
          `${reply.provider}/${reply.model} · +${reply.tokens_in}/${reply.tokens_out} tok`,
        );
      }
      await refreshStatus();
    } catch (err) {
      showOut(String(err), "error");
    } finally {
      busy = false;
    }
  };

  const build = () => {
    root = document.createElement("div");
    root.className = "side-panel summon-panel";
    root.innerHTML = `
      <div class="side-panel-window" role="dialog" aria-label="Summon">
        <header>
          <span class="title">SUMMON</span>
          <span class="hint">⌘⇧S toggle  ESC close  ⌘⏎ run last cmd</span>
        </header>
        <div class="summon-providers">
          <button type="button" data-provider="ollama">OLLAMA</button>
          <button type="button" data-provider="gemini">GEMINI</button>
        </div>
        <div class="summon-models" hidden></div>
        <div class="summon-key-row" hidden>
          <div class="summon-key-saved">
            <span class="summon-key-label">API KEY SAVED IN KEYCHAIN</span>
            <button type="button" data-act="update-key">UPDATE</button>
          </div>
          <div class="summon-key-edit" hidden>
            <input class="side-filter summon-key" type="password" placeholder="Gemini API key → Enter to save" autocomplete="off" spellcheck="false" />
            <button type="button" data-act="cancel-key" hidden>CANCEL</button>
          </div>
        </div>
        <textarea class="summon-prompt" rows="3" spellcheck="false" placeholder="ask, explain output, or request a shell task… (empty = explain latest output)"></textarea>
        <div class="summon-actions">
          <button type="button" data-act="run">SUMMON</button>
          <button type="button" data-act="run-cmd">RUN CMD</button>
          <button type="button" data-act="paste">PASTE</button>
        </div>
        <pre class="summon-out"></pre>
        <div class="summon-meta"></div>
        <div class="summon-status"></div>
      </div>`;
    promptEl = root.querySelector(".summon-prompt") as HTMLTextAreaElement;
    outEl = root.querySelector(".summon-out") as HTMLElement;
    metaEl = root.querySelector(".summon-meta") as HTMLElement;
    statusEl = root.querySelector(".summon-status") as HTMLElement;
    keyRow = root.querySelector(".summon-key-row") as HTMLElement;
    keySavedEl = root.querySelector(".summon-key-saved") as HTMLElement;
    keyEditEl = root.querySelector(".summon-key-edit") as HTMLElement;
    keyInput = root.querySelector(".summon-key") as HTMLInputElement;
    modelsEl = root.querySelector(".summon-models") as HTMLElement;
    const cancelKeyBtn = root.querySelector<HTMLButtonElement>('[data-act="cancel-key"]')!;

    root.querySelectorAll<HTMLButtonElement>("[data-provider]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const provider = btn.dataset.provider!;
        editingKey = false;
        void invoke<SummonStatus>("summon_set_provider", { provider, model: null })
          .then((s) => {
            status = s;
            paintStatus();
            host.onProviderChange?.(s.provider, s.model);
          })
          .catch((err) => showOut(String(err), "error"));
      });
    });
    root.querySelector<HTMLButtonElement>('[data-act="run"]')!.addEventListener("click", () => {
      void run();
    });
    root.querySelector<HTMLButtonElement>('[data-act="run-cmd"]')!.addEventListener("click", () => {
      if (lastCommand) host.runCommand(lastCommand);
    });
    root.querySelector<HTMLButtonElement>('[data-act="paste"]')!.addEventListener("click", () => {
      if (lastCommand) host.pasteCommand(lastCommand);
    });
    root.querySelector<HTMLButtonElement>('[data-act="update-key"]')!.addEventListener("click", () => {
      editingKey = true;
      cancelKeyBtn.hidden = false;
      paintKeyRow(true);
    });
    cancelKeyBtn.addEventListener("click", () => {
      editingKey = false;
      if (keyInput) keyInput.value = "";
      cancelKeyBtn.hidden = true;
      paintKeyRow();
    });
    keyInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && status?.has_key) {
        e.preventDefault();
        editingKey = false;
        keyInput!.value = "";
        cancelKeyBtn.hidden = true;
        paintKeyRow();
        promptEl?.focus();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const key = keyInput!.value.trim();
        if (!key) return;
        void invoke("summon_set_key", { key })
          .then(() => {
            keyInput!.value = "";
            editingKey = false;
            cancelKeyBtn.hidden = true;
            return refreshStatus();
          })
          .catch((err) => showOut(String(err), "error"));
      }
    });
    panel.appendChild(root);
  };

  const api: SummonPanel = {
    get isOpen() {
      return open;
    },
    get inputFocused() {
      return (
        open &&
        (document.activeElement === promptEl ||
          document.activeElement === keyInput)
      );
    },
    toggle() {
      if (open) api.close();
      else {
        open = true;
        editingKey = false;
        if (!root) build();
        root!.hidden = false;
        void refreshStatus().then(() => {
          requestAnimationFrame(() => {
            if (status?.provider === "gemini" && !status.has_key) {
              keyInput?.focus();
            } else {
              promptEl?.focus();
            }
          });
        });
      }
    },
    close() {
      if (!open) return;
      open = false;
      if (root) root.hidden = true;
      host.onClose();
    },
    handleKey(e: KeyboardEvent) {
      if (e.type !== "keydown") return false;
      if (e.key === "Escape") {
        api.close();
        return true;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        if (lastCommand) {
          host.runCommand(lastCommand);
          return true;
        }
        void run();
        return true;
      }
      if (e.key === "Enter" && !e.shiftKey && document.activeElement === promptEl) {
        e.preventDefault();
        void run();
        return true;
      }
      if (api.inputFocused) {
        if (e.key === "Tab") return true;
        return false;
      }
      return true;
    },
  };
  return api;
}
