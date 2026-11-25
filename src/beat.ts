import type { Terminal } from "@xterm/xterm";
import type { Crystal } from "./themes";

export interface Beat {
  start(): void;
  stop(): void;
  /** Show the cursor now and restart the beat phase, so typing feels immediate. */
  kick(): void;
  /** Call after swapping the active crystal's theme onto the terminal: cursor is visible again. */
  reset(): void;
}

export function createBeat(term: Terminal, bpm: number, getCrystal: () => Crystal): Beat {
  const halfBeat = bpm > 0 ? 60000 / bpm / 2 : 0;
  let timer: number | undefined;
  let visible = true;

  const setVisible = (v: boolean) => {
    if (v === visible) return;
    visible = v;
    const c = getCrystal();
    term.options.theme = v ? c.xterm : c.cursorOff;
  };

  const stop = () => {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
    setVisible(true);
  };

  const start = () => {
    if (!halfBeat) return;
    stop();
    timer = window.setInterval(() => setVisible(!visible), halfBeat);
  };

  const kick = () => {
    if (timer === undefined) return;
    start();
  };

  const reset = () => {
    visible = true;
    if (timer !== undefined) start();
  };

  return { start, stop, kick, reset };
}
