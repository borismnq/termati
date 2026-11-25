import type { IntroPalette } from "../intro";

type RGB = [number, number, number];

// Timeline: one bar and a half of a 90 BPM boom-bap pattern, in sixteenth-note steps.
const BPM = 90;
const STEP = 60000 / BPM / 4;
const T0 = 160;
const st = (step: number) => T0 + step * STEP;
const KICKS = [0, 6, 10, 16, 22, 24];
const SNARES = [4, 12, 20];
const HATS = [0, 2, 3, 4, 6, 7, 8, 10, 12, 14, 15, 16, 18, 20, 21, 22];
const HIT = st(24);
const DISSOLVE_AT = HIT + 60;
const END = HIT + 320;
const WIN_IN = st(12);
const GLIDE_MS = 300;
const TITLE_AT = WIN_IN + 250;
const TITLE_GAP = STEP / 2;
const SUB_AT = st(16);
const SUB_GAP = 35;
const HAND_AT = st(19);
const TITLE = "TERMATI";
const SUBTITLE = "crystal online";
const REDUCED_HOLD = 550;
const REDUCED_FADE = 300;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x: number, y: number) => (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16;

function rnd(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutBack = (p: number) => {
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);
};
const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);

function hex(c: string, fallback: number): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  const n = m ? parseInt(m[1], 16) : fallback;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const css = (c: RGB) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

function lastAge(steps: number[], t: number): number {
  let age = Infinity;
  for (const s of steps) {
    const ts = st(s);
    if (ts <= t) age = t - ts;
  }
  return age;
}

// Crystal: a hexagonal bipyramid seen from the front, 9 facets on a pixel grid.
const CW = 12;
const CH = 28;
const PAD = 4;
const GW = CW * 2 + PAD * 2;
const GH = CH * 2 + PAD * 2;
const CHUNK_OF_FACET = [4, 4, 4, 1, 3, 2, 0, 0, 0];
const CHUNK_CENTER: [number, number][] = [
  [0, 18],
  [-8, 0],
  [8, 0],
  [0, 0],
  [0, -18],
];

function facetAt(x: number, y: number): number {
  if (y < -CH || y > CH) return -1;
  if (y < -12) {
    const d = y + CH;
    if (Math.abs(x) > (CW * d) / 16) return -1;
    const k = x / d;
    return k < -5 / 16 ? 0 : k < 5 / 16 ? 1 : 2;
  }
  if (y <= 12) {
    if (Math.abs(x) > CW) return -1;
    return x < -5 ? 3 : x < 5 ? 4 : 5;
  }
  const d = CH - y;
  if (Math.abs(x) > (CW * d) / 16) return -1;
  const k = x / d;
  return k < -5 / 16 ? 6 : k < 5 / 16 ? 7 : 8;
}

const FACET = new Int8Array(GW * GH);
const EDGE = new Uint8Array(GW * GH);
const SEAM = new Uint8Array(GW * GH);
const DIST = new Float32Array(GW * GH);
{
  for (let gy = 0; gy < GH; gy++)
    for (let gx = 0; gx < GW; gx++)
      FACET[gy * GW + gx] = facetAt(gx - CW - PAD + 0.5, gy - CH - PAD + 0.5);
  const at = (gx: number, gy: number) =>
    gx < 0 || gy < 0 || gx >= GW || gy >= GH ? -1 : FACET[gy * GW + gx];
  for (let gy = 0; gy < GH; gy++)
    for (let gx = 0; gx < GW; gx++) {
      const i = gy * GW + gx;
      const f = FACET[i];
      if (f >= 0) {
        EDGE[i] = at(gx - 1, gy) < 0 || at(gx + 1, gy) < 0 || at(gx, gy - 1) < 0 || at(gx, gy + 1) < 0 ? 1 : 0;
        const r = at(gx + 1, gy);
        const d = at(gx, gy + 1);
        SEAM[i] = (r >= 0 && r !== f) || (d >= 0 && d !== f) ? 1 : 0;
        continue;
      }
      let best = Infinity;
      for (let dy = -PAD; dy <= PAD; dy++)
        for (let dx = -PAD; dx <= PAD; dx++)
          if (at(gx + dx, gy + dy) >= 0) best = Math.min(best, Math.hypot(dx, dy));
      DIST[i] = best;
    }
}

