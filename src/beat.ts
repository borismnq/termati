import type { Terminal } from "@xterm/xterm";
import type { Crystal } from "./themes";

export interface Beat {
  start(): void;
  stop(): void;
  /** Show the cursor now and restart the beat phase, so typing feels immediate. */
  kick(): void;
  /** Call after swapping the active crystal's theme onto the terminal: cursor is visible again. */
  reset(): void;
  /** Change tempo at runtime (0 disables blinking). */
  setBpm(bpm: number): void;
}

export function createBeat(
  bpm: number,
  getCrystal: () => Crystal,
  getTerm: () => Terminal | null,
): Beat {
  let halfBeat = bpm > 0 ? 60000 / bpm / 2 : 0;
  let timer: number | undefined;
  let visible = true;

  const setVisible = (v: boolean) => {
    const term = getTerm();
    if (!term) return;
    visible = v;
    const c = getCrystal();
    term.options.theme = v ? c.xterm : c.cursorOff;
  };

  const stop = () => {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
    visible = true;
    const term = getTerm();
    if (term) term.options.theme = getCrystal().xterm;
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
    else {
      const term = getTerm();
      if (term) term.options.theme = getCrystal().xterm;
    }
  };

  const setBpm = (next: number) => {
    halfBeat = next > 0 ? 60000 / next / 2 : 0;
    if (halfBeat === 0) {
      stop();
    } else if (timer !== undefined) {
      start();
    }
  };

  return { start, stop, kick, reset, setBpm };
}
