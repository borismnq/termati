import type { Terminal } from "@xterm/xterm";
import { crystalBlue, crystalBlueCursorOff } from "./theme";

export interface Beat {
  start(): void;
  stop(): void;
  /** Show the cursor now and restart the beat phase, so typing feels immediate. */
  kick(): void;
}

export function createBeat(term: Terminal, bpm: number): Beat {
  const halfBeat = bpm > 0 ? 60000 / bpm / 2 : 0;
  let timer: number | undefined;
  let visible = true;

  const setVisible = (v: boolean) => {
    if (v === visible) return;
    visible = v;
    term.options.theme = v ? crystalBlue : crystalBlueCursorOff;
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

  return { start, stop, kick };
}
