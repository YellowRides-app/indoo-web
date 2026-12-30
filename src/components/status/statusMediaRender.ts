import { statusFontStyle } from "./statusFonts";

export type FilterKey = "none" | "vivid" | "warm" | "golden" | "cool" | "fade" | "moody" | "bw";

export const STATUS_FILTERS: ReadonlyArray<{ key: FilterKey; label: string; css: string }> = [
  { key: "none", label: "Original", css: "none" },
  { key: "vivid", label: "Vivid", css: "saturate(1.42) contrast(1.08)" },
  { key: "warm", label: "Warm", css: "sepia(0.28) saturate(1.25) brightness(1.04)" },
  { key: "golden", label: "Golden", css: "sepia(0.35) saturate(1.45) hue-rotate(-8deg)" },
  { key: "cool", label: "Cool", css: "hue-rotate(14deg) saturate(1.12) contrast(1.06)" },
  { key: "fade", label: "Fade", css: "contrast(0.88) brightness(1.08) saturate(0.82)" },
  { key: "moody", label: "Moody", css: "contrast(1.22) brightness(0.92) saturate(0.9)" },
  { key: "bw", label: "B&W", css: "grayscale(1) contrast(1.15)" },
];

export type TextBoxStyle = "pill" | "solid" | "clean";

export interface DrawStroke {
  id: string;
  color: string;
  width: number;
  /** Points normalized as 0..100 percentages of the stage width/height. */
  points: Array<{ xPct: number; yPct: number }>;
}

export type StatusOverlayItem =
  | {
      id: string;
      kind: "text";
      text: string;
      xPct: number;
      yPct: number;
      fontSize: number;
      rotation: number;
      color: string;
      fontStyle: string;
      boxStyle: TextBoxStyle;
    }
  | {
      id: string;
      kind: "sticker";
      emoji: string;
      label?: string;
      bg?: string;
      xPct: number;
      yPct: number;
      size: number;
      rotation: number;
    }
  | {
      id: string;
      kind: "gif";
      url: string;
      xPct: number;
      yPct: number;
      size: number;
      rotation: number;
    };

export function buildFilterCss(filterKey: FilterKey, brightnessPct: number): string {
  const base = STATUS_FILTERS.find((f) => f.key === filterKey)?.css ?? "none";
  const parts: string[] = [];
  if (base !== "none") parts.push(base);
  if (brightnessPct !== 100) parts.push(`brightness(${(brightnessPct / 100).toFixed(2)})`);
  return parts.length > 0 ? parts.join(" ") : "none";
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith("blob:") && !src.startsWith("data:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image decode failed"));
    img.src = src;
  });
}

function canvasFontFamily(fontStyleId: string): string {
  const css = statusFontStyle(fontStyleId, 24);
  if (css.fontFamily) return String(css.fontFamily);
  return "system-ui, -apple-system, sans-serif";
}

