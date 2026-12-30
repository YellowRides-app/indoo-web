"use client";

import { useEffect, useRef } from "react";
import type { CropRectPct } from "./statusMediaRender";

type HandleKind = "move" | "nw" | "ne" | "sw" | "se";

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

const MIN_CROP_PCT = 15;

/**
 * Interactive WhatsApp-style crop frame overlaid on the rendered photo bounds.
 * Supports dragging the frame and resizing from any of the four corner handles.
 */
export function StatusCropBox({
  bounds,
  crop,
  onChange,
}: {
  bounds: { left: number; top: number; width: number; height: number };
  crop: CropRectPct;
  onChange: (next: CropRectPct) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    kind: HandleKind;
    startX: number;
    startY: number;
    orig: CropRectPct;
  } | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      const box = containerRef.current;
      if (!d || !box) return;
      const rect = box.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const dxPct = ((e.clientX - d.startX) / rect.width) * 100;
      const dyPct = ((e.clientY - d.startY) / rect.height) * 100;
      const o = d.orig;

      if (d.kind === "move") {
        onChangeRef.current({
          ...o,
          xPct: clamp(o.xPct + dxPct, 0, 100 - o.wPct),
          yPct: clamp(o.yPct + dyPct, 0, 100 - o.hPct),
        });
        return;
      }

      let left = o.xPct;
      let top = o.yPct;
      let right = o.xPct + o.wPct;
      let bottom = o.yPct + o.hPct;

      if (d.kind === "nw" || d.kind === "sw") {
        left = clamp(o.xPct + dxPct, 0, right - MIN_CROP_PCT);
      }
      if (d.kind === "ne" || d.kind === "se") {
        right = clamp(o.xPct + o.wPct + dxPct, left + MIN_CROP_PCT, 100);
      }
      if (d.kind === "nw" || d.kind === "ne") {
        top = clamp(o.yPct + dyPct, 0, bottom - MIN_CROP_PCT);
      }
      if (d.kind === "sw" || d.kind === "se") {
        bottom = clamp(o.yPct + o.hPct + dyPct, top + MIN_CROP_PCT, 100);
      }

      onChangeRef.current({
        xPct: left,
        yPct: top,
        wPct: right - left,
        hPct: bottom - top,
      });
    };

    const onUp = () => {
      dragRef.current = null;
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  const startDrag = (kind: HandleKind) => (e: React.PointerEvent) => {
    e.stopPropagation();
    dragRef.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      orig: crop,
    };
  };

  if (!bounds.width || !bounds.height) return null;

  return (
    <div
      ref={containerRef}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        left: `${bounds.left}px`,
        top: `${bounds.top}px`,
        width: `${bounds.width}px`,
        height: `${bounds.height}px`,
      }}
      className="absolute z-20 overflow-hidden"
    >
      <div
        data-testid="status-crop-frame"
        onPointerDown={startDrag("move")}
        style={{
          left: `${crop.xPct}%`,
          top: `${crop.yPct}%`,
          width: `${crop.wPct}%`,
          height: `${crop.hPct}%`,
          boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.58)",
        }}
        className="absolute cursor-move touch-none border-2 border-white"
      >
        {/* Subtle 3x3 rule-of-thirds grid */}
        <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
          {Array.from({ length: 9 }).map((_, i) => (
            <span key={i} className="border-[0.5px] border-white/25" />
          ))}
        </div>

        {/* Corner handles */}
        <button
          type="button"
          aria-label="Crop top left"
          onPointerDown={startDrag("nw")}
          className="absolute -left-2 -top-2 h-5 w-5 cursor-nwse-resize touch-none rounded-full border-2 border-white bg-[var(--primary)] shadow"
        />
        <button
          type="button"
          aria-label="Crop top right"
          onPointerDown={startDrag("ne")}
          className="absolute -right-2 -top-2 h-5 w-5 cursor-nesw-resize touch-none rounded-full border-2 border-white bg-[var(--primary)] shadow"
        />
        <button
          type="button"
          aria-label="Crop bottom left"
          onPointerDown={startDrag("sw")}
          className="absolute -bottom-2 -left-2 h-5 w-5 cursor-nesw-resize touch-none rounded-full border-2 border-white bg-[var(--primary)] shadow"
        />
        <button
          type="button"
          aria-label="Crop bottom right"
          onPointerDown={startDrag("se")}
          className="absolute -bottom-2 -right-2 h-5 w-5 cursor-nwse-resize touch-none rounded-full border-2 border-white bg-[var(--primary)] shadow"
        />
      </div>
    </div>
  );
}
