import type { IntroPalette } from "../intro";

interface Spark {
  angle: number;
  distance: number;
  drift: number;
  delay: number;
  size: number;
  color: keyof IntroPalette;
}

interface CrystalPixel {
  x: number;
  y: number;
  sourceX: number;
  sourceY: number;
  delay: number;
  color: keyof IntroPalette;
}

const DURATION = 4_200;
const LOGICAL_WIDTH = 320;
const BEAT_MS = 60_000 / 90;

const clamp = (value: number, min = 0, max = 1): number =>
  Math.min(max, Math.max(min, value));

const easeOutCubic = (value: number): number => 1 - Math.pow(1 - clamp(value), 3);
const easeInCubic = (value: number): number => Math.pow(clamp(value), 3);
const smoothstep = (value: number): number => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};

const random = (seed: number): number => {
  const value = Math.sin(seed * 91.3458 + 12.345) * 43_758.5453;
  return value - Math.floor(value);
};

function createSparks(): Spark[] {
  return Array.from({ length: 34 }, (_, index) => ({
    angle: random(index + 1) * Math.PI * 2,
    distance: 45 + random(index + 40) * 105,
    drift: (random(index + 80) - 0.5) * 18,
    delay: random(index + 120) * 0.42,
    size: random(index + 160) > 0.72 ? 2 : 1,
    color: random(index + 200) > 0.76 ? "ice" : random(index + 240) > 0.5 ? "cyan" : "accent",
  }));
}

function createCrystalPixels(): CrystalPixel[] {
  const pixels: CrystalPixel[] = [];
  let index = 0;

  for (let y = -20; y <= 18; y += 2) {
    const halfWidth = y < 0 ? 4 + (y + 20) * 0.58 : 16 - y * 0.72;
    for (let x = -Math.floor(halfWidth); x <= Math.floor(halfWidth); x += 2) {
      const edge = Math.abs(Math.abs(x) - halfWidth) < 2.4;
      let color: keyof IntroPalette;
      if (edge || (x < -3 && y < -6)) color = "ice";
      else if (x < -2) color = "cyan";
      else if (x < 7) color = "accent";
      else color = "surface";

      const sourceAngle = random(index + 300) * Math.PI * 2;
      const sourceDistance = 34 + random(index + 340) * 95;
      pixels.push({
        x,
        y,
        sourceX: Math.cos(sourceAngle) * sourceDistance,
        sourceY: Math.sin(sourceAngle) * sourceDistance + 24,
        delay: random(index + 380) * 0.52,
        color,
      });
      index += 1;
    }
  }
  return pixels;
}

function drawPulse(
  context: CanvasRenderingContext2D,
  palette: IntroPalette,
  width: number,
  height: number,
  elapsed: number,
): void {
  let strength = 0;
  for (let beat = 340; beat < DURATION; beat += BEAT_MS) {
    const age = elapsed - beat;
    if (age >= 0 && age < 360) {
      const phase = age / 360;
      strength = Math.max(strength, (1 - phase) * (1 - phase));
      context.globalAlpha = (1 - phase) * 0.26;
      context.strokeStyle = palette.cyan;
      context.lineWidth = phase < 0.18 ? 2 : 1;
      const radius = 20 + easeOutCubic(phase) * 72;
      context.beginPath();
      context.arc(width / 2, height * 0.43, radius, 0, Math.PI * 2);
      context.stroke();
    }
  }

  if (strength > 0) {
    context.globalAlpha = strength * 0.08;
    context.fillStyle = palette.ice;
    context.fillRect(0, 0, width, height);
  }
  context.globalAlpha = 1;
}

