"use client";

import { useEffect, useRef } from "react";
import type { SplashStyle } from "./animationPrefs";

const GOLD = "#FDB00A";
const TOP_COLOR = "#0B6E69";
const BOTTOM_COLOR = "#073B4C";
const LETTERS = ["अ", "A", "த", "ع", "文", "ਕ", "한", "ñ", "ম", "Ж"];

export const SPLASH_TIMINGS: Record<SplashStyle, { rest: number; exit: number }> = {
  normal: { rest: 0.25, exit: 0.2 },
  jodi: { rest: 1.35, exit: 0.4 },
  rekha: { rest: 1.45, exit: 0.4 },
  sitara: { rest: 1.45, exit: 0.4 },
  baatcheet: { rest: 1.65, exit: 0.4 },
  bhashayein: { rest: 1.55, exit: 0.4 },
  darwaza: { rest: 0.78, exit: 0.45 },
};

function smooth(x: number, from = 0, to = 1): number {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

function part(x: number, len: number): number {
  return Math.max(0, Math.min(1, x / len));
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function spring(x: number): number {
  const t = Math.max(0, Math.min(1, x)) - 1;
  return 1 + 2.9 * t * t * t + 1.9 * t * t;
}

function rad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function starPath(ctx: CanvasRenderingContext2D, r: number, turn = 0) {
  const at = (radius: number, angle: number): [number, number] => [
    Math.cos(angle + turn) * radius,
    Math.sin(angle + turn) * radius,
  ];
  ctx.beginPath();
  const [sx, sy] = at(r, -Math.PI / 2);
  ctx.moveTo(sx, sy);
  for (let i = 0; i < 4; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 2;
    const [dx, dy] = at(r * 0.27, a + Math.PI / 4);
    const [nx, ny] = at(r, a + Math.PI / 2);
    ctx.quadraticCurveTo(dx, dy, nx, ny);
  }
  ctx.closePath();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  r: number,
  turn: number,
  color = GOLD
) {
  if (r <= 0) return;
  starPath(ctx, r, turn);
  ctx.fillStyle = color;
  ctx.fill();
}

/** Traces one interlocking IndooChat bubble in native logo coordinates (~508px wide). */
function drawBubble(
  ctx: CanvasRenderingContext2D,
  left: boolean,
  opts: { gap?: number; alpha?: number; drawn?: number } = {}
) {
  const gap = opts.gap ?? 1;
  const alpha = opts.alpha ?? 1;
  const drawn = opts.drawn ?? 1;
  if (alpha <= 0 || drawn <= 0) return;

  const cx = -92.5;
  const cy = -4;
  const radius = 147;
  const starAngle = 9 * gap;
  const crossAngle = 13 * gap;

  ctx.save();
  if (!left) ctx.scale(-1, 1);
  ctx.strokeStyle = `rgba(255,255,255,${Math.max(0, Math.min(1, alpha))})`;
  ctx.lineWidth = 30;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const drawSegment = (fromDeg: number, toDeg: number, withTail: boolean) => {
    ctx.beginPath();
    if (withTail) {
      ctx.arc(cx, cy, radius, rad(fromDeg), rad(112.9));
      ctx.lineTo(-215, 163);
      ctx.arc(cx, cy, radius, rad(138.2), rad(toDeg));
    } else {
      ctx.arc(cx, cy, radius, rad(fromDeg), rad(toDeg));
    }
    ctx.stroke();
  };

  if (drawn < 0.999) {
    // Approximate progressive stroke drawing along the 320deg perimeter + tail
    const total = 1000;
    ctx.setLineDash([total * drawn, total * (1 - drawn) + 50]);
  }

  if (left) {
    drawSegment(starAngle, 310 - crossAngle, true);
    drawSegment(310 + crossAngle, 360 - starAngle, false);
  } else {
    drawSegment(50.5 + crossAngle, 360 - starAngle, true);
    drawSegment(starAngle, 50.5 - crossAngle, false);
  }

  ctx.restore();
}

function paintSplashFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  style: SplashStyle,
  elapsed: number,
  showWordmark: boolean
) {
  const { rest, exit } = SPLASH_TIMINGS[style];
  const t = Math.min(elapsed, rest);
  const leaving = part(elapsed - rest, exit);
  if (leaving >= 1) return false;

  const mx = w / 2;
  const my = h / 2;
  const baseScale = Math.min(1, w / (w < 220 ? 155 : 340));
  const unit = (164 / 508.6) * (w < 220 ? 0.56 : 1);
  const centreY = w < 220 ? -13 : -22.8;

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  if (style === "darwaza" && leaving > 0) {
    const reach = Math.hypot(w, h) * 2.4;
    const doorR = mix(14 * baseScale, reach, leaving * leaving * leaving);
    // Clip everything *outside* the expanding gold star portal cutout!
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.translate(mx, my + centreY * baseScale);
    const turn = leaving * 0.5;
    const at = (radius: number, angle: number): [number, number] => [
      Math.cos(angle + turn) * radius,
      Math.sin(angle + turn) * radius,
    ];
    const [sx, sy] = at(doorR, -Math.PI / 2);
    ctx.moveTo(sx, sy);
    for (let i = 0; i < 4; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 2;
      const [dx, dy] = at(doorR * 0.27, a + Math.PI / 4);
      const [nx, ny] = at(doorR, a + Math.PI / 2);
      ctx.quadraticCurveTo(dx, dy, nx, ny);
    }
    ctx.closePath();
    ctx.clip("evenodd");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  } else if (leaving > 0) {
    ctx.globalAlpha = Math.max(0, 1 - smooth(leaving));
  }

  // Deep emerald-to-midnight background
  const bgGrad = ctx.createLinearGradient(0, 0, w * 0.4, h);
  bgGrad.addColorStop(0, TOP_COLOR);
  bgGrad.addColorStop(1, BOTTOM_COLOR);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.translate(mx, my);
  ctx.scale(baseScale, baseScale);
  if (style !== "darwaza" && style !== "normal") {
    const zoom = 1 + smooth(leaving) * 0.28;
    ctx.scale(zoom, zoom);
  }

  const inLogo = (drawFn: () => void) => {
    ctx.save();
    ctx.translate(0, centreY);
    ctx.scale(unit, unit);
    drawFn();
    ctx.restore();
  };

  const drawName = (shown: number, rise = 0) => {
    if (!showWordmark || shown <= 0.01) return;
    ctx.save();
    ctx.globalAlpha *= Math.max(0, Math.min(1, shown));
    ctx.translate(0, (1 - shown) * rise + (w < 220 ? 34 : 58));
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `700 ${w < 220 ? 15 : 28}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("indoo chat", 0, 0);
    ctx.restore();
  };

  if (style === "normal") {
    inLogo(() => {
      drawBubble(ctx, true);
      drawBubble(ctx, false);
      drawStar(ctx, 57, 0);
    });
    drawName(1);
  } else if (style === "jodi") {
    const away = (1 - spring(t / 0.62)) * 380;
    const gap = smooth(t, 0.35, 0.6);
    inLogo(() => {
      for (const left of [true, false]) {
        ctx.save();
        ctx.translate(left ? -away : away, 0);
        drawBubble(ctx, left, { gap });
        ctx.restore();
      }
      if (t > 0.52) {
        drawStar(ctx, 57 * spring((t - 0.52) / 0.4), (1 - smooth(t, 0.5, 0.95)) * Math.PI);
      }
      const k = part(t - 0.6, 0.4);
      if (k > 0 && k < 1) {
        ctx.strokeStyle = `rgba(253,176,10,${1 - k})`;
        ctx.lineWidth = 8;
        ctx.lineCap = "round";
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + Math.PI / 8;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (67 + k * 100), Math.sin(a) * (67 + k * 100));
          ctx.lineTo(Math.cos(a) * (94 + k * 141), Math.sin(a) * (94 + k * 141));
          ctx.stroke();
        }
      }
    });
    drawName(smooth(t, 0.68, 1.05), 13);
  } else if (style === "rekha") {
    inLogo(() => {
      drawBubble(ctx, true, { drawn: smooth(t, 0, 0.72) });
      drawBubble(ctx, false, { drawn: smooth(t, 0.22, 0.95) });
      if (t > 0.85) {
        drawStar(ctx, 57 * spring((t - 0.85) / 0.35), ((1 - smooth(t, 0.85, 1.25)) * Math.PI) / 2);
      }
    });
    drawName(smooth(t, 0.85, 1.2));
  } else if (style === "sitara") {
    const fall = part(t, 0.45);
    const pos = (f: number): [number, number] => [
      450 * Math.pow(1 - f, 1.6),
      -820 * (1 - Math.pow(f, 1.5)),
    ];
    inLogo(() => {
      if (fall < 1) {
        for (let i = 8; i > 0; i--) {
          const [px, py] = pos(Math.max(0, Math.min(1, fall - i * 0.03)));
          ctx.save();
          ctx.translate(px, py);
          drawStar(ctx, 47 - i * 4, 0, `rgba(255,227,163,${0.5 * (1 - i / 9)})`);
          ctx.restore();
        }
      } else {
        const open = spring((t - 0.45) / 0.5);
        if (open > 0) {
          ctx.save();
          ctx.scale(open, open);
          const alpha = smooth(t, 0.45, 0.6);
          drawBubble(ctx, true, { alpha });
          drawBubble(ctx, false, { alpha });
          ctx.restore();
        }
      }
      const [px, py] = pos(fall);
      ctx.save();
      ctx.translate(px, py);
      drawStar(
        ctx,
        fall < 1 ? 50 : 57 * (1 + 0.35 * Math.sin(part(t - 0.45, 0.4) * Math.PI)),
        fall * Math.PI * 2
      );
      ctx.restore();
    });
    drawName(smooth(t, 0.8, 1.15), 11);
  } else if (style === "baatcheet") {
    const join = smooth(t, 0.92, 1.2);
    inLogo(() => {
      for (const [left, from, typing] of [
        [true, 0.0, 0.12],
        [false, 0.38, 0.5],
      ] as Array<[boolean, number, number]>) {
        const size = spring((t - from) / 0.32);
        if (t <= from || size <= 0) continue;
        const side = left ? -1 : 1;
        ctx.save();
        ctx.translate(side * mix(80, 0, join), side * mix(55, 0, join));
        ctx.translate(side * 92.5, 0);
        ctx.scale(size, size);
        ctx.translate(-side * 92.5, 0);
        drawBubble(ctx, left, { gap: join });
        const dots = smooth(t, typing, typing + 0.1) * (1 - smooth(t, 0.86, 0.98));
        if (dots > 0) {
          ctx.fillStyle = `rgba(255,255,255,${dots})`;
          for (let i = 0; i < 3; i++) {
            const hop = Math.max(0, Math.sin((t - typing) * 15 - i * 0.9)) * 22;
            ctx.beginPath();
            ctx.arc(side * 92.5 + (i - 1) * 50, -4 - hop, 15, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
      if (t > 1.08) {
        drawStar(ctx, 57 * spring((t - 1.08) / 0.32), (1 - smooth(t, 1.08, 1.4)) * Math.PI);
      }
    });
    drawName(smooth(t, 1.12, 1.45));
  } else if (style === "bhashayein") {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < LETTERS.length; i++) {
      const pull = part(t - 0.3 - i * 0.025, 0.5);
      const alpha = part(t * 3.2 - i * 0.07, 1) * (1 - smooth(pull, 0.8, 1));
      if (alpha <= 0.01) continue;
      const angle = (i / LETTERS.length) * 2 * Math.PI + t * 1.3 + pull * 2.2;
      const dist = mix(w < 220 ? 78 : 138, 6, pull * pull);
      const lx = Math.cos(angle) * dist;
      const ly = centreY + Math.sin(angle) * dist;
      ctx.save();
      ctx.translate(lx, ly);
      const sc = mix(1, 0.4, pull);
      ctx.scale(sc, sc);
      ctx.globalAlpha *= alpha;
      ctx.fillStyle = i % 3 === 0 ? GOLD : "#FFFFFF";
      ctx.font = `600 ${w < 220 ? 19 : 34}px system-ui, sans-serif`;
      ctx.fillText(LETTERS[i], 0, 0);
      ctx.restore();
    }
    const size = spring((t - 0.62) / 0.42);
    if (t > 0.62 && size > 0) {
      inLogo(() => {
        ctx.scale(size, size);
        const alpha = smooth(t, 0.62, 0.75);
        drawBubble(ctx, true, { alpha });
        drawBubble(ctx, false, { alpha });
        drawStar(ctx, 57, (1 - smooth(t, 0.7, 1.2)) * Math.PI, `rgba(253,176,10,${alpha})`);
      });
    }
    drawName(smooth(t, 0.95, 1.3));
  } else if (style === "darwaza") {
    inLogo(() => {
      const s = 1 + 0.05 * Math.sin(part(t, 0.6) * Math.PI);
      ctx.scale(s, s);
      drawBubble(ctx, true);
      drawBubble(ctx, false);
      drawStar(ctx, 57, (smooth(t, 0.1, 0.7) * Math.PI) / 2);
    });
    drawName(1);
  }

  if (style === "darwaza" && leaving > 0) {
    ctx.restore();
    // Glowing gold portal ring edge
    const goldAlpha = 1 - smooth(leaving, 0.15, 0.75);
    if (goldAlpha > 0.02) {
      ctx.save();
      ctx.translate(mx, my + centreY * baseScale);
      const reach = Math.hypot(w, h) * 2.4;
      const doorR = mix(14 * baseScale, reach, leaving * leaving * leaving);
      starPath(ctx, doorR, leaving * 0.5);
      ctx.strokeStyle = `rgba(253,176,10,${goldAlpha})`;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
  return true;
}

/** 60fps Canvas Splash Animation mirroring Flutter's SplashPainter. */
export function SplashCanvas({
  style,
  playKey = 0,
  showWordmark = true,
  loopHoldMs,
  onComplete,
  className,
}: {
  style: SplashStyle;
  playKey?: number;
  showWordmark?: boolean;
  loopHoldMs?: number;
  onComplete?: () => void;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const timing = SPLASH_TIMINGS[style];
    const total = timing.rest + timing.exit;
    let raf = 0;
    let holdTimer: number | null = null;
    let start = performance.now();

    const draw = (elapsed: number) => {
      const parent = canvas.parentElement;
      const w = parent?.clientWidth || canvas.clientWidth || 150;
      const h = parent?.clientHeight || canvas.clientHeight || 200;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return paintSplashFrame(ctx, w, h, style, elapsed, showWordmark);
    };

    const step = (now: number) => {
      const elapsed = (now - start) / 1000;
      const stillVisible = draw(elapsed);
      if (!stillVisible || elapsed >= total) {
        onComplete?.();
        if (loopHoldMs != null) {
          holdTimer = window.setTimeout(() => {
            start = performance.now();
            raf = window.requestAnimationFrame(step);
          }, loopHoldMs);
        }
        return;
      }
      raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(raf);
      if (holdTimer) window.clearTimeout(holdTimer);
    };
  }, [style, playKey, showWordmark, loopHoldMs, onComplete]);

  return <canvas ref={canvasRef} className={className ?? "h-full w-full"} />;
}
