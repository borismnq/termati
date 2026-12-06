import "@xterm/xterm/css/xterm.css";
import "./style.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { loadConfig } from "./config";
import { applyCrystal, resolveCrystal, themes } from "./themes";
import { createMenu, isMenuShortcut } from "./menu";
import { playIntro } from "./intro";
import { createBeat } from "./beat";
import { Workspace } from "./workspace";
import { createHud } from "./hud";
import { createBestiary, isBestiaryShortcut } from "./bestiary-panel";
import { createGates, isGatesShortcut } from "./gates-panel";
import { createSummon, isSummonShortcut } from "./summon-panel";
import {
  createSpellbook,
  isSpellbookShortcut,
} from "./spellbook-panel";
import { createSettings, isSettingsShortcut } from "./settings-panel";
import { createMusicBed } from "./music";
import type { PtyExit } from "./pty";
import type { Terminal } from "@xterm/xterm";

const DOUBLE_ESC_MS = 300;

function bufferText(term: Terminal, maxLines = 80): string {
  const buf = term.buffer.active;
  const end = buf.baseY + buf.cursorY;
  const start = Math.max(0, end - maxLines + 1);
  const lines: string[] = [];
  for (let y = start; y <= end; y++) {
    const line = buf.getLine(y);
    if (line) lines.push(line.translateToString(true));
  }
  return lines.join("\n").trimEnd();
}

