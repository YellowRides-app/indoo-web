"use client";
/* eslint-disable @next/next/no-img-element -- blob: and data: URLs are rendered dynamically during editing */

import { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Check,
  Crop,
  Film,
  Minus,
  Palette,
  PenTool,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  Smile,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { Music, Send } from "iconsax-react";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { MAX_PHOTO_MUSIC_MS, MAX_VIDEO_MUSIC_MS, musicLabel, statusApi, type SelectedMusic } from "./statusApi";
import { MusicPicker } from "./MusicPicker";
import { GifPickerSheet } from "@/components/chat/GifPickerSheet";
import { StatusMusicChip, useClipPlayer } from "./statusWidgets";
import { STATUS_FONT_STYLES, statusFontStyle } from "./statusFonts";
import {
  STATUS_FILTERS,
  buildFilterCss,
  cropAndRotateImageFile,
  renderEditedStatusImage,
  type CropRectPct,
  type DrawStroke,
  type FilterKey,
  type StatusOverlayItem,
} from "./statusMediaRender";
import { StatusCropBox } from "./StatusCropBox";

const OVERLAY_COLORS = [
  "#FFFFFF",
  "#111827",
  "#2563EB",
  "#EF4444",
  "#F59E0B",
  "#10B981",
  "#EC4899",
  "#8B5CF6",
] as const;

const BRUSH_WIDTHS = [4, 8, 14] as const;

const QUICK_EMOJIS = [
  "❤️",
  "🔥",
  "✨",
  "😍",
  "😂",
  "🎉",
  "🥳",
  "😎",
  "💯",
  "👑",
  "🌸",
  "🦋",
  "🌈",
  "🫶",
  "💫",
  "🙌",
] as const;

const BADGE_STICKERS: ReadonlyArray<{ label: string; emoji: string; bg: string }> = [
  { label: "VIBES", emoji: "✨", bg: "#2563EB" },
  { label: "MOOD", emoji: "🔥", bg: "#EC4899" },
  { label: "LOVE", emoji: "❤️", bg: "#EF4444" },
  { label: "100%", emoji: "💯", bg: "#10B981" },
  { label: "HAPPY", emoji: "😊", bg: "#F59E0B" },
  { label: "PARTY", emoji: "🎉", bg: "#7C3AED" },
];

type ActiveTool = "none" | "draw" | "stickers" | "filters" | "resize";

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

const MIN_TEXT_SIZE = 14;
const MAX_TEXT_SIZE = 64;

/**
 * Full-featured photo/video status composer: borderless direct-on-photo text
 * (`|` cursor, vertical side size slider, paint-palette color popover & Tt font
 * style), freehand draw pen, rotatable/draggable stickers & GIFs, filters,
 * image zoom/rotate, and music.
 */
export function MediaStatusComposer({
  file,
  onClose,
}: {
  file: File;
  /** `true` when the status was posted. */
  onClose: (posted: boolean) => void;
}) {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const isVideo = file.type.startsWith("video/");

  // Manage blob URLs in effects so React Strict Mode's initial cleanup never leaves a revoked URL in state.
  const [workingFile, setWorkingFile] = useState<File>(file);
  const [url, setUrl] = useState<string | null>(null);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [musicUrl, setMusicUrl] = useState<string | null>(null);

  const [caption, setCaption] = useState("");
  const [posting, setPosting] = useState(false);
  const [music, setMusic] = useState<SelectedMusic | null>(null);
  const [pickingMusic, setPickingMusic] = useState(false);
  const [pickingGif, setPickingGif] = useState(false);

  const [activeTool, setActiveTool] = useState<ActiveTool>("none");
  const [rotation, setRotation] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [cropRect, setCropRect] = useState<CropRectPct>({ xPct: 0, yPct: 0, wPct: 100, hPct: 100 });
  const [cropBounds, setCropBounds] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });
  const [filterKey, setFilterKey] = useState<FilterKey>("none");
  const [brightness, setBrightness] = useState(100);

  const [overlays, setOverlays] = useState<StatusOverlayItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [showTextColors, setShowTextColors] = useState(false);
  const [showTextEmojis, setShowTextEmojis] = useState(false);

  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const [drawColor, setDrawColor] = useState<string>(OVERLAY_COLORS[3]);
  const [drawWidth, setDrawWidth] = useState<number>(BRUSH_WIDTHS[1]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const inlineTextRef = useRef<HTMLTextAreaElement | null>(null);
  const sizeTrackRef = useRef<HTMLDivElement | null>(null);
  const draggingSizeRef = useRef(false);

  const dragOverlayRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origXPct: number;
    origYPct: number;
    moved: boolean;
  } | null>(null);

  const rotateOverlayRef = useRef<{
    id: string;
    cx: number;
    cy: number;
    startAngle: number;
    origRotation: number;
    moved: boolean;
  } | null>(null);

  const dragImageRef = useRef<{
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
  } | null>(null);

  const activeStrokeIdRef = useRef<string | null>(null);
  const editingTextIdRef = useRef<string | null>(null);
  editingTextIdRef.current = editingTextId;
  const activeToolRef = useRef<ActiveTool>(activeTool);
  activeToolRef.current = activeTool;
  const cropModifiedRef = useRef(false);
  cropModifiedRef.current =
    cropRect.xPct > 0.5 || cropRect.yPct > 0.5 || cropRect.wPct < 99.5 || cropRect.hPct < 99.5;
  const applyCropRef = useRef<() => void>(() => undefined);

  const clip = useClipPlayer();

  useEffect(() => {
    setWorkingFile(file);
  }, [file]);

  useEffect(() => {
    setFallbackUrl(null);
    setPreviewFailed(false);
    const next = URL.createObjectURL(workingFile);
    setUrl(next);
    return () => {
      URL.revokeObjectURL(next);
    };
  }, [workingFile]);

  const measureCropBounds = useCallback(() => {
    const stage = stageRef.current;
    const img = imgRef.current;
    if (!stage) return;
    const sRect = stage.getBoundingClientRect();
    if (sRect.width && sRect.height) {
      setStageSize((cur) =>
        Math.abs(cur.w - sRect.width) < 1 && Math.abs(cur.h - sRect.height) < 1
          ? cur
          : { w: sRect.width, h: sRect.height }
      );
    }
    if (!img) return;
    const iRect = img.getBoundingClientRect();
    if (!sRect.width || !sRect.height || !iRect.width || !iRect.height) return;
    const left = Math.max(0, iRect.left - sRect.left);
    const top = Math.max(0, iRect.top - sRect.top);
    const right = Math.min(sRect.width, iRect.right - sRect.left);
    const bottom = Math.min(sRect.height, iRect.bottom - sRect.top);
    setCropBounds({
      left,
      top,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
    });
  }, []);

  useEffect(() => {
    if (isVideo) return;
    const id = window.requestAnimationFrame(measureCropBounds);
    window.addEventListener("resize", measureCropBounds);
    return () => {
      window.cancelAnimationFrame(id);
      window.removeEventListener("resize", measureCropBounds);
    };
  }, [activeTool, isVideo, rotation, zoom, pan, url, fallbackUrl, measureCropBounds]);

  useEffect(() => {
    if (!music) {
      setMusicUrl(null);
      return;
    }
    if (music.file) {
      const next = URL.createObjectURL(music.file);
      setMusicUrl(next);
      return () => {
        URL.revokeObjectURL(next);
      };
    }
    setMusicUrl(music.remoteUrl ?? null);
  }, [music]);

  useEffect(() => {
    if (!music || !musicUrl || pickingMusic) {
      if (!music) clip.stop();
      else clip.pause();
      return;
    }
    clip.play(musicUrl, music.startMs, music.durationMs);
  }, [music, musicUrl, pickingMusic, clip]);

  useEffect(() => {
    if (!editingTextId) {
      setShowTextColors(false);
      setShowTextEmojis(false);
      return;
    }
    const id = window.setTimeout(() => inlineTextRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [editingTextId]);

  // Smooth window-level pointer drag, rotate, draw, and vertical size slider tracking
  useEffect(() => {
    const applySizeFromClientY = (clientY: number) => {
      const track = sizeTrackRef.current;
      const targetId = editingTextIdRef.current;
      if (!track || !targetId) return;
      const rect = track.getBoundingClientRect();
      if (!rect.height) return;
      const pct = clamp((rect.bottom - clientY) / rect.height, 0, 1);
      const nextSize = Math.round(MIN_TEXT_SIZE + pct * (MAX_TEXT_SIZE - MIN_TEXT_SIZE));
      setOverlays((prev) =>
        prev.map((o) => (o.id === targetId && o.kind === "text" ? { ...o, fontSize: nextSize } : o))
      );
    };

    const onMove = (e: PointerEvent) => {
      if (draggingSizeRef.current) {
        applySizeFromClientY(e.clientY);
        return;
      }

      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      if (activeStrokeIdRef.current) {
        const strokeId = activeStrokeIdRef.current;
        const xPct = clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100);
        const yPct = clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100);
        setStrokes((prev) =>
          prev.map((s) => (s.id === strokeId ? { ...s, points: [...s.points, { xPct, yPct }] } : s))
        );
        return;
      }

      if (rotateOverlayRef.current) {
        const r = rotateOverlayRef.current;
        const angle = (Math.atan2(e.clientY - r.cy, e.clientX - r.cx) * 180) / Math.PI;
        const delta = angle - r.startAngle;
        if (Math.abs(delta) >= 2) r.moved = true;
        const nextDeg = Math.round(r.origRotation + delta);
        setOverlays((prev) => prev.map((o) => (o.id === r.id ? { ...o, rotation: nextDeg } : o)));
        return;
      }

      if (dragOverlayRef.current) {
        const d = dragOverlayRef.current;
        const dx = e.clientX - d.startX;
        const dy = e.clientY - d.startY;
        if (!d.moved && Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
        d.moved = true;
        const nextX = clamp(d.origXPct + (dx / rect.width) * 100, 8, 92);
        const nextY = clamp(d.origYPct + (dy / rect.height) * 100, 8, 92);
        setOverlays((prev) => prev.map((o) => (o.id === d.id ? { ...o, xPct: nextX, yPct: nextY } : o)));
        return;
      }

      if (dragImageRef.current) {
        const d = dragImageRef.current;
        const dx = e.clientX - d.startX;
        const dy = e.clientY - d.startY;
        if (!d.moved && Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
        d.moved = true;
        setPan({
          x: clamp(d.origPanX + dx, -280, 280),
          y: clamp(d.origPanY + dy, -280, 280),
        });
      }
    };

    const onUp = () => {
      if (draggingSizeRef.current) {
        draggingSizeRef.current = false;
        inlineTextRef.current?.focus();
      }
      if (dragImageRef.current && !dragImageRef.current.moved) {
        if (activeToolRef.current === "resize") {
          if (cropModifiedRef.current) applyCropRef.current();
          else setActiveTool("none");
        } else if (activeToolRef.current === "filters" || activeToolRef.current === "stickers") {
          setActiveTool("none");
        }
      }
      if (rotateOverlayRef.current && !rotateOverlayRef.current.moved) {
        const targetId = rotateOverlayRef.current.id;
        setOverlays((prev) =>
          prev.map((o) => (o.id === targetId ? { ...o, rotation: (o.rotation || 0) + 15 } : o))
        );
      }
      activeStrokeIdRef.current = null;
      rotateOverlayRef.current = null;
      dragOverlayRef.current = null;
      dragImageRef.current = null;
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

  const activeUrl = fallbackUrl ?? url;
  const filterCss = buildFilterCss(filterKey, brightness);
  const hasEdits =
    workingFile !== file ||
    rotation !== 0 ||
    Math.abs(zoom - 1) > 0.01 ||
    Math.abs(pan.x) > 1 ||
    Math.abs(pan.y) > 1 ||
    filterKey !== "none" ||
    brightness !== 100 ||
    overlays.length > 0 ||
    strokes.length > 0;

  const selectedOverlay = overlays.find((o) => o.id === selectedId) ?? null;
  const editingTextItem =
    editingTextId
      ? (overlays.find((o): o is Extract<StatusOverlayItem, { kind: "text" }> => o.id === editingTextId && o.kind === "text") ?? null)
      : null;

  const handleImageError = () => {
    if (!fallbackUrl) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") setFallbackUrl(reader.result);
        else setPreviewFailed(true);
      };
      reader.onerror = () => setPreviewFailed(true);
      reader.readAsDataURL(workingFile);
    } else {
      setPreviewFailed(true);
    }
  };

  const applyCropAndRotate = async () => {
    const dirtyCrop =
      cropRect.xPct > 0.5 || cropRect.yPct > 0.5 || cropRect.wPct < 99.5 || cropRect.hPct < 99.5;
    if (!dirtyCrop || !activeUrl) {
      setActiveTool("none");
      return;
    }
    const cropped = await cropAndRotateImageFile(workingFile, activeUrl, cropRect, rotation).catch(
      () => workingFile
    );
    setWorkingFile(cropped);
    setRotation(0);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setCropRect({ xPct: 0, yPct: 0, wPct: 100, hPct: 100 });
    setActiveTool("none");
  };
  applyCropRef.current = () => {
    void applyCropAndRotate();
  };

  const applyAspectPreset = (ratio: number | null) => {
    if (!ratio || !cropBounds.width || !cropBounds.height) {
      setCropRect({ xPct: 0, yPct: 0, wPct: 100, hPct: 100 });
      return;
    }
    const boundsRatio = cropBounds.width / cropBounds.height;
    let wPct = 100;
    let hPct = 100;
    if (boundsRatio > ratio) {
      wPct = clamp((ratio / boundsRatio) * 100, 20, 100);
    } else {
      hPct = clamp((boundsRatio / ratio) * 100, 20, 100);
    }
    setCropRect({
      xPct: (100 - wPct) / 2,
      yPct: (100 - hPct) / 2,
      wPct,
      hPct,
    });
  };

  const commitInlineText = (targetId = editingTextId) => {
    if (!targetId) return;
    setOverlays((prev) => prev.filter((o) => o.id !== targetId || o.kind !== "text" || o.text.trim().length > 0));
    setEditingTextId(null);
    setShowTextColors(false);
    setShowTextEmojis(false);
  };

  const startInlineText = () => {
    if (editingTextId) {
      commitInlineText(editingTextId);
    }
    setActiveTool("none");
    const id = `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setOverlays((prev) => [
      ...prev,
      {
        id,
        kind: "text",
        text: "",
        xPct: 50,
        yPct: 48,
        fontSize: 28,
        rotation: 0,
        color: OVERLAY_COLORS[0],
        fontStyle: "DEFAULT",
        boxStyle: "clean",
      },
    ]);
    setSelectedId(id);
    setEditingTextId(id);
  };

  const updateEditingText = (patch: Partial<Extract<StatusOverlayItem, { kind: "text" }>>) => {
    if (!editingTextId) return;
    setOverlays((prev) =>
      prev.map((o) => (o.id === editingTextId && o.kind === "text" ? { ...o, ...patch } : o))
    );
  };

  const appendEmojiToEditingText = (emoji: string) => {
    if (!editingTextItem) return;
    updateEditingText({ text: `${editingTextItem.text}${emoji}` });
    inlineTextRef.current?.focus();
  };

  const addEmojiSticker = (emoji: string) => {
    const id = `stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setOverlays((prev) => [
      ...prev,
      { id, kind: "sticker", emoji, xPct: 50, yPct: 46, size: 52, rotation: 0 },
    ]);
    setSelectedId(id);
    setActiveTool("none");
  };

  const addBadgeSticker = (badge: { label: string; emoji: string; bg: string }) => {
    const id = `bdg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setOverlays((prev) => [
      ...prev,
      { id, kind: "sticker", label: badge.label, emoji: badge.emoji, bg: badge.bg, xPct: 50, yPct: 46, size: 42, rotation: 0 },
    ]);
    setSelectedId(id);
    setActiveTool("none");
  };

  const addGifOverlay = (gifUrl: string) => {
    const id = `gif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setOverlays((prev) => [
      ...prev,
      { id, kind: "gif", url: gifUrl, xPct: 50, yPct: 48, size: 120, rotation: 0 },
    ]);
    setSelectedId(id);
  };

  const removeOverlay = (id: string) => {
    setOverlays((prev) => prev.filter((o) => o.id !== id));
    if (selectedId === id) setSelectedId(null);
    if (editingTextId === id) setEditingTextId(null);
  };

  const resizeSelected = (deltaOrExact: number, exact = false) => {
    if (!selectedId) return;
    setOverlays((prev) =>
      prev.map((o) => {
        if (o.id !== selectedId) return o;
        if (o.kind === "text") {
          const next = exact ? deltaOrExact : o.fontSize + deltaOrExact;
          return { ...o, fontSize: clamp(next, MIN_TEXT_SIZE, MAX_TEXT_SIZE) };
        }
        if (o.kind === "sticker") {
          const next = exact ? deltaOrExact : o.size + deltaOrExact;
          return { ...o, size: clamp(next, 24, 110) };
        }
        const next = exact ? deltaOrExact : o.size + deltaOrExact;
        return { ...o, size: clamp(next, 64, 240) };
      })
    );
  };

  const rotateSelected = (deltaDeg: number) => {
    if (!selectedId) return;
    setOverlays((prev) =>
      prev.map((o) => (o.id === selectedId ? { ...o, rotation: (o.rotation || 0) + deltaDeg } : o))
    );
  };

  const onOverlayPointerDown = (e: React.PointerEvent, item: StatusOverlayItem) => {
    if (activeTool === "draw" || editingTextId === item.id) return;
    e.stopPropagation();
    if (editingTextId && editingTextId !== item.id) {
      commitInlineText(editingTextId);
    }
    setSelectedId(item.id);
    dragOverlayRef.current = {
      id: item.id,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: item.xPct,
      origYPct: item.yPct,
      moved: false,
    };
  };

  const onRotateHandleDown = (e: React.PointerEvent, item: StatusOverlayItem) => {
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const cx = rect.left + (item.xPct / 100) * rect.width;
    const cy = rect.top + (item.yPct / 100) * rect.height;
    const startAngle = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
    rotateOverlayRef.current = {
      id: item.id,
      cx,
      cy,
      startAngle,
      origRotation: item.rotation || 0,
      moved: false,
    };
  };

  const onStagePointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (editingTextId) {
      commitInlineText(editingTextId);
    }
    setSelectedId(null);

    if (activeTool === "stickers" || activeTool === "filters") {
      setActiveTool("none");
    }

    if (activeTool === "draw" && !isVideo) {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const xPct = clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100);
      const yPct = clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100);
      const id = `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      activeStrokeIdRef.current = id;
      setStrokes((prev) => [...prev, { id, color: drawColor, width: drawWidth, points: [{ xPct, yPct }] }]);
      return;
    }

    if (isVideo) {
      if (activeTool === "resize") setActiveTool("none");
      return;
    }
    dragImageRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
      moved: false,
    };
  };

  const onSizeSliderPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    draggingSizeRef.current = true;
    const track = sizeTrackRef.current;
    if (!track || !editingTextId) return;
    const rect = track.getBoundingClientRect();
    if (!rect.height) return;
    const pct = clamp((rect.bottom - e.clientY) / rect.height, 0, 1);
    const nextSize = Math.round(MIN_TEXT_SIZE + pct * (MAX_TEXT_SIZE - MIN_TEXT_SIZE));
    updateEditingText({ fontSize: nextSize });
  };

  const resetAllEdits = () => {
    setWorkingFile(file);
    setRotation(0);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setCropRect({ xPct: 0, yPct: 0, wPct: 100, hPct: 100 });
    setFilterKey("none");
    setBrightness(100);
    setOverlays([]);
    setStrokes([]);
    setSelectedId(null);
    setEditingTextId(null);
    setActiveTool("none");
  };

  const post = async () => {
    if (posting) return;
    const cleanOverlays = overlays.filter((o) => o.kind !== "text" || o.text.trim().length > 0);
    setPosting(true);
    try {
      let fileToUpload = workingFile;
      if (!isVideo && activeUrl && cropModifiedRef.current) {
        fileToUpload = await cropAndRotateImageFile(workingFile, activeUrl, cropRect, rotation).catch(
          () => workingFile
        );
      }
      const postUrl = fileToUpload === workingFile ? activeUrl : URL.createObjectURL(fileToUpload);
      const editsExist =
        rotation !== 0 ||
        Math.abs(zoom - 1) > 0.01 ||
        Math.abs(pan.x) > 1 ||
        Math.abs(pan.y) > 1 ||
        filterKey !== "none" ||
        brightness !== 100 ||
        cleanOverlays.length > 0 ||
        strokes.length > 0;

      if (!isVideo && postUrl && editsExist && fileToUpload === workingFile) {
        const rect = stageRef.current?.getBoundingClientRect();
        fileToUpload = await renderEditedStatusImage(workingFile, postUrl, {
          stageWidth: rect?.width ?? 560,
          stageHeight: rect?.height ?? 720,
          rotation,
          zoom,
          panX: pan.x,
          panY: pan.y,
          filterCss,
          overlays: cleanOverlays,
          strokes,
        }).catch(() => workingFile);
      } else if (!isVideo && postUrl && fileToUpload !== workingFile) {
        const needsExtra =
          filterKey !== "none" || brightness !== 100 || cleanOverlays.length > 0 || strokes.length > 0;
        if (needsExtra) {
          const rect = stageRef.current?.getBoundingClientRect();
          fileToUpload = await renderEditedStatusImage(fileToUpload, postUrl, {
            stageWidth: rect?.width ?? 560,
            stageHeight: rect?.height ?? 720,
            rotation: 0,
            zoom: 1,
            panX: 0,
            panY: 0,
            filterCss,
            overlays: cleanOverlays,
            strokes,
          }).catch(() => fileToUpload);
        }
        URL.revokeObjectURL(postUrl);
      }
      await statusApi.createMedia(fileToUpload, caption, music);
      clip.stop();
      onClose(true);
    } catch {
      setPosting(false);
      showToast(t("status_status_could_not_be_posted"));
    }
  };

  const toolBtn =
    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/30 bg-zinc-900/90 text-white backdrop-blur-md transition hover:bg-zinc-800 disabled:opacity-40 sm:h-10 sm:w-10";

  const editingSizePct = editingTextItem
    ? ((editingTextItem.fontSize - MIN_TEXT_SIZE) / (MAX_TEXT_SIZE - MIN_TEXT_SIZE)) * 100
    : 30;

  return (
    <Dialog.Root open onOpenChange={(o) => !o && !posting && onClose(false)}>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          onPointerDown={() => {
            if (editingTextId) commitInlineText(editingTextId);
            setSelectedId(null);
            if (activeTool === "resize") {
              if (cropModifiedRef.current) void applyCropAndRotate();
              else setActiveTool("none");
            } else if (activeTool === "stickers" || activeTool === "filters") {
              setActiveTool("none");
            }
          }}
          onEscapeKeyDown={(e) => {
            if (editingTextId) {
              e.preventDefault();
              commitInlineText(editingTextId);
            } else if (activeTool !== "none") {
              e.preventDefault();
              setActiveTool("none");
            }
          }}
          className="fixed inset-0 z-[60] bg-black text-white outline-none"
        >
          <Dialog.Title className="sr-only">{t("status_add_a_caption")}</Dialog.Title>

          {/* Media + Interactive Canvas Stage */}
          <div
            ref={stageRef}
            onPointerDown={onStagePointerDown}
            onWheel={(e) => {
              if (isVideo || activeTool === "draw") return;
              const delta = e.deltaY < 0 ? 0.08 : -0.08;
              setZoom((z) => clamp(Number((z + delta).toFixed(2)), 0.5, 2.5));
            }}
            className={`absolute inset-x-3 bottom-[88px] top-[64px] mx-auto flex max-w-[600px] touch-none select-none items-center justify-center overflow-hidden rounded-2xl bg-[#0B0F17] ${
              activeTool === "draw" && !isVideo ? "cursor-crosshair" : ""
            }`}
          >
            {!activeUrl && !previewFailed ? (
              <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            ) : previewFailed ? (
              <div className="max-w-xs rounded-2xl border border-white/15 bg-white/10 px-6 py-5 text-center">
                <p className="text-[15px] font-semibold">Preview unavailable</p>
                <p className="mt-1 text-[13px] text-white/70">{file.name}</p>
              </div>
            ) : isVideo ? (
              <video
                src={activeUrl ?? undefined}
                autoPlay
                loop
                playsInline
                controls
                muted={Boolean(music)}
                onError={() => setPreviewFailed(true)}
                className="max-h-full max-w-full rounded-xl object-contain"
              />
            ) : (
              <img
                ref={imgRef}
                src={activeUrl ?? undefined}
                alt={file.name}
                draggable={false}
                onLoad={measureCropBounds}
                onError={handleImageError}
                className="pointer-events-none object-contain transition-[filter] duration-150"
                style={{
                  maxWidth: rotation % 180 !== 0 && stageSize.h ? `${stageSize.h}px` : "100%",
                  maxHeight: rotation % 180 !== 0 && stageSize.w ? `${stageSize.w}px` : "100%",
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                  filter: filterCss,
                }}
              />
            )}

            {/* Interactive Crop Box */}
            {activeTool === "resize" && !isVideo && (
              <StatusCropBox bounds={cropBounds} crop={cropRect} onChange={setCropRect} />
            )}

            {/* Freehand Draw SVG layer */}
            {strokes.length > 0 && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 z-[5] h-full w-full"
              >
                {strokes.map((stroke) => {
                  if (stroke.points.length === 0) return null;
                  if (stroke.points.length === 1) {
                    const p = stroke.points[0];
                    return (
                      <circle
                        key={stroke.id}
                        cx={p.xPct}
                        cy={p.yPct}
                        r={Math.max(0.5, stroke.width * 0.12)}
                        fill={stroke.color}
                      />
                    );
                  }
                  const d = stroke.points
                    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.xPct.toFixed(2)} ${p.yPct.toFixed(2)}`)
                    .join(" ");
                  return (
                    <path
                      key={stroke.id}
                      d={d}
                      fill="none"
                      stroke={stroke.color}
                      strokeWidth={stroke.width}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                })}
              </svg>
            )}

            {/* Left-side vertical text size slider (Instagram/WhatsApp Stories style) */}
            {editingTextItem && (
              <div
                onPointerDown={onSizeSliderPointerDown}
                onClick={(e) => e.stopPropagation()}
                role="slider"
                aria-label="Text size"
                aria-valuemin={MIN_TEXT_SIZE}
                aria-valuemax={MAX_TEXT_SIZE}
                aria-valuenow={editingTextItem.fontSize}
                className="absolute left-3 top-1/2 z-30 flex h-48 w-8 -translate-y-1/2 cursor-ns-resize touch-none items-center justify-center"
              >
                <div
                  ref={sizeTrackRef}
                  className="relative h-full w-[4px] rounded-full bg-white/35 backdrop-blur-sm"
                >
                  <div
                    className="absolute bottom-0 left-0 right-0 rounded-full bg-white/90"
                    style={{ height: `${editingSizePct}%` }}
                  />
                  <div
                    data-testid="text-size-ball"
                    className="absolute left-1/2 h-5 w-5 -translate-x-1/2 translate-y-1/2 rounded-full border border-black/20 bg-white shadow-lg"
                    style={{ bottom: `${editingSizePct}%` }}
                  />
                </div>
              </div>
            )}

            {/* Draggable, Rotatable & Borderless Inline-Editable Overlays */}
            {overlays.map((item) => {
              const selected = item.id === selectedId && activeTool !== "draw";
              const isInlineEditing = item.id === editingTextId;
              return (
                <div
                  key={item.id}
                  data-overlay-id={item.id}
                  onPointerDown={(e) => onOverlayPointerDown(e, item)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (item.kind === "text" && activeTool !== "draw") {
                      setSelectedId(item.id);
                      setEditingTextId(item.id);
                    }
                  }}
                  style={{
                    left: `${item.xPct}%`,
                    top: `${item.yPct}%`,
                    transform: `translate(-50%, -50%) rotate(${item.rotation || 0}deg)`,
                  }}
                  className={`absolute z-10 select-none ${
                    isInlineEditing
                      ? "cursor-text"
                      : activeTool === "draw"
                        ? "pointer-events-none"
                        : "cursor-grab active:cursor-grabbing"
                  } ${
                    selected && !isInlineEditing
                      ? "rounded-2xl ring-2 ring-white ring-offset-2 ring-offset-black/40"
                      : ""
                  }`}
                >
                  {selected && !isInlineEditing && (
                    <>
                      <button
                        type="button"
                        aria-label="Remove item"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          removeOverlay(item.id);
                        }}
                        className="absolute -right-3 -top-3 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-white shadow-md hover:bg-red-500"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Drag to rotate item"
                        title="Drag to rotate"
                        onPointerDown={(e) => onRotateHandleDown(e, item)}
                        className="absolute -bottom-8 left-1/2 z-20 flex h-6 w-6 -translate-x-1/2 cursor-grab items-center justify-center rounded-full border border-white/40 bg-zinc-900/90 text-white shadow-md active:cursor-grabbing"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}

                  {item.kind === "text" ? (
                    isInlineEditing ? (
                      <div onPointerDown={(e) => e.stopPropagation()} className="min-w-[120px] max-w-[300px]">
                        <textarea
                          ref={inlineTextRef}
                          autoFocus
                          aria-label="Status text"
                          value={item.text}
                          rows={Math.min(6, Math.max(1, item.text.split("\n").length))}
                          onChange={(e) => updateEditingText({ text: e.target.value })}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key === "Enter")) {
                              e.preventDefault();
                              commitInlineText(item.id);
                            }
                          }}
                          className="w-full resize-none border-0 bg-transparent text-center caret-white outline-none"
                          style={{
                            ...statusFontStyle(item.fontStyle, item.fontSize),
                            color: item.color,
                          }}
                        />
                      </div>
                    ) : (
                      <div
                        className="max-w-[300px] whitespace-pre-wrap break-words px-1 text-center"
                        style={{
                          ...statusFontStyle(item.fontStyle, item.fontSize),
                          color: item.color,
                        }}
                      >
                        {item.text}
                      </div>
                    )
                  ) : item.kind === "sticker" ? (
                    item.label ? (
                      <div
                        className="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-extrabold text-white shadow-lg"
                        style={{
                          backgroundColor: item.bg || "#2563EB",
                          fontSize: `${Math.round(item.size * 0.44)}px`,
                        }}
                      >
                        <span>{item.label}</span>
                        <span>{item.emoji}</span>
                      </div>
                    ) : (
                      <span className="leading-none" style={{ fontSize: `${item.size}px` }}>
                        {item.emoji}
                      </span>
                    )
                  ) : (
                    <img
                      src={item.url}
                      alt="GIF sticker"
                      draggable={false}
                      className="pointer-events-none rounded-xl object-contain shadow-lg"
                      style={{ width: `${item.size}px`, height: `${item.size}px` }}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Top toolbar */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute inset-x-3 top-3 z-30 flex flex-wrap items-center justify-between gap-2 pr-12 sm:inset-x-5 sm:pr-14"
          >
            <button
              type="button"
              aria-label={t("common_close", undefined, "Close")}
              disabled={posting}
              onClick={() => onClose(false)}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-zinc-900/90 text-white backdrop-blur-md hover:bg-zinc-800 sm:h-10 sm:w-10"
            >
              <X className="h-5 w-5" />
            </button>

            {/* Focused minimal Text toolbar when typing inline */}
            {editingTextItem ? (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="relative flex items-center gap-2"
              >
                <button
                  type="button"
                  aria-label="Text color palette"
                  onClick={() => {
                    setShowTextColors((v) => !v);
                    setShowTextEmojis(false);
                    inlineTextRef.current?.focus();
                  }}
                  className={`flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md transition sm:h-10 sm:w-10 ${
                    showTextColors ? "border-white bg-white/25" : "border-white/30 bg-zinc-900/90 hover:bg-zinc-800"
                  }`}
                >
                  <Palette className="h-4 w-4" style={{ color: editingTextItem.color }} />
                </button>
                <button
                  type="button"
                  aria-label="Cycle text style"
                  onClick={() => {
                    const idx = STATUS_FONT_STYLES.indexOf(editingTextItem.fontStyle as (typeof STATUS_FONT_STYLES)[number]);
                    const nextFont = STATUS_FONT_STYLES[(idx + 1) % STATUS_FONT_STYLES.length];
                    updateEditingText({ fontStyle: nextFont });
                    inlineTextRef.current?.focus();
                  }}
                  className="flex h-9 w-10 items-center justify-center rounded-full border border-white/30 bg-zinc-900/90 text-[15px] font-bold text-white backdrop-blur-md hover:bg-zinc-800 sm:h-10"
                  style={{ fontFamily: statusFontStyle(editingTextItem.fontStyle, 15).fontFamily }}
                >
                  Tt
                </button>
                <button
                  type="button"
                  aria-label="Text emojis"
                  onClick={() => {
                    setShowTextEmojis((v) => !v);
                    setShowTextColors(false);
                    inlineTextRef.current?.focus();
                  }}
                  className={`flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md transition sm:h-10 sm:w-10 ${
                    showTextEmojis ? "border-white bg-white/25" : "border-white/30 bg-zinc-900/90 hover:bg-zinc-800"
                  }`}
                >
                  <Smile className="h-4 w-4 text-white" />
                </button>
                <button
                  type="button"
                  aria-label="Finish text"
                  title="Done"
                  onClick={() => commitInlineText(editingTextItem.id)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--primary)] text-white shadow-md hover:bg-[var(--primary-dark)] sm:h-10 sm:w-10"
                >
                  <Check className="h-4 w-4" />
                </button>

                {/* Color swatches inside Paint Palette popover */}
                {showTextColors && (
                  <div className="absolute right-0 top-12 z-30 flex items-center gap-1.5 rounded-full border border-white/25 bg-zinc-900/95 px-2.5 py-1.5 shadow-xl backdrop-blur-lg">
                    {OVERLAY_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Color ${c}`}
                        onClick={() => {
                          updateEditingText({ color: c });
                          setShowTextColors(false);
                          inlineTextRef.current?.focus();
                        }}
                        className={`h-6 w-6 rounded-full border-2 transition ${
                          editingTextItem.color === c ? "scale-110 border-white ring-2 ring-white/40" : "border-white/35"
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                )}

                {/* Emoji quick-insert strip */}
                {showTextEmojis && (
                  <div className="absolute right-0 top-12 z-30 grid w-[240px] grid-cols-8 gap-1 rounded-2xl border border-white/25 bg-zinc-900/95 p-2 shadow-xl backdrop-blur-lg">
                    {QUICK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => appendEmojiToEditingText(emoji)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-[18px] hover:bg-white/15"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {!isVideo && (
                  <>
                    <button
                      type="button"
                      aria-label="Add text overlay"
                      title="Text"
                      disabled={posting}
                      onClick={startInlineText}
                      className={toolBtn}
                    >
                      <Type className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Draw on photo"
                      title="Draw"
                      disabled={posting}
                      onClick={() => {
                        setSelectedId(null);
                        setActiveTool((cur) => (cur === "draw" ? "none" : "draw"));
                      }}
                      className={`${toolBtn} ${activeTool === "draw" ? "border-white bg-white/25" : ""}`}
                    >
                      <PenTool className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Stickers"
                      title="Stickers"
                      disabled={posting}
                      onClick={() => setActiveTool((cur) => (cur === "stickers" ? "none" : "stickers"))}
                      className={`${toolBtn} ${activeTool === "stickers" ? "border-white bg-white/25" : ""}`}
                    >
                      <Smile className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Add GIF"
                      title="GIF"
                      disabled={posting}
                      onClick={() => setPickingGif(true)}
                      className={toolBtn}
                    >
                      <Film className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Filters"
                      title="Filters"
                      disabled={posting}
                      onClick={() => setActiveTool((cur) => (cur === "filters" ? "none" : "filters"))}
                      className={`${toolBtn} ${filterKey !== "none" || activeTool === "filters" ? "border-white bg-white/25" : ""}`}
                    >
                      <Sparkles className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Crop and rotate image"
                      title="Crop & Rotate"
                      disabled={posting}
                      onClick={() => {
                        if (activeTool === "resize") {
                          if (cropModifiedRef.current) void applyCropAndRotate();
                          else setActiveTool("none");
                        } else {
                          setCropRect({ xPct: 0, yPct: 0, wPct: 100, hPct: 100 });
                          setActiveTool("resize");
                        }
                      }}
                      className={`${toolBtn} ${activeTool === "resize" || zoom !== 1 || rotation !== 0 || workingFile !== file ? "border-white bg-white/25" : ""}`}
                    >
                      <Crop className="h-4 w-4" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  aria-label={t("status_music_add")}
                  title={t("status_music_add")}
                  disabled={posting}
                  onClick={() => setPickingMusic(true)}
                  className={`${toolBtn} ${music ? "border-white bg-white/25" : ""}`}
                >
                  <Music size={17} color="#fff" />
                </button>

                {hasEdits && (
                  <button
                    type="button"
                    aria-label="Reset edits"
                    title="Reset"
                    disabled={posting}
                    onClick={resetAllEdits}
                    className={toolBtn}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Music chip */}
          {music && activeTool === "none" && !editingTextId && (
            <div className="absolute inset-x-12 top-[60px] z-20 flex justify-center">
              <StatusMusicChip
                label={musicLabel(music)}
                onTap={posting ? undefined : () => setPickingMusic(true)}
                onRemove={posting ? undefined : () => setMusic(null)}
              />
            </div>
          )}

          {/* DRAW PEN BAR */}
          {activeTool === "draw" && !isVideo && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute inset-x-3 bottom-[86px] z-30 mx-auto flex max-w-[560px] flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/25 bg-zinc-900/95 px-3 py-2 shadow-xl backdrop-blur-lg"
            >
              <div className="flex items-center gap-1.5">
                {OVERLAY_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Draw color ${c}`}
                    onClick={() => setDrawColor(c)}
                    className={`h-6 w-6 rounded-full border-2 transition ${
                      drawColor === c ? "scale-115 border-white ring-2 ring-white/40" : "border-white/35"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                {BRUSH_WIDTHS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    aria-label={`Brush size ${w}`}
                    onClick={() => setDrawWidth(w)}
                    className={`flex h-7 w-7 items-center justify-center rounded-full border ${
                      drawWidth === w ? "border-white bg-white/25" : "border-white/20 bg-white/10"
                    }`}
                  >
                    <span
                      className="rounded-full bg-white"
                      style={{ width: `${Math.max(4, w)}px`, height: `${Math.max(4, w)}px` }}
                    />
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Undo drawing"
                  disabled={strokes.length === 0}
                  onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-35"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Clear drawing"
                  disabled={strokes.length === 0}
                  onClick={() => setStrokes([])}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-red-600/85 text-white hover:bg-red-500 disabled:opacity-35"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Finish drawing"
                  title="Done"
                  onClick={() => setActiveTool("none")}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--primary)] text-white hover:bg-[var(--primary-dark)]"
                >
                  <Check className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Selected overlay quick bar (when not typing) */}
          {selectedOverlay && !editingTextId && activeTool === "none" && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute inset-x-3 bottom-[86px] z-20 mx-auto flex w-fit items-center gap-1.5 rounded-full border border-white/25 bg-zinc-900/95 px-2.5 py-1.5 backdrop-blur-md"
            >
              <button
                type="button"
                aria-label="Decrease size"
                title="Smaller"
                onClick={() => resizeSelected(selectedOverlay.kind === "gif" ? -16 : -4)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <input
                type="range"
                aria-label="Item size"
                min={selectedOverlay.kind === "text" ? MIN_TEXT_SIZE : selectedOverlay.kind === "sticker" ? 24 : 64}
                max={selectedOverlay.kind === "text" ? MAX_TEXT_SIZE : selectedOverlay.kind === "sticker" ? 110 : 240}
                value={selectedOverlay.kind === "text" ? selectedOverlay.fontSize : selectedOverlay.size}
                onChange={(e) => resizeSelected(Number(e.target.value), true)}
                className="w-20 accent-white sm:w-24"
              />
              <button
                type="button"
                aria-label="Increase size"
                title="Larger"
                onClick={() => resizeSelected(selectedOverlay.kind === "gif" ? 16 : 4)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Rotate selected item"
                title="Rotate +15°"
                onClick={() => rotateSelected(15)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              {selectedOverlay.kind === "text" && (
                <button
                  type="button"
                  aria-label="Edit text"
                  title="Edit text"
                  onClick={() => setEditingTextId(selectedOverlay.id)}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                aria-label="Delete selected item"
                title="Delete"
                onClick={() => removeOverlay(selectedOverlay.id)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-red-600/90 text-white hover:bg-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* STICKERS PANEL */}
          {activeTool === "stickers" && !isVideo && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute inset-x-3 top-[64px] z-30 mx-auto max-w-[460px] rounded-2xl border border-white/20 bg-zinc-900/95 p-3.5 shadow-2xl backdrop-blur-lg"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[13px] font-semibold">Stickers & Emojis</span>
                <button
                  type="button"
                  onClick={() => setActiveTool("none")}
                  className="text-[12px] text-white/75 hover:text-white"
                >
                  Close
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {BADGE_STICKERS.map((b) => (
                  <button
                    key={b.label}
                    type="button"
                    onClick={() => addBadgeSticker(b)}
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-extrabold text-white transition hover:scale-105"
                    style={{ backgroundColor: b.bg }}
                  >
                    <span>{b.label}</span>
                    <span>{b.emoji}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-8 gap-1">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => addEmojiSticker(emoji)}
                    className="flex h-10 items-center justify-center rounded-xl text-[24px] transition hover:scale-110 hover:bg-white/15"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* FILTERS & BRIGHTNESS PANEL */}
          {activeTool === "filters" && !isVideo && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute inset-x-3 top-[64px] z-30 mx-auto max-w-[540px] rounded-2xl border border-white/20 bg-zinc-900/95 p-3 shadow-2xl backdrop-blur-lg"
            >
              <div className="flex gap-2 overflow-x-auto pb-1">
                {STATUS_FILTERS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setFilterKey(f.key)}
                    className={`flex shrink-0 flex-col items-center gap-1 rounded-xl p-1 transition ${
                      filterKey === f.key ? "bg-white/20 ring-2 ring-white" : "hover:bg-white/10"
                    }`}
                  >
                    <div className="h-12 w-12 overflow-hidden rounded-lg bg-white/10">
                      {activeUrl && (
                        <img
                          src={activeUrl}
                          alt={f.label}
                          className="h-full w-full object-cover"
                          style={{ filter: f.css }}
                        />
                      )}
                    </div>
                    <span className="text-[11px] font-medium">{f.label}</span>
                  </button>
                ))}
              </div>
              <div className="mt-2.5 flex items-center gap-3 px-1">
                <span className="text-[12px] text-white/75">Brightness</span>
                <input
                  type="range"
                  aria-label="Brightness"
                  min={70}
                  max={140}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="flex-1 accent-white"
                />
                <span className="w-10 text-right text-[12px] tabular-nums">{brightness}%</span>
              </div>
            </div>
          )}

          {/* CROP, ZOOM & ROTATE PANEL */}
          {activeTool === "resize" && !isVideo && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute inset-x-3 top-[64px] z-30 mx-auto max-w-[460px] rounded-2xl border border-white/20 bg-zinc-900/95 p-3 shadow-2xl backdrop-blur-lg"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {(
                    [
                      ["Free", null],
                      ["1:1", 1],
                      ["4:5", 0.8],
                      ["16:9", 16 / 9],
                    ] as const
                  ).map(([label, ratio]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => applyAspectPreset(ratio)}
                      className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Rotate image"
                    title="Rotate 90°"
                    onClick={() => {
                      setRotation((r) => (r + 90) % 360);
                      setCropRect({ xPct: 0, yPct: 0, wPct: 100, hPct: 100 });
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                  >
                    <RotateCw className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Reset crop and zoom"
                    title="Reset"
                    onClick={() => {
                      setWorkingFile(file);
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                      setRotation(0);
                      setCropRect({ xPct: 0, yPct: 0, wPct: 100, hPct: 100 });
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Apply crop"
                    title="Apply"
                    onClick={() => void applyCropAndRotate()}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--primary)] text-white hover:bg-[var(--primary-dark)]"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Zoom out image"
                  onClick={() => setZoom((z) => clamp(Number((z - 0.15).toFixed(2)), 0.5, 2.5))}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="range"
                  aria-label="Image zoom"
                  min={50}
                  max={250}
                  value={Math.round(zoom * 100)}
                  onChange={(e) => setZoom(Number(e.target.value) / 100)}
                  className="flex-1 accent-white"
                />
                <button
                  type="button"
                  aria-label="Zoom in image"
                  onClick={() => setZoom((z) => clamp(Number((z + 0.15).toFixed(2)), 0.5, 2.5))}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {posting && (
            <p className="absolute inset-x-0 top-[64px] z-30 text-center text-[13px]">{t("status_posting")}</p>
          )}

          {/* Bottom caption + Send */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute inset-x-4 bottom-[max(12px,env(safe-area-inset-bottom))] z-20 mx-auto flex max-w-[600px] items-center gap-3"
          >
            <input
              value={caption}
              disabled={posting}
              onChange={(e) => setCaption(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void post();
              }}
              placeholder={t("status_add_a_caption")}
              className="min-w-0 flex-1 rounded-full border border-white/30 bg-zinc-900/90 px-5 py-3 text-[15px] text-white caret-white backdrop-blur-md outline-none placeholder:text-white/75"
            />
            <button
              type="button"
              aria-label={t("web_send", undefined, "Post status")}
              disabled={posting}
              onClick={() => void post()}
              className="indoo-pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] shadow-lg sm:h-14 sm:w-14 sm:rounded-[16px]"
            >
              {posting ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
              ) : (
                <Send size={22} color="#fff" />
              )}
            </button>
          </div>

          {pickingMusic && (
            <MusicPicker
              maxClipMs={isVideo ? MAX_VIDEO_MUSIC_MS : MAX_PHOTO_MUSIC_MS}
              onClose={() => setPickingMusic(false)}
              onPicked={(m) => {
                setMusic(m);
                setPickingMusic(false);
              }}
            />
          )}

          <GifPickerSheet
            open={pickingGif}
            onClose={() => setPickingGif(false)}
            onPick={(gif) => addGifOverlay(gif.url || gif.previewUrl)}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
