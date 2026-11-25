import { Channel, invoke } from "@tauri-apps/api/core";
import type { Terminal } from "@xterm/xterm";

export interface PtyExit {
  id: number;
  code: number | null;
}

export class PtySession {
  private id: number | null = null;
  private generation = 0;

  constructor(private readonly term: Terminal) {}

  get currentId(): number | null {
    return this.id;
  }

  async spawn(): Promise<void> {
    const gen = ++this.generation;
    this.id = null;
    const onData = new Channel<string>();
    onData.onmessage = (chunk) => {
      if (gen === this.generation) this.term.write(chunk);
    };
    try {
      const id = await invoke<number>("pty_spawn", {
        cols: this.term.cols,
        rows: this.term.rows,
        onData,
      });
      if (gen !== this.generation) {
        void invoke("pty_kill", { id }).catch(() => {});
        return;
      }
      this.id = id;
      // The grid may have been resized while the spawn was in flight.
      void this.resize(this.term.cols, this.term.rows);
    } catch (err) {
      this.term.write(`\r\n\x1b[31m[ summon failed: ${String(err)} ]\x1b[0m\r\n`);
    }
  }

  write(data: string): void {
    if (this.id === null) return;
    void invoke("pty_write", { id: this.id, data }).catch((err) =>
      console.error("pty_write failed", err),
    );
  }

  async resize(cols: number, rows: number): Promise<void> {
    if (this.id === null) return;
    try {
      await invoke("pty_resize", { id: this.id, cols, rows });
    } catch (err) {
      console.error("pty_resize failed", err);
    }
  }
}
