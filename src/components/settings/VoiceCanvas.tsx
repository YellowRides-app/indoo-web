"use client";

import { useEffect, useRef } from "react";
import type { VoiceStyle } from "./animationPrefs";

const LETTERS = ["अ", "A", "த", "あ", "ع", "ক", "ñ", "Я", "ਕ", "文", "é", "ગ", "한", "മ", "ß", "ఆ"];
const GOLD = "#F4A62A";
const TEAL = "#0B6E69";
const LOUD = 0.6;

function easeOut(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
}

function scatter(i: number): number {
  const x = Math.sin(i * 127.1 + 3.7) * 43758.5;
  return x - Math.floor(x);
}

export function drawVoiceLive(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: {
    style: VoiceStyle;
    levels: number[];
    count: number;
    fraction: number;
    time: number;
    liveLevel: number;
    leave?: number;
    primary?: string;
    surface?: string;
  }
) {
  const {
    style,
    levels,
    count,
    fraction,
    time,
    liveLevel,
    leave = 0,
    primary = TEAL,
    surface = "#FFFFFF",
  } = opts;

  const levelAt = (id: number) => {
    const idx = levels.length - (count - id);
    return idx < 0 || idx >= levels.length ? 0 : levels[idx];
  };

  ctx.clearRect(0, 0, w, h);
  const a = 6;
  const b = w - 6;
  const cy = h / 2;
  if (b <= a + 16) return;

  if (style === "normal") {
    const gap = 6;
    ctx.strokeStyle = primary;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.globalAlpha = 1 - leave;
    for (let i = 0; count - 1 - i >= 0; i++) {
      const x = b - 2 - (i + fraction) * gap;
      if (x < a) break;
      const v = levelAt(count - 1 - i);
      ctx.beginPath();
      ctx.moveTo(x, cy - 2 - v * (cy - 5));
      ctx.lineTo(x, cy + 2 + v * (cy - 5));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (style === "akshar") {
    const each = 2;
    const gap = 19;
    const n = Math.floor((count - 1) / each);
    if (count === 0) return;
    const moved = (((count - 1) % each) + fraction) / each;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; n - i >= 0; i++) {
      const id = n - i;
      const x = b - 8 - (i + moved) * gap;
      if (x < a) break;
      const v = Math.max(levelAt(id * each), levelAt(id * each + 1));
      const pop = i === 0 ? easeOut(Math.max(0, Math.min(1, moved))) : 1;
      const hRand = scatter(id);
      const px = x + leave * (hRand - 0.5) * 40;
      const py = cy + Math.sin(id * 0.9 + time * 4) * v * 4 + leave * leave * (40 + hRand * 30);
      const size = (10 + v * 8) * (0.5 + 0.5 * pop);
      const opacity = (1 - leave) * pop * Math.max(0, Math.min(1, (x - a) / 22));
      if (opacity <= 0.02) continue;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.sin(id + time * 3) * 0.12 + leave * (hRand - 0.5) * 5);
      ctx.globalAlpha = opacity;
      ctx.fillStyle = v > LOUD ? GOLD : primary;
      ctx.font = `600 ${Math.round(size)}px system-ui, sans-serif`;
      ctx.fillText(LETTERS[id % LETTERS.length], 0, 0);
      ctx.restore();
    }
  } else if (style === "dori") {
    const drawWave = (amp: number, wt: number, waves: number, lw: number, opacity: number) => {
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = lw;
      ctx.lineCap = "round";
      ctx.globalAlpha = opacity;
      ctx.beginPath();
      for (let x = a; x <= b; x += 2) {
        const u = (x - a) / (b - a);
        const y =
          cy +
          Math.sin(Math.PI * u) *
            amp *
            (Math.sin(u * waves - wt * 15) + 0.45 * Math.sin(u * waves * 2.1 + wt * 21));
        if (x === a) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    if (leave === 0) {
      drawWave(1 + liveLevel * 8, time, 20, 2.2, 1);
      drawWave(0.6 + liveLevel * 5.5, time * 0.8 + 2, 14, 1.2, 0.4);
    }
    ctx.fillStyle = GOLD;
    ctx.globalAlpha = 1 - leave;
    ctx.beginPath();
    ctx.arc(a, cy, 3, 0, Math.PI * 2);
    ctx.arc(b, cy, 3 + liveLevel * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (style === "moti") {
    const gap = 12;
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = 1 - leave;
    ctx.beginPath();
    ctx.moveTo(a, cy);
    ctx.lineTo(b + 2, cy);
    ctx.stroke();
    for (let i = 0; count - 1 - i >= 0; i++) {
      const id = count - 1 - i;
      const x = b - (i + fraction) * gap;
      if (x < a + 4) break;
      const v = levelAt(id);
      const r = (1.8 + v * 4.4) * (i === 0 ? easeOut(fraction) : 1);
      ctx.fillStyle = v > LOUD ? GOLD : primary;
      ctx.beginPath();
      ctx.arc(x, cy, r, 0, Math.PI * 2);
      ctx.fill();
      if (r > 4) {
        ctx.fillStyle = surface;
        ctx.beginPath();
        ctx.arc(x, cy, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  } else if (style === "lehar") {
    const high = h * (0.2 + liveLevel * 0.56) * (1 - leave) * Math.min(1, time / 0.45);
    const ripple = Math.min(1, high / 6);
    const topY = (x: number, speed: number, wave: number, amp: number, p: number) =>
      h - high * p - Math.sin(x * wave + time * speed) * amp * ripple;

    for (const [alpha, speed, wave, amp, p] of [
      [0.2, 5.0, 0.055, 3.0, 1.0],
      [0.32, -6.5, 0.04, 2.4, 0.8],
    ]) {
      ctx.fillStyle = primary;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 3; x += 3) ctx.lineTo(x, topY(x, speed, wave, amp, p));
      ctx.lineTo(w + 3, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1 - leave;
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = 0; x <= w + 3; x += 3) {
      const y = topY(x, 5, 0.055, 3, 1);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const u = (time * 0.7 + scatter(i)) % 1;
      const al = (1 - u) * (1 - leave) * liveLevel * 0.85;
      if (al < 0.02) continue;
      const x = w * (0.22 + 0.16 * i);
      ctx.fillStyle = GOLD;
      ctx.globalAlpha = al;
      ctx.beginPath();
      ctx.arc(x, topY(x, 5, 0.055, 3, 1) - 2 - u * 11, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (style === "taal") {
    const each = 3;
    const speed = 74;
    const fromR = 16;
    const micX = w + 18;
    const micY = cy;
    const reach = micX - a;
    const last = Math.floor((count - 1) / each);
    const nowC = count - 1 + fraction;
    ctx.lineCap = "round";
    for (let i = 0; last - i >= 0 && i < 12; i++) {
      const id = last - i;
      const v = levelAt(id * each);
      const r = fromR + (nowC - id * each) * 0.1 * speed;
      const alpha = Math.max(0, Math.min(1, 1.05 - r / reach)) * (1 - leave);
      if (alpha < 0.02) continue;
      const half = 0.08 + 0.55 * v;
      ctx.strokeStyle = v > LOUD ? GOLD : primary;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1 + v * 3.4;
      ctx.beginPath();
      ctx.arc(micX, micY, r, Math.PI - half, Math.PI + half);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

/** Live recording bar canvas powered by live waveform samples (or animated preview). */
export function VoiceRecordingCanvas({
  voiceStyle,
  waveform,
  live,
  className,
}: {
  voiceStyle: VoiceStyle;
  waveform: number[];
  live: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ levels: waveform, count: waveform.length, frac: 0, time: 0, liveLevel: 0.4 });
  stateRef.current.levels = waveform;
  if (waveform.length > stateRef.current.count) {
    stateRef.current.count = waveform.length;
    stateRef.current.frac = 0;
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = stateRef.current;
      s.time += dt;
      s.frac = Math.min(1, s.frac + dt * 10);
      const raw = s.levels.length > 0 ? s.levels[s.levels.length - 1] : 0.35;
      s.liveLevel += (raw - s.liveLevel) * Math.min(1, dt * 14);

      const w = canvas.clientWidth || 180;
      const h = canvas.clientHeight || 30;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawVoiceLive(ctx, w, h, {
        style: voiceStyle,
        levels: s.levels,
        count: s.count,
        fraction: s.frac,
        time: s.time,
        liveLevel: s.liveLevel,
      });

      if (live) raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [voiceStyle, live]);

  return <canvas ref={canvasRef} className={className ?? "h-[32px] w-full"} />;
}

/** 60fps Voice Preview Stage mirroring Flutter's VoiceStyleSettings (3.4s recording -> sent bubble wave). */
export function VoicePreviewCanvas({
  voiceStyle,
  playKey = 0,
}: {
  voiceStyle: VoiceStyle;
  playKey?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const voiceAt = (i: number) => {
      const t = i * 0.1;
      const v = Math.pow(Math.abs(Math.sin(t * 2.3) * Math.sin(t * 5.1 + 1)), 0.65);
      return 0.15 + 0.85 * v * (Math.sin(t * 1.1 + 0.4) > -0.75 ? 1 : 0.18);
    };
    const staticWave = Array.from({ length: 28 }, (_, i) => voiceAt(i + 5));

    const totalSec = 3.8;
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

      const elapsed = Math.min(totalSec, (now - start) / 1000);
      const u = elapsed / totalSec;

      if (u < 0.72) {
        // Recording bar
        const pillW = Math.min(290, w - 24);
        const pillH = 48;
        const px = (w - pillW) / 2;
        const py = h / 2 - pillH / 2;

        ctx.save();
        ctx.fillStyle = "#FFFFFF";
        ctx.strokeStyle = "rgba(11,110,105,0.22)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(px, py, pillW, pillH, 24);
        ctx.fill();
        ctx.stroke();
        ctx.clip();

        const count = Math.max(1, Math.floor(elapsed * 10));
        const frac = (elapsed * 10) % 1;
        const levels = Array.from({ length: 36 }, (_, idx) => voiceAt(Math.max(0, count - 36 + idx)));
        const liveLevel = levels[levels.length - 1] ?? 0.4;

        ctx.save();
        ctx.translate(px + 68, py + 4);
        drawVoiceLive(ctx, pillW - 110, pillH - 8, {
          style: voiceStyle,
          levels,
          count,
          fraction: frac,
          time: elapsed,
          liveLevel,
        });
        ctx.restore();

        // Red mic dot & timer
        ctx.fillStyle = "#E53935";
        ctx.beginPath();
        ctx.arc(px + 20, py + pillH / 2, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0E161A";
        ctx.font = "600 13px system-ui, tabular-nums, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const sec = Math.min(2, Math.floor(elapsed));
        ctx.fillText(`0:0${sec}`, px + 32, py + pillH / 2);

        // Mic/send circle at right
        const mx = px + pillW - 22;
        const my = py + pillH / 2;
        if (voiceStyle === "taal") {
          for (let i = 0; i < 24; i++) {
            const ang = (i / 24) * Math.PI * 2;
            const ray = liveLevel * (0.5 + 0.5 * scatter(i + count));
            ctx.strokeStyle = i % 3 === 0 ? GOLD : TEAL;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(mx + Math.cos(ang) * 16, my + Math.sin(ang) * 16);
            ctx.lineTo(mx + Math.cos(ang) * (17 + ray * 6), my + Math.sin(ang) * (17 + ray * 6));
            ctx.stroke();
          }
        }
        ctx.fillStyle = TEAL;
        ctx.beginPath();
        ctx.arc(mx, my, 15 + (voiceStyle === "normal" ? 0 : liveLevel * 2.5), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        // Sent emerald voice bubble drawing in!
        const rev = easeOut((u - 0.72) / 0.22);
        const bw = Math.min(228, w - 36);
        const bh = 50;
        const bx = (w - bw) / 2;
        const by = h / 2 - bh / 2;

        ctx.save();
        ctx.fillStyle = TEAL;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, [18, 18, 4, 18]);
        ctx.fill();

        // Play button
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        ctx.beginPath();
        ctx.arc(bx + 24, by + bh / 2, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.moveTo(bx + 20, by + bh / 2 - 5);
        ctx.lineTo(bx + 29, by + bh / 2);
        ctx.lineTo(bx + 20, by + bh / 2 + 5);
        ctx.closePath();
        ctx.fill();

        // Per-style finished voice waveform
        const wx = bx + 46;
        const wy = by + 11;
        const ww = bw - 92;
        const wh = bh - 22;
        if (voiceStyle === "dori" || voiceStyle === "lehar") {
          ctx.save();
          ctx.beginPath();
          ctx.rect(wx, wy, ww * rev, wh);
          ctx.clip();
          ctx.beginPath();
          const wcy = wy + wh / 2;
          if (voiceStyle === "dori") {
            for (let x = 0; x <= ww; x += 2) {
              const lvl = staticWave[Math.min(staticWave.length - 1, Math.floor((x / ww) * staticWave.length))];
              const ends = Math.min(1, Math.min(x / ww, 1 - x / ww) * 8);
              const y = wcy + Math.sin(x * 0.62) * lvl * (wh / 2 - 2) * ends;
              if (x === 0) ctx.moveTo(wx + x, y);
              else ctx.lineTo(wx + x, y);
            }
            ctx.strokeStyle = GOLD;
            ctx.lineWidth = 2;
            ctx.stroke();
          } else {
            ctx.moveTo(wx, wcy);
            for (let x = 0; x <= ww; x += 2) {
              const lvl = staticWave[Math.min(staticWave.length - 1, Math.floor((x / ww) * staticWave.length))];
              ctx.lineTo(wx + x, wcy - 1 - lvl * (wh / 2 - 2));
            }
            for (let x = ww; x >= 0; x -= 2) {
              const lvl = staticWave[Math.min(staticWave.length - 1, Math.floor((x / ww) * staticWave.length))];
              ctx.lineTo(wx + x, wcy + 1 + lvl * (wh / 2 - 2));
            }
            ctx.closePath();
            ctx.fillStyle = "rgba(255,255,255,0.85)";
            ctx.fill();
          }
          ctx.restore();
        } else {
          const stepW = ww / staticWave.length;
          const wcy = wy + wh / 2;
          if (voiceStyle === "moti") {
            ctx.strokeStyle = "rgba(255,255,255,0.35)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(wx, wcy);
            ctx.lineTo(wx + ww * rev, wcy);
            ctx.stroke();
          }
          for (let i = 0; i < staticWave.length; i++) {
            const p = Math.max(0, Math.min(1, rev * 1.6 - (i / staticWave.length) * 0.6));
            if (p <= 0) continue;
            const v = staticWave[i];
            const px = wx + (i + 0.5) * stepW;
            const loud = v > 0.72 && voiceStyle !== "normal";
            ctx.fillStyle = loud ? GOLD : "rgba(255,255,255,0.88)";
            if (voiceStyle === "moti") {
              ctx.beginPath();
              ctx.arc(px, wcy, Math.min(1.2 + v * 2.5, stepW * 0.6) * easeOut(p), 0, Math.PI * 2);
              ctx.fill();
            } else {
              const bhBar = (4 + v * (wh - 4)) * easeOut(p);
              ctx.beginPath();
              ctx.roundRect(px - 1.3, wcy - bhBar / 2, 2.6, bhBar, 1.5);
              ctx.fill();
            }
          }
        }

        ctx.fillStyle = "rgba(255,255,255,0.9)";
        ctx.font = "600 11px system-ui, tabular-nums, sans-serif";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText("0:02", bx + bw - 14, by + bh / 2);
        ctx.restore();
      }

      if (u < 1) raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [voiceStyle, playKey]);

  return <canvas ref={canvasRef} className="h-full w-full" />;
}
