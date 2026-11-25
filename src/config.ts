import { invoke } from "@tauri-apps/api/core";

export interface Config {
  hotkey: string;
  height_percent: number;
  font_size: number;
  opacity: number;
  shell: string | null;
  beat_bpm: number;
  renderer: "dom" | "webgl";
  theme: string;
  intro: "once" | "always" | "never";
  intro_style: string;
  crt: boolean;
}

const DEFAULTS: Config = {
  hotkey: "Alt+Space",
  height_percent: 45,
  font_size: 15,
  opacity: 0.96,
  shell: null,
  beat_bpm: 90,
  renderer: "dom",
  theme: "crystal-blue",
  intro: "once",
  intro_style: "awakening",
  crt: false,
};

export async function loadConfig(): Promise<Config> {
  try {
    return { ...DEFAULTS, ...(await invoke<Config>("get_config")) };
  } catch (err) {
    console.error("get_config failed, using defaults", err);
    return DEFAULTS;
  }
}
