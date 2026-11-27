import type { ITheme, Terminal } from "@xterm/xterm";

export interface CrystalPalette {
  bg: string;
  surface: string;
  accent: string;
  /** Secondary highlight (cyan in Crystal Blue). */
  cyan: string;
  ice: string;
  fg: string;
  muted: string;
  panelFrom: string;
  panelTo: string;
  border: string;
  glow: string;
}

export interface Crystal {
  name: string;
  xterm: ITheme;
  cursorOff: ITheme;
  palette: CrystalPalette;
}

export const DEFAULT_CRYSTAL = "crystal-blue";

type Ansi = Pick<
  ITheme,
  | "black"
  | "red"
  | "green"
  | "yellow"
  | "blue"
  | "magenta"
  | "cyan"
  | "white"
  | "brightBlack"
  | "brightRed"
  | "brightGreen"
  | "brightYellow"
  | "brightBlue"
  | "brightMagenta"
  | "brightCyan"
  | "brightWhite"
>;

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function crystal(name: string, palette: CrystalPalette, ansi: Ansi): Crystal {
  const xterm: ITheme = {
    // The panel paints the background (gradient + opacity) behind a transparent canvas.
    background: rgba(palette.bg, 0),
    foreground: palette.fg,
    cursor: palette.cyan,
    cursorAccent: palette.bg,
    selectionBackground: rgba(palette.accent, 0.35),
    selectionInactiveBackground: rgba(palette.accent, 0.2),
    scrollbarSliderBackground: rgba(palette.accent, 0.35),
    scrollbarSliderHoverBackground: rgba(palette.cyan, 0.55),
    scrollbarSliderActiveBackground: rgba(palette.cyan, 0.75),
    ...ansi,
  };
  // Cursor colors are excluded from the WebGL texture atlas key, so swapping them
  // on the beat reuses the existing atlas instead of rebuilding it.
  const cursorOff: ITheme = { ...xterm, cursor: "rgba(0, 0, 0, 0)", cursorAccent: palette.fg };
  return { name, xterm, cursorOff, palette };
}

export const themes: Record<string, Crystal> = {
  "crystal-blue": crystal(
    "Crystal Blue",
    {
      bg: "#070b1a",
      surface: "#0d1530",
      accent: "#3b82f6",
      cyan: "#5cc8ff",
      ice: "#e0f2ff",
      fg: "#c9d6ff",
      muted: "#5b6b99",
      panelFrom: "#1e3a8a",
      panelTo: "#0b1640",
      border: "#a9cbff",
      glow: "rgba(92, 200, 255, 0.45)",
    },
    {
      black: "#0b1020",
      red: "#ff6b8b",
      green: "#5ce0a8",
      yellow: "#ffd166",
      blue: "#3b82f6",
      magenta: "#b48cff",
      cyan: "#5cc8ff",
      white: "#c9d6ff",
      brightBlack: "#5b6b99",
      brightRed: "#ff94ab",
      brightGreen: "#8af0c4",
      brightYellow: "#ffe29a",
      brightBlue: "#7aa8ff",
      brightMagenta: "#d0b3ff",
      brightCyan: "#9ee0ff",
      brightWhite: "#e0f2ff",
    },
  ),

  "midnight-moogle": crystal(
    "Midnight Moogle",
    {
      bg: "#0d0820",
      surface: "#170f33",
      accent: "#8b6cf0",
      cyan: "#ff8fc7",
      ice: "#f3e8ff",
      fg: "#d6cbff",
      muted: "#7a6aa8",
      panelFrom: "#3b2a8a",
      panelTo: "#150c40",
      border: "#cdb8ff",
      glow: "rgba(255, 143, 199, 0.4)",
    },
    {
      black: "#150d2e",
      red: "#ff6b8b",
      green: "#7be0b0",
      yellow: "#ffd37a",
      blue: "#8b9cff",
      magenta: "#ff8fc7",
      cyan: "#7fd8ff",
      white: "#d6cbff",
      brightBlack: "#7a6aa8",
      brightRed: "#ff94ab",
      brightGreen: "#a4f0c8",
      brightYellow: "#ffe3a3",
      brightBlue: "#b3beff",
      brightMagenta: "#ffb3d9",
      brightCyan: "#a8e8ff",
      brightWhite: "#f3e8ff",
    },
  ),

  "boom-bap": crystal(
    "Boom Bap",
    {
      bg: "#0a0805",
      surface: "#16110a",
      accent: "#f5a524",
      cyan: "#ffd166",
      ice: "#fff1cf",
      fg: "#e8d5a8",
      muted: "#8a7650",
      panelFrom: "#5a3a0a",
      panelTo: "#1c1206",
      border: "#ffd98a",
      glow: "rgba(245, 165, 36, 0.4)",
    },
    {
      black: "#1a130a",
      red: "#e8553d",
      green: "#a8b84a",
      yellow: "#f5a524",
      blue: "#6c8fb5",
      magenta: "#c77d9a",
      cyan: "#6cb5a8",
      white: "#e8d5a8",
      brightBlack: "#8a7650",
      brightRed: "#ff7a5c",
      brightGreen: "#c6d46a",
      brightYellow: "#ffd166",
      brightBlue: "#8fb0d0",
      brightMagenta: "#e29bb6",
      brightCyan: "#8fd0c4",
      brightWhite: "#fff1cf",
    },
  ),

  matrix: crystal(
    "Matrix",
    {
      bg: "#020a04",
      surface: "#06140a",
      accent: "#22c55e",
      cyan: "#5dff9a",
      ice: "#d4ffe0",
      fg: "#9bf2b4",
      muted: "#3f7a52",
      panelFrom: "#0e4a24",
      panelTo: "#04160b",
      border: "#7dffa8",
      glow: "rgba(61, 255, 120, 0.4)",
    },
    {
      black: "#04120a",
      red: "#ff5c6c",
      green: "#22e060",
      yellow: "#d6f55c",
      blue: "#35a7c0",
      magenta: "#c78fd8",
      cyan: "#3ff0c0",
      white: "#9bf2b4",
      brightBlack: "#3f7a52",
      brightRed: "#ff8c98",
      brightGreen: "#66ff99",
      brightYellow: "#e8ff8c",
      brightBlue: "#6cc8e0",
      brightMagenta: "#dcb0e8",
      brightCyan: "#8cffe0",
      brightWhite: "#d4ffe0",
    },
  ),
};

export function crystalIds(): string[] {
  return Object.keys(themes);
}

export function resolveCrystal(id: string | undefined): string {
  return id && Object.prototype.hasOwnProperty.call(themes, id) ? id : DEFAULT_CRYSTAL;
}

const CSS_VARS: [string, keyof CrystalPalette][] = [
  ["--bg", "bg"],
  ["--surface", "surface"],
  ["--accent", "accent"],
  ["--cyan", "cyan"],
  ["--ice", "ice"],
  ["--fg", "fg"],
  ["--muted", "muted"],
  ["--panel-from", "panelFrom"],
  ["--panel-to", "panelTo"],
  ["--border", "border"],
  ["--glow", "glow"],
];

export function applyCrystal(
  panel: HTMLElement,
  c: Crystal,
  term: Terminal | null,
): void {
  for (const [prop, key] of CSS_VARS) panel.style.setProperty(prop, c.palette[key]);
  if (term) term.options.theme = c.xterm;
}
