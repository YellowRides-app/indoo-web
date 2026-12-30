"use client";

import { useEffect, useRef } from "react";

export type WallpaperSceneId =
  | "tide"
  | "rain"
  | "night"
  | "lanterns"
  | "kites"
  | "silk"
  | "hills"
  | "jaali"
  | "blockPrint";

export const ANIMATED_SCENES: ReadonlySet<WallpaperSceneId> = new Set([
  "tide",
  "rain",
  "night",
  "lanterns",
  "kites",
  "silk",
]);

const DICE = Array.from({ length: 512 }, (_, i) => {
  const s = Math.sin(i * 127.1 + 3.7) * 43758.5453;
  return s - Math.floor(s);
});

function roll(i: number, salt: number): number {
  return DICE[Math.abs(i * 7 + salt * 61) % DICE.length];
}

function skyColors(scene: WallpaperSceneId, dark: boolean): [string, string] {
  switch (scene) {
    case "tide":
      return dark ? ["#0C1719", "#0E2124"] : ["#F4F8F7", "#E3F1EF"];
    case "rain":
      return dark ? ["#10181F", "#16222B"] : ["#EFF3F6", "#E0E8ED"];
    case "night":
      return dark ? ["#0A1322", "#15273B"] : ["#E6EAF6", "#F7EEE8"];
    case "lanterns":
      return dark ? ["#15131F", "#2A1D28"] : ["#FBF5EA", "#F7E7DC"];
    case "kites":
      return dark ? ["#0F1B28", "#182A36"] : ["#E7F1F8", "#F7F3E9"];
    case "silk":
      return dark ? ["#0D1718", "#131C22"] : ["#F7F8F5", "#EEF3F2"];
    case "hills":
      return dark ? ["#13202B", "#1C2B33"] : ["#FBF3E6", "#F3EDE4"];
    case "jaali":
      return dark ? ["#0E1A1B", "#0E1A1B"] : ["#F1F6F4", "#F1F6F4"];
    case "blockPrint":
      return dark ? ["#1B1719", "#1B1719"] : ["#FAF4EA", "#FAF4EA"];
  }
}