export async function renderEditedStatusImage(
  file: File,
  srcUrl: string,
  opts: {
    stageWidth: number;
    stageHeight: number;
    rotation: number;
    zoom: number;
    panX: number;
    panY: number;
    filterCss: string;
    overlays: StatusOverlayItem[];
    strokes: DrawStroke[];
  }
): Promise<File> {
  const hasTransform =
    opts.rotation !== 0 ||
    Math.abs(opts.zoom - 1) > 0.01 ||
    Math.abs(opts.panX) > 1 ||
    Math.abs(opts.panY) > 1;
  const hasFilter = opts.filterCss !== "none";
  if (!hasTransform && !hasFilter && opts.overlays.length === 0 && opts.strokes.length === 0) {
    return file;
  }

  const baseImg = await loadImg(srcUrl);
  const nw = baseImg.naturalWidth || baseImg.width;
  const nh = baseImg.naturalHeight || baseImg.height;
  if (!nw || !nh) return file;

  const stageW = Math.max(240, opts.stageWidth || 560);
  const stageH = Math.max(320, opts.stageHeight || 720);

  const outW = 1080;
  const outH = Math.max(640, Math.min(1920, Math.round((outW * stageH) / stageW)));
  const scaleFactor = outW / stageW;

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, outW, outH);

  // Base image with pan, zoom, rotation, and filter
  const quarterTurns = ((opts.rotation % 360) + 360) % 360;
  const swapped = quarterTurns === 90 || quarterTurns === 270;
  const rotW = swapped ? nh : nw;
  const rotH = swapped ? nw : nh;
  const containScale = Math.min(outW / rotW, outH / rotH);
  const drawW = nw * containScale * opts.zoom;
  const drawH = nh * containScale * opts.zoom;

  ctx.save();
  ctx.translate(outW / 2 + opts.panX * scaleFactor, outH / 2 + opts.panY * scaleFactor);
  ctx.rotate((quarterTurns * Math.PI) / 180);
  if (hasFilter) ctx.filter = opts.filterCss;
  ctx.drawImage(baseImg, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  // Freehand doodle strokes
  for (const stroke of opts.strokes) {
    if (stroke.points.length === 0) continue;
    ctx.save();
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = Math.max(2, stroke.width * scaleFactor);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (stroke.points.length === 1) {
      const p = stroke.points[0];
      ctx.beginPath();
      ctx.arc((p.xPct / 100) * outW, (p.yPct / 100) * outH, (stroke.width * scaleFactor) / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      stroke.points.forEach((p, idx) => {
        const px = (p.xPct / 100) * outW;
        const py = (p.yPct / 100) * outH;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
    ctx.restore();
  }

  // Rotatable Text / Sticker / GIF overlays
  for (const item of opts.overlays) {
    const cx = (item.xPct / 100) * outW;
    const cy = (item.yPct / 100) * outH;
    const rad = ((item.rotation || 0) * Math.PI) / 180;

    if (item.kind === "text") {
      const clean = item.text.trim();
      if (!clean) continue;
      const fontSize = Math.round(item.fontSize * scaleFactor);
      const family = canvasFontFamily(item.fontStyle);
      const lines = clean.split("\n").slice(0, 6);
      const lineH = Math.round(fontSize * 1.26);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rad);
      ctx.font = `700 ${fontSize}px ${family}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const padX = Math.round(fontSize * 0.72);
      const padY = Math.round(fontSize * 0.42);
      const boxW = Math.min(outW - 36, maxLineW + padX * 2);
      const boxH = lines.length * lineH + padY * 2;

      if (item.boxStyle === "pill" || item.boxStyle === "solid") {
        ctx.fillStyle = item.boxStyle === "solid" ? item.color : "rgba(0, 0, 0, 0.62)";
        ctx.beginPath();
        ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, Math.round(fontSize * 0.55));
        ctx.fill();
      }

      if (item.boxStyle === "solid") {
        const isLight = item.color.toUpperCase() === "#FFFFFF" || item.color.toUpperCase() === "#F59E0B";
        ctx.fillStyle = isLight ? "#111827" : "#FFFFFF";
      } else {
        ctx.fillStyle = item.color;
      }

      const startY = -((lines.length - 1) * lineH) / 2;
      lines.forEach((line, idx) => {
        ctx.fillText(line, 0, startY + idx * lineH, Math.max(80, boxW - padX));
      });
      ctx.restore();
    } else if (item.kind === "sticker") {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rad);
      if (item.label) {
        const fontSize = Math.round(item.size * 0.42 * scaleFactor);
        ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const labelText = `${item.label} ${item.emoji}`.trim();
        const textW = ctx.measureText(labelText).width;
        const padX = Math.round(fontSize * 0.8);
        const boxW = Math.min(outW - 36, textW + padX * 2);
        const boxH = Math.round(fontSize * 2.1);
        ctx.fillStyle = item.bg || "#2563EB";
        ctx.beginPath();
        ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, Math.round(boxH / 2));
        ctx.fill();
        ctx.fillStyle = "#FFFFFF";
        ctx.fillText(labelText, 0, 0);
      } else {
        const emojiSize = Math.round(item.size * scaleFactor);
        ctx.font = `${emojiSize}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(item.emoji, 0, 0);
      }
      ctx.restore();
    } else if (item.kind === "gif") {
      try {
        const gifImg = await loadImg(item.url);
        const sizePx = Math.round(item.size * scaleFactor);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rad);
        ctx.beginPath();
        ctx.roundRect(-sizePx / 2, -sizePx / 2, sizePx, sizePx, 16);
        ctx.clip();
        ctx.drawImage(gifImg, -sizePx / 2, -sizePx / 2, sizePx, sizePx);
        ctx.restore();
      } catch {
        // Skip cross-origin tainted GIFs safely without blocking upload.
      }
    }
  }

  const outMime = file.type === "image/png" || file.type === "image/webp" ? file.type : "image/jpeg";
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outMime, 0.9));
  if (!blob) return file;
  return new File([blob], file.name, { type: outMime });
}

export interface CropRectPct {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

/**
 * Crops and optionally rotates a File at native image resolution without losing quality.
 */
export async function cropAndRotateImageFile(
  file: File,
  srcUrl: string,
  crop: CropRectPct,
  rotationDeg = 0
): Promise<File> {
  const img = await loadImg(srcUrl);
  const nw = img.naturalWidth || img.width;
  const nh = img.naturalHeight || img.height;
  if (!nw || !nh) return file;

  const quarterTurns = ((rotationDeg % 360) + 360) % 360;
  const swapped = quarterTurns === 90 || quarterTurns === 270;
  const rotW = swapped ? nh : nw;
  const rotH = swapped ? nw : nh;

  // Step 1: render rotated image at full native resolution
  const rotCanvas = document.createElement("canvas");
  rotCanvas.width = rotW;
  rotCanvas.height = rotH;
  const rCtx = rotCanvas.getContext("2d");
  if (!rCtx) return file;
  rCtx.translate(rotW / 2, rotH / 2);
  rCtx.rotate((quarterTurns * Math.PI) / 180);
  rCtx.drawImage(img, -nw / 2, -nh / 2, nw, nh);

  // Step 2: extract cropped sub-rectangle
  const sx = Math.max(0, Math.round((crop.xPct / 100) * rotW));
  const sy = Math.max(0, Math.round((crop.yPct / 100) * rotH));
  const sw = Math.max(24, Math.min(rotW - sx, Math.round((crop.wPct / 100) * rotW)));
  const sh = Math.max(24, Math.min(rotH - sy, Math.round((crop.hPct / 100) * rotH)));

  const outCanvas = document.createElement("canvas");
  outCanvas.width = sw;
  outCanvas.height = sh;
  const oCtx = outCanvas.getContext("2d");
  if (!oCtx) return file;
  oCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  const outMime = file.type === "image/png" || file.type === "image/webp" ? file.type : "image/jpeg";
  const blob = await new Promise<Blob | null>((resolve) => outCanvas.toBlob(resolve, outMime, 0.92));
  if (!blob) return file;
  return new File([blob], file.name, { type: outMime });
}
