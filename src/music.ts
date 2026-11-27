/** Quiet boom-bap bed synced to beat_bpm. No timers/audio when stopped (hidden). */

export interface MusicBed {
  start(): void;
  stop(): void;
  setEnabled(on: boolean): void;
  setBpm(bpm: number): void;
  readonly enabled: boolean;
}

export function createMusicBed(bpm: number): MusicBed {
  let enabled = false;
  let running = false;
  let currentBpm = Math.max(0, bpm);
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let timer: number | undefined;
  let step = 0;

  const kick = (t: number) => {
    if (!ctx || !master) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + 0.2);
  };

  const snare = (t: number) => {
    if (!ctx || !master) return;
    const frames = Math.floor(ctx.sampleRate * 0.08);
    const buf = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 1800;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + 0.1);
  };

  const hat = (t: number, open = false) => {
    if (!ctx || !master) return;
    const frames = Math.floor(ctx.sampleRate * (open ? 0.06 : 0.03));
    const buf = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = 7000;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(open ? 0.05 : 0.035, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (open ? 0.07 : 0.035));
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + (open ? 0.08 : 0.04));
  };

  const ensureCtx = () => {
    if (ctx) return;
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
  };

  const clearTimer = () => {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };

  const schedule = () => {
    clearTimer();
    if (!running || !enabled || currentBpm <= 0 || !ctx) return;
    const stepMs = 60000 / currentBpm / 2; // 8th notes at bpm
    const tick = () => {
      if (!ctx) return;
      const t = ctx.currentTime + 0.02;
      // classic boom-bap: kick on 1 & 3, snare on 2 & 4 (16th grid of 8 steps)
      const s = step % 8;
      if (s === 0 || s === 4) kick(t);
      if (s === 2 || s === 6) snare(t);
      if (s % 2 === 1) hat(t, s === 7);
      else hat(t, false);
      step += 1;
    };
    tick();
    timer = window.setInterval(tick, stepMs);
  };

  const start = () => {
    if (!enabled || currentBpm <= 0) return;
    ensureCtx();
    void ctx?.resume();
    running = true;
    step = 0;
    schedule();
  };

  const stop = () => {
    running = false;
    clearTimer();
    if (ctx?.state === "running") void ctx.suspend();
  };

  return {
    get enabled() {
      return enabled;
    },
    start,
    stop,
    setEnabled(on) {
      enabled = on;
      if (!on) stop();
    },
    setBpm(bpm) {
      currentBpm = Math.max(0, bpm);
      if (running) schedule();
    },
  };
}