function drawBackdrop(
  context: CanvasRenderingContext2D,
  palette: IntroPalette,
  width: number,
  height: number,
  elapsed: number,
): void {
  context.fillStyle = palette.bg;
  context.fillRect(0, 0, width, height);

  context.globalAlpha = 0.14;
  context.fillStyle = palette.muted;
  for (let y = 5; y < height; y += 6) context.fillRect(0, y, width, 1);

  context.globalAlpha = 0.4;
  context.fillStyle = palette.accent;
  context.fillRect(8, 7, 16, 1);
  context.fillRect(8, 7, 1, 7);
  context.fillRect(width - 24, 7, 16, 1);
  context.fillRect(width - 9, 7, 1, 7);
  context.fillRect(8, height - 8, 16, 1);
  context.fillRect(8, height - 14, 1, 7);
  context.fillRect(width - 24, height - 8, 16, 1);
  context.fillRect(width - 9, height - 14, 1, 7);

  context.globalAlpha = 0.16 + Math.sin(elapsed / 700) * 0.04;
  context.fillStyle = palette.cyan;
  for (let index = 0; index < 13; index += 1) {
    const x = 12 + random(index + 900) * (width - 24);
    const y = 8 + random(index + 940) * (height - 16);
    context.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  context.globalAlpha = 1;
}

function drawSparks(
  context: CanvasRenderingContext2D,
  palette: IntroPalette,
  sparks: Spark[],
  width: number,
  height: number,
  elapsed: number,
): void {
  const centerX = width / 2;
  const centerY = height * 0.43;
  const globalProgress = elapsed / 1_500;

  for (const spark of sparks) {
    const progress = smoothstep((globalProgress - spark.delay) / (1 - spark.delay));
    if (progress <= 0 || progress >= 1) continue;
    const radius = spark.distance * (1 - progress);
    const lift = Math.sin(progress * Math.PI) * spark.drift;
    const x = centerX + Math.cos(spark.angle) * radius + lift;
    const y = centerY + Math.sin(spark.angle) * radius + (1 - progress) * 18 - progress * 4;
    context.globalAlpha = Math.sin(progress * Math.PI) * 0.9;
    context.fillStyle = palette[spark.color];
    context.fillRect(Math.round(x), Math.round(y), spark.size, spark.size);
    if (spark.size > 1) {
      context.globalAlpha *= 0.3;
      context.fillRect(Math.round(x) - 2, Math.round(y), 1, 1);
      context.fillRect(Math.round(x) + 3, Math.round(y), 1, 1);
    }
  }
  context.globalAlpha = 1;
}

function drawCrystal(
  context: CanvasRenderingContext2D,
  palette: IntroPalette,
  pixels: CrystalPixel[],
  width: number,
  height: number,
  elapsed: number,
): void {
  const centerX = width / 2;
  const centerY = height * 0.43;
  const burst = clamp((elapsed - 2_040) / 660);
  const shine = clamp((elapsed - 1_500) / 580);

  for (let index = 0; index < pixels.length; index += 1) {
    const pixel = pixels[index];
    const assembled = easeOutCubic(clamp((elapsed / 1_480 - pixel.delay) / (1 - pixel.delay)));
    if (assembled <= 0) continue;

    let x = centerX + pixel.sourceX * (1 - assembled) + pixel.x * assembled;
    let y = centerY + pixel.sourceY * (1 - assembled) + pixel.y * assembled;
    let alpha = assembled;

    if (burst > 0) {
      const length = Math.hypot(pixel.x, pixel.y) || 1;
      const velocity = 22 + random(index + 700) * 52;
      x += (pixel.x / length) * velocity * easeInCubic(burst);
      y += (pixel.y / length) * velocity * easeInCubic(burst) + burst * burst * 15;
      alpha *= 1 - burst;
    }

    context.globalAlpha = alpha;
    context.fillStyle = palette[pixel.color];
    context.fillRect(Math.round(x), Math.round(y), 2, 2);

    const shineX = -22 + shine * 44;
    if (Math.abs(pixel.x - shineX) < 2.2 && burst === 0) {
      context.fillStyle = palette.ice;
      context.fillRect(Math.round(x), Math.round(y), 2, 2);
    }
  }

  if (elapsed > 1_440 && elapsed < 2_120) {
    const glint = Math.sin(clamp((elapsed - 1_440) / 680) * Math.PI);
    context.globalAlpha = glint;
    context.fillStyle = palette.ice;
    context.fillRect(centerX - 13, centerY - 14, 8, 2);
    context.fillRect(centerX - 10, centerY - 17, 2, 8);
    context.globalAlpha = glint * 0.45;
    context.fillRect(centerX - 17, centerY - 13, 16, 1);
    context.fillRect(centerX - 9, centerY - 21, 1, 16);
  }
  context.globalAlpha = 1;
}

function drawTitle(
  context: CanvasRenderingContext2D,
  palette: IntroPalette,
  width: number,
  height: number,
  elapsed: number,
): void {
  const title = "TERMATI";
  const shownLetters = Math.floor(clamp((elapsed - 2_090) / 720) * (title.length + 1));
  if (shownLetters <= 0) return;

  const visibleTitle = title.slice(0, shownLetters);
  const titleY = Math.max(58, height * 0.65);
  context.font = '16px "Press Start 2P", monospace';
  context.textBaseline = "middle";
  context.textAlign = "center";

  const revealAlpha = smoothstep((elapsed - 2_090) / 260);
  context.globalAlpha = revealAlpha * 0.18;
  context.fillStyle = palette.accent;
  context.fillText(visibleTitle, width / 2 - 2, titleY);
  context.fillText(visibleTitle, width / 2 + 2, titleY);
  context.fillText(visibleTitle, width / 2, titleY - 2);
  context.fillText(visibleTitle, width / 2, titleY + 2);
  context.globalAlpha = revealAlpha;
  context.fillStyle = palette.ice;
  context.fillText(visibleTitle, width / 2, titleY);

  const subtitleAlpha = smoothstep((elapsed - 2_820) / 360);
  if (subtitleAlpha > 0) {
    context.font = '6px "Departure Mono", monospace';
    context.globalAlpha = subtitleAlpha * 0.72;
    context.fillStyle = palette.cyan;
    context.fillText("THE CRYSTAL ANSWERS", width / 2, titleY + 18);
    context.globalAlpha = subtitleAlpha * 0.5;
    context.fillRect(width / 2 - 74, titleY + 17, 22, 1);
    context.fillRect(width / 2 + 52, titleY + 17, 22, 1);
    context.fillStyle = palette.ice;
    context.fillRect(width / 2 - 79, titleY + 16, 3, 3);
    context.fillRect(width / 2 + 76, titleY + 16, 3, 3);
  }
  context.globalAlpha = 1;
}

function renderFrame(
  context: CanvasRenderingContext2D,
  palette: IntroPalette,
  sparks: Spark[],
  pixels: CrystalPixel[],
  width: number,
  height: number,
  elapsed: number,
): void {
  context.clearRect(0, 0, width, height);
  drawBackdrop(context, palette, width, height, elapsed);
  drawPulse(context, palette, width, height, elapsed);
  drawSparks(context, palette, sparks, width, height, elapsed);
  drawCrystal(context, palette, pixels, width, height, elapsed);
  drawTitle(context, palette, width, height, elapsed);
}

export function play(
  root: HTMLElement,
  palette: IntroPalette,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    const canvas = document.createElement("canvas");
    const buffer = document.createElement("canvas");
    const context = canvas.getContext("2d");
    const bufferContext = buffer.getContext("2d");

    if (!context || !bufferContext) {
      resolve();
      return;
    }

    overlay.setAttribute("aria-hidden", "true");
    Object.assign(overlay.style, {
      position: "absolute",
      inset: "0",
      zIndex: "1000",
      overflow: "hidden",
      background: palette.bg,
      cursor: "default",
    });
    Object.assign(canvas.style, {
      display: "block",
      width: "100%",
      height: "100%",
    });
    overlay.append(canvas);
    root.append(overlay);

    const sparks = createSparks();
    const pixels = createCrystalPixels();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const previewTime = Number.parseFloat(root.dataset.introTime ?? "");
    const frozenPreview = Number.isFinite(previewTime);
    let animationFrame = 0;
    let finished = false;
    let startTime = 0;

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

    function finish(): void {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(animationFrame);
      window.removeEventListener("keydown", onKey, true);
      overlay.removeEventListener("pointerdown", onPointer);
      signal?.removeEventListener("abort", onAbort);
      overlay.remove();
      resolve();
    }

    const resize = (): { width: number; height: number } => {
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const physicalWidth = Math.max(1, Math.round(root.clientWidth * dpr));
      const physicalHeight = Math.max(1, Math.round(root.clientHeight * dpr));
      if (canvas.width !== physicalWidth || canvas.height !== physicalHeight) {
        canvas.width = physicalWidth;
        canvas.height = physicalHeight;
        context.imageSmoothingEnabled = false;
      }

      const logicalHeight = Math.max(88, Math.round(LOGICAL_WIDTH * physicalHeight / physicalWidth));
      if (buffer.width !== LOGICAL_WIDTH || buffer.height !== logicalHeight) {
        buffer.width = LOGICAL_WIDTH;
        buffer.height = logicalHeight;
        bufferContext.imageSmoothingEnabled = false;
      }
      return { width: LOGICAL_WIDTH, height: logicalHeight };
    };

    const draw = (timestamp: number): void => {
      if (finished) return;
      if (startTime === 0) startTime = timestamp;

      const dimensions = resize();
      const realElapsed = timestamp - startTime;
      const elapsed = frozenPreview
        ? clamp(previewTime, 0, DURATION / 1_000) * 1_000
        : reducedMotion
          ? 3_100 + realElapsed * 0.75
          : realElapsed;

      renderFrame(
        bufferContext,
        palette,
        sparks,
        pixels,
        dimensions.width,
        dimensions.height,
        elapsed,
      );

      context.fillStyle = palette.bg;
      context.fillRect(0, 0, canvas.width, canvas.height);
      const scale = Math.max(
        1,
        Math.floor(Math.min(canvas.width / buffer.width, canvas.height / buffer.height)),
      );
      const targetWidth = buffer.width * scale;
      const targetHeight = buffer.height * scale;
      const targetX = Math.floor((canvas.width - targetWidth) / 2);
      const targetY = Math.floor((canvas.height - targetHeight) / 2);
      context.drawImage(buffer, targetX, targetY, targetWidth, targetHeight);
      overlay.style.opacity = String(1 - smoothstep((elapsed - 3_650) / 550));

      if (frozenPreview) return;
      if ((!reducedMotion && realElapsed >= DURATION) || (reducedMotion && realElapsed >= 720)) {
        finish();
        return;
      }
      animationFrame = requestAnimationFrame(draw);
    };

    window.addEventListener("keydown", onKey, true);
    overlay.addEventListener("pointerdown", onPointer);
    if (signal) {
      if (signal.aborted) {
        finish();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }
    animationFrame = requestAnimationFrame(draw);
  });
}
