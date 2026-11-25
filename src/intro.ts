import { play as playAwakening } from "./intros/awakening";
import { play as playBoot } from "./intros/boot";
import { play as playBeat } from "./intros/beat";

export interface IntroPalette {
  bg: string;
  surface: string;
  accent: string;
  cyan: string;
  ice: string;
  fg: string;
  muted: string;
}

/** Which first-launch intro to play. Aliases a/b/c also accepted in config. */
export type IntroStyle = "awakening" | "boot" | "beat";

const ALIASES: Record<string, IntroStyle> = {
  awakening: "awakening",
  boot: "boot",
  beat: "beat",
  a: "awakening",
  b: "boot",
  c: "beat",
  "crystal-awakening": "awakening",
  "boot-sequence": "boot",
  "beat-opening": "beat",
};

export function resolveIntroStyle(raw: string | null | undefined): IntroStyle {
  return ALIASES[(raw ?? "").trim().toLowerCase()] ?? "boot";
}

export function playIntro(
  root: HTMLElement,
  palette: IntroPalette,
  style: string = "boot",
  signal?: AbortSignal,
): Promise<void> {
  switch (resolveIntroStyle(style)) {
    case "boot":
      return playBoot(root, palette, signal);
    case "beat":
      return playBeat(root, palette, signal);
    case "awakening":
      return playAwakening(root, palette, signal);
  }
}
