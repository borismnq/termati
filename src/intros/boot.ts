import type { IntroPalette } from "../intro";

interface RGB {
  r: number;
  g: number;
  b: number;
}

interface DerivedColors {
  bg: RGB;
  abyss: RGB;
  surface: RGB;
  panelTop: RGB;
  panelBot: RGB;
  accent: RGB;
  crystalDark: RGB;
  crystalMid: RGB;
  cyan: RGB;
  ice: RGB;
  fg: RGB;
  muted: RGB;
  bgCss: string;
  abyssCss: string;
  surfaceCss: string;
  panelTopCss: string;
  panelBotCss: string;
  accentCss: string;
  crystalDarkCss: string;
  crystalMidCss: string;
  cyanCss: string;
  iceCss: string;
  fgCss: string;
  mutedCss: string;
}

const BPM = 90;
const BEAT_SEC = 60 / BPM; // 0.666667s per beat
// Wall-clock stretch: 1 = original pace, >1 = slower. Keeps relative beat timing.
const PACE = 1.22;

// Timeline constants (script seconds, locked to 90 BPM; wall clock = these * PACE)
const T_BOOT_END = 1.05;
const T_TRANSITION_START = 1.05;
const T_TRANSITION_END = 1.56;
const T_CRYSTAL_DROP_START = 1.52;
const T_CRYSTAL_IMPACT = 1.78;
const T_TITLE_SLAM = 2.0; // Exact Beat 3
const T_BEAT_4 = BEAT_SEC * 4; // 2.6667s
const T_BEAT_5 = BEAT_SEC * 5; // 3.3333s (3rd beat of menu -> confirm!)
const T_WIPE_START = 3.65;
const T_TOTAL = 4.25;
const T_REDUCED_TOTAL = 0.9;
/** Script time where we freeze on the title/Start page until Enter. */
const T_HOLD = T_WIPE_START;

const BIOS_LINES: ReadonlyArray<{
  label: string;
  status: string;
  start: number;
  end: number;
}> = [
  { label: "TERMATI v0.1", status: "OK", start: 0.04, end: 0.25 },
  { label: "loading crystal", status: "OK", start: 0.22, end: 0.44 },
  { label: "tuning 90 BPM", status: "OK", start: 0.41, end: 0.64 },
  { label: "python summoned", status: "OK", start: 0.62, end: 0.85 },
];

// 21x31 multi-faceted Final Fantasy crystal sprite.
// 0=outline, 1=deep, 2=dark, 3=accent, 4=mid, 5=cyan, 6=ice
const CRYSTAL_RAW: readonly string[] = [
  "..........6..........",
  ".........565.........",
  "........56654........",
  ".......4566543.......",
  "......456554433......",
  ".....45654433322.....",
  "....3565445433222....",
  "...346544565432221...",
  "..34554356654322111..",
  "..45543356654322111..",
  ".3454334566543221111.",
  ".3454334565433221111.",
  ".3454334555433221111.",
  ".2454334554433221111.",
  ".2354334554332221111.",
  ".2344334544332211111.",
  ".2344333444332211111.",
  ".2343323443322211111.",
  ".2343323443322111111.",
  ".1233323433322111111.",
  ".1233223433221111111.",
  "..12322333322111111..",
  "..12322233222111111..",
  "...122223322211111...",
  "....1222332211111....",
  ".....12223221111.....",
  "......122221111......",
  ".......1222111.......",
  "........12211........",
  ".........121.........",
  "..........1..........",
];

// 13x9 classic FF gloved pointing hand sprite.
// 0=outline, 3=cuff(accent), 5=shade(cyan), 6=glove(ice)
const HAND_SPRITE: readonly string[] = [
  "....00000....",
  "...0666660...",
  "..0666666600.",
  ".066666666660",
  "0366666665550",
  "033666665000.",
  ".033666650...",
  "..0335550....",
  "...00000.....",
];

// 7x11 miniature crystal for the BIOS diagnostics panel
const MINI_CRYSTAL: readonly string[] = [
  "...6...",
  "..564..",
  ".45643.",
  "3455432",
  "3454322",
  "2344321",
  "2343221",
  ".23321.",
  "..221..",
  "...1...",
];

// Precompute 1px outline around the hero crystal once at module load
const CRYSTAL_SPRITE: readonly string[] = (() => {
  const h = CRYSTAL_RAW.length;
  const w = CRYSTAL_RAW[0].length;
  const paddedH = h + 2;
  const paddedW = w + 2;
  const grid: string[][] = Array.from({ length: paddedH }, () =>
    Array.from({ length: paddedW }, () => "."),
  );
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      grid[y + 1][x + 1] = CRYSTAL_RAW[y][x];
    }
  }
  const out: string[][] = grid.map((row) => [...row]);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let y = 0; y < paddedH; y++) {
    for (let x = 0; x < paddedW; x++) {
      if (grid[y][x] !== ".") continue;
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < paddedW && ny >= 0 && ny < paddedH && grid[ny][nx] !== ".") {
          out[y][x] = "0";
          break;
        }
      }
    }
  }
  return out.map((row) => row.join(""));
})();

function parseHex(hex: string): RGB {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16) || 0,
      g: parseInt(clean[1] + clean[1], 16) || 0,
      b: parseInt(clean[2] + clean[2], 16) || 0,
    };
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return { r: 7, g: 11, b: 26 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp01(t);
  return {
    r: Math.round(a.r + (b.r - a.r) * k),
    g: Math.round(a.g + (b.g - a.g) * k),
    b: Math.round(a.b + (b.b - a.b) * k),
  };
}

function scaleRgb(c: RGB, factor: number): RGB {
  return {
    r: Math.min(255, Math.max(0, Math.round(c.r * factor))),
    g: Math.min(255, Math.max(0, Math.round(c.g * factor))),
    b: Math.min(255, Math.max(0, Math.round(c.b * factor))),
  };
}

function rgbCss(c: RGB): string {
  return `rgb(${c.r},${c.g},${c.b})`;
}

function rgbaCss(c: RGB, alpha: number): string {
  return `rgba(${c.r},${c.g},${c.b},${clamp01(alpha).toFixed(3)})`;
}

