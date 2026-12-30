"use client";

import { useEffect, useRef } from "react";
import { resolveReactionStyle, type ReactionStyle } from "./animationPrefs";

const GOLD = "#F4A62A";

function ease(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function spring(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - Math.exp(-6 * t) * Math.cos(t * 15);
}

function bump(t: number): number {
  return Math.sin(Math.PI * Math.max(0, Math.min(1, t)));
}

function keys(t: number, frames: Array<[number, number]>): number {
  for (let i = 1; i < frames.length; i++) {
    const [t1, v1] = frames[i];
    if (t <= t1) {
      const [t0, v0] = frames[i - 1];
      return v0 + (v1 - v0) * ease((t - t0) / (t1 - t0));
    }
  }
  return frames[frames.length - 1][1];
}

export function rxDurationMs(style: Exclude<ReactionStyle, "mix">): number {
  if (style === "normal") return 280;
  if (style === "dori") return 1700;
  if (style === "moti") return 2000;
  return 1850;
}

/** Draws resting bead + badge emoji */
function drawBead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  emoji: string,
  surface: string,
  opts: { turn?: number; sx?: number; sy?: number } = {}
) {
  const r = 14;
  ctx.save();
  ctx.translate(x, y);
  if (opts.turn) ctx.rotate(opts.turn);
  ctx.scale(opts.sx ?? 1, opts.sy ?? 1);
  ctx.fillStyle = surface;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.75, 0, Math.PI * 2);
  ctx.stroke();
  ctx.font = "16px system-ui, Apple Color Emoji, Segoe UI Emoji, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji, 0, 1);
  ctx.restore();
}

function drawBow(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, turn: number) {
  if (scale <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.rotate(turn);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1.8;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-4, -6, -11, -5, -10, 0);
  ctx.bezierCurveTo(-9, 5, -4, 4, 0, 0);
  ctx.bezierCurveTo(4, -6, 11, -5, 10, 0);
  ctx.bezierCurveTo(9, 5, 4, 4, 0, 0);
  ctx.quadraticCurveTo(-1, 4, -4, 6);
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(1, 4, 4, 6);
  ctx.stroke();
  ctx.restore();
}

