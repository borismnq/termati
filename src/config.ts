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
  summon_provider: string;
  summon_model: string;
  music_mode: boolean;
}

const DEFAULTS: Config = {
  hotkey: "F12",
  height_percent: 45,
  font_size: 16,
  opacity: 0.96,
  shell: null,
  beat_bpm: 90,
  renderer: "dom",
  theme: "crystal-blue",
  intro: "always",
  intro_style: "boot",
  crt: false,
  summon_provider: "ollama",
  summon_model: "gemma2:2b",
  music_mode: false,
};

export async function loadConfig(): Promise<Config> {
  try {
    return { ...DEFAULTS, ...(await invoke<Config>("get_config")) };
  } catch (err) {
    console.error("get_config failed, using defaults", err);
    return DEFAULTS;
  }
}

/** Validate, persist, and live-apply the whole Save Point. Returns the saved config. */
export async function saveConfig(config: Config): Promise<Config> {
  return { ...DEFAULTS, ...(await invoke<Config>("save_config", { config })) };
}
