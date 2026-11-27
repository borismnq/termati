import { invoke } from "@tauri-apps/api/core";

export interface HudSnapshot {
  cpu_pct: number;
  mem_used_bytes: number;
  mem_total_bytes: number;
  battery_pct: number | null;
  battery_charging: boolean | null;
  cwd: string | null;
  git_branch: string | null;
  python_env: string | null;
}

const INTERVAL_MS = 1500;

function fmtBytes(n: number): string {
  if (n >= 1 << 30) return `${(n / (1 << 30)).toFixed(1)}G`;
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(0)}M`;
  return `${Math.round(n / 1024)}K`;
}

function trunc(path: string | null, max = 28): string {
  if (!path) return "—";
  if (path.length <= max) return path;
  return "…" + path.slice(-(max - 1));
}

export interface Hud {
  el: HTMLElement;
  start(
    getPid: () => Promise<number | null>,
    onTick?: () => void,
  ): void;
  stop(): void;
  refresh(): void;
}

export function createHud(): Hud {
  const el = document.createElement("footer");
  el.id = "hud";
  el.innerHTML = `
    <span class="hud-chip" data-k="cpu">CPU <b>0%</b></span>
    <span class="hud-bar" data-k="mem"><i></i></span>
    <span class="hud-chip" data-k="ram">RAM <b>—</b></span>
    <span class="hud-chip" data-k="bat">BAT <b>—</b></span>
    <span class="hud-sep">│</span>
    <span class="hud-chip" data-k="cwd">PATH <b>—</b></span>
    <span class="hud-chip" data-k="git">GIT <b>—</b></span>
    <span class="hud-chip" data-k="py">PY <b>—</b></span>
    <span class="hud-spacer"></span>
    <span class="hud-chip" data-k="clock"><b>—</b></span>
  `;

  let timer: number | undefined;
  let getPid: (() => Promise<number | null>) | null = null;
  let onTick: (() => void) | undefined;

  const set = (key: string, text: string) => {
    const b = el.querySelector(`[data-k="${key}"] b`);
    if (b) b.textContent = text;
  };

  const paint = (snap: HudSnapshot) => {
    set("cpu", `${Math.round(snap.cpu_pct)}%`);
    const memPct =
      snap.mem_total_bytes > 0 ? snap.mem_used_bytes / snap.mem_total_bytes : 0;
    const bar = el.querySelector<HTMLElement>('[data-k="mem"] > i');
    if (bar) bar.style.width = `${Math.min(100, memPct * 100).toFixed(0)}%`;
    set(
      "ram",
      `${fmtBytes(snap.mem_used_bytes)}/${fmtBytes(snap.mem_total_bytes)}`,
    );
    if (snap.battery_pct != null) {
      const bolt = snap.battery_charging ? "+" : "";
      set("bat", `${snap.battery_pct}%${bolt}`);
    } else {
      set("bat", "—");
    }
    set("cwd", trunc(snap.cwd));
    set("git", snap.git_branch ?? "—");
    set("py", snap.python_env ?? "—");
    const now = new Date();
    set(
      "clock",
      now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    );
  };

  const tick = async () => {
    try {
      const pid = (await getPid?.()) ?? null;
      const snap = await invoke<HudSnapshot>("get_hud", { pid });
      paint(snap);
    } catch (err) {
      console.warn("get_hud failed", err);
    }
    onTick?.();
  };

  return {
    el,
    start(fn, tickHook) {
      getPid = fn;
      onTick = tickHook;
      void tick();
      clearInterval(timer);
      timer = window.setInterval(() => void tick(), INTERVAL_MS);
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
      onTick = undefined;
    },
    refresh() {
      void tick();
    },
  };
}