function drawBells(ctx: CanvasRenderingContext2D, bx: number, by: number, angle: number, swing: number) {
  const r = 13.5;
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1.2;
  ctx.fillStyle = GOLD;
  for (const k of [-1, 1, 0]) {
    const g = swing * 1.7 + k * 0.42;
    const on = angle + k * 0.5;
    const fx = bx + Math.sin(on) * r;
    const fy = by + Math.cos(on) * r;
    const wx = Math.sin(g);
    const wy = Math.cos(g);
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + wx * 4, fy + wy * 4);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(fx + wx * 6, fy + wy * 6, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

interface Pt {
  x: number;
  y: number;
}

/** Sample evenly around the bubble rounded perimeter for Dori. */
function buildBubblePerimeter(b: { x: number; y: number; w: number; h: number }, beadX: number, rad = 16): Pt[] {
  const r = Math.min(rad, b.h / 2, b.w / 2);
  const pts: Pt[] = [];
  const seg = (x1: number, y1: number, x2: number, y2: number, n = 14) => {
    for (let i = 0; i <= n; i++) pts.push({ x: x1 + ((x2 - x1) * i) / n, y: y1 + ((y2 - y1) * i) / n });
  };
  const arc = (cx: number, cy: number, a0: number, a1: number, n = 10) => {
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  };
  seg(beadX, b.y + b.h, b.x + r, b.y + b.h, 12);
  arc(b.x + r, b.y + b.h - r, Math.PI / 2, Math.PI);
  seg(b.x, b.y + b.h - r, b.x, b.y + r, 8);
  arc(b.x + r, b.y + r, Math.PI, Math.PI * 1.5);
  seg(b.x + r, b.y, b.x + b.w - r, b.y, 16);
  arc(b.x + b.w - r, b.y + r, -Math.PI / 2, 0);
  seg(b.x + b.w, b.y + r, b.x + b.w, b.y + b.h - r, 8);
  arc(b.x + b.w - r, b.y + b.h - r, 0, Math.PI / 2);
  seg(b.x + b.w - r, b.y + b.h, beadX, b.y + b.h, 8);
  return pts;
}

export function renderReactionFrame(
  ctx: CanvasRenderingContext2D,
  t: number,
  opts: {
    style: Exclude<ReactionStyle, "mix">;
    emoji: string;
    bubble: { x: number; y: number; w: number; h: number; bg?: string; fg?: string; label?: string };
    bead: Pt;
    origin?: Pt;
    dir?: number;
    surface?: string;
    drawBubbleBox?: boolean;
  }
) {
  const { style, emoji, bubble: b, bead, dir = -1, surface = "#FFFFFF" } = opts;
  const from = opts.origin ?? { x: b.x + b.w * 0.25, y: b.y + b.h * 0.5 };
  const room = Math.max(54, Math.min(82, b.y - 24));

  // Bubble squeeze / nudge transform
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  let bScale = 1;
  let bDy = 0;
  if (style === "dori") bScale = 1 - 0.045 * bump((t - 0.5) / 0.26);
  else if (style === "jhaanki") bDy = 3 * bump((t - 0.85) / 0.12);
  else if (style === "udaan" && t > 0.56) bDy = -4 * bump((t - 0.56) / 0.1);
  else if (style === "patang") bDy = -3 * bump(t / 0.12);

  // Behind layers (Moti, Jhaanki peek)
  if (style === "moti") {
    const s = t * 2.3;
    const thread =
      t >= 1
        ? 8
        : s < 0.18
          ? -34 + 53 * ease(s / 0.18)
          : 8 + 11 * Math.exp(-5 * (s - 0.18)) * Math.cos((s - 0.18) * 17);
    const fade = 1 - ease((t - 0.75) / 0.25);
    const swing = (q: number) =>
      q <= 0 ? 0 : dir * 0.72 * Math.exp(-1.25 * q) * Math.sin(q * 7.4) * fade;
    const a = swing(s - 0.1);
    const late = swing(s - 0.24);
    const tx = bead.x;
    const ty = b.y + b.h - 1;
    const len = thread + 1 + 14;
    const ax = tx + Math.sin(a) * len;
    const ay = ty + Math.cos(a) * len;
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(ax, ay);
    ctx.stroke();
    drawBells(ctx, ax, ay, a, late);
    drawBead(ctx, ax, ay, emoji, surface, { turn: -a });
  } else if (style === "jhaanki") {
    const peekX = b.w < 100 ? cx : dir > 0 ? b.x + b.w - 36 : b.x + 36;
    const peekY = b.y - 2;
    const down = keys(t, [
      [0, 32],
      [0.12, 32],
      [0.27, 3],
      [0.55, 3],
      [0.6, 30],
      [0.7, 30],
      [0.79, -20],
      [0.88, 3],
      [0.94, -2],
      [1, 0],
    ]);
    if (!(b.y - 2 + down + 14 > b.y + b.h && t < 0.75)) {
      const look = t > 0.27 && t < 0.55 ? Math.sin(((t - 0.27) / 0.28) * 2 * Math.PI) : 0;
      const lean =
        t < 0.7
          ? 0
          : keys(t, [
              [0.7, 0],
              [0.79, -0.24],
              [0.94, 0.14],
              [1, 0.14],
            ]);
      const q = 1 - 0.16 * bump((t - 0.85) / 0.1) + 0.12 * bump((t - 0.7) / 0.12);
      ctx.save();
      ctx.translate(peekX + look * 7, peekY + down);
      ctx.rotate(look * 0.22 + lean);
      ctx.scale(2 - q, q);
      ctx.font = "27px system-ui, Apple Color Emoji, Segoe UI Emoji, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(emoji, 0, 0);
      ctx.restore();
    }
  }

  // Optional sample bubble (used inside preview stage; omitted for live chat overlay where DOM bubble exists)
  if (opts.drawBubbleBox) {
    ctx.save();
    ctx.translate(cx, cy + bDy);
    ctx.scale(bScale, bScale);
    ctx.translate(-cx, -cy);
    ctx.fillStyle = b.bg ?? "#0B6E69";
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, [18, 18, 4, 18]);
    ctx.fill();
    ctx.fillStyle = b.fg ?? "#FFFFFF";
    ctx.font = "500 14px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(b.label ?? "See you tomorrow?", cx, cy);
    ctx.restore();
  }

  // Ahead: Jhaanki's tiny holding hands on top bubble edge
  if (style === "jhaanki") {
    const peekX = b.w < 100 ? cx : dir > 0 ? b.x + b.w - 36 : b.x + 36;
    const s =
      t < 0.7
        ? spring((t - 0.03) / 0.14)
        : t < 0.8
          ? 1 - ease((t - 0.7) / 0.04)
          : spring((t - 0.86) / 0.14);
    if (s > 0) {
      for (const k of [-1, 1]) {
        ctx.save();
        ctx.translate(peekX + k * 17, b.y + 1 + bDy);
        ctx.scale(s, s);
        ctx.fillStyle = "#FFCB4C";
        ctx.strokeStyle = "#C98A12";
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.roundRect(-5, -4.5, 10, 9, 4.5);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-1.6, 0);
        ctx.lineTo(-1.6, 3.5);
        ctx.moveTo(1.6, 0);
        ctx.lineTo(1.6, 3.5);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // Over / above: Dori, Udaan, Patang, Normal
  if (style === "normal") {
    const s = 0.6 + 0.4 * spring(t);
    drawBead(ctx, bead.x, bead.y, emoji, surface, { sx: s, sy: s });
  } else if (style === "dori") {
    const pts = buildBubblePerimeter(b, bead.x);
    const head = ease(t / 0.5);
    const end = ease((t - 0.52) / 0.2);
    const i0 = Math.floor(end * (pts.length - 1));
    const i1 = Math.floor(head * (pts.length - 1));
    if (i1 > i0) {
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2 + bump((t - 0.5) / 0.2);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(pts[i0].x, pts[i0].y);
      for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }
    const at = pts[Math.min(pts.length - 1, Math.max(0, i1))];
    const drop = ease((t - 0.48) / 0.1) * (bead.y - (b.y + b.h));
    const tied = spring((t - 0.66) / 0.34);
    drawBow(ctx, bead.x, bead.y + 17, tied, (1 - tied) * 0.5);
    const sc = 0.8 + 0.2 * ease(t / 0.1) + 0.25 * bump((t - 0.7) / 0.16);
    drawBead(ctx, at.x, at.y + drop, emoji, surface, {
      turn: head < 1 ? head * 2 * Math.PI : 0,
      sx: sc,
      sy: sc,
    });
  } else if (style === "udaan") {
    const flight = (u: number): [Pt, number] => {
      const ee = ease(u / 0.56);
      const turn = ease((ee - 0.25) / 0.55) * 2 * Math.PI;
      const r = 40;
      const px =
        from.x + (bead.x - from.x) * ee - dir * Math.sin(turn) * r;
      const py =
        from.y +
        (bead.y - from.y) * ee -
        (1 - Math.cos(turn)) * r * 0.9 -
        Math.sin(ee * Math.PI) * 26;
      return [{ x: px, y: py }, turn];
    };
    if (t < 0.68) {
      for (let j = 1; j < 17; j++) {
        const q = t - j * 0.013;
        if (q > 0 && q < 0.56) {
          const [pt] = flight(q);
          ctx.fillStyle = `rgba(244,166,42,${1 - j / 17})`;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3.4 - j * 0.17, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    const k = (t - 0.56) / 0.4;
    if (k > 0 && k < 1) {
      ctx.font = "16px system-ui, Apple Color Emoji, Segoe UI Emoji, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let j = 0; j < 9; j++) {
        const a = -Math.PI * (0.08 + (0.84 * j) / 8);
        const z = 58 + (j % 3) * 16;
        const size = (j % 2 === 1 ? 0.55 : 0.75) * (1 - k * k * k);
        ctx.save();
        ctx.translate(
          bead.x + Math.cos(a) * z * k * 1.2,
          bead.y + Math.sin(a) * z * k * 1.7 + 95 * k * k
        );
        ctx.scale(size, size);
        ctx.fillText(emoji, 0, 0);
        ctx.restore();
      }
    }
    const [at, turn] = flight(t);
    const flying = t < 0.56;
    const z = flying ? 1.55 - 0.55 * ease((t - 0.3) / 0.26) : 1;
    const q = flying
      ? 1
      : 1 -
        0.42 *
          Math.exp(-18 * (t - 0.56)) *
          Math.cos((t - 0.56) * 48) *
          (1 - ease((t - 0.8) / 0.2));
    drawBead(ctx, at.x, at.y, emoji, surface, {
      turn: flying ? -dir * turn : 0,
      sx: z * (2 - q),
      sy: z * q,
    });
  } else if (style === "patang") {
    if (t >= 1) {
      // Knot + resting bead
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 1.8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bead.x, bead.y + 14);
      ctx.quadraticCurveTo(bead.x - 1.5, bead.y + 19, bead.x - 6, bead.y + 21);
      ctx.moveTo(bead.x, bead.y + 14);
      ctx.quadraticCurveTo(bead.x + 1.5, bead.y + 19, bead.x + 6, bead.y + 20);
      ctx.stroke();
      drawBead(ctx, bead.x, bead.y, emoji, surface);
      return;
    }

    const kiteAt = (kt: number): [Pt, number] => {
      const up = ease(kt / 0.36);
      const down = ease((kt - 0.74) / 0.24);
      const high = up * (1 - down);
      const q = kt * 2.2 * 2 * Math.PI;
      return [
        {
          x: bead.x + high * (dir * 52 + Math.sin(q * 0.8) * 20) + bump(down) * dir * 28,
          y: bead.y - high * (room + Math.sin(q * 1.6) * 8),
        },
        high,
      ];
    };
    const [at, high] = kiteAt(t);
    const [prev] = kiteAt(Math.max(0, t - 0.015));
    const speed = at.x - prev.x;
    const tilt = Math.max(-0.45, Math.min(0.45, speed * 0.14));
    const sc = 0.35 + 0.65 * Math.min(1, high * 1.6);

    // Kite string
    const tieX = bead.x;
    const tieY = b.y + b.h;
    const sag = high * Math.max(0, 22 - Math.abs(speed) * 2);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(tieX, tieY);
    ctx.quadraticCurveTo((tieX + at.x) / 2 - dir * sag * 0.7, (tieY + at.y) / 2 + sag, at.x, at.y);
    ctx.stroke();

    // Flowing red ribbon tail
    const footX = at.x - Math.sin(tilt) * 25 * sc;
    const footY = at.y + Math.cos(tilt) * 25 * sc;
    ctx.strokeStyle = "#C8452F";
    ctx.lineWidth = 3 * sc;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(footX, footY);
    for (let j = 1; j <= 7; j++) {
      ctx.lineTo(
        footX + Math.sin(t * 28 - j * 0.85) * (j * 2.2 * sc) - dir * j * 1.5,
        footY + j * 5.2 * sc
      );
    }
    ctx.stroke();

    // Diamond kite body
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.rotate(tilt);
    ctx.scale(sc, sc);
    const fillPoly = (color: string, pts: Array<[number, number]>) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fill();
    };
    fillPoly("#C8452F", [[0, 25], [-7, 35], [7, 35]]);
    fillPoly("#F4A62A", [[0, -29], [-27, -2], [0, 27]]);
    fillPoly("#E58A17", [[0, -29], [27, -2], [0, 27]]);
    fillPoly("#0B6E69", [[0, -29], [-13.5, -15.5], [0, -9], [13.5, -15.5]]);
    ctx.strokeStyle = "#7A4A08";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -29);
    ctx.lineTo(0, 27);
    ctx.moveTo(-27, -2);
    ctx.quadraticCurveTo(0, -22, 27, -2);
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(0, -1, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = "16px system-ui, Apple Color Emoji, Segoe UI Emoji, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emoji, 0, 0);
    ctx.restore();
  }
}

/**
 * 60fps Canvas Reaction Preview (matching Flutter's ReactionFx).
 */
export function ReactionPreviewCanvas({
  reactionStyle,
  emoji,
  sampleText,
  playKey = 0,
}: {
  reactionStyle: ReactionStyle;
  emoji: string;
  sampleText: string;
  playKey?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resolved = resolveReactionStyle(reactionStyle, emoji);
    const dur = rxDurationMs(resolved);
    let raf = 0;
    const start = performance.now();

    const step = (now: number) => {
      const parent = canvas.parentElement;
      const w = parent?.clientWidth || canvas.clientWidth || 300;
      const h = parent?.clientHeight || canvas.clientHeight || 200;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const t = Math.min(1, (now - start) / dur);
      const bw = Math.min(216, w - 44);
      const bh = 44;
      const bx = (w - bw) / 2;
      const by = h - 78;
      renderReactionFrame(ctx, t, {
        style: resolved,
        emoji,
        bubble: { x: bx, y: by, w: bw, h: bh, label: sampleText },
        bead: { x: bx + bw - 26, y: by + bh + 12 },
        origin: { x: bx + 20, y: by + bh - 8 },
        dir: -1,
        drawBubbleBox: true,
      });

      if (t < 1) raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [reactionStyle, emoji, sampleText, playKey]);

  return <canvas ref={canvasRef} className="h-full w-full" />;
}