function rgba(hex: string, alpha: number): string {
  const c = hex.replace("#", "");
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function drawScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  hPx: number,
  scene: WallpaperSceneId,
  dark: boolean,
  t: number
) {
  const unit = w / 390;
  if (!unit) return;
  const h = hPx / unit;

  ctx.save();
  ctx.scale(unit, unit);

  const [top, bottom] = skyColors(scene, dark);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 390, h);

  const teal = "#116B66";
  const mint = "#6FC7BE";
  const gold = "#F5A524";
  const coral = "#E0725C";

  if (scene === "tide") {
    for (let i = 0; i < 4; i++) {
      const base = h * (0.66 + i * 0.085);
      ctx.beginPath();
      ctx.moveTo(-8, h + 1);
      for (let x = -8; x <= 398; x += 6) {
        const y =
          base +
          Math.sin(x * (0.013 + i * 0.002) + t * (0.35 + i * 0.09) + i) * (15 - i * 2) +
          Math.sin(x * 0.027 - t * 0.28 + i * 2) * 4;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(398, h + 1);
      ctx.closePath();
      ctx.fillStyle = rgba(dark ? mint : teal, (dark ? 0.055 : 0.06) + i * 0.01);
      ctx.fill();
    }
  } else if (scene === "rain") {
    const col = dark ? "#9FC4D8" : "#4B6E85";
    const count = Math.min(80, Math.max(12, Math.round(h / 13)));
    ctx.lineCap = "round";
    for (let i = 0; i < count; i++) {
      const near = roll(i, 1);
      const length = 12 + near * 16;
      const fall = (roll(i, 2) + (t * (0.16 + near * 0.16) * 700) / Math.max(200, h)) % 1;
      const y = fall * (h + 60) - 30;
      const x = roll(i, 3) * 420 - y * 0.1 + 20;
      ctx.strokeStyle = rgba(col, 0.13 + near * 0.15);
      ctx.lineWidth = 0.8 + near * 0.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - length * 0.1, y + length);
      ctx.stroke();
    }
    ctx.lineWidth = 1.1;
    for (let i = 0; i < 9; i++) {
      const run = t * 0.42 + roll(i, 4);
      const grow = run % 1;
      const seat = i + Math.floor(run) * 9;
      const cx = 20 + roll(seat, 5) * 350;
      const cy = h * (0.86 + roll(seat, 6) * 0.12);
      ctx.strokeStyle = rgba(col, 0.28 * (1 - grow));
      ctx.beginPath();
      ctx.ellipse(cx, cy, (8 + grow * 44) / 2, (2 + grow * 11) / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (scene === "night") {
    const col = dark ? "#E8EEF9" : "#66739C";
    for (let i = 0; i < 70; i++) {
      const shine = 0.5 + 0.5 * Math.sin(t * (0.5 + roll(i, 1)) + roll(i, 2) * 6.28);
      const cx = roll(i, 3) * 390;
      const cy = roll(i, 4) * h;
      const radius = 0.7 + roll(i, 5) * 1.1;
      ctx.fillStyle = rgba(col, 0.16 + 0.42 * shine);
      if (i % 9 === 0) {
        const r = radius * 3.2;
        const s = radius * 0.7;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const d = k % 2 === 0 ? r : s;
          const px = cx + Math.sin(a) * d;
          const py = cy + Math.cos(a) * d;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const mx = 306;
    const my = h * 0.2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(mx, my, 25, 0, Math.PI * 2);
    ctx.fillStyle = rgba(dark ? "#F3E3B8" : "#C99A4B", dark ? 0.6 : 0.45);
    ctx.fill();
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(mx - 11, my - 7, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Redraw moon softly with sky blend overlay avoided — instead clip moon crescent cleanly:
    // Use sky gradient fill on the cutout circle:
    ctx.fillStyle = bottom;
    ctx.beginPath();
    ctx.arc(mx - 11, my - 7, 22, 0, Math.PI * 2);
    ctx.fill();

    const fall = (t % 5) / 0.9;
    if (fall < 1) {
      const seat = Math.floor(t / 5);
      const fx = 60 + roll(seat, 7) * 160;
      const fy = h * (0.08 + roll(seat, 8) * 0.3);
      const hx = fx + 150 * fall;
      const hy = fy + 70 * fall;
      const tx = hx - 46 * Math.sin(fall * Math.PI);
      const ty = hy - 21.5 * Math.sin(fall * Math.PI);
      ctx.strokeStyle = rgba(col, 0.7 * Math.sin(fall * Math.PI));
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();
    }
  } else if (scene === "lanterns") {
    const colors = [gold, coral, "#E9B872"];
    for (let i = 0; i < 13; i++) {
      const near = 0.45 + (i / 13) * 0.65;
      const rise = (roll(i, 1) + i / 13 + (t * (0.018 + near * 0.016) * 800) / Math.max(200, h)) % 1;
      const sway = Math.sin(t * 0.85 + i * 1.7);
      const tint = colors[i % 3];
      const lx = ((i * 0.618) % 1) * 350 + 20 + sway * 7;
      const ly = h + 50 - rise * (h + 100);
      const strength = (dark ? 0.24 : 0.22) + near * 0.13;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(sway * 0.06);
      ctx.scale(near, near);
      ctx.beginPath();
      ctx.moveTo(-17, -20);
      ctx.quadraticCurveTo(0, -31, 17, -20);
      ctx.quadraticCurveTo(23, -4, 14, 22);
      ctx.lineTo(-14, 22);
      ctx.quadraticCurveTo(-23, -4, -17, -20);
      ctx.closePath();
      ctx.fillStyle = rgba(tint, strength);
      ctx.fill();
      ctx.strokeStyle = rgba(tint, strength * 0.9);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-6, -25);
      ctx.lineTo(-5, 22);
      ctx.moveTo(6, -25);
      ctx.lineTo(5, 22);
      ctx.stroke();
      ctx.fillStyle = rgba(gold, strength + 0.15);
      ctx.beginPath();
      ctx.ellipse(0, 22, 14, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (scene === "kites") {
    const kites: Array<[number, number, number, string, string]> = [
      [0.24, 0.17, 1.0, coral, gold],
      [0.74, 0.29, 1.25, teal, gold],
      [0.33, 0.46, 0.75, gold, coral],
      [0.82, 0.6, 0.62, coral, teal],
      [0.2, 0.72, 0.52, teal, coral],
    ];
    const alpha = dark ? 0.5 : 0.42;
    ctx.fillStyle = rgba("#FFFFFF", dark ? 0.04 : 0.5);
    for (let i = 0; i < 4; i++) {
      const x = ((roll(i, 1) * 560 + t * (3 + i)) % 560) - 90;
      const y = h * (0.1 + i * 0.24);
      ctx.beginPath();
      ctx.roundRect(x - 46, y, 92, 18, 9);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x - 12, y, 16, 0, Math.PI * 2);
      ctx.arc(x + 13, y + 3, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    kites.forEach(([dx, dy, size, a, b], i) => {
      const pull = Math.sin(t * 0.7 + i * 1.9);
      const lift = Math.sin(t * 0.45 + i);
      const x = dx * 390 + pull * 13;
      const y = dy * h + lift * 9;
      const angle = 0.32 * (i % 2 === 0 ? -1 : 1) + pull * 0.11;
      const fx = x - Math.sin(angle) * (27 * size);
      const fy = y + Math.cos(angle) * (27 * size);
      ctx.strokeStyle = rgba(dark ? "#FFFFFF" : "#3B5263", 0.16);
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(fx + pull * 20, fy + h * 0.15, 195 + (dx - 0.5) * 120, h + 10);
      ctx.stroke();

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.scale(size, size);
      const poly = (pts: Array<[number, number]>, color: string) => {
        ctx.fillStyle = rgba(color, alpha);
        ctx.beginPath();
        pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
        ctx.closePath();
        ctx.fill();
      };
      poly([[0, -28], [25, -2], [0, -2]], a);
      poly([[-25, -2], [0, -2], [0, 27]], a);
      poly([[0, -28], [0, -2], [-25, -2]], b);
      poly([[0, -2], [25, -2], [0, 27]], b);
      poly([[0, 27], [7, 38], [-7, 38]], b);
      ctx.restore();
    });
  } else if (scene === "silk") {
    for (let i = 0; i < 22; i++) {
      const k = i / 21;
      ctx.beginPath();
      for (let x = -10; x <= 400; x += 10) {
        const y =
          h * (0.3 + 0.0016 * (x - 195) * (0.5 - k)) +
          k * h * 0.36 +
          Math.sin(x * 0.011 + t * 0.3 + k * 2.2) * (h * 0.075) +
          Math.sin(x * 0.021 - t * 0.22 + k * 3.6) * (h * 0.03);
        if (x < 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = i % 2 === 0 ? rgba(dark ? mint : teal, dark ? 0.24 : 0.28) : rgba(gold, dark ? 0.22 : 0.26);
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  } else if (scene === "hills") {
    ctx.fillStyle = rgba(gold, dark ? 0.24 : 0.32);
    ctx.beginPath();
    ctx.arc(278, h * 0.5, 42, 0, Math.PI * 2);
    ctx.fill();
    const tints = [0.13, 0.16, 0.2, 0.26];
    for (let i = 0; i < 4; i++) {
      const base = h * (0.56 + i * 0.105);
      ctx.beginPath();
      ctx.moveTo(-2, h + 1);
      for (let x = -2; x <= 392; x += 4) {
        ctx.lineTo(
          x,
          base +
            Math.sin(x * (0.017 - i * 0.002) + i * 2.1) * (24 - i * 3) +
            Math.sin(x * 0.041 + i * 1.3) * (6 - i)
        );
      }
      ctx.lineTo(392, h + 1);
      ctx.closePath();
      ctx.fillStyle = bottom;
      ctx.fill();
      ctx.fillStyle = rgba(dark ? mint : teal, tints[i] * (dark ? 0.75 : 1));
      ctx.fill();
    }
  } else if (scene === "jaali") {
    const cell = 65;
    const r = cell * 0.36;
    const inner = (r * Math.cos(Math.PI / 4)) / Math.cos(Math.PI / 8);
    ctx.strokeStyle = rgba(dark ? mint : teal, dark ? 0.15 : 0.17);
    ctx.lineWidth = 1.2;
    const fill = rgba(dark ? gold : "#D08A1D", dark ? 0.16 : 0.18);
    for (let y = 0; y < h + cell; y += cell) {
      for (let x = cell / 2; x < 390 + cell; x += cell) {
        const cx = x;
        const cy = y + cell / 2;
        ctx.beginPath();
        for (let k = 0; k < 16; k++) {
          const a = (k * Math.PI) / 8;
          const d = k % 2 === 0 ? r : inner;
          const px = cx + Math.sin(a) * d;
          const py = cy + Math.cos(a) * d;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx + r, cy);
        ctx.lineTo(cx + cell - r, cy);
        ctx.moveTo(cx, cy + r);
        ctx.lineTo(cx, cy + cell - r);
        ctx.stroke();

        const gx = cx + cell / 2;
        const gy = cy + cell / 2;
        ctx.beginPath();
        ctx.moveTo(gx, gy - 9);
        ctx.lineTo(gx + 9, gy);
        ctx.lineTo(gx, gy + 9);
        ctx.lineTo(gx - 9, gy);
        ctx.closePath();
        ctx.stroke();
      }
    }
  } else if (scene === "blockPrint") {
    const cell = 58;
    const petal = rgba(dark ? "#E39A86" : "#B4513B", 0.2);
    const leaf = rgba(dark ? mint : teal, dark ? 0.2 : 0.22);
    const heart = rgba(gold, dark ? 0.35 : 0.5);
    let row = 0;
    for (let y = 24; y < h + cell; y += cell * 0.78, row++) {
      for (let x = row % 2 === 0 ? 21 : 21 + cell / 2; x < 390 + cell; x += cell) {
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = leaf;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(0, 17);
          ctx.quadraticCurveTo(side * 3, 9, side * 12, 9);
          ctx.quadraticCurveTo(side * 10, 17, 0, 17);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = petal;
        for (let k = 0; k < 5; k++) {
          ctx.save();
          ctx.rotate((k * Math.PI * 2) / 5);
          ctx.beginPath();
          ctx.ellipse(0, -6.5, 3.1, 4.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = heart;
        ctx.beginPath();
        ctx.arc(0, 0, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

/**
 * 30fps canvas backdrop rendering Flutter's SceneWallpaper presets
 * (Sea Waves, Rain, Night Sky, Lanterns, Kites, Silk, Hills, Jaali, Block Print).
 */
export function SceneWallpaperCanvas({
  scene,
  dark,
  animated = true,
  className,
}: {
  scene: WallpaperSceneId;
  dark: boolean;
  animated?: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tRef = useRef(8);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const parent = canvas.parentElement;
      const w = parent?.clientWidth || canvas.clientWidth || 300;
      const h = parent?.clientHeight || canvas.clientHeight || 260;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawScene(ctx, w, h, scene, dark, tRef.current);
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const shouldRun = animated && ANIMATED_SCENES.has(scene);
    if (!shouldRun) {
      return () => ro.disconnect();
    }

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.08, Math.max(0.001, (now - last) / 1000));
      last = now;
      acc += dt;
      if (acc >= 0.032) {
        tRef.current += acc;
        acc = 0;
        const w = canvas.parentElement?.clientWidth || canvas.clientWidth || 300;
        const h = canvas.parentElement?.clientHeight || canvas.clientHeight || 260;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawScene(ctx, w, h, scene, dark, tRef.current);
      }
      raf = window.requestAnimationFrame(frame);
    };
    raf = window.requestAnimationFrame(frame);

    return () => {
      ro.disconnect();
      window.cancelAnimationFrame(raf);
    };
  }, [scene, dark, animated]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className ?? "pointer-events-none absolute inset-0 h-full w-full"}
    />
  );
}