function deriveColors(p: IntroPalette): DerivedColors {
  const bg = parseHex(p.bg);
  const surface = parseHex(p.surface);
  const accent = parseHex(p.accent);
  const cyan = parseHex(p.cyan);
  const ice = parseHex(p.ice);
  const fg = parseHex(p.fg);
  const muted = parseHex(p.muted);

  const abyss = scaleRgb(bg, 0.45);
  const panelTop = mixRgb(accent, surface, 0.52);
  const panelBot = mixRgb(surface, bg, 0.58);
  const crystalDark = mixRgb(surface, accent, 0.36);
  const crystalMid = mixRgb(accent, cyan, 0.48);

  return {
    bg,
    abyss,
    surface,
    panelTop,
    panelBot,
    accent,
    crystalDark,
    crystalMid,
    cyan,
    ice,
    fg,
    muted,
    bgCss: rgbCss(bg),
    abyssCss: rgbCss(abyss),
    surfaceCss: rgbCss(surface),
    panelTopCss: rgbCss(panelTop),
    panelBotCss: rgbCss(panelBot),
    accentCss: rgbCss(accent),
    crystalDarkCss: rgbCss(crystalDark),
    crystalMidCss: rgbCss(crystalMid),
    cyanCss: rgbCss(cyan),
    iceCss: rgbCss(ice),
    fgCss: rgbCss(fg),
    mutedCss: rgbCss(muted),
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const k = clamp01(t);
  return 1 - (1 - k) ** 3;
}

function easeInCubic(t: number): number {
  const k = clamp01(t);
  return k * k * k;
}

function easeOutBack(t: number): number {
  const k = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2;
}

// Deterministic pseudo-random [0, 1) from integer seed
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

// Boom-bap 90 BPM beat envelopes
function kickAt(t: number): number {
  if (t < 0) return 0;
  const frac = (t / BEAT_SEC) % 1;
  return Math.exp(-frac * 8.5);
}

function snareAt(t: number): number {
  const shifted = t - BEAT_SEC * 0.5;
  if (shifted < 0) return 0;
  const frac = (shifted / BEAT_SEC) % 1;
  return Math.exp(-frac * 12);
}

// Crisp Final Fantasy pixel-bevel menu box on the low-res buffer
function drawFFWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  c: DerivedColors,
  alpha = 1,
  flash = 0,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const iw = Math.round(w);
  const ih = Math.round(h);
  if (iw < 6 || ih < 6 || alpha <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = clamp01(alpha);

  // Outer drop shadow
  ctx.fillStyle = rgbaCss(c.abyss, 0.72);
  ctx.fillRect(ix + 2, iy + 2, iw, ih);

  // Interior blue vertical gradient
  const grad = ctx.createLinearGradient(0, iy + 2, 0, iy + ih - 2);
  const topCol = flash > 0.01 ? mixRgb(c.panelTop, c.cyan, flash * 0.6) : c.panelTop;
  const botCol = flash > 0.01 ? mixRgb(c.panelBot, c.accent, flash * 0.45) : c.panelBot;
  grad.addColorStop(0, rgbCss(topCol));
  grad.addColorStop(1, rgbCss(botCol));
  ctx.fillStyle = grad;
  ctx.fillRect(ix + 2, iy + 2, iw - 4, ih - 4);

  // Subtle horizontal pixel scanline texture inside the menu panel
  ctx.fillStyle = rgbaCss(c.abyss, 0.16);
  for (let sy = iy + 3; sy < iy + ih - 2; sy += 2) {
    ctx.fillRect(ix + 2, sy, iw - 4, 1);
  }

  // Dark 1px outer border (clipped corners)
  ctx.fillStyle = c.abyssCss;
  ctx.fillRect(ix + 2, iy, iw - 4, 1);
  ctx.fillRect(ix + 2, iy + ih - 1, iw - 4, 1);
  ctx.fillRect(ix, iy + 2, 1, ih - 4);
  ctx.fillRect(ix + iw - 1, iy + 2, 1, ih - 4);
  ctx.fillRect(ix + 1, iy + 1, 1, 1);
  ctx.fillRect(ix + iw - 2, iy + 1, 1, 1);
  ctx.fillRect(ix + 1, iy + ih - 2, 1, 1);
  ctx.fillRect(ix + iw - 2, iy + ih - 2, 1, 1);

  // Crisp bright ice rim (1px inset)
  ctx.fillStyle = flash > 0.1 ? c.iceCss : rgbCss(mixRgb(c.ice, c.fg, 0.25));
  ctx.fillRect(ix + 2, iy + 1, iw - 4, 1);
  ctx.fillRect(ix + 2, iy + ih - 2, iw - 4, 1);
  ctx.fillRect(ix + 1, iy + 2, 1, ih - 4);
  ctx.fillRect(ix + iw - 2, iy + 2, 1, ih - 4);

  // Inner cyan highlight top/left & muted bevel bottom/right
  ctx.fillStyle = rgbaCss(c.cyan, 0.55);
  ctx.fillRect(ix + 2, iy + 2, iw - 4, 1);
  ctx.fillRect(ix + 2, iy + 2, 1, ih - 4);
  ctx.fillStyle = rgbaCss(c.muted, 0.5);
  ctx.fillRect(ix + 3, iy + ih - 3, iw - 5, 1);
  ctx.fillRect(ix + iw - 3, iy + 3, 1, ih - 5);

  ctx.restore();
}

function drawCrystalSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  c: DerivedColors,
  opts: {
    scaleX?: number;
    scaleY?: number;
    flare?: number;
    sheenPhase?: number;
    alpha?: number;
  } = {},
): void {
  const sx = opts.scaleX ?? 1;
  const sy = opts.scaleY ?? 1;
  const flare = clamp01(opts.flare ?? 0);
  const sheenPhase = opts.sheenPhase ?? -99;
  const alpha = clamp01(opts.alpha ?? 1);
  if (alpha <= 0.01) return;

  const h = CRYSTAL_SPRITE.length;
  const w = CRYSTAL_SPRITE[0].length;
  const halfW = w / 2;
  const halfH = h / 2;

  const paletteRamp: Record<string, RGB> = {
    "0": c.abyss,
    "1": mixRgb(c.bg, c.surface, 0.65),
    "2": c.crystalDark,
    "3": c.accent,
    "4": c.crystalMid,
    "5": c.cyan,
    "6": c.ice,
  };

  ctx.save();
  ctx.globalAlpha = alpha;
  for (let y = 0; y < h; y++) {
    const row = CRYSTAL_SPRITE[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      if (ch === ".") continue;
      let col = paletteRamp[ch];
      if (ch !== "0") {
        // Diagonal specular sheen sweeping down the facets
        const diag = (x + y * 0.75) / (w + h * 0.75);
        const sheenDist = Math.abs(diag - sheenPhase);
        if (sheenDist < 0.075) {
          col = mixRgb(col, c.ice, (1 - sheenDist / 0.075) * 0.8);
        }
        // Beat / impact flare
        if (flare > 0.01) {
          col = mixRgb(col, c.ice, flare * (ch >= "4" ? 0.85 : 0.45));
        }
      }
      ctx.fillStyle = rgbCss(col);
      const px = Math.round(cx + (x - halfW) * sx);
      const py = Math.round(cy + (y - halfH) * sy);
      const pw = Math.max(1, Math.ceil(sx));
      const ph = Math.max(1, Math.ceil(sy));
      ctx.fillRect(px, py, pw, ph);
    }
  }
  ctx.restore();
}

function drawHandSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  c: DerivedColors,
  bright = false,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const map: Record<string, string> = {
    "0": c.abyssCss,
    "3": bright ? c.cyanCss : c.accentCss,
    "5": bright ? c.iceCss : c.cyanCss,
    "6": c.iceCss,
  };
  for (let r = 0; r < HAND_SPRITE.length; r++) {
    const row = HAND_SPRITE[r];
    for (let col = 0; col < row.length; col++) {
      const ch = row[col];
      if (ch === ".") continue;
      ctx.fillStyle = map[ch];
      ctx.fillRect(ix + col, iy + r, 1, 1);
    }
  }
}

function drawMiniCrystal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  fillFraction: number,
  c: DerivedColors,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const h = MINI_CRYSTAL.length;
  const filledRows = Math.round(clamp01(fillFraction) * h);
  const map: Record<string, string> = {
    "1": c.crystalDarkCss,
    "2": c.accentCss,
    "3": c.accentCss,
    "4": c.crystalMidCss,
    "5": c.cyanCss,
    "6": c.iceCss,
  };
  for (let r = 0; r < h; r++) {
    const row = MINI_CRYSTAL[r];
    const fromBottom = h - 1 - r;
    const isFilled = fromBottom < filledRows;
    for (let col = 0; col < row.length; col++) {
      const ch = row[col];
      if (ch === ".") continue;
      ctx.fillStyle = isFilled ? map[ch] : rgbaCss(c.muted, 0.35);
      ctx.fillRect(ix + col, iy + r, 1, 1);
    }
  }
}

function drawPixelStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  ctx.fillStyle = color;
  if (size <= 1) {
    ctx.fillRect(ix, iy, 1, 1);
    return;
  }
  ctx.fillRect(ix, iy, 1, 1);
  ctx.fillRect(ix - 1, iy, 1, 1);
  ctx.fillRect(ix + 1, iy, 1, 1);
  ctx.fillRect(ix, iy - 1, 1, 1);
  ctx.fillRect(ix, iy + 1, 1, 1);
  if (size >= 3) {
    ctx.fillRect(ix - 2, iy, 1, 1);
    ctx.fillRect(ix + 2, iy, 1, 1);
    ctx.fillRect(ix, iy - 2, 1, 1);
    ctx.fillRect(ix, iy + 2, 1, 1);
  }
}

function drawPixelDiamondRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  thickness = 1,
): void {
  const r = Math.round(radius);
  if (r < 2) return;
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const dx = r - Math.abs(dy);
    ctx.fillRect(icx - dx, icy + dy, thickness, 1);
    if (dx > 0) ctx.fillRect(icx + dx, icy + dy, thickness, 1);
  }
}

function computeLayout(cssW: number, cssH: number) {
  // Integer pixel upscale factor tuned for wide dropdown windows (~1280x360 -> px=3, vw~426, vh~120)
  const px = Math.max(2, Math.min(4, Math.floor(Math.min(cssW / 320, cssH / 110))));
  const vw = Math.max(160, Math.ceil(cssW / px));
  const vh = Math.max(72, Math.ceil(cssH / px));
  return { px, vw, vh };
}

export function play(
  root: HTMLElement,
  palette: IntroPalette,
  signal?: AbortSignal,
): Promise<void> {
  // Non-blocking font warm-up in case caller only preloaded Departure Mono
  if (document.fonts && typeof document.fonts.load === "function") {
    void document.fonts.load('16px "Press Start 2P"').catch(() => []);
    void document.fonts.load('14px "Departure Mono"').catch(() => []);
  }

  const reducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const colors = deriveColors(palette);

  const overlay = document.createElement("div");
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.cssText =
    "position:absolute;inset:0;z-index:999;overflow:hidden;user-select:none;cursor:pointer;touch-action:none;";

  const canvas = document.createElement("canvas");
  canvas.style.cssText = "width:100%;height:100%;display:block;image-rendering:pixelated;";
  overlay.appendChild(canvas);
  root.appendChild(overlay);

  const mainCtx = canvas.getContext("2d");
  if (!mainCtx) {
    overlay.remove();
    return Promise.resolve();
  }

  const pixelCanvas = document.createElement("canvas");
  const pctx = pixelCanvas.getContext("2d");
  if (!pctx) {
    overlay.remove();
    return Promise.resolve();
  }

  let cssW = 1;
  let cssH = 1;
  let dpr = 1;
  let px = 3;
  let vw = 320;
  let vh = 120;

  const syncSize = () => {
    const rect = root.getBoundingClientRect();
    cssW = Math.max(1, Math.round(rect.width));
    cssH = Math.max(1, Math.round(rect.height));
    dpr = Math.min(3, window.devicePixelRatio || 1);

    const backingW = Math.max(1, Math.round(cssW * dpr));
    const backingH = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    const layout = computeLayout(cssW, cssH);
    px = layout.px;
    vw = layout.vw;
    vh = layout.vh;
    if (pixelCanvas.width !== vw || pixelCanvas.height !== vh) {
      pixelCanvas.width = vw;
      pixelCanvas.height = vh;
    }
  };

  syncSize();

  return new Promise<void>((resolve) => {
    let finished = false;
    let rafId = 0;
    // run → hold (title/Start page) → exit (wipe) → done
    let phase: "run" | "hold" | "exit" = "run";
    let holdWall0 = 0;
    let exitWall0 = 0;
    let showEnterHint = false;

    const ro = new ResizeObserver(() => {
      syncSize();
    });
    ro.observe(root);

    const onWindowResize = () => syncSize();

    const onAbort = () => finish();

    function finish() {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener("resize", onWindowResize);
      window.removeEventListener("keydown", onKeyDown, true);
      overlay.removeEventListener("pointerdown", onPointerDown);
      signal?.removeEventListener("abort", onAbort);
      overlay.remove();
      resolve();
    }

    const beginExit = () => {
      if (phase !== "hold") return;
      phase = "exit";
      showEnterHint = false;
      exitWall0 = performance.now();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      e.preventDefault();
      e.stopPropagation();
      if (phase === "hold") {
        if (e.key === "Enter") beginExit();
        else if (e.key === "Escape") finish();
        return;
      }
      // During run/exit, any key skips the rest of the intro.
      finish();
    };

    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (phase === "hold") {
        beginExit();
        return;
      }
      finish();
    };

    window.addEventListener("resize", onWindowResize);
    window.addEventListener("keydown", onKeyDown, true);
    overlay.addEventListener("pointerdown", onPointerDown);
    if (signal) {
      if (signal.aborted) {
        finish();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    const startTime = performance.now();

    // Render hero scene (shared by Phase 3, Phase 4, Phase 5, and Reduced Motion)
    const renderHeroStage = (
      t: number,
      opts: {
        stageAlpha: number;
        reduced: boolean;
        shakeX: number;
        shakeY: number;
      },
    ) => {
      const { stageAlpha, reduced, shakeX, shakeY } = opts;
      const compact = vw < 260;

      // 1. Rich Crystal Blue arena background on low-res buffer
      pctx.save();
      pctx.globalAlpha = stageAlpha;
      const bgGrad = pctx.createLinearGradient(0, 0, 0, vh);
      bgGrad.addColorStop(0, colors.surfaceCss);
      bgGrad.addColorStop(0.55, colors.bgCss);
      bgGrad.addColorStop(1, colors.abyssCss);
      pctx.fillStyle = bgGrad;
      pctx.fillRect(0, 0, vw, vh);

      // Subtle stepped radial mana aura behind the crystal
      const crystalBaseX = compact ? Math.round(vw * 0.24) : Math.round(vw * 0.28);
      const crystalBaseY = Math.round(vh * 0.49);
      const beatKick = reduced ? 0.2 : kickAt(Math.max(0, t - T_TITLE_SLAM));
      const beatSnare = reduced ? 0 : snareAt(Math.max(0, t - T_TITLE_SLAM));

      // Concentric pixel halo discs
      const haloPulse = 1 + beatKick * 0.22;
      const haloRadii = [
        { r: Math.round(44 * haloPulse), col: rgbaCss(colors.accent, 0.14) },
        { r: Math.round(30 * haloPulse), col: rgbaCss(colors.accent, 0.22) },
        { r: Math.round(18 * haloPulse), col: rgbaCss(colors.cyan, 0.28 + beatKick * 0.18) },
      ];
      for (const h of haloRadii) {
        pctx.fillStyle = h.col;
        for (let dy = -h.r; dy <= h.r; dy++) {
          const span = Math.floor(Math.sqrt(h.r * h.r - dy * dy));
          pctx.fillRect(crystalBaseX - span, crystalBaseY + dy, span * 2, 1);
        }
      }

      // Subtle perspective pixel grid floor in the lower third
      const horizonY = Math.round(vh * 0.72);
      pctx.fillStyle = rgbaCss(colors.accent, 0.14 + beatKick * 0.08);
      for (let i = 0; i < 4; i++) {
        const gy = horizonY + Math.round((i * i * (vh - horizonY)) / 14);
        if (gy < vh) pctx.fillRect(4, gy, vw - 8, 1);
      }

      // Subtle ambient drifting mana motes across the wide stage
      for (let i = 0; i < 24; i++) {
        const sx = Math.floor(hash(i * 13 + 7) * (vw - 12)) + 6;
        const speed = 5 + hash(i * 19 + 3) * 10;
        const sy =
          vh - 6 - ((Math.floor(hash(i * 29 + 1) * vh + (reduced ? 0 : t * speed))) % (vh - 12));
        const twinkle = reduced ? 0.5 : 0.35 + 0.65 * Math.abs(Math.sin(t * 4.5 + i * 1.9));
        const isBig = i % 5 === 0 && twinkle > 0.72;
        const col = i % 3 === 0 ? colors.ice : i % 2 === 0 ? colors.cyan : colors.accent;
        drawPixelStar(pctx, sx, sy, isBig ? 2 : 1, rgbaCss(col, twinkle * 0.7));
      }

      // Outer crisp FF stage border frame (gives instant SNES cartridge polish)
      pctx.fillStyle = rgbaCss(colors.accent, 0.48);
      pctx.fillRect(3, 3, vw - 6, 1);
      pctx.fillRect(3, vh - 4, vw - 6, 1);
      pctx.fillRect(3, 3, 1, vh - 6);
      pctx.fillRect(vw - 4, 3, 1, vh - 6);
      // Corner pixel gems
      pctx.fillStyle = colors.cyanCss;
      pctx.fillRect(3, 3, 3, 1);
      pctx.fillRect(3, 3, 1, 3);
      pctx.fillRect(vw - 6, 3, 3, 1);
      pctx.fillRect(vw - 4, 3, 1, 3);
      pctx.fillRect(3, vh - 4, 3, 1);
      pctx.fillRect(3, vh - 6, 1, 3);
      pctx.fillRect(vw - 6, vh - 4, 3, 1);
      pctx.fillRect(vw - 4, vh - 6, 1, 3);

      // 2. Hero Crystal physics: drop, squash-stretch bounce, then levitate
      let crystalY = crystalBaseY;
      let scaleX = 1;
      let scaleY = 1;
      let crystalFlare = 0;

      if (!reduced) {
        if (t < T_CRYSTAL_DROP_START) {
          crystalY = -40;
        } else if (t < T_CRYSTAL_IMPACT) {
          // Fast gravity drop with vertical motion stretch
          const p = (t - T_CRYSTAL_DROP_START) / (T_CRYSTAL_IMPACT - T_CRYSTAL_DROP_START);
          const fall = easeInCubic(p);
          crystalY = -22 + (crystalBaseY + 22) * fall;
          scaleX = 0.85;
          scaleY = 1.2;
          // Speed streak behind falling crystal
          pctx.fillStyle = rgbaCss(colors.cyan, 0.35 * p);
          pctx.fillRect(crystalBaseX - 3, Math.max(4, Math.round(crystalY - 28)), 6, 20);
          pctx.fillStyle = rgbaCss(colors.ice, 0.45 * p);
          pctx.fillRect(crystalBaseX - 1, Math.max(4, Math.round(crystalY - 34)), 2, 24);
        } else {
          // Damped impact bounce + rhythmic levitation bob
          const sinceImpact = t - T_CRYSTAL_IMPACT;
          const bounce = Math.abs(Math.sin(sinceImpact * 11.5)) * Math.exp(-sinceImpact * 5.2) * 10;
          const squashEnv = Math.exp(-sinceImpact * 10);
          const squashOsc = Math.cos(sinceImpact * 22);
          scaleX = 1 + squashEnv * squashOsc * 0.24;
          scaleY = 1 - squashEnv * squashOsc * 0.2;
          const floatBob = Math.sin(sinceImpact * 3.1) * 2.1;
          crystalY = crystalBaseY - bounce + floatBob;
          crystalFlare = Math.max(
            Math.exp(-sinceImpact * 7) * 0.85,
            t >= T_TITLE_SLAM ? beatKick * 0.65 : 0,
          );
        }
      }

      // Ground shimmer shadow beneath crystal
      if (t >= T_CRYSTAL_IMPACT - 0.08 || reduced) {
        const shadowY = crystalBaseY + 21;
        const heightOffset = Math.max(0, crystalBaseY - crystalY);
        const shadowW = Math.max(6, Math.round(18 - heightOffset * 0.35 + beatKick * 4));
        pctx.fillStyle = rgbaCss(colors.accent, 0.32);
        pctx.fillRect(crystalBaseX - Math.floor(shadowW / 2), shadowY, shadowW, 1);
        pctx.fillStyle = rgbaCss(colors.cyan, 0.45 + beatKick * 0.3);
        pctx.fillRect(crystalBaseX - Math.floor(shadowW / 3), shadowY + 2, Math.floor((shadowW * 2) / 3), 1);
      }

      // Expanding diamond shockwaves on Crystal Impact & Beats 3, 4, 5
      if (!reduced) {
        const waveTimes = [T_CRYSTAL_IMPACT, T_TITLE_SLAM, T_BEAT_4, T_BEAT_5];
        for (let wi = 0; wi < waveTimes.length; wi++) {
          const wt = t - waveTimes[wi];
          if (wt >= 0 && wt < 0.55) {
            const wp = wt / 0.55;
            const radius = 10 + easeOutCubic(wp) * (wi <= 1 ? 58 : 42);
            const wAlpha = (1 - wp) * (wi <= 1 ? 0.85 : 0.55);
            drawPixelDiamondRing(
              pctx,
              crystalBaseX,
              crystalBaseY,
              radius,
              rgbaCss(wi === 1 ? colors.ice : colors.cyan, wAlpha),
              wi <= 1 ? 2 : 1,
            );
          }
        }
      }

      // Impact sparks bursting outward from crystal impact and title slam
      if (!reduced && t >= T_CRYSTAL_IMPACT) {
        const burstEvents = [
          { at: T_CRYSTAL_IMPACT, count: 22, speed: 56, seed: 100 },
          { at: T_TITLE_SLAM, count: 18, speed: 68, seed: 200 },
        ];
        for (const b of burstEvents) {
          const dt = t - b.at;
          if (dt < 0 || dt > 0.95) continue;
          const life = dt / 0.95;
          for (let i = 0; i < b.count; i++) {
            const angle = (i / b.count) * Math.PI * 2 + (hash(b.seed + i) - 0.5) * 0.35;
            const spd = b.speed * (0.45 + hash(b.seed + i * 7) * 0.8);
            const dist = spd * (1 - Math.exp(-dt * 4.5)) * 0.42;
            const gravity = 16 * dt * dt;
            const sx = crystalBaseX + Math.cos(angle) * dist * 1.25;
            const sy = crystalBaseY + Math.sin(angle) * dist + gravity;
            const alpha = (1 - life) * (0.5 + 0.5 * hash(b.seed + i * 11));
            const col = i % 3 === 0 ? colors.ice : i % 2 === 0 ? colors.cyan : colors.accent;
            drawPixelStar(pctx, sx, sy, life < 0.32 && i % 3 === 0 ? 2 : 1, rgbaCss(col, alpha));
          }
        }
      }

      // Draw the hand-crafted pixel crystal
      const sheenPhase = reduced ? 0.42 : ((t * 0.65) % 1.4) - 0.2;
      if (crystalY > -30) {
        drawCrystalSprite(pctx, crystalBaseX, crystalY, colors, {
          scaleX,
          scaleY,
          flare: crystalFlare,
          sheenPhase,
          alpha: stageAlpha,
        });
      }

      // Orbiting pixel sparkles around the crystal
      if (t >= T_CRYSTAL_IMPACT || reduced) {
        const orbitFade = reduced ? 1 : clamp01((t - T_CRYSTAL_IMPACT) / 0.35);
        for (let i = 0; i < 6; i++) {
          const angle = (reduced ? 0.5 : t * 1.9) + (i * Math.PI * 2) / 6;
          const ox = crystalBaseX + Math.cos(angle) * (16 + (i % 2) * 5);
          const oy = crystalY + Math.sin(angle) * (11 + (i % 3) * 3);
          const twinkle = reduced ? 0.8 : 0.45 + 0.55 * Math.sin(t * 9 + i * 2.1);
          drawPixelStar(
            pctx,
            ox,
            oy,
            twinkle > 0.78 ? 2 : 1,
            rgbaCss(i % 2 === 0 ? colors.ice : colors.cyan, orbitFade * twinkle),
          );
        }
      }

      // 3. Final Fantasy "Start >" Menu Box (appears right after Title Slam!)
      const heroRightX = compact ? Math.round(vw * 0.42) : Math.round(vw * 0.43);
      const menuAppear = reduced ? 1 : easeOutCubic((t - (T_TITLE_SLAM + 0.1)) / 0.22);
      const isConfirmed = !reduced && t >= T_BEAT_5;
      const confirmFlash = isConfirmed
        ? Math.floor((t - T_BEAT_5) * 16) % 2 === 0
          ? 0.9
          : 0.25
        : 0;

      const menuW = Math.min(138, Math.max(92, Math.round(vw * 0.32)));
      const menuH = 22;
      const menuX = heroRightX;
      const menuY = Math.round(vh * 0.58);

      if (menuAppear > 0.02) {
        const animH = Math.max(6, Math.round(menuH * menuAppear));
        const animY = menuY + Math.floor((menuH - animH) / 2);
        drawFFWindow(
          pctx,
          menuX,
          animY,
          menuW,
          animH,
          colors,
          stageAlpha * menuAppear,
          confirmFlash + beatKick * 0.14,
        );

        // FF Gloved Pointer Hand nudging on every 90 BPM beat
        if (menuAppear > 0.75) {
          const nudge = reduced ? 0 : Math.round(beatKick * 2.6);
          const handX = menuX - 10 + nudge;
          const handY = menuY + Math.floor((menuH - HAND_SPRITE.length) / 2);
          drawHandSprite(pctx, handX, handY, colors, confirmFlash > 0.5 || beatKick > 0.55);
        }
      }

      // 4. Compact 90 BPM Boom-Bap Beat Bar & 3-Beat Counter along the bottom edge
      if (t >= T_TITLE_SLAM && !reduced) {
        const eqAlpha = clamp01((t - T_TITLE_SLAM) / 0.18) * stageAlpha;
        const barCount = 12;
        const barW = 3;
        const gap = 2;
        const totalEqW = barCount * (barW + gap) - gap;
        const eqStartX = menuX;
        const eqBaseY = vh - 8;

        for (let i = 0; i < barCount; i++) {
          const distFromEdge = Math.min(i, barCount - 1 - i) / (barCount / 2);
          const kickWeight = 1 - distFromEdge * 0.45;
          const snareWeight = distFromEdge;
          const noise = 0.25 + 0.2 * Math.sin(t * 15 + i * 1.7);
          const level = clamp01(
            beatKick * 0.85 * kickWeight + beatSnare * 0.55 * snareWeight + noise * 0.25,
          );
          const bricks = Math.max(1, Math.round(level * 5));
          for (let b = 0; b < bricks; b++) {
            const col =
              b >= 4 ? colors.ice : b >= 2 ? colors.cyan : colors.accent;
            pctx.fillStyle = rgbaCss(col, eqAlpha * 0.88);
            pctx.fillRect(eqStartX + i * (barW + gap), eqBaseY - b * 2, barW, 1);
          }
        }

        // 3 beat-gem dots showing the 3-beat countdown (Beat 3, 4, 5)
        const gemsStartX = eqStartX + totalEqW + 8;
        const activeBeats = t >= T_BEAT_5 ? 3 : t >= T_BEAT_4 ? 2 : 1;
        for (let g = 0; g < 3; g++) {
          const lit = g < activeBeats;
          const gx = gemsStartX + g * 7;
          const gy = eqBaseY - 3;
          drawPixelStar(
            pctx,
            gx,
            gy,
            lit ? 2 : 1,
            lit
              ? rgbaCss(g === activeBeats - 1 ? colors.ice : colors.cyan, eqAlpha)
              : rgbaCss(colors.muted, eqAlpha * 0.45),
          );
        }
      }

      // Subtle CRT scanlines on pixel buffer
      pctx.fillStyle = rgbaCss(colors.abyss, 0.12);
      for (let sy = 1; sy < vh; sy += 2) {
        pctx.fillRect(0, sy, vw, 1);
      }
      pctx.restore();

      // Blit low-res pixel canvas onto crisp high-DPI main canvas
      mainCtx.save();
      mainCtx.imageSmoothingEnabled = false;
      mainCtx.translate(shakeX * px, shakeY * px);
      mainCtx.drawImage(pixelCanvas, 0, 0, vw, vh, 0, 0, vw * px, vh * px);

      // 5. Crisp High-DPI Typography aligned to the virtual pixel grid
      mainCtx.globalAlpha = stageAlpha;
      const titleX = heroRightX * px;
      const titleY = Math.round(vh * 0.37) * px;
      const titleSize = Math.max(16, Math.min(48, Math.round(px * (compact ? 9 : 13))));

      if (t >= T_TITLE_SLAM - 0.08 || reduced) {
        const slamElapsed = reduced ? 1 : t - T_TITLE_SLAM;
        const slamP = reduced ? 1 : easeOutBack(clamp01((t - (T_TITLE_SLAM - 0.08)) / 0.16));
        const slamScale = reduced ? 1 : 0.72 + slamP * 0.28 + (slamElapsed >= 0 ? beatKick * 0.035 : 0);

        // Chromatic-split distance peaks right at T_TITLE_SLAM (t=2.0s) and pulses subtly on each beat
        const splitEnv = reduced
          ? 0.25
          : slamElapsed < 0
            ? 1.4
            : Math.max(Math.exp(-slamElapsed * 6.5) * 1.65, beatKick * 0.45 + 0.18);
        const splitDx = Math.round(splitEnv * px * 2.4);
        const splitDy = Math.round(splitEnv * px * 0.55);

        mainCtx.save();
        mainCtx.translate(titleX, titleY);
        mainCtx.scale(slamScale, slamScale);
        mainCtx.font = `${titleSize}px "Press Start 2P", monospace`;
        mainCtx.textBaseline = "middle";
        mainCtx.textAlign = "left";

        // Chunky pixel 3D shadow
        mainCtx.fillStyle = colors.abyssCss;
        mainCtx.fillText("TERMATI", px * 2, px * 2);
        mainCtx.fillStyle = colors.surfaceCss;
        mainCtx.fillText("TERMATI", px, px);

        // Chromatic-split additive glow channels (pure palette: cyan left, accent right)
        mainCtx.save();
        mainCtx.globalCompositeOperation = "lighter";
        mainCtx.fillStyle = rgbaCss(colors.cyan, 0.72);
        mainCtx.fillText("TERMATI", -splitDx, -splitDy);
        mainCtx.fillStyle = rgbaCss(colors.accent, 0.85);
        mainCtx.fillText("TERMATI", splitDx, splitDy);
        mainCtx.restore();

        // Main metallic-ice pixel text
        const textGrad = mainCtx.createLinearGradient(0, -titleSize * 0.55, 0, titleSize * 0.55);
        textGrad.addColorStop(0, colors.iceCss);
        textGrad.addColorStop(0.55, colors.fgCss);
        textGrad.addColorStop(1, colors.cyanCss);
        mainCtx.fillStyle = textGrad;
        mainCtx.fillText("TERMATI", 0, 0);

        // Brief bright gleam sweep across TERMATI right after slam
        if (!reduced && slamElapsed >= 0.05 && slamElapsed < 0.55) {
          const gp = (slamElapsed - 0.05) / 0.5;
          const metrics = mainCtx.measureText("TERMATI");
          const gleamX = -20 + gp * (metrics.width + 40);
          mainCtx.save();
          mainCtx.beginPath();
          mainCtx.rect(gleamX, -titleSize * 0.7, Math.max(12, titleSize * 0.45), titleSize * 1.4);
          mainCtx.clip();
          mainCtx.fillStyle = colors.iceCss;
          mainCtx.fillText("TERMATI", 0, 0);
          mainCtx.restore();
        }
        mainCtx.restore();

        // Micro subtitle between TERMATI and Menu Box
        const subSize = Math.max(10, Math.round(px * 3.8));
        mainCtx.font = `${subSize}px "Departure Mono", monospace`;
        mainCtx.textBaseline = "middle";
        mainCtx.textAlign = "left";
        const subAlpha = reduced ? 0.85 : clamp01((t - T_TITLE_SLAM) / 0.25) * 0.85;
        mainCtx.fillStyle = rgbaCss(colors.cyan, subAlpha);
        mainCtx.fillText("CRYSTAL SHELL // 90 BPM", titleX + px, Math.round(vh * 0.51) * px);
      }

      // Menu row text inside the FF Menu Box: "Start  >" blinking on the 90 BPM beat
      if (menuAppear > 0.72) {
        const menuFontSize = Math.max(10, Math.min(18, Math.round(px * 4.2)));
        mainCtx.font = `${menuFontSize}px "Press Start 2P", monospace`;
        mainCtx.textBaseline = "middle";
        mainCtx.textAlign = "left";

        const rowX = (menuX + 8) * px;
        const rowY = Math.round(menuY + menuH * 0.52) * px;

        // Blinking cursor/chevron on the 90 BPM beat (solid bright during confirm!)
        const blinkOn = reduced || isConfirmed || Math.floor((t / BEAT_SEC) * 2) % 2 === 0;
        const rowColor =
          confirmFlash > 0.5
            ? colors.iceCss
            : blinkOn
              ? colors.iceCss
              : rgbaCss(colors.fg, 0.72);

        // Small "NEW GAME" tag tucked on top edge of FF box
        const tagSize = Math.max(8, Math.round(px * 2.4));
        mainCtx.font = `${tagSize}px "Press Start 2P", monospace`;
        mainCtx.fillStyle = colors.bgCss;
        mainCtx.fillRect((menuX + 6) * px, (menuY - 1) * px, Math.round(tagSize * 8.6), Math.round(tagSize * 1.15));
        mainCtx.fillStyle = colors.cyanCss;
        mainCtx.fillText("NEW GAME", (menuX + 7) * px, (menuY + 1) * px);

        // Main blinking row "Start  >"
        mainCtx.font = `${menuFontSize}px "Press Start 2P", monospace`;
        mainCtx.fillStyle = colors.abyssCss;
        mainCtx.fillText("Start", rowX + px, rowY + px);
        mainCtx.fillStyle = rowColor;
        mainCtx.fillText("Start", rowX, rowY);

        const chevronX = (menuX + menuW - 14 + (blinkOn ? 1 : 0)) * px;
        mainCtx.fillStyle = colors.abyssCss;
        mainCtx.fillText(">", chevronX + px, rowY + px);
        mainCtx.fillStyle = blinkOn ? colors.cyanCss : rgbaCss(colors.muted, 0.5);
        mainCtx.fillText(">", chevronX, rowY);

        if (showEnterHint) {
          const hintSize = Math.max(8, Math.round(px * 2.6));
          mainCtx.font = `${hintSize}px "Departure Mono", monospace`;
          mainCtx.textAlign = "center";
          mainCtx.fillStyle = blinkOn ? colors.cyanCss : colors.mutedCss;
          mainCtx.fillText("PRESS ENTER", Math.round(cssW / 2), Math.round(cssH - 14));
          mainCtx.textAlign = "left";
        }
      }

      mainCtx.restore();
    };

    // Render Phase 1: Retro BIOS Boot Sequence
    const renderBiosPhase = (t: number, glitchAmount = 0) => {
      pctx.save();
      // Deep black-blue retro BIOS background
      pctx.fillStyle = colors.abyssCss;
      pctx.fillRect(0, 0, vw, vh);

      // Subtle header separator bar & bottom status rule
      pctx.fillStyle = rgbaCss(colors.accent, 0.4);
      pctx.fillRect(6, 15, vw - 12, 1);
      pctx.fillStyle = rgbaCss(colors.muted, 0.3);
      pctx.fillRect(6, vh - 11, vw - 12, 1);

      // Right-hand BIOS crystal diagnostics box (balances wide landscape panel!)
      const showDiag = vw >= 240;
      const diagW = Math.min(112, Math.round(vw * 0.28));
      const diagH = Math.min(64, vh - 34);
      const diagX = vw - diagW - 10;
      const diagY = 20;

      if (showDiag && diagH >= 36) {
        drawFFWindow(pctx, diagX, diagY, diagW, diagH, colors, 0.92, t > 0.9 ? 0.55 : 0);
        const charge = clamp01((t - 0.1) / 0.82);
        drawMiniCrystal(pctx, diagX + 10, diagY + Math.floor((diagH - 12) / 2), charge, colors);

        // Stepped pixel charge bar
        const barX = diagX + 24;
        const barY = diagY + diagH - 13;
        const barW = diagW - 32;
        pctx.fillStyle = colors.abyssCss;
        pctx.fillRect(barX, barY, barW, 5);
        pctx.fillStyle = rgbaCss(colors.muted, 0.5);
        pctx.fillRect(barX, barY, barW, 1);
        const segs = 10;
        const litSegs = Math.round(charge * segs);
        const segW = Math.max(2, Math.floor((barW - 2) / segs) - 1);
        for (let s = 0; s < litSegs; s++) {
          pctx.fillStyle = s >= 8 ? colors.iceCss : s >= 4 ? colors.cyanCss : colors.accentCss;
          pctx.fillRect(barX + 1 + s * (segW + 1), barY + 1, segW, 3);
        }

        // Live 90 BPM beat LED in diagnostics box
        const beatDot = kickAt(t);
        drawPixelStar(
          pctx,
          diagX + diagW - 9,
          diagY + 8,
          beatDot > 0.45 ? 2 : 1,
          beatDot > 0.35 ? colors.iceCss : colors.cyanCss,
        );
      }

      // Subtle BIOS scanlines
      pctx.fillStyle = rgbaCss(colors.bg, 0.25);
      for (let sy = 1; sy < vh; sy += 2) {
        pctx.fillRect(0, sy, vw, 1);
      }
      pctx.restore();

      // Blit low-res BIOS backdrop onto main canvas (with optional horizontal glitch bands)
      mainCtx.save();
      mainCtx.imageSmoothingEnabled = false;
      if (glitchAmount > 0.01) {
        const slices = 12;
        const sliceH = Math.ceil(vh / slices);
        for (let i = 0; i < slices; i++) {
          const sy = i * sliceH;
          const sh = Math.min(sliceH, vh - sy);
          const dir = i % 2 === 0 ? 1 : -1;
          const offset = Math.round(dir * glitchAmount * (8 + hash(i * 31) * 18) * px);
          mainCtx.drawImage(
            pixelCanvas,
            0,
            sy,
            vw,
            sh,
            offset,
            sy * px,
            vw * px,
            sh * px,
          );
        }
      } else {
        mainCtx.drawImage(pixelCanvas, 0, 0, vw, vh, 0, 0, vw * px, vh * px);
      }

      // Crisp Departure Mono BIOS text
      const monoSize = Math.max(11, Math.min(18, Math.round(px * 4.8)));
      const smallMono = Math.max(10, Math.round(monoSize * 0.8));
      mainCtx.textBaseline = "middle";
      mainCtx.textAlign = "left";

      // Header row
      mainCtx.font = `${smallMono}px "Press Start 2P", monospace`;
      mainCtx.fillStyle = colors.cyanCss;
      mainCtx.fillText("TERMATI BIOS v0.1", 8 * px, 9 * px);
      mainCtx.textAlign = "right";
      mainCtx.font = `${smallMono}px "Departure Mono", monospace`;
      mainCtx.fillStyle = colors.mutedCss;
      mainCtx.fillText("CRYSTAL-OS // 640K MANA // 90 BPM", (vw - 8) * px, 9 * px);

      // Diagnostics box labels
      if (showDiag && diagH >= 36) {
        mainCtx.textAlign = "left";
        mainCtx.font = `${Math.max(9, Math.round(px * 3.2))}px "Departure Mono", monospace`;
        mainCtx.fillStyle = colors.fgCss;
        const pct = Math.round(clamp01((t - 0.1) / 0.82) * 100);
        mainCtx.fillText(`CRYSTAL ${String(pct).padStart(3, " ")}%`, (diagX + 24) * px, (diagY + 12) * px);
        mainCtx.fillStyle = colors.cyanCss;
        mainCtx.fillText("CLK 90.0 BPM", (diagX + 24) * px, (diagY + 24) * px);
        mainCtx.fillStyle = colors.mutedCss;
        mainCtx.fillText("SHELL: ZSH", (diagX + 24) * px, (diagY + 35) * px);
      }

      // Boot log rows with rapid typing & glowing [ OK ]
      mainCtx.textAlign = "left";
      mainCtx.font = `${monoSize}px "Departure Mono", monospace`;
      const logX = 10 * px;
      const logTopY = 27 * px;
      const lineGap = Math.max(18, Math.round(px * 12.5));
      const dotCols = vw >= 340 ? 28 : 22;

      for (let i = 0; i < BIOS_LINES.length; i++) {
        const line = BIOS_LINES[i];
        if (t < line.start) continue;
        const ly = logTopY + i * lineGap;
        const glitchShift =
          glitchAmount > 0.01 ? (i % 2 === 0 ? 1 : -1) * Math.round(glitchAmount * 14 * px) : 0;

        const dotsNeeded = Math.max(4, dotCols - line.label.length);
        const fullPrefix = `${line.label} ${".".repeat(dotsNeeded)} `;
        const progress = clamp01((t - line.start) / (line.end - line.start));
        const chars = Math.floor(progress * fullPrefix.length);
        const visiblePrefix = fullPrefix.slice(0, chars);

        mainCtx.fillStyle = i % 2 === 0 ? colors.fgCss : colors.cyanCss;
        mainCtx.fillText(visiblePrefix, logX + glitchShift, ly);

        if (progress >= 1) {
          const okAge = t - line.end;
          const okFlash = Math.exp(-okAge * 10);
          const prefixW = mainCtx.measureText(fullPrefix).width;
          mainCtx.fillStyle = rgbCss(mixRgb(colors.cyan, colors.ice, okFlash));
          mainCtx.fillText(line.status, logX + glitchShift + prefixW, ly);
        } else {
          // Blinking solid block cursor at typing caret
          const caretW = mainCtx.measureText(visiblePrefix).width;
          mainCtx.fillStyle = colors.iceCss;
          mainCtx.fillRect(
            logX + glitchShift + caretW + 2,
            ly - monoSize * 0.45,
            Math.max(6, Math.round(monoSize * 0.55)),
            Math.round(monoSize * 0.9),
          );
        }
      }

      // Encounter alert line just before FF battle transition
      if (t >= 0.87) {
        const alertY = logTopY + BIOS_LINES.length * lineGap + 4;
        const flashOn = Math.floor((t - 0.87) * 24) % 2 === 0;
        mainCtx.fillStyle = flashOn ? colors.iceCss : colors.cyanCss;
        mainCtx.fillText(">>> CRYSTAL RESONANCE DETECTED! ENGAGING...", logX, alertY);
      }

      // Bottom hint row
      mainCtx.font = `${smallMono}px "Departure Mono", monospace`;
      mainCtx.fillStyle = rgbaCss(colors.muted, 0.75);
      mainCtx.fillText("PRESS ANY KEY TO SKIP", 8 * px, (vh - 5) * px);

      mainCtx.restore();
    };

    // Render Phase 2: Classic Final Fantasy Battle-Start Transition
    // Interlocking horizontal pixel bars + swirling crystal-blue vortex
    const renderBattleTransition = (t: number) => {
      const p = clamp01((t - T_TRANSITION_START) / (T_TRANSITION_END - T_TRANSITION_START));

      // First half reveals torn BIOS behind the incoming bars; second half unveils the Crystal Blue arena
      if (p < 0.55) {
        renderBiosPhase(t, clamp01(p * 2.2));
      } else {
        renderHeroStage(t, {
          stageAlpha: clamp01((p - 0.5) / 0.4),
          reduced: false,
          shakeX: 0,
          shakeY: 0,
        });
      }

      // Draw pixel battle bars & swirl vortex on the low-res pixel buffer
      pctx.clearRect(0, 0, vw, vh);

      // 1. Horizontal interlocking FF pixel shutter bars
      const barCount = 12;
      const barH = Math.ceil(vh / barCount);
      for (let i = 0; i < barCount; i++) {
        const fromLeft = i % 2 === 0;
        const stagger = (i % 4) * 0.045;
        let barFill = 0;
        let reverse = false;
        if (p < 0.56) {
          // Bars slam inward across the screen
          barFill = easeOutCubic((p - stagger) / 0.42);
        } else {
          // Bars peel away to reveal the Crystal Blue arena
          reverse = true;
          barFill = 1 - easeInCubic((p - 0.54 - stagger * 0.7) / 0.38);
        }

        const wPx = Math.round(clamp01(barFill) * (vw + 16));
        if (wPx <= 0) continue;

        const y = i * barH;
        const x = (fromLeft !== reverse) ? 0 : vw - wPx;
        const baseCol = i % 3 === 0 ? colors.accent : i % 3 === 1 ? colors.surface : colors.crystalDark;
        pctx.fillStyle = rgbCss(baseCol);
        pctx.fillRect(x, y, wPx, barH);

        // 1px dark separator between bars
        pctx.fillStyle = colors.abyssCss;
        pctx.fillRect(x, y + barH - 1, wPx, 1);

        // Glowing leading cyan & ice pixel edge on each bar
        const edgeX = (fromLeft !== reverse) ? x + wPx - 4 : x;
        pctx.fillStyle = colors.cyanCss;
        pctx.fillRect(edgeX, y, 4, barH - 1);
        const tipX = (fromLeft !== reverse) ? x + wPx - 1 : x;
        pctx.fillStyle = colors.iceCss;
        pctx.fillRect(tipX, y, 1, barH - 1);
      }

      // 2. Classic FF battle swirl vortex (pixelated spiral arms converging to center)
      const cx = Math.round(vw * 0.5);
      const cy = Math.round(vh * 0.5);
      const swirlIntensity = Math.sin(p * Math.PI);
      const armCount = 6;
      const maxR = Math.hypot(vw * 0.52, vh * 0.55);
      for (let arm = 0; arm < armCount; arm++) {
        const baseAngle = (arm / armCount) * Math.PI * 2 + p * Math.PI * 3.4;
        for (let step = 0; step < 26; step++) {
          const frac = step / 26;
          const r = maxR * frac * (1.15 - p * 0.65);
          const theta = baseAngle + frac * 2.5;
          const sx = Math.round(cx + Math.cos(theta) * r);
          const sy = Math.round(cy + Math.sin(theta) * r * 0.52);
          const sz = frac < 0.35 ? 2 : 3;
          const col = step % 3 === 0 ? colors.ice : step % 2 === 0 ? colors.cyan : colors.accent;
          pctx.fillStyle = rgbaCss(col, swirlIntensity * (1 - frac * 0.45));
          pctx.fillRect(sx - 1, sy - 1, sz, sz);
        }
      }

      // Central converging crystal vortex diamond
      if (swirlIntensity > 0.15) {
        drawPixelDiamondRing(
          pctx,
          cx,
          cy,
          Math.round(8 + (1 - p) * 48),
          rgbaCss(colors.ice, swirlIntensity * 0.9),
          2,
        );
        drawPixelDiamondRing(
          pctx,
          cx,
          cy,
          Math.round(4 + (1 - p) * 28),
          rgbaCss(colors.cyan, swirlIntensity * 0.85),
          1,
        );
      }

      // Classic double-strobe JRPG battle flash at start & midpoint of transition
      const flash1 = p < 0.16 ? (1 - p / 0.16) * 0.55 : 0;
      const flash2 = Math.abs(p - 0.52) < 0.1 ? (1 - Math.abs(p - 0.52) / 0.1) * 0.48 : 0;
      const flash = Math.max(flash1, flash2);
      if (flash > 0.01) {
        pctx.fillStyle = rgbaCss(colors.ice, flash);
        pctx.fillRect(0, 0, vw, vh);
      }

      // Composite pixel transition overlay onto main canvas
      mainCtx.save();
      mainCtx.imageSmoothingEnabled = false;
      mainCtx.drawImage(pixelCanvas, 0, 0, vw, vh, 0, 0, vw * px, vh * px);
      mainCtx.restore();
    };

    // Render Phase 5: Pixel-Strip Curtain Wipe revealing the live shell underneath
    const renderWipeOut = (t: number) => {
      const wp = clamp01((t - T_WIPE_START) / (T_TOTAL - T_WIPE_START));

      // First render the hero stage normally
      renderHeroStage(t, {
        stageAlpha: 1 - wp * 0.25,
        reduced: false,
        shakeX: 0,
        shakeY: 0,
      });

      // Punch out interlocking horizontal pixel strips from center outward so real terminal shows through!
      mainCtx.save();
      mainCtx.globalCompositeOperation = "destination-out";
      const stripCount = 14;
      const stripH = Math.ceil((vh * px) / stripCount);
      const fullW = vw * px;

      for (let i = 0; i < stripCount; i++) {
        const stagger = Math.abs(i - stripCount / 2) * 0.035;
        const sp = easeInCubic(clamp01((wp - stagger) / (1 - stagger * 0.85)));
        if (sp <= 0.001) continue;
        const holeW = Math.round(sp * (fullW + 12 * px));
        const y = i * stripH;
        const x = Math.round((fullW - holeW) / 2);
        mainCtx.fillStyle = "#000";
        mainCtx.fillRect(x, y, holeW, stripH + 1);
      }
      mainCtx.restore();

      // Draw glowing cyan pixel wipe edges + ascending crystal sparkles along the parting curtain
      pctx.clearRect(0, 0, vw, vh);
      const stripV = Math.ceil(vh / stripCount);
      for (let i = 0; i < stripCount; i++) {
        const stagger = Math.abs(i - stripCount / 2) * 0.035;
        const sp = easeInCubic(clamp01((wp - stagger) / (1 - stagger * 0.85)));
        if (sp <= 0.02 || sp >= 0.98) continue;
        const holeV = Math.round(sp * vw);
        const leftEdge = Math.round((vw - holeV) / 2);
        const rightEdge = leftEdge + holeV;
        const y = i * stripV;

        pctx.fillStyle = colors.cyanCss;
        pctx.fillRect(leftEdge - 2, y, 2, stripV);
        pctx.fillRect(rightEdge, y, 2, stripV);
        pctx.fillStyle = colors.iceCss;
        pctx.fillRect(leftEdge - 1, y, 1, stripV);
        pctx.fillRect(rightEdge, y, 1, stripV);
      }

      // Ascending mana sparkles floating off as the shell appears
      for (let i = 0; i < 18; i++) {
        const sx = Math.round(vw * 0.12 + hash(i * 41 + 9) * vw * 0.76);
        const startY = Math.round(vh * (0.25 + hash(i * 17 + 2) * 0.6));
        const sy = Math.round(startY - wp * (24 + hash(i * 23) * 28));
        const alpha = (1 - wp) * (0.55 + 0.45 * hash(i * 7));
        drawPixelStar(
          pctx,
          sx,
          sy,
          i % 3 === 0 ? 2 : 1,
          rgbaCss(i % 2 === 0 ? colors.ice : colors.cyan, alpha),
        );
      }

      mainCtx.save();
      mainCtx.imageSmoothingEnabled = false;
      mainCtx.drawImage(pixelCanvas, 0, 0, vw, vh, 0, 0, vw * px, vh * px);
      mainCtx.restore();
    };

    const renderFrame = (t: number) => {
      mainCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      mainCtx.clearRect(0, 0, cssW, cssH);
      pctx.clearRect(0, 0, vw, vh);

      if (reducedMotion) {
        const alpha = t < 0.6 ? 1 : 1 - clamp01((t - 0.6) / (T_REDUCED_TOTAL - 0.6));
        renderHeroStage(t, { stageAlpha: alpha, reduced: true, shakeX: 0, shakeY: 0 });
        return;
      }

      if (t < T_BOOT_END) {
        renderBiosPhase(t, 0);
        return;
      }

      if (t < T_TRANSITION_END) {
        renderBattleTransition(t);
        return;
      }

      if (t < T_WIPE_START) {
        // Screen shake on Crystal Impact (1.78s), Title Slam (2.00s), and subtle thump on Beats 4 & 5
        let shakeAmp = 0;
        const dCrystal = t - T_CRYSTAL_IMPACT;
        if (dCrystal >= 0 && dCrystal < 0.28) {
          shakeAmp = Math.max(shakeAmp, Math.exp(-dCrystal * 12) * 2.8);
        }
        const dSlam = t - T_TITLE_SLAM;
        if (dSlam >= 0 && dSlam < 0.3) {
          shakeAmp = Math.max(shakeAmp, Math.exp(-dSlam * 11) * 3.4);
        }
        if (t >= T_BEAT_4) {
          shakeAmp = Math.max(shakeAmp, kickAt(t - T_TITLE_SLAM) * 0.75);
        }
        const shakeX = shakeAmp > 0.1 ? Math.round(Math.sin(t * 95) * shakeAmp) : 0;
        const shakeY = shakeAmp > 0.1 ? Math.round(Math.cos(t * 112) * shakeAmp * 0.7) : 0;

        renderHeroStage(t, { stageAlpha: 1, reduced: false, shakeX, shakeY });
        return;
      }

      renderWipeOut(t);
    };

    const tick = () => {
      if (finished) return;
      const now = performance.now();

      if (reducedMotion) {
        const elapsed = Math.max(0, (now - startTime) / 1000);
        if (phase === "run") {
          if (elapsed >= T_REDUCED_TOTAL * 0.7) {
            phase = "hold";
            showEnterHint = true;
            holdWall0 = now;
          }
          renderFrame(Math.min(elapsed, T_REDUCED_TOTAL * 0.7));
        } else if (phase === "hold") {
          renderFrame(T_REDUCED_TOTAL * 0.7);
        } else {
          // Short fade-out after Enter
          const fade = (now - exitWall0) / 1000;
          if (fade >= 0.35) {
            finish();
            return;
          }
          renderFrame(T_REDUCED_TOTAL * 0.7 + fade);
        }
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (phase === "run") {
        const scriptT = Math.max(0, (now - startTime) / 1000) / PACE;
        if (scriptT >= T_HOLD) {
          phase = "hold";
          showEnterHint = true;
          holdWall0 = now;
        } else {
          renderFrame(scriptT);
          rafId = requestAnimationFrame(tick);
          return;
        }
      }

      if (phase === "hold") {
        // Keep the confirmed Start page alive with continuing beat pulses.
        const span = Math.max(0.01, T_WIPE_START - T_BEAT_5);
        const holdScript = ((now - holdWall0) / 1000) / PACE;
        const tHold = T_BEAT_5 + (holdScript % span);
        renderFrame(tHold);
        rafId = requestAnimationFrame(tick);
        return;
      }

      // phase === "exit": play the wipe from T_WIPE_START → T_TOTAL
      const wipeScript = ((now - exitWall0) / 1000) / PACE;
      const t = T_WIPE_START + wipeScript;
      if (t >= T_TOTAL) {
        finish();
        return;
      }
      renderFrame(t);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  });
}