async function boot(): Promise<void> {
  const panel = document.getElementById("panel")!;
  const tabBar = document.getElementById("tab-bar")!;
  const stage = document.getElementById("workspace")!;

  let [config] = await Promise.all([
    loadConfig(),
    document.fonts.load('15px "Departure Mono"').catch(() => []),
  ]);
  panel.style.setProperty("--opacity", String(config.opacity));

  let crystalId = resolveCrystal(config.theme);
  let crt = config.crt;
  let musicOn = config.music_mode;
  panel.classList.toggle("crt-on", crt);

  const hud = createHud();
  panel.appendChild(hud.el);

  let introActive = false;
  let workspace!: Workspace;
  let hudRunning = false;
  let music!: ReturnType<typeof createMusicBed>;
  let spellbook!: ReturnType<typeof createSpellbook>;

  const beat = createBeat(
    config.beat_bpm,
    () => themes[crystalId],
    () => workspace?.focusedPane?.term ?? null,
  );
  music = createMusicBed(config.beat_bpm);
  music.setEnabled(musicOn);

  const pidOfFocus = async () => (await workspace.focusedPane?.pid()) ?? null;

  const startHud = () => {
    if (hudRunning) return;
    hudRunning = true;
    hud.start(pidOfFocus, () => {
      void workspace.refreshTabTitles();
    });
  };

  const stopHud = () => {
    hudRunning = false;
    hud.stop();
  };

  workspace = new Workspace({
    tabBar,
    stage,
    fontSize: config.font_size,
    renderer: config.renderer === "webgl" ? "webgl" : "dom",
    onFocusChange: () => {
      beat.reset();
      attachPaneKeys();
      if (hudRunning) hud.refresh();
    },
    onDataKey: () => beat.kick(),
    onLayout: () => workspace.fitAll(),
  });

  const setCrystal = (id: string) => {
    crystalId = resolveCrystal(id);
    config.theme = id;
    applyCrystal(panel, themes[crystalId], workspace.focusedPane?.term ?? null);
    workspace.applyTheme(themes[crystalId]);
    beat.reset();
  };
  applyCrystal(panel, themes[crystalId], null);

  let switchingOverlay = false;

  const focusShell = () => {
    // Defer so a just-hidden panel releases document.activeElement first.
    requestAnimationFrame(() => {
      workspace.focusedPane?.focus();
    });
  };

  const resumeAfterOverlay = () => {
    if (switchingOverlay) return;
    if (!overlayOpen()) startHud();
    focusShell();
  };

  const menu = createMenu({
    panel,
    getCrystalId: () => crystalId,
    setCrystal,
    getCrt: () => crt,
    setCrt: (on) => {
      crt = on;
      config.crt = on;
      panel.classList.toggle("crt-on", on);
    },
    onClose: resumeAfterOverlay,
  });

  const bestiary = createBestiary(panel, resumeAfterOverlay);
  const gates = createGates(panel, resumeAfterOverlay);
  const runInShell = (cmd: string) => {
    const pane = workspace.focusedPane;
    if (!pane) return;
    const line = cmd.endsWith("\n") ? cmd : `${cmd}\n`;
    pane.session.write(line);
    spellbook?.remember(cmd.replace(/\n+$/, ""));
  };

  const summon = createSummon(panel, {
    getContext: () => {
      const term = workspace.focusedPane?.term;
      return term ? bufferText(term) : "";
    },
    pasteCommand: (cmd) => {
      const pane = workspace.focusedPane;
      if (!pane) return;
      pane.session.write(cmd);
      summon.close();
      focusShell();
    },
    runCommand: (cmd) => {
      runInShell(cmd);
      summon.close();
      focusShell();
    },
    onProviderChange: (provider, model) => {
      config.summon_provider = provider;
      config.summon_model = model;
    },
    onClose: resumeAfterOverlay,
  });

  spellbook = createSpellbook({
    panel,
    runInShell: (cmd) => {
      runInShell(cmd);
      focusShell();
    },
    runScroll: (commands) => {
      for (const c of commands) runInShell(c);
      focusShell();
    },
    getMusicOn: () => musicOn,
    setMusicOn: (on) => {
      musicOn = on;
      config.music_mode = on;
      music.setEnabled(on);
      void invoke("set_music_mode", { enabled: on }).catch((err) =>
        console.warn("set_music_mode failed", err),
      );
      if (on && shown) music.start();
      else music.stop();
    },
    actions: {
      newTab: () => void workspace.newTab().then(() => attachPaneKeys()),
      closePane: () => workspace.closeFocused(),
      splitRow: () =>
        void workspace.split("row").then(() => attachPaneKeys()),
      splitCol: () =>
        void workspace.split("col").then(() => attachPaneKeys()),
      crystals: () => openOverlay("menu"),
      bestiary: () => openOverlay("bestiary"),
      gates: () => openOverlay("gates"),
      summon: () => openOverlay("summon"),
      settings: () => openOverlay("settings"),
      hide: () => void invoke("hide_window"),
    },
    onClose: resumeAfterOverlay,
  });

  const settings = createSettings({
    panel,
    getConfig: () => config,
    apply: (next) => {
      const prev = config;
      config = next;
      if (next.opacity !== prev.opacity) {
        panel.style.setProperty("--opacity", String(next.opacity));
      }
      if (next.font_size !== prev.font_size) {
        workspace.setFontSize(next.font_size);
      }
      if (next.renderer !== prev.renderer) {
        workspace.setRenderer(next.renderer);
      }
      if (next.theme !== prev.theme) setCrystal(next.theme);
      if (next.crt !== prev.crt) {
        crt = next.crt;
        panel.classList.toggle("crt-on", crt);
      }
      if (next.beat_bpm !== prev.beat_bpm) {
        beat.setBpm(next.beat_bpm);
        music.setBpm(next.beat_bpm);
      }
      if (next.music_mode !== prev.music_mode) {
        musicOn = next.music_mode;
        music.setEnabled(musicOn);
        if (musicOn && shown) music.start();
        else music.stop();
      }
    },
    onClose: resumeAfterOverlay,
  });

  const overlayOpen = () =>
    menu.isOpen ||
    bestiary.isOpen ||
    gates.isOpen ||
    summon.isOpen ||
    spellbook.isOpen ||
    settings.isOpen ||
    introActive;

  const openOverlay = (
    kind: "menu" | "bestiary" | "gates" | "summon" | "spellbook" | "settings",
  ) => {
    switchingOverlay = true;
    stopHud();
    if (kind !== "menu" && menu.isOpen) menu.cancel();
    if (kind !== "bestiary" && bestiary.isOpen) bestiary.close();
    if (kind !== "gates" && gates.isOpen) gates.close();
    if (kind !== "summon" && summon.isOpen) summon.close();
    if (kind !== "spellbook" && spellbook.isOpen) spellbook.close();
    if (kind !== "settings" && settings.isOpen) settings.cancel();
    if (kind === "menu") menu.toggle();
    else if (kind === "bestiary") bestiary.toggle();
    else if (kind === "gates") gates.toggle();
    else if (kind === "summon") summon.toggle();
    else if (kind === "spellbook") spellbook.toggle();
    else settings.toggle();
    switchingOverlay = false;
    // Closing via shortcut skips resumeAfterOverlay (switchingOverlay was set),
    // so restore HUD + terminal focus here when nothing is left open.
    if (!overlayOpen()) {
      startHud();
      focusShell();
    }
  };

  document
    .getElementById("settings-btn")
    ?.addEventListener("click", () => openOverlay("settings"));

  let lastEsc = 0;

  const attachPaneKeys = () => {
    const pane = workspace.focusedPane;
    if (!pane) return;
    pane.term.attachCustomKeyEventHandler((e) => {
      if (overlayOpen()) return false;
      if (e.type !== "keydown") return true;
      const meta = e.metaKey || e.ctrlKey;
      if (
        meta &&
        (e.key === "t" ||
          e.key === "T" ||
          e.key === "w" ||
          e.key === "W" ||
          e.key === "d" ||
          e.key === "D" ||
          e.key === "Tab" ||
          e.key === "[" ||
          e.key === "]" ||
          (e.key >= "1" && e.key <= "9"))
      ) {
        return false;
      }
      if (
        isMenuShortcut(e) ||
        isBestiaryShortcut(e) ||
        isGatesShortcut(e) ||
        isSummonShortcut(e) ||
        isSpellbookShortcut(e) ||
        isSettingsShortcut(e)
      ) {
        return false;
      }
      if (meta && (e.key === "k" || e.key === "K") && !e.shiftKey) {
        return false;
      }
      if (e.key === "Escape" && e.timeStamp - lastEsc < DOUBLE_ESC_MS) {
        return false;
      }
      return true;
    });
  };

  const onGlobalKey = (e: KeyboardEvent) => {
    if (introActive) {
      e.preventDefault();
      return;
    }

    // Panel toggles work even while that panel (or another) is open.
    if (e.type === "keydown") {
      if (isMenuShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        openOverlay("menu");
        return;
      }
      if (isBestiaryShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        openOverlay("bestiary");
        return;
      }
      if (isGatesShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        openOverlay("gates");
        return;
      }
      if (isSummonShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        openOverlay("summon");
        return;
      }
      if (isSpellbookShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        openOverlay("spellbook");
        return;
      }
      if (isSettingsShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        openOverlay("settings");
        return;
      }
    }

    if (menu.isOpen) {
      menu.handleKey(e);
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (spellbook.isOpen) {
      const consumed = spellbook.handleKey(e);
      if (consumed) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (spellbook.inputFocused) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (bestiary.isOpen) {
      const consumed = bestiary.handleKey(e);
      if (consumed) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      // Search field is focused: let the key reach the input (do not stopPropagation
      // in the capture phase or the <input> never sees it).
      if (bestiary.filterFocused) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (gates.isOpen) {
      if (gates.handleKey(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (summon.isOpen) {
      const consumed = summon.handleKey(e);
      if (consumed) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (summon.inputFocused) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (settings.isOpen) {
      const consumed = settings.handleKey(e);
      if (consumed) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      // Form controls need raw keys; swallow anything aimed at the shell.
      if (settings.inputFocused) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.type !== "keydown") return;

    const meta = e.metaKey || e.ctrlKey;

    if (meta && !e.altKey) {
      if (e.key === "t" || e.key === "T") {
        e.preventDefault();
        void workspace.newTab().then(() => attachPaneKeys());
        return;
      }
      if (e.key === "w" || e.key === "W") {
        e.preventDefault();
        workspace.closeFocused();
        return;
      }
      if (e.key === "d" || e.key === "D") {
        e.preventDefault();
        // Cmd+D = side-by-side (row); Cmd+Shift+D = stacked (col)
        void workspace.split(e.shiftKey ? "col" : "row").then(() => attachPaneKeys());
        return;
      }
      if (e.key === "[" || e.code === "BracketLeft") {
        e.preventDefault();
        workspace.focusNeighbor(-1);
        return;
      }
      if (e.key === "]" || e.code === "BracketRight") {
        e.preventDefault();
        workspace.focusNeighbor(1);
        return;
      }
      if (e.key >= "1" && e.key <= "9") {
        e.preventDefault();
        workspace.focusTab(Number(e.key) - 1);
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        workspace.nextTab(e.shiftKey ? -1 : 1);
        return;
      }
    }

    beat.kick();
    if (e.key === "Escape" && !e.repeat) {
      if (e.timeStamp - lastEsc < DOUBLE_ESC_MS) {
        lastEsc = 0;
        void invoke("hide_window");
      } else {
        lastEsc = e.timeStamp;
      }
    }
  };

  window.addEventListener("keydown", onGlobalKey, true);

  let shown = false;
  let onFirstShown: () => void = () => {};
  const firstShown = new Promise<void>((resolve) => (onFirstShown = resolve));
  let introAbort: AbortController | null = null;

  const show = () => {
    shown = true;
    onFirstShown();
    // Panel starts at translateY(-100%); adding is-shown slides it down without a flash.
    panel.classList.add("is-shown");
    attachPaneKeys();
    beat.start();
    // Keep Summon / Bestiary / Gates as they were; only focus the shell when none are open.
    if (!overlayOpen()) {
      workspace.focusedPane?.focus();
      startHud();
    }
    if (musicOn) music.start();
    // Fit after the slide so xterm resize doesn't fight the transform.
    window.setTimeout(() => workspace.fitAll(), 130);
  };

  await Promise.all([
    listen("termati://shown", show),
    listen("termati://hidden", () => {
      panel.classList.remove("is-shown");
      // Crystals menu is ephemeral; Spellbook too. Summon / Bestiary / Gates stay.
      menu.cancel();
      if (spellbook.isOpen) spellbook.close();
      if (settings.isOpen) settings.cancel();
      beat.stop();
      music.stop();
      stopHud();
      introAbort?.abort();
    }),
    listen<PtyExit>("termati://pty-exit", ({ payload }) => {
      const pane = workspace.paneBySessionId(payload.id);
      if (!pane) return;
      pane.term.write(
        "\r\n\x1b[2;38;2;91;107;153m[ the party has fallen... respawning ]\x1b[0m\r\n",
      );
      void pane.spawn();
    }),
  ]);

  await invoke("frontend_ready").catch(() => undefined);
  if (!shown && (await getCurrentWindow().isVisible().catch(() => false))) {
    show();
  }

  await workspace.newTab();
  attachPaneKeys();
  workspace.applyTheme(themes[crystalId]);

  const shouldPlayIntro = await invoke<boolean>("intro_should_play").catch(
    () => false,
  );
  if (!shouldPlayIntro) {
    if (document.hasFocus() || shown) {
      workspace.focusedPane?.focus();
      beat.start();
      startHud();
    }
    return;
  }

  if (!shown) await firstShown;

  introActive = true;
  stopHud();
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
    workspace.focusedPane?.focus();
    attachPaneKeys();
    if (shown) startHud();
  }
}

void boot();
