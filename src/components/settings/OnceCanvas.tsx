"use client";

import { useEffect, useRef } from "react";
import type { OnceStyle } from "./animationPrefs";

const GOLD = "#F5A524";
const TEAL = "#0B6E69";
const TEAL_LIGHT = "#148C86";
const TEAL_DEEP = "#073B4C";
const PAPER = "#F3E6C8";
const PAPER_DARK = "#D9C39A";
const PAPER_FLAP = "#EBDAB6";
const WAX = "#C0392B";
const CLAY = "#B4572B";
const CLAY_DARK = "#8E3F1C";

function ease(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

function seg(x: number, a: number, b: number): number {
  return ease((x - a) / (b - a));
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rnd(i: number): number {
  const s = Math.sin(i * 127.1 + 3.7) * 43758.5453;
  return s - Math.floor(s);
}

let cachedSampleCanvas: HTMLCanvasElement | null = null;
function getSampleArt(): HTMLCanvasElement {
  if (cachedSampleCanvas) return cachedSampleCanvas;
  const c = document.createElement("canvas");
  c.width = 240;
  c.height = 300;
  const g = c.getContext("2d")!;
  const sky = g.createLinearGradient(0, 0, 0, 300);
  sky.addColorStop(0, "#0F5B66");
  sky.addColorStop(0.55, "#4E9A95");
  sky.addColorStop(0.85, "#F6B868");
  sky.addColorStop(1, "#F4A62A");
  g.fillStyle = sky;
  g.fillRect(0, 0, 240, 300);

  // Glowing sun
  g.fillStyle = "#FFF1C4";
  g.beginPath();
  g.arc(174, 108, 28, 0, Math.PI * 2);
  g.fill();

  // Mountain ranges
  g.fillStyle = "#0A4C55";
  g.beginPath();
  g.moveTo(0, 210);
  g.lineTo(54, 142);
  g.lineTo(118, 194);
  g.lineTo(176, 128);
  g.lineTo(240, 196);
  g.lineTo(240, 300);
  g.lineTo(0, 300);
  g.closePath();
  g.fill();

  g.fillStyle = "#073B4C";
  g.beginPath();
  g.moveTo(0, 232);
  g.lineTo(72, 180);
  g.lineTo(148, 224);
  g.lineTo(212, 178);
  g.lineTo(240, 206);
  g.lineTo(240, 300);
  g.lineTo(0, 300);
  g.closePath();
  g.fill();

  // Shimmering water & foreground
  g.fillStyle = "rgba(255,241,196,0.22)";
  for (let i = 0; i < 6; i++) {
    g.fillRect(150 - i * 4, 244 + i * 8, 48 + i * 6, 3);
  }
  cachedSampleCanvas = c;
  return c;
}

function drawFlame(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, t: number, seed: number) {
  if (s <= 0) return;
  const ft = t + seed;
  const sway = (Math.sin(ft * 13) * 1.2 + Math.sin(ft * 7.3)) * s;
  for (const [k, col] of [
    [1.0, "#F0803C"],
    [0.68, GOLD],
    [0.36, "#FFF1C4"],
  ] as Array<[number, string]>) {
    const h = 22 * s * k;
    const b = 6.5 * s * k;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x + sway * k, y - h);
    ctx.bezierCurveTo(x + b * 1.3, y - h * 0.45, x + b, y, x, y);
    ctx.bezierCurveTo(x - b, y, x - b * 1.3, y - h * 0.45, x + sway * k, y - h);
    ctx.fill();
  }
}

function poly(ctx: CanvasRenderingContext2D, color: string, pts: Array<[number, number]>) {
  ctx.fillStyle = color;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

function zigzag(t: number): [number, number] {
  const turns = 6;
  const at = Math.max(0, Math.min(1, t)) * turns;
  const i = Math.min(turns - 1, Math.floor(at));
  const x = at - i;
  return [i % 2 === 0 ? x : 1 - x, 0.08 + (0.84 * at) / turns];
}

function drawBlotPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, rough: number, t: number) {
  ctx.beginPath();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const k =
      r *
      (1 +
        rough *
          (Math.sin(a * 3 + t * 2) * 0.1 +
            Math.sin(a * 5 - t * 3) * 0.07 +
            Math.sin(a * 9 + 1) * 0.05));
    const px = cx + Math.cos(a) * k;
    const py = cy + Math.sin(a) * k;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export interface FogStroke {
  pts: Array<[number, number]>;
}

/** Paints any of the 13 Flutter OnceStyle transitions at 60fps onto `ctx`. */
export function paintOnceFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  art: CanvasImageSource,
  style: OnceStyle,
  p: number,
  q: number,
  opts: {
    fogStrokes?: FogStroke[];
    fogSteam?: number;
    fogTip?: [number, number] | null;
  } = {}
) {
  const unit = Math.max(0.55, Math.min(w, h) / 185);
  const photoW = Math.min(w * 0.72, 138 * unit);
  const photoH = Math.min(h * 0.78, photoW * 1.24);
  const photo = {
    left: (w - photoW) / 2,
    top: (h - photoH) / 2,
    right: (w + photoW) / 2,
    bottom: (h + photoH) / 2,
    width: photoW,
    height: photoH,
    cx: w / 2,
    cy: h / 2,
  };
  const reach = Math.hypot(photo.width / 2, photo.height / 2);
  const origin = { x: photo.left + 20 * unit, y: photo.bottom + 8 * unit };
  const time = p * 1.6 + q * 1.7;

  const drawPicture = (left: number, top: number, pw: number, ph: number) => {
    ctx.drawImage(art, left, top, pw, ph);
  };

  ctx.clearRect(0, 0, w, h);
  if (p <= 0 || q >= 1) return;

  ctx.save();
  if (style === "normal") {
    const shown = ease(p) * (1 - ease(q));
    const scale = mix(0.92, 1, shown);
    ctx.globalAlpha = shown;
    drawPicture(
      photo.cx - (photo.width * scale) / 2,
      photo.cy - (photo.height * scale) / 2,
      photo.width * scale,
      photo.height * scale
    );
  } else if (style === "patang") {
    const u = seg(p, 0, 0.42);
    const v = Math.max(0, Math.min(1, (q - 0.45) / 0.55));
    const unfolded = q > 0 ? 1 - seg(q, 0, 0.42) : seg(p, 0.42, 1);
    const small = Math.min(1, (94 * unit) / photo.width);
    const scale = mix(0.15, mix(small, 1, ease(unfolded)), u) * mix(1, 0.4, ease(v));
    const ax =
      mix(origin.x, photo.cx, u) +
      (Math.sin(u * Math.PI) * 30 + Math.sin(v * 7) * 24 * v + v * v * 50) * unit;
    const ay =
      mix(origin.y, photo.cy, u) - v * v * (photo.cy + photo.height * scale * 0.7);
    const tail = Math.max(u < 1 ? u : 1 - seg(p, 0.42, 0.5), seg(q, 0.3, 0.45));

    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(Math.sin(u * Math.PI) * 0.45 + Math.sin(v * 8) * 0.28 * Math.min(1, v * 3));
    ctx.scale(scale, scale);

    if (tail > 0) {
      const tu = unit / Math.max(0.2, scale);
      ctx.strokeStyle = `rgba(245,165,36,${tail})`;
      ctx.lineWidth = 1.5 * tu;
      ctx.beginPath();
      ctx.moveTo(0, photo.height / 2);
      for (let i = 1; i <= 14; i++) {
        ctx.lineTo(Math.sin(i * 0.6 + time * 9) * i * 0.8 * tu, photo.height / 2 + i * 3.4 * tu);
      }
      ctx.stroke();
    }

    const hw = photo.width / 2;
    const hh = photo.height / 2;
    const mid: Array<[number, number]> = [[0, -hh], [hw, 0], [0, hh], [-hw, 0]];
    const corner: Array<[number, number]> = [[hw, -hh], [hw, hh], [-hw, hh], [-hw, -hh]];
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, -hh);
    for (let i = 0; i < 4; i++) {
      const fu = ease(Math.max(0, Math.min(1, unfolded * 1.6 - i * 0.2)));
      const r = (1 - Math.cos(fu * Math.PI)) / 2;
      const cxp = corner[i][0] * r;
      const cyp = corner[i][1] * r;
      if (r > 0.5) ctx.lineTo(cxp, cyp);
      const next = mid[(i + 1) % 4];
      ctx.lineTo(next[0], next[1]);
    }
    ctx.closePath();
    ctx.clip();
    drawPicture(-hw, -hh, photo.width, photo.height);
    ctx.restore();

    for (let i = 0; i < 4; i++) {
      const fu = ease(Math.max(0, Math.min(1, unfolded * 1.6 - i * 0.2)));
      const r = (1 - Math.cos(fu * Math.PI)) / 2;
      if (r <= 0.5) {
        const tip: [number, number] = [corner[i][0] * r, corner[i][1] * r];
        poly(ctx, i % 2 === 0 ? TEAL_LIGHT : GOLD, [mid[i], mid[(i + 1) % 4], tip]);
      }
    }
    ctx.restore();
  } else if (style === "chiththi") {
    const u = seg(p, 0, 0.3);
    const v = seg(q, 0.62, 1);
    const sc = mix(0.22, 1, u) * mix(1, 0.16, v) * unit;
    const deskX = photo.cx;
    const deskY = photo.cy + 34 * unit;
    const ax = mix(mix(origin.x, deskX, u), origin.x, v);
    const ay = mix(mix(origin.y, deskY, u), origin.y, v);
    const out = seg(p, 0.62, 1) * (1 - seg(q, 0, 0.42));
    const flap = seg(p, 0.46, 0.62) * (1 - seg(q, 0.44, 0.6));
    const front = out > 0.55;
    const lw = mix(Math.min(100 * unit, photo.width), photo.width, out);
    const lh = (lw * photo.height) / photo.width;

    const drawLetter = () => {
      const ly =
        mix(8 * unit, -38 * unit, out) -
        (front ? lh / 2 : mix(38 * unit, lh / 2, out / 0.55));
      ctx.save();
      if (!front) {
        ctx.beginPath();
        ctx.rect(-photo.width, -photo.height * 2, photo.width * 2, photo.height * 2 + 38 * unit);
        ctx.clip();
      }
      drawPicture(-lw / 2, ly, lw, lh);
      ctx.restore();
    };

    const envAlpha = (1 - seg(q, 0.94, 1)) * (front ? 1 - seg(out, 0.55, 0.95) : 1);
    if (envAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = envAlpha;
      ctx.translate(ax, ay);
      const ew = 58 * sc;
      const eh = 38 * sc;
      poly(ctx, PAPER_DARK, [[-ew, -eh], [ew, -eh], [ew, eh], [-ew, eh]]);
      if (flap > 0.5) poly(ctx, PAPER_FLAP, [[-ew, -eh], [ew, -eh], [0, -eh - 88 * (flap - 0.5) * sc]]);
      if (!front && out > 0) drawLetter();
      poly(ctx, PAPER, [[-ew, -eh], [0, 6 * sc], [ew, -eh], [ew, eh], [-ew, eh]]);
      ctx.strokeStyle = PAPER_DARK;
      ctx.lineWidth = Math.max(1, sc);
      ctx.beginPath();
      ctx.moveTo(-ew, eh);
      ctx.lineTo(-6 * sc, 2 * sc);
      ctx.moveTo(ew, eh);
      ctx.lineTo(6 * sc, 2 * sc);
      ctx.stroke();
      if (flap < 0.5) poly(ctx, PAPER_FLAP, [[-ew, -eh], [ew, -eh], [0, -eh + 48 * (1 - flap * 2) * sc]]);
      const broken = seg(p, 0.3, 0.46);
      if (broken < 1) {
        for (const d of [-1, 1]) {
          ctx.save();
          ctx.translate(d * broken * 18 * sc, (8 + broken * broken * 40) * sc);
          ctx.rotate(d * broken * 1.3);
          ctx.fillStyle = WAX;
          ctx.globalAlpha *= 1 - broken;
          ctx.beginPath();
          ctx.arc(0, 0, 10.5 * sc, d > 0 ? -Math.PI / 2 : Math.PI / 2, (d > 0 ? 1 : 3) * (Math.PI / 2));
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        if (broken <= 0.01) {
          ctx.fillStyle = "#FFFFFF";
          ctx.font = `700 ${Math.round(12 * sc)}px system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("1", 0, 8 * sc);
        }
      }
      ctx.restore();
    }
    if (front) {
      ctx.save();
      ctx.translate(deskX, deskY);
      drawLetter();
      ctx.restore();
    }
  } else if (style === "diya") {
    const lampX = photo.cx;
    const lampY = Math.min(photo.bottom + 12 * unit, h - 18 * unit);
    const maxR = Math.hypot(lampX - photo.left, lampY - photo.top) + 4 * unit;

    ctx.save();
    if (p < 1) {
      ctx.beginPath();
      ctx.arc(lampX, lampY, seg(p, 0.25, 1) * maxR, 0, Math.PI * 2);
      ctx.clip();
    }
    if (q <= 0) {
      drawPicture(photo.left, photo.top, photo.width, photo.height);
    } else {
      const burnt = Math.min(1, q / 0.86);
      const y = mix(photo.bottom + 12 * unit, photo.top - 18 * unit, burnt);
      const n = 30;
      const edge: Array<[number, number]> = [];
      for (let i = 0; i <= n; i++) {
        edge.push([
          photo.left + (photo.width * i) / n,
          y + (Math.sin(i * 1.1 + q * 9) * 4.5 + Math.sin(i * 2.7 - q * 14) * 3) * unit,
        ]);
      }
      const clipAbove = (lift: number, fn: () => void) => {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(photo.left, photo.top - 30 * unit);
        for (const [ex, ey] of edge) ctx.lineTo(ex, ey - lift * unit);
        ctx.lineTo(photo.right, photo.top - 30 * unit);
        ctx.closePath();
        ctx.clip();
        fn();
        ctx.restore();
      };
      for (const [lift, col] of [[0, "#3A1D0E"], [3, "#E8642C"], [5.5, GOLD]] as Array<[number, string]>) {
        clipAbove(lift, () => {
          ctx.fillStyle = col;
          ctx.fillRect(photo.left, photo.top, photo.width, photo.height);
        });
      }
      clipAbove(8, () => drawPicture(photo.left, photo.top, photo.width, photo.height));
      if (burnt < 1) {
        for (let i = 2; i < n; i += 3) {
          const [ex, ey] = edge[i];
          if (ey > photo.top + 4 * unit && ey < photo.bottom) drawFlame(ctx, ex, ey, (0.5 + 0.3 * rnd(i)) * unit, time, i);
        }
      }
      for (let i = 0; i < 28; i++) {
        const from = rnd(i) * 0.75;
        const a = (q - from) / 0.25;
        if (a <= 0 || a >= 1) continue;
        ctx.fillStyle = i % 3 === 0 ? `rgba(138,143,144,${1 - a})` : `rgba(245,165,36,${1 - a})`;
        ctx.fillRect(
          photo.left + rnd(i + 50) * photo.width + Math.sin(a * 6 + i) * 6 * unit,
          mix(photo.bottom, photo.top, from) - a * 50 * unit,
          2 * unit,
          2 * unit
        );
      }
    }
    ctx.restore();

    const shown = q > 0 ? seg(q, 0, 0.08) * (1 - seg(q, 0.88, 1)) : seg(p, 0.02, 0.2) * (1 - seg(p, 0.9, 1));
    if (shown > 0) {
      ctx.save();
      ctx.globalAlpha = shown;
      poly(ctx, CLAY, [
        [lampX - 15 * unit, lampY],
        [lampX + 15 * unit, lampY],
        [lampX + 8 * unit, lampY + 9 * unit],
        [lampX - 8 * unit, lampY + 9 * unit],
      ]);
      ctx.fillStyle = CLAY_DARK;
      ctx.beginPath();
      ctx.ellipse(lampX, lampY, 15 * unit, 3.2 * unit, 0, 0, Math.PI * 2);
      ctx.fill();
      drawFlame(ctx, lampX, lampY, unit, time, 0);
      ctx.restore();
    }
  } else if (style === "ret") {
    if (p >= 1 && q <= 0) {
      drawPicture(photo.left, photo.top, photo.width, photo.height);
    } else {
      const cols = 14;
      const rows = 18;
      const cw = photo.width / cols;
      const ch = photo.height / rows;
      const aw = (art as HTMLCanvasElement).width || 240;
      const ah = (art as HTMLCanvasElement).height || 300;
      const sw = aw / cols;
      const sh = ah / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const a = rnd(i);
          const b = rnd(i + 999);
          let x = photo.left + c * cw;
          let y = photo.top + r * ch;
          let size = 1;
          let alpha = 1;
          if (p < 1) {
            const u = ease(p * 1.75 - (1 - r / rows) * 0.45 - a * 0.3);
            if (u <= 0) continue;
            const arc = Math.sin(u * Math.PI);
            x = mix(origin.x + b * 24 * unit, x, u) + arc * (b - 0.5) * 60 * unit;
            y = mix(origin.y, y, u) - arc * 26 * a * unit;
            size = mix(0.4, 1.06, u);
          } else {
            const u = Math.max(0, Math.min(1, q * 1.7 - (c / cols) * 0.5 - a * 0.2));
            if (u >= 1) continue;
            x += u * u * (80 + b * 70) * unit;
            y += (Math.sin(u * 5 + a * 6) * 12 * u - u * u * 40 * a) * unit;
            size = mix(1.06, 0.3, Math.min(1, u * 2.4));
            alpha = 1 - u * u;
          }
          ctx.globalAlpha = alpha;
          ctx.drawImage(art, c * sw, r * sh, sw, sh, x, y, cw * size + 0.5, ch * size + 0.5);
        }
      }
      ctx.globalAlpha = 1;
    }
  } else if (style === "parda") {
    const down = seg(p, 0, 0.3) * (1 - seg(q, 0.62, 1));
    const apart = seg(p, 0.36, 1) * (1 - seg(q, 0, 0.5));
    ctx.save();
    ctx.beginPath();
    ctx.rect(photo.left, photo.top, photo.width, photo.height * down);
    ctx.clip();
    if (q < 0.55 && apart > 0) drawPicture(photo.left, photo.top, photo.width, photo.height);
    const curtainW = mix(photo.width / 2 + 1, 0, apart);
    const folds = 6;
    const foldW = curtainW / folds;
    if (curtainW > 0.5) {
      for (const right of [false, true]) {
        for (let i = 0; i < folds; i++) {
          const fx = right ? photo.right - (i + 1) * foldW : photo.left + i * foldW;
          ctx.fillStyle = i % 2 === 0 ? TEAL_LIGHT : TEAL_DEEP;
          ctx.fillRect(fx, photo.top, foldW + 0.6, photo.height);
        }
        ctx.fillStyle = GOLD;
        ctx.fillRect(right ? photo.right - curtainW : photo.left, photo.bottom - 7 * unit, curtainW, 2.5 * unit);
      }
    }
    ctx.restore();
    const rod = seg(p, 0, 0.12) * (1 - seg(q, 0.9, 1)) * (q > 0 ? seg(q, 0, 0.12) : 1 - seg(p, 0.88, 1));
    if (rod > 0) {
      ctx.fillStyle = `rgba(245,165,36,${rod})`;
      ctx.fillRect(photo.left - 4 * unit, photo.top - 4 * unit, photo.width + 8 * unit, 4 * unit);
    }
  } else if (style === "bhaap") {
    const alpha = seg(p, 0.08, 0.6) * (1 - seg(q, 0.68, 1));
    if (alpha > 0) {
      ctx.save();
      ctx.globalAlpha = alpha;
      drawPicture(photo.left, photo.top, photo.width, photo.height);

      // Steamed-up offscreen layer punched out by finger strokes!
      const steamThick = q > 0 ? seg(q, 0, 0.15) : opts.fogSteam ?? 1;
      if (steamThick > 0.02) {
        const fogCanvas = document.createElement("canvas");
        fogCanvas.width = Math.max(2, Math.round(photo.width));
        fogCanvas.height = Math.max(2, Math.round(photo.height));
        const fc = fogCanvas.getContext("2d")!;
        fc.filter = "blur(6px)";
        fc.drawImage(art, 0, 0, fogCanvas.width, fogCanvas.height);
        fc.filter = "none";
        fc.fillStyle = "rgba(226, 236, 238, 0.78)";
        fc.fillRect(0, 0, fogCanvas.width, fogCanvas.height);
        fc.fillStyle = "rgba(255,255,255,0.72)";
        for (let i = 0; i < 28; i++) {
          fc.beginPath();
          fc.arc(rnd(i) * fogCanvas.width, rnd(i + 40) * fogCanvas.height, (0.9 + rnd(i + 9) * 1.5) * unit, 0, Math.PI * 2);
          fc.fill();
        }
        const strokes =
          q > 0
            ? [{ pts: Array.from({ length: 7 }, (_, i) => zigzag(i / 6)) }]
            : opts.fogStrokes ?? [];
        const strokeW = 0.28 * fogCanvas.width * (q > 0 ? 1.15 * (1 - seg(q, 0, 0.55)) : 1);
        if (strokes.length > 0 && strokeW > 1) {
          fc.globalCompositeOperation = "destination-out";
          fc.strokeStyle = "#000000";
          fc.lineWidth = strokeW;
          fc.lineCap = "round";
          fc.lineJoin = "round";
          for (const st of strokes) {
            if (!st.pts.length) continue;
            fc.beginPath();
            st.pts.forEach(([nx, ny], idx) =>
              idx === 0
                ? fc.moveTo(nx * fogCanvas.width, ny * fogCanvas.height)
                : fc.lineTo(nx * fogCanvas.width, ny * fogCanvas.height)
            );
            fc.stroke();
          }
        }
        ctx.globalAlpha = alpha * steamThick;
        ctx.drawImage(fogCanvas, photo.left, photo.top, photo.width, photo.height);
      }

      if (opts.fogTip && q <= 0) {
        ctx.globalAlpha = alpha * 0.4;
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(photo.left + opts.fogTip[0] * photo.width, photo.top + opts.fogTip[1] * photo.height, 9 * unit, 0, Math.PI * 2);
        ctx.fill();
      }
      if (q > 0.2) {
        ctx.globalAlpha = alpha * 0.72;
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 1.6 * unit;
        ctx.lineCap = "round";
        for (let i = 0; i < 6; i++) {
          const dx = photo.left + photo.width * (0.12 + i * 0.155);
          const dy = photo.top + photo.height * (0.1 + (i % 3) * 0.11);
          ctx.beginPath();
          ctx.moveTo(dx, dy);
          ctx.lineTo(dx, dy + seg(q, 0.25 + i * 0.05, 0.9) * photo.height * (0.28 + rnd(i) * 0.3));
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  } else if (style === "bulbula") {
    const u = ease(p);
    const small = 50 * unit;
    const large = reach + 4 * unit;
    const r = q > 0 ? mix(large, small, seg(q, 0, 0.55)) : mix(7 * unit, large, u);
    const ax = mix(origin.x, photo.cx, seg(p, 0, 0.6)) + Math.sin(time * 3) * 4 * unit * (1 - seg(r, small, large));
    const ay = mix(origin.y, photo.cy, seg(p, 0, 0.7)) - seg(q, 0.2, 0.68) * 30 * unit;
    const burst = (q - 0.68) / 0.32;
    if (burst > 0) {
      const e = 1 - (1 - burst) * (1 - burst);
      const colors = ["#CFF3F5", GOLD, "#F4845F", "#7A5C8E"];
      for (let i = 0; i < 34; i++) {
        const a = (i / 34) * 2 * Math.PI + rnd(i);
        const d = 50 + e * (24 + rnd(i + 7) * 44);
        ctx.fillStyle = colors[i % 4];
        ctx.globalAlpha = 1 - burst;
        ctx.beginPath();
        ctx.arc(ax + Math.cos(a) * d * unit, ay + (Math.sin(a) * d + e * e * 24) * unit, (1 + rnd(i + 3) * 2) * (1 - burst * 0.5) * unit, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else {
      const scale = mix(r / (Math.min(photo.width, photo.height) / 2), 1, seg(r, small, large));
      const wobble = 1 + Math.sin(time * 9) * 0.03 * (1 - seg(r, large * 0.8, large));
      ctx.save();
      ctx.translate(ax, ay);
      ctx.scale(wobble, 2 - wobble);
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.clip();
      drawPicture((-photo.width * scale) / 2, (-photo.height * scale) / 2, photo.width * scale, photo.height * scale);
      ctx.restore();
      const rim = 1 - seg(r, large * 0.74, large * 0.98);
      if (rim > 0) {
        ctx.strokeStyle = `rgba(207,243,245,${rim})`;
        ctx.lineWidth = 2 * unit;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(245,165,36,${rim * 0.85})`;
        ctx.lineWidth = 1.4 * unit;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(0, r - 3 * unit), 0.3, 1.5);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,255,255,${rim})`;
        ctx.lineWidth = 3 * unit;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.82, 3.6, 4.4);
        ctx.stroke();
      }
      ctx.restore();
    }
  } else if (style === "titli") {
    if (p >= 1 && q <= 0) {
      drawPicture(photo.left, photo.top, photo.width, photo.height);
    } else {
      const cols = 4;
      const rows = 5;
      const tw = photo.width / cols;
      const th = photo.height / rows;
      const aw = (art as HTMLCanvasElement).width || 240;
      const ah = (art as HTMLCanvasElement).height || 300;
      const sw = aw / cols;
      const sh = ah / rows;
      for (let i = 0; i < cols * rows; i++) {
        const c = i % cols;
        const r = Math.floor(i / cols);
        const a = rnd(i);
        const b = rnd(i + 77);
        const hx = photo.left + (c + 0.5) * tw;
        const hy = photo.top + (r + 0.5) * th;
        let landed = 0;
        let alpha = 1;
        let ax = hx;
        let ay = hy;
        if (q <= 0) {
          landed = ease(p * 1.7 - a * 0.45 - (1 - r / rows) * 0.25);
          if (landed <= 0) continue;
          const arc = Math.sin(landed * Math.PI);
          ax = mix(origin.x, hx, landed) + (b - 0.4) * 90 * arc * unit;
          ay = mix(origin.y, hy, landed) - (20 + a * 45) * arc * unit;
        } else {
          const v = Math.max(0, Math.min(1, q * 1.6 - a * 0.3 - (r / rows) * 0.3));
          if (v >= 1) continue;
          landed = 1 - v;
          ax = hx + ((b - 0.45) * 130 * v * v + Math.sin(v * 9 + i) * 8 * v) * unit;
          ay = hy - v * v * (130 + a * 100) * unit;
          alpha = 1 - seg(v, 0.75, 1);
        }
        const land = seg(landed, 0.86, 1);
        if (land > 0.98) {
          ctx.drawImage(art, c * sw, r * sh, sw, sh, hx - tw / 2, hy - th / 2, tw + 0.6, th + 0.6);
          continue;
        }
        const flap = mix(Math.abs(Math.cos(time * 17 + i * 1.7)) * 0.8 + 0.2, 1, land);
        const sz = mix(0.84, 1, land);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(ax, ay);
        ctx.rotate((1 - land) * Math.sin(time * 4 + i) * 0.5);
        ctx.scale(sz * flap, sz);
        ctx.beginPath();
        for (const d of [-1, 1]) {
          ctx.moveTo(0, -th * 0.12);
          ctx.bezierCurveTo(d * tw * 0.2, -th * 0.62, d * tw * 0.62, -th * 0.6, d * tw * 0.52, -th * 0.12);
          ctx.bezierCurveTo(d * tw * 0.5, th * 0.02, d * tw * 0.34, th * 0.04, d * tw * 0.3, th * 0.04);
          ctx.bezierCurveTo(d * tw * 0.56, th * 0.2, d * tw * 0.36, th * 0.6, 0, th * 0.2);
          ctx.closePath();
        }
        ctx.clip();
        ctx.drawImage(art, c * sw, r * sh, sw, sh, -tw / 2, -th / 2, tw + 0.5, th + 0.5);
        ctx.restore();
      }
    }
  } else if (style === "kamal") {
    const here = seg(p, 0, 0.3) * (1 - seg(q, 0.66, 1));
    const open = seg(p, 0.3, 1) * (1 - seg(q, 0.02, 0.62));
    const botX = photo.cx;
    const botY = Math.min(photo.bottom + 6 * unit, h - 18 * unit);
    const bx = mix(origin.x, botX, here);
    const by = mix(origin.y, botY, here);
    const len = 104 * unit;
    const drawPetal = (pw: number, pl: number, ang: number, fill: string, edge: string, a: number) => {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-pw, -pl * 0.35, -pw * 0.8, -pl * 0.78, 0, -pl);
      ctx.bezierCurveTo(pw * 0.8, -pl * 0.78, pw, -pl * 0.35, 0, 0);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = edge;
      ctx.lineWidth = unit;
      ctx.stroke();
      ctx.restore();
    };
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(mix(0.14, 1, here), mix(0.14, 1, here));
    const back = 1 - seg(open, 0.82, 1);
    if (back > 0) {
      for (const k of [-3, 3, -2, 2, -1, 1, 0]) {
        drawPetal(28 * unit, len * (1 - Math.abs(k) * 0.06), k * mix(0.09, 0.42, open), Math.abs(k) % 2 === 1 ? "#D9688C" : "#C9557B", "#A93F63", back);
      }
    }
    const up = seg(open, 0.12, 0.95);
    if (up > 0) {
      const m = mix(0.16, 1, up);
      drawPicture(
        (-photo.width * m) / 2,
        mix(-34 * unit, photo.cy - botY, up) - (photo.height * m) / 2,
        photo.width * m,
        photo.height * m
      );
    }
    const front = 1 - seg(open, 0.7, 0.98);
    if (front > 0) {
      for (const k of [-2.5, 2.5, -1.5, 1.5, -0.5, 0.5]) {
        const fill = Math.abs(k) > 2 ? "#E88BA6" : Math.abs(k) > 1 ? "#F0A2B8" : "#F7C1CF";
        drawPetal(25 * unit, len * 0.86 * mix(1, 0.78, open), k * mix(0.1, 0.62, open), fill, "#D9688C", front);
      }
      ctx.fillStyle = `rgba(47,125,91,${front})`;
      for (const d of [-1, 1]) {
        ctx.save();
        ctx.translate(d * 20 * unit, 3 * unit);
        ctx.rotate(-d * 0.15);
        ctx.beginPath();
        ctx.ellipse(0, 0, 22 * unit, 6 * unit, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  } else if (style === "syahi") {
    if (p < 0.26) {
      const d = p / 0.26;
      const x = photo.cx;
      const s = unit;
      const y = mix(-14 * s, photo.cy, d * d);
      ctx.fillStyle = "#2C8FA8";
      ctx.beginPath();
      ctx.moveTo(x, y - 15 * s);
      ctx.bezierCurveTo(x + 3 * s, y - 6 * s, x + 7 * s, y - 2 * s, x + 7 * s, y + 3 * s);
      ctx.arc(x, y + 3 * s, 7 * s, 0, Math.PI);
      ctx.bezierCurveTo(x - 7 * s, y - 2 * s, x - 3 * s, y - 6 * s, x, y - 15 * s);
      ctx.fill();
    } else if (q <= 0) {
      const u = seg(p, 0.24, 1);
      if (u >= 1) {
        drawPicture(photo.left, photo.top, photo.width, photo.height);
      } else {
        const r = mix(4 * unit, reach * 1.35, u);
        ctx.save();
        ctx.beginPath();
        ctx.rect(photo.left, photo.top, photo.width, photo.height);
        ctx.clip();
        drawBlotPath(ctx, photo.cx, photo.cy, r, 1 - u * 0.3, time);
        ctx.fillStyle = "#2C8FA8";
        ctx.fill();
        drawBlotPath(ctx, photo.cx, photo.cy, Math.max(0, r * mix(0.4, 1, u) - 2 * unit), 1, time + 1);
        ctx.clip();
        drawPicture(photo.left, photo.top, photo.width, photo.height);
        ctx.restore();
      }
    } else {
      const over = seg(q, 0, 0.45);
      const run = seg(q, 0.4, 1);
      if (run <= 0) {
        drawPicture(photo.left, photo.top, photo.width, photo.height);
        ctx.save();
        ctx.beginPath();
        ctx.rect(photo.left, photo.top, photo.width, photo.height);
        ctx.clip();
        ctx.fillStyle = "#0D3B4A";
        for (let i = 0; i < 7; i++) {
          drawBlotPath(ctx, photo.left + rnd(i + 2) * photo.width, photo.top + rnd(i + 12) * photo.height, over * reach * (0.57 + rnd(i) * 0.4), 1.2, time + i);
          ctx.fill();
        }
        ctx.restore();
      } else {
        const n = 24;
        const step = photo.width / n;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(photo.left, photo.bottom + 80 * unit);
        for (let i = 0; i <= n; i++) {
          ctx.lineTo(
            photo.left + i * step,
            photo.top + run * (photo.height + 20 * unit) * (0.75 + 0.45 * rnd(Math.floor(i / 3))) + Math.sin(i * 1.3 + time * 4) * 3 * unit * run
          );
        }
        ctx.lineTo(photo.right, photo.bottom + 80 * unit);
        ctx.closePath();
        ctx.clip();
        ctx.fillStyle = `rgba(13,59,74,${1 - seg(run, 0.75, 1)})`;
        ctx.beginPath();
        ctx.moveTo(photo.left, photo.top);
        ctx.lineTo(photo.right, photo.top);
        for (let i = n; i >= 0; i--) {
          ctx.lineTo(photo.left + i * step, photo.bottom + seg(run, 0, 0.7) * (8 + rnd(Math.floor(i / 2)) * 45) * unit);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  } else if (style === "tijori") {
    const here = seg(p, 0, 0.26) * (1 - seg(q, 0.76, 1));
    const open = seg(p, 0.52, 1) * (1 - seg(q, 0, 0.42));
    const turn = seg(p, 0.24, 0.54) * 4.7 - seg(q, 0.4, 0.72) * 4.7;
    const ax = mix(origin.x, photo.cx, here);
    const ay = mix(origin.y, photo.cy, here);
    ctx.save();
    ctx.translate(ax, ay);
    ctx.scale(mix(0.15, 1, here), mix(0.15, 1, here));
    const frame = 1 - seg(open, 0.75, 1);
    if (frame > 0) {
      ctx.fillStyle = `rgba(81,101,106,${frame})`;
      ctx.beginPath();
      ctx.roundRect(-photo.width / 2 - 7 * unit, -photo.height / 2 - 7 * unit, photo.width + 14 * unit, photo.height + 14 * unit, 9 * unit);
      ctx.fill();
    }
    if (open > 0) {
      drawPicture(-photo.width / 2, -photo.height / 2, photo.width, photo.height);
      ctx.fillStyle = `rgba(5,14,15,${0.6 * (1 - open)})`;
      ctx.fillRect(-photo.width / 2, -photo.height / 2, photo.width, photo.height);
    }
    const narrow = Math.cos((open * Math.PI) / 2);
    if (narrow > 0.01) {
      const a = 1 - seg(open, 0.85, 1);
      ctx.save();
      ctx.translate(-photo.width / 2, 0);
      ctx.transform(narrow, -0.16 * Math.sin(open * Math.PI), 0, 1, 0, 0);
      ctx.fillStyle = `rgba(143,163,167,${a})`;
      ctx.beginPath();
      ctx.roundRect(0, -photo.height / 2, photo.width, photo.height, 5 * unit);
      ctx.fill();
      ctx.strokeStyle = `rgba(108,129,134,${a})`;
      ctx.lineWidth = 2 * unit;
      ctx.stroke();

      const k = unit * Math.min(1, Math.min(photo.width, photo.height) / (100 * unit));
      ctx.translate(photo.width / 2, 0);
      ctx.rotate(turn);
      ctx.strokeStyle = `rgba(245,165,36,${a})`;
      ctx.lineWidth = 5 * k;
      ctx.beginPath();
      ctx.arc(0, 0, 26 * k, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const ang = (i * 2 * Math.PI) / 3;
        const ex = Math.cos(ang) * 36 * k;
        const ey = Math.sin(ang) * 36 * k;
        ctx.lineWidth = 4 * k;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.fillStyle = `rgba(245,165,36,${a})`;
        ctx.beginPath();
        ctx.arc(ex, ey, 4.5 * k, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = `rgba(81,101,106,${a})`;
      ctx.beginPath();
      ctx.arc(0, 0, 9 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  } else if (style === "camera") {
    const here = seg(p, 0, 0.2) * (1 - seg(p, 0.66, 0.9));
    const stand = Math.max(photo.top + 4 * unit, 44 * unit);
    const camY = mix(-40 * unit, stand, here);
    if (p > 0.22) {
      const out = seg(p, 0.24, 0.66);
      const fall = seg(q, 0.45, 1);
      const up = (1 - out) * (photo.height + 16 * unit - (stand + 24 * unit - photo.top));
      const paperAlpha = q > 0 ? seg(q, 0, 0.12) : 1 - seg(p, 0.86, 1);
      const ty = photo.top - Math.max(0, up);
      ctx.save();
      if (p < 1) {
        ctx.beginPath();
        ctx.rect(0, camY + 24 * unit, w, h);
        ctx.clip();
      }
      ctx.translate(photo.cx, photo.cy + fall * fall * (h + 40 * unit));
      ctx.rotate(fall * 0.5);
      ctx.translate(-photo.cx, -photo.cy);
      ctx.fillStyle = `rgba(250,248,242,${paperAlpha})`;
      ctx.beginPath();
      ctx.roundRect(photo.left - 6 * unit, ty - 6 * unit, photo.width + 12 * unit, photo.height + 22 * unit, 4 * unit);
      ctx.fill();
      const blank = 1 - seg(p, 0.55, 1);
      const white = seg(q, 0, 0.45);
      if (white < 1) drawPicture(photo.left, ty, photo.width, photo.height);
      if (blank > 0) {
        ctx.fillStyle = `rgba(76,90,85,${blank})`;
        ctx.fillRect(photo.left, ty, photo.width, photo.height);
      }
      if (white > 0) {
        ctx.fillStyle = `rgba(250,248,242,${white})`;
        ctx.fillRect(photo.left, ty, photo.width, photo.height);
      }
      ctx.restore();
    }
    if (here > 0) {
      ctx.save();
      ctx.translate(photo.cx, camY);
      ctx.scale(unit * 0.82, unit * 0.82);
      ctx.fillStyle = TEAL_LIGHT;
      ctx.beginPath();
      ctx.roundRect(-80, -32, 160, 60, 12);
      ctx.fill();
      ctx.fillStyle = PAPER;
      ctx.fillRect(-80, -4, 160, 8);
      ctx.fillStyle = "#0A3431";
      ctx.beginPath();
      ctx.arc(0, -5, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#3E8F99";
      ctx.beginPath();
      ctx.arc(0, -5, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.roundRect(42, -25, 24, 12, 3);
      ctx.fill();
      ctx.restore();
    }
    const flash = 1 - Math.abs(p - 0.22) / 0.05;
    if (flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${flash * 0.55})`;
      ctx.fillRect(0, 0, w, h);
    }
  }
  ctx.restore();
}

/** 60fps View Once Preview Stage (interactive finger wipe supported for Bhaap!). */
export function OncePreviewCanvas({
  onceStyle,
  playKey = 0,
}: {
  onceStyle: OnceStyle;
  playKey?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const manualFogRef = useRef<{ active: boolean; strokes: FogStroke[]; tip: [number, number] | null }>({
    active: false,
    strokes: [],
    tip: null,
  });

  useEffect(() => {
    manualFogRef.current = { active: false, strokes: [], tip: null };
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const art = getSampleArt();
    const totalMs = onceStyle === "normal" ? 2100 : 3800;
    let raf = 0;
    const start = performance.now();

    const step = (now: number) => {
      const parent = canvas.parentElement;
      const w = parent?.clientWidth || canvas.clientWidth || 260;
      const h = parent?.clientHeight || canvas.clientHeight || 220;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const t = Math.min(1, (now - start) / totalMs);
      const p = onceStyle === "normal" ? seg(t, 0.04, 0.12) : onceStyle === "bhaap" ? seg(t, 0.04, 0.14) : seg(t, 0.04, 0.34);
      const q = onceStyle === "normal" ? seg(t, 0.78, 0.92) : seg(t, 0.68, 0.96);

      // For Bhaap: combine manual finger strokes (if touched) or auto zigzag demo wipe
      let strokes = manualFogRef.current.strokes;
      let fogTip = manualFogRef.current.tip;
      let fogSteam = 1;
      if (onceStyle === "bhaap" && !manualFogRef.current.active) {
        if (t > 0.16 && t < 0.52) {
          const frac = (t - 0.16) / 0.36;
          const pts: Array<[number, number]> = [];
          const steps = Math.max(2, Math.round(frac * 18));
          for (let i = 0; i <= steps; i++) pts.push(zigzag((i / steps) * frac));
          strokes = [{ pts }];
          fogTip = zigzag(frac);
        } else if (t >= 0.52) {
          strokes = [{ pts: Array.from({ length: 18 }, (_, i) => zigzag(i / 17)) }];
          fogSteam = Math.max(0, 1 - (t - 0.52) / 0.08);
          fogTip = null;
        }
      }

      paintOnceFrame(ctx, w, h, art, onceStyle, p, q, {
        fogStrokes: strokes,
        fogSteam,
        fogTip,
      });

      if (t >= 0.96) {
        ctx.fillStyle = "rgba(11,110,105,0.12)";
        ctx.strokeStyle = "rgba(11,110,105,0.45)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(w / 2 - 48, h / 2 - 18, 96, 36, 18);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = TEAL;
        ctx.font = "600 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("1 · Opened", w / 2, h / 2);
        return;
      }

      raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [onceStyle, playKey]);

  return <canvas ref={canvasRef} className="h-full w-full" />;
}