const HAND = [
  ".XXXXX.......",
  "XWWWWWXXXXXX.",
  "XWWWWWWWWWWWX",
  "XWWWWWXXXXXX.",
  "XWWWWGWX.....",
  "XWWWWWXX.....",
  "XWWWWGWX.....",
  ".XXXXXX......",
];

class Pix {
  w = 0;
  h = 0;
  img!: ImageData;
  d!: Uint8ClampedArray;
  reset(img: ImageData) {
    this.img = img;
    this.d = img.data;
    this.w = img.width;
    this.h = img.height;
  }
  set(x: number, y: number, c: RGB) {
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.d[i] = c[0];
    this.d[i + 1] = c[1];
    this.d[i + 2] = c[2];
    this.d[i + 3] = 255;
  }
  blend(x: number, y: number, c: RGB, a: number) {
    if (a <= 0) return;
    if (a >= 1) return this.set(x, y, c);
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    const d = this.d;
    d[i] += (c[0] - d[i]) * a;
    d[i + 1] += (c[1] - d[i + 1]) * a;
    d[i + 2] += (c[2] - d[i + 2]) * a;
  }
}

interface Sprite {
  canvas: HTMLCanvasElement;
  charW: number;
  h: number;
}

export function play(
  root: HTMLElement,
  palette: IntroPalette,
  signal?: AbortSignal,
): Promise<void> {
  const bg = hex(palette.bg, 0x070b1a);
  const surface = hex(palette.surface, 0x0d1530);
  const accent = hex(palette.accent, 0x3b82f6);
  const cyan = hex(palette.cyan, 0x5cc8ff);
  const ice = hex(palette.ice, 0xe0f2ff);
  const muted = hex(palette.muted, 0x5b6b99);
  const panelFrom = mix(accent, bg, 0.5);
  const panelTo = mix(accent, bg, 0.88);
  const ink = mix(bg, [0, 0, 0], 0.4);

  const fc: RGB[] = [
    mix(cyan, ice, 0.55),
    mix(cyan, ice, 0.2),
    mix(accent, cyan, 0.45),
    mix(accent, cyan, 0.6),
    accent,
    mix(accent, bg, 0.4),
    mix(accent, bg, 0.2),
    mix(accent, bg, 0.45),
    mix(accent, bg, 0.65),
  ];
  const fcDark = fc.map((c) => mix(c, bg, 0.3));

  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const total = reduced ? REDUCED_HOLD + REDUCED_FADE : END;

  const overlay = document.createElement("div");
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.cssText = "position:absolute;inset:0;z-index:1000;overflow:hidden;cursor:default;";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;";
  overlay.appendChild(canvas);
  root.appendChild(overlay);

  const ctx = canvas.getContext("2d");
  const buf = document.createElement("canvas");
  const bctx = buf.getContext("2d", { willReadFrequently: true });
  if (!ctx || !bctx) {
    overlay.remove();
    return Promise.resolve();
  }

  const pix = new Pix();
  let bw = 0;
  let bh = 0;
  let scale = 1;
  let backdrop = new Uint8ClampedArray(0);
  let dirty = true;

  const resize = () => {
    dirty = false;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(root.clientWidth * dpr));
    const H = Math.max(1, Math.round(root.clientHeight * dpr));
    canvas.width = W;
    canvas.height = H;
    scale = Math.max(1, Math.round(H / 150));
    bw = Math.ceil(W / scale);
    bh = Math.ceil(H / scale);
    buf.width = bw;
    buf.height = bh;
    pix.reset(bctx.createImageData(bw, bh));
    const top = bg;
    const bottom = mix(bg, surface, 0.9);
    backdrop = new Uint8ClampedArray(bw * bh * 4);
    for (let y = 0; y < bh; y++) {
      const g = Math.pow(y / bh, 1.4) * 5;
      const lo = Math.floor(g);
      for (let x = 0; x < bw; x++) {
        const lvl = g - lo > bayer(x, y) ? lo + 1 : lo;
        const c = mix(top, bottom, lvl / 5);
        const i = (y * bw + x) * 4;
        backdrop[i] = c[0];
        backdrop[i + 1] = c[1];
        backdrop[i + 2] = c[2];
        backdrop[i + 3] = 255;
      }
    }
  };

  const fontTitle = '16px "Press Start 2P"';
  const fontSub = '11px "Departure Mono"';
  let fontsReady = false;
  Promise.all([document.fonts.load(fontTitle, TITLE), document.fonts.load(fontSub, SUBTITLE)]).then(
    () => (fontsReady = true),
    () => (fontsReady = true),
  );
  const sprites = new Map<string, Sprite>();
  const sprite = (key: string, text: string, font: string, top: RGB, bottom: RGB, shadow: RGB, sh: number) => {
    const hit = sprites.get(key);
    if (hit) return hit;
    if (!fontsReady) return null;
    const c = document.createElement("canvas");
    const x = c.getContext("2d", { willReadFrequently: true });
    if (!x) return null;
    x.font = font;
    const charW = Math.round(x.measureText("M").width);
    const size = parseInt(font, 10);
    const w = Math.ceil(x.measureText(text).width) + sh;
    const h = Math.ceil(size * 1.3) + sh;
    c.width = w;
    c.height = h;
    x.font = font;
    x.textBaseline = "top";
    x.fillStyle = "#fff";
    x.fillText(text, 0, 0);
    const src = x.getImageData(0, 0, w, h);
    const out = x.createImageData(w, h);
    let minY = h;
    let maxY = 0;
    for (let y = 0; y < h; y++)
      for (let i = 0; i < w; i++)
        if (src.data[(y * w + i) * 4 + 3] >= 110) {
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
    const span = Math.max(1, maxY - minY);
    const put = (px: number, py: number, col: RGB) => {
      if (px >= w || py >= h) return;
      const o = (py * w + px) * 4;
      out.data[o] = col[0];
      out.data[o + 1] = col[1];
      out.data[o + 2] = col[2];
      out.data[o + 3] = 255;
    };
    for (let pass = 0; pass < 2; pass++)
      for (let y = 0; y < h; y++)
        for (let i = 0; i < w; i++) {
          if (src.data[(y * w + i) * 4 + 3] < 110) continue;
          if (pass === 0) put(i + sh, y + sh, shadow);
          else put(i, y, (y - minY) / span < 0.5 ? top : bottom);
        }
    x.putImageData(out, 0, 0);
    const s: Sprite = { canvas: c, charW, h };
    sprites.set(key, s);
    return s;
  };

  const layout = () => {
    const ww = Math.max(140, Math.min(176, bw - 70));
    const wh = 56;
    const groupW = 40 + 14 + ww;
    const gx = Math.round(bw / 2 - groupW / 2);
    const cry = Math.round(bh / 2 - 12);
    return {
      cx: Math.round(bw / 2),
      cry,
      crFinalX: gx + 20,
      wx: gx + 54,
      wy: cry - wh / 2,
      ww,
      wh,
    };
  };
  type Layout = ReturnType<typeof layout>;

  const crystalPos = (t: number, L: Layout): [number, number] => {
    const p = easeInOut(clamp01((t - WIN_IN) / GLIDE_MS));
    const x = Math.round(L.cx + (L.crFinalX - L.cx) * p);
    const bob = Math.round(Math.sin(((t - T0) / (STEP * 8)) * Math.PI * 2) * 1.4);
    return [x, L.cry + bob];
  };

  const drawStars = (t: number) => {
    const hats: [number, number][] = [];
    HATS.forEach((s, j) => {
      const age = t - st(s);
      if (age >= 0 && age < 260) hats.push([j, age]);
    });
    const n = Math.round(bw / 7);
    for (let i = 0; i < n; i++) {
      const sx = (rnd(i * 3 + 11) * bw) | 0;
      const sy = (3 + rnd(i * 3 + 12) * bh * 0.62) | 0;
      const tw = (0.1 + 0.22 * rnd(i * 3 + 13)) * (0.7 + 0.3 * Math.sin(t * 0.004 + i * 1.7));
      pix.blend(sx, sy, muted, tw);
      let flash = 0;
      for (const [j, age] of hats) if (rnd(i * 131 + j * 17) < 0.14) flash = Math.max(flash, 1 - age / 260);
      if (flash <= 0) continue;
      pix.blend(sx, sy, ice, flash);
      const arm = flash > 0.55 ? 2 : 1;
      for (let k = 1; k <= arm; k++) {
        const a = flash * (k === 1 ? 0.8 : 0.45);
        pix.blend(sx + k, sy, cyan, a);
        pix.blend(sx - k, sy, cyan, a);
        pix.blend(sx, sy + k, cyan, a);
        pix.blend(sx, sy - k, cyan, a);
      }
    }
  };

  const drawEq = (t: number) => {
    const kick = Math.exp(-lastAge(KICKS, t) / 150);
    const snare = Math.exp(-lastAge(SNARES, t) / 110);
    const hat = Math.exp(-lastAge(HATS, t) / 60);
    const hit = t >= HIT ? Math.exp(-(t - HIT) / 200) : 0;
    const fadeIn = clamp01(t / 350);
    const maxSegs = Math.max(4, Math.round((bh * 0.17) / 3));
    const n = Math.floor(bw / 4);
    const frame = Math.floor(t / 70);
    for (let i = 0; i < n; i++) {
      const f = Math.abs(i - n / 2) / (n / 2);
      const amp =
        0.05 +
        rnd(i * 31 + frame * 7) * 0.07 +
        (kick + hit) * Math.pow(1 - f, 1.5) +
        snare * 0.75 * Math.exp(-((f - 0.5) ** 2) / 0.04) +
        hat * 0.55 * f * f;
      const segs = Math.min(maxSegs, Math.round(amp * maxSegs * fadeIn));
      const x0 = i * 4 + ((bw - n * 4) >> 1);
      for (let s = 0; s < segs; s++) {
        const y = bh - 3 - s * 3;
        const lv = s / maxSegs;
        const top = s === segs - 1;
        const c = top ? ice : lv < 0.45 ? accent : lv < 0.8 ? cyan : ice;
        const a = (top ? 0.5 : 0.32) * (0.6 + 0.4 * (1 - f));
        for (let dx = 0; dx < 3; dx++) {
          pix.blend(x0 + dx, y, c, a);
          pix.blend(x0 + dx, y + 1, c, a * 0.75);
        }
      }
    }
  };

  const drawPlatter = (t: number, pcx: number, pcy: number) => {
    const kA = lastAge(KICKS, t);
    const kick = Math.exp(-kA / 150);
    const final = t >= HIT;
    const waveR = kA * (final ? 0.32 : 0.17);
    const waveFade = clamp01(1 - kA / (final ? 420 : 520));
    const fadeIn = clamp01(t / 400);
    const rot = t * 0.00055;
    const rMax = Math.min(96, Math.round(bw * 0.2));
    for (let x = -10; x <= 10; x++) {
      const yy = Math.round(Math.sqrt(1 - (x / 10.5) ** 2) * 2.6);
      for (let y = -yy; y <= yy; y++) pix.blend(pcx + x, pcy + y, cyan, (0.12 + 0.4 * kick) * fadeIn);
    }
    let ri = 0;
    for (let r = 8; r <= rMax; r += 4, ri++) {
      const n = Math.ceil(r * 6.4);
      const segs = 18 + ri * 3;
      const dir = ri % 3 === 1 ? -0.6 : 1;
      const wave = waveFade * Math.max(0, 1 - Math.abs(r - waveR) / 6);
      const col = wave > 0 ? mix(muted, wave > 0.55 ? ice : cyan, Math.min(1, wave * 1.6)) : muted;
      for (let k = 0; k < n; k++) {
        const u = k / n;
        const seg = Math.floor((((u + rot * dir) % 1) + 1) % 1 * segs);
        if (rnd(ri * 977 + seg) < 0.3) continue;
        const a = u * Math.PI * 2;
        const front = (Math.sin(a) + 1) / 2;
        const alpha = (0.16 + 0.26 * front + 0.12 * kick + wave * 0.75) * fadeIn * (1 - (r / rMax) * 0.35);
        pix.blend(Math.round(pcx + Math.cos(a) * r), Math.round(pcy + Math.sin(a) * r * 0.26), col, alpha);
      }
    }
    const rim = rMax + 4;
    const n = Math.ceil(rim * 6.4);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const front = (Math.sin(a) + 1) / 2;
      pix.blend(Math.round(pcx + Math.cos(a) * rim), Math.round(pcy + Math.sin(a) * rim * 0.26), accent, (0.2 + 0.35 * front) * fadeIn);
    }
  };

  const drawCrystal = (t: number, ox: number, oy: number) => {
    let built = 0;
    for (let k = 0; k < 5; k++) if (t >= st(KICKS[k])) built++;
    const kick = Math.exp(-lastAge(KICKS, t) / 150);
    const ign = t >= HIT ? Math.exp(-(t - HIT) / 170) : 0;
    const snA = lastAge(SNARES, t);
    const glint = snA < 280 ? -34 + snA * 0.26 : 999;
    const ghostPulse = 0.35 + 0.25 * Math.exp(-lastAge(HATS, t) / 90);
    for (let gy = 0; gy < GH; gy++)
      for (let gx = 0; gx < GW; gx++) {
        const i = gy * GW + gx;
        const f = FACET[i];
        const x = gx - CW - PAD;
        const y = gy - CH - PAD;
        if (f < 0) {
          const d = DIST[i];
          if (built > 0 && d <= PAD) {
            const a = (0.08 + 0.3 * kick + 0.6 * ign) * (1 - d / (PAD + 0.5)) * Math.min(1, built / 3);
            pix.blend(ox + x, oy + y, cyan, a);
          }
          continue;
        }
        const kt = st(KICKS[CHUNK_OF_FACET[f]]);
        if (t < kt) {
          if (EDGE[i] && ((x + y) & 1) === 0) pix.blend(ox + x, oy + y, muted, ghostPulse);
          continue;
        }
        const age = t - kt;
        let c = bayer(gx, gy) < ((y + CH) / (2 * CH)) * 0.95 ? fcDark[f] : fc[f];
        if (SEAM[i]) c = mix(c, ice, 0.2);
        if (EDGE[i]) c = mix(c, ice, built === 5 ? 0.45 : 0.3);
        if ((f === 3 && x === -10 && y > -9 && y < 7) || (f === 0 && x === -6 && y > -19 && y < -14))
          c = mix(c, ice, 0.55);
        if (Math.abs(x - y * 0.5 - glint) < 1.6) c = mix(c, ice, 0.8);
        if (age < 70) c = ice;
        else if (age < 240) c = mix(ice, c, (age - 70) / 170);
        if (ign > 0) c = mix(c, ice, ign);
        pix.set(ox + x, oy + y, c);
      }
    if (built === 5 && t < HIT) {
      const tw = Math.exp(-lastAge(HATS, t) / 120);
      if (tw > 0.2) {
        pix.blend(ox - 4, oy - 20, ice, tw);
        pix.blend(ox - 5, oy - 20, ice, tw * 0.6);
        pix.blend(ox - 3, oy - 20, ice, tw * 0.6);
        pix.blend(ox - 4, oy - 21, ice, tw * 0.6);
        pix.blend(ox - 4, oy - 19, ice, tw * 0.6);
      }
    }
  };

  const drawSparks = (t: number, L: Layout) => {
    for (let k = 0; k < 6; k++) {
      const kt = st(KICKS[k]);
      const final = k === 5;
      const [ox, oy] = crystalPos(kt, L);
      const [cx0, cy0] = final ? [0, 0] : CHUNK_CENTER[k];
      const tx = ox + cx0;
      const ty = oy + cy0;
      if (!final) {
        for (let j = 0; j < 10; j++) {
          const seed = k * 1000 + j * 7;
          const start = kt - 260 - rnd(seed) * 90;
          const p = (t - start) / (kt - start);
          if (p < 0 || p >= 1) continue;
          const ang = rnd(seed + 1) * Math.PI * 2;
          const dist = 30 + rnd(seed + 2) * 55;
          const sx = tx + Math.cos(ang) * dist;
          const sy = ty + Math.sin(ang) * dist * 0.6;
          const bend = (rnd(seed + 3) - 0.5) * 24;
          for (let tr = 0; tr < 3; tr++) {
            const q = Math.max(0, p - tr * 0.07);
            const e = q * q;
            const px = sx + (tx - sx) * e - Math.sin(ang) * bend * Math.sin(q * Math.PI);
            const py = sy + (ty - sy) * e + Math.cos(ang) * bend * Math.sin(q * Math.PI);
            pix.blend(Math.round(px), Math.round(py), tr === 0 ? ice : tr === 1 ? cyan : accent, (tr === 0 ? 1 : 0.6) * Math.min(1, p * 4));
          }
        }
      }
      const age = t - kt;
      if (age < 0) continue;
      const count = final ? 44 : 10;
      for (let j = 0; j < count; j++) {
        const seed = k * 5000 + j * 13 + 3;
        const life = (final ? 380 : 260) + rnd(seed) * 160;
        if (age >= life) continue;
        const ang = rnd(seed + 1) * Math.PI * 2;
        const sp = (final ? 0.08 : 0.04) + rnd(seed + 2) * (final ? 0.16 : 0.07);
        const px = tx + Math.cos(ang) * sp * age;
        const py = ty + Math.sin(ang) * sp * age * 0.8 + 0.00008 * age * age;
        const lf = age / life;
        pix.blend(Math.round(px), Math.round(py), lf < 0.3 ? ice : lf < 0.65 ? cyan : accent, 1 - lf * 0.7);
      }
      const flashDur = final ? 160 : 110;
      if (age < flashDur) {
        const q = 1 - age / flashDur;
        const arm = Math.round((final ? 4 : 2) + (final ? 10 : 5) * q);
        for (let d = 1; d <= arm; d++) {
          const a = q * (1 - d / (arm + 1)) + 0.2;
          pix.blend(tx + d, ty, ice, a);
          pix.blend(tx - d, ty, ice, a);
          pix.blend(tx, ty + d, ice, a);
          pix.blend(tx, ty - d, ice, a);
          if (d <= arm / 2) {
            pix.blend(tx + d, ty + d, cyan, a * 0.7);
            pix.blend(tx - d, ty - d, cyan, a * 0.7);
            pix.blend(tx + d, ty - d, cyan, a * 0.7);
            pix.blend(tx - d, ty + d, cyan, a * 0.7);
          }
        }
        pix.set(tx, ty, ice);
      }
      if (final && age < 360) {
        const len = Math.min(90, age * 0.45);
        const fade = 1 - age / 360;
        for (let r = 0; r < 12; r++) {
          const a = (r / 12) * Math.PI * 2 + 0.13;
          for (let d = 14; d < len; d += 2)
            pix.blend(Math.round(tx + Math.cos(a) * d), Math.round(ty + Math.sin(a) * d * 0.7), r % 2 ? cyan : ice, fade * (1 - d / 100));
        }
      }
    }
  };

  const drawSequencer = (t: number) => {
    const step = Math.floor((t - T0) / STEP);
    if (step < 0 || t >= HIT) return;
    const bar = step < 16 ? 0 : 16;
    const x0 = bw - 16 * 3 - 8;
    const y0 = 7;
    const rows: [number[], RGB][] = [
      [KICKS, accent],
      [SNARES, cyan],
      [HATS, muted],
    ];
    rows.forEach(([steps, col], r) => {
      for (let i = 0; i < 16; i++) {
        const on = steps.includes(bar + i);
        const cur = bar + i === step;
        const c = cur && on ? ice : col;
        const a = on ? (cur ? 1 : 0.55) : cur ? 0.35 : 0.12;
        for (let dy = 0; dy < 2; dy++)
          for (let dx = 0; dx < 2; dx++) pix.blend(x0 + i * 3 + dx, y0 + r * 3 + dy, on ? c : muted, a);
      }
    });
  };

  const fill = (c: RGB, x: number, y: number, w: number, h: number) => {
    bctx.fillStyle = css(c);
    bctx.fillRect(x, y, w, h);
  };

  const drawWindow = (t: number, L: Layout) => {
    if (t < WIN_IN) return;
    const p = clamp01((t - WIN_IN) / 240);
    const x = L.wx;
    const y = L.wy + Math.round((1 - easeOutBack(p)) * (bh - L.wy + 6));
    const w = L.ww;
    const h = L.wh;
    const shattered = t >= HIT;
    const hitFlash = shattered ? Math.exp(-(t - HIT) / 50) : 0;

    bctx.globalAlpha = 0.55;
    fill(ink, x + 3, y + 3, w, h);
    bctx.globalAlpha = 1;
    for (let r = 1; r < h - 1; r++) {
      const inset = r === 1 || r === h - 2 ? 2 : 1;
      const g = Math.floor(((r - 1) / (h - 2)) * 8) / 7;
      fill(mix(mix(panelFrom, panelTo, g), ice, hitFlash * 0.8), x + inset, y + r, w - inset * 2, 1);
    }
    if (!shattered) {
      const edge = ice;
      fill(edge, x + 2, y, w - 4, 1);
      fill(edge, x + 2, y + h - 1, w - 4, 1);
      fill(edge, x, y + 2, 1, h - 4);
      fill(edge, x + w - 1, y + 2, 1, h - 4);
      fill(edge, x + 1, y + 1, 1, 1);
      fill(edge, x + w - 2, y + 1, 1, 1);
      fill(edge, x + 1, y + h - 2, 1, 1);
      fill(edge, x + w - 2, y + h - 2, 1, 1);
      const hi = mix(ice, muted, 0.55);
      fill(hi, x + 2, y + 1, w - 4, 1);
      fill(hi, x + 1, y + 2, 1, h - 4);
      const lo = mix(panelTo, ink, 0.5);
      fill(lo, x + 2, y + h - 2, w - 4, 1);
      fill(lo, x + w - 2, y + 2, 1, h - 4);
    }

    const title = sprite("title", TITLE, fontTitle, ice, cyan, mix(bg, accent, 0.25), 2);
    const tx = x + 14;
    const ty = y + 10;
    if (title && t >= TITLE_AT) {
      const n = Math.min(TITLE.length, Math.floor((t - TITLE_AT) / TITLE_GAP) + 1);
      const newest = TITLE_AT + (n - 1) * TITLE_GAP;
      const popping = n <= TITLE.length && t - newest < 70;
      const cw = title.charW;
      const settled = popping ? n - 1 : n;
      if (settled > 0) bctx.drawImage(title.canvas, 0, 0, settled * cw + 2, title.h, tx, ty, settled * cw + 2, title.h);
      if (popping) {
        const sx = (n - 1) * cw;
        bctx.drawImage(title.canvas, sx, 0, cw + 2, title.h, tx + sx, ty - 2, cw + 2, title.h);
      }
      const typingDone = TITLE_AT + TITLE.length * TITLE_GAP;
      if (t < SUB_AT + 120 && Math.floor((t - T0) / (STEP * 2)) % 2 === 0) {
        fill(cyan, tx + n * cw + 2, ty + (t < typingDone ? 0 : 2), t < typingDone ? 4 : 10, t < typingDone ? 16 : 14);
      }
    }

    const sub = sprite("sub", SUBTITLE, fontSub, mix(ice, cyan, 0.25), mix(cyan, accent, 0.25), ink, 1);
    if (sub && t >= SUB_AT) {
      const n = Math.min(SUBTITLE.length, Math.floor((t - SUB_AT) / SUB_GAP) + 1);
      const sw = Math.min(sub.canvas.width, n * sub.charW + 1);
      bctx.drawImage(sub.canvas, 0, 0, sw, sub.h, x + 30, y + 33, sw, sub.h);
    }

    if (t >= HAND_AT) {
      const bob = Math.floor((t - T0) / (STEP * 2)) % 2;
      const hx = x + 13 + bob;
      const hy = y + 35;
      for (let r = 0; r < HAND.length; r++)
        for (let c = 0; c < HAND[r].length; c++) {
          const ch = HAND[r][c];
          if (ch === ".") continue;
          fill(ch === "W" ? ice : ch === "G" ? muted : ink, hx + c, hy + r, 1, 1);
        }
    }
  };

  const drawShatter = (t: number, L: Layout) => {
    const age = t - HIT;
    if (age < 0) return;
    const { wx: x, wy: y, ww: w, wh: h } = L;
    const ccx = x + w / 2;
    const ccy = y + h / 2;
    const per = 2 * (w + h);
    let j = 0;
    for (let d = 0; d < per; d += 2, j++) {
      let px: number;
      let py: number;
      if (d < w) [px, py] = [x + d, y];
      else if (d < w + h) [px, py] = [x + w - 1, y + d - w];
      else if (d < 2 * w + h) [px, py] = [x + (2 * w + h - d), y + h - 1];
      else [px, py] = [x, y + (per - d)];
      const life = 220 + rnd(j * 7 + 1) * 110;
      if (age >= life) continue;
      const lf = age / life;
      const dx = (px - ccx) / w + (rnd(j * 7 + 2) - 0.5) * 0.8;
      const dy = (py - ccy) / h + (rnd(j * 7 + 3) - 0.5) * 0.8;
      const len = Math.hypot(dx, dy) || 1;
      const sp = 0.05 + rnd(j * 7 + 4) * 0.2;
      const travel = sp * age * (1 - lf * 0.4);
      const qx = Math.round(px + (dx / len) * travel);
      const qy = Math.round(py + (dy / len) * travel * 0.7 + 0.0001 * age * age);
      bctx.globalAlpha = 1 - lf * lf;
      const c = lf < 0.35 ? ice : lf < 0.7 ? cyan : accent;
      fill(c, qx, qy, 1, 1);
      if (rnd(j * 7 + 5) < 0.3 && ((age / 40) | 0) % 2 === j % 2) {
        fill(c, qx - 1, qy, 3, 1);
        fill(c, qx, qy - 1, 1, 3);
      }
    }
    bctx.globalAlpha = 1;
  };

  const shake = (t: number): [number, number] => {
    if (reduced) return [0, 0];
    const fa = t - HIT;
    if (fa >= 0 && fa < 240) {
      const amp = 3 * (1 - fa / 240);
      const k = Math.floor(fa / 30);
      return [Math.round((rnd(k * 2 + 91) * 2 - 1) * amp), Math.round((rnd(k * 2 + 92) * 2 - 1) * amp)];
    }
    const a = lastAge(KICKS, t);
    if (a < 40) return [0, 1];
    if (a < 85) return [0, -1];
    return [0, 0];
  };

  const render = (t: number, dissolve: number, particles: boolean) => {
    if (dirty) resize();
    const L = layout();
    pix.d.set(backdrop);
    drawStars(t);
    drawEq(t);
    const [ox, oy] = crystalPos(t, L);
    drawPlatter(t, ox, oy + CH + 8);
    drawSequencer(t);
    if (particles) drawSparks(t, L);
    drawCrystal(t, ox, oy);
    bctx.putImageData(pix.img, 0, 0);
    drawWindow(t, L);
    if (t >= HIT) {
      bctx.globalAlpha = 0.6 * Math.exp(-(t - HIT) / 80);
      fill(ice, 0, 0, bw, bh);
      bctx.globalAlpha = 1;
    }
    if (dissolve > 0) {
      const img = bctx.getImageData(0, 0, bw, bh);
      const d = img.data;
      for (let y = 0; y < bh; y++)
        for (let x = 0; x < bw; x++) if (bayer(x >> 1, y >> 1) < dissolve) d[(y * bw + x) * 4 + 3] = 0;
      bctx.putImageData(img, 0, 0);
    }
    if (particles) drawShatter(t, L);

    const [dx, dy] = shake(t);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (dissolve <= 0) {
      ctx.fillStyle = css(bg);
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(buf, dx * scale, dy * scale, bw * scale, bh * scale);
  };

  return new Promise<void>((resolve) => {
    let raf = 0;
    let start = -1;
    let done = false;
    let restorePosition: string | null = null;
    if (getComputedStyle(root).position === "static") {
      restorePosition = root.style.position;
      root.style.position = "relative";
    }
    const ro = new ResizeObserver(() => (dirty = true));
    ro.observe(root);

    const onAbort = () => finish();
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      finish();
    };
    const onPointer = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      finish();
    };
    function finish() {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("keydown", onKey, true);
      overlay.removeEventListener("pointerdown", onPointer);
      signal?.removeEventListener("abort", onAbort);
      overlay.remove();
      if (restorePosition !== null) root.style.position = restorePosition;
      sprites.clear();
      resolve();
    }
    window.addEventListener("keydown", onKey, true);
    overlay.addEventListener("pointerdown", onPointer);
    if (signal) {
      if (signal.aborted) {
        finish();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    const frame = (ts: number) => {
      if (done) return;
      if (start < 0) start = ts;
      const e = ts - start;
      if (e >= total) return finish();
      if (reduced) render(HIT - 10, clamp01((e - REDUCED_HOLD) / REDUCED_FADE), false);
      else render(e, clamp01((e - DISSOLVE_AT) / (END - DISSOLVE_AT)), true);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}
