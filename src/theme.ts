import type { ITheme } from "@xterm/xterm";

export const CURSOR = "#5cc8ff";
export const FOREGROUND = "#c9d6ff";

export const crystalBlue: ITheme = {
  // The panel paints the background (gradient + opacity) behind a transparent canvas.
  background: "rgba(7, 11, 26, 0)",
  foreground: FOREGROUND,
  cursor: CURSOR,
  cursorAccent: "#070b1a",
  selectionBackground: "rgba(59, 130, 246, 0.35)",
  selectionInactiveBackground: "rgba(59, 130, 246, 0.2)",
  scrollbarSliderBackground: "rgba(59, 130, 246, 0.35)",
  scrollbarSliderHoverBackground: "rgba(92, 200, 255, 0.55)",
  scrollbarSliderActiveBackground: "rgba(92, 200, 255, 0.75)",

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
};

// Cursor colors are excluded from the WebGL texture atlas key, so swapping them
// on the beat reuses the existing atlas instead of rebuilding it.
export const crystalBlueCursorOff: ITheme = {
  ...crystalBlue,
  cursor: "rgba(0, 0, 0, 0)",
  cursorAccent: FOREGROUND,
};
