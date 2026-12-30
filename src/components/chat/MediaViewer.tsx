"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, MessageSquare, Minus, Play, Plus, Share2, Volume2, VolumeX } from "lucide-react";
import { Forward as ForwardIcon } from "iconsax-react";
import type { LocalMessage } from "@/db/indooDb";
import { mediaService } from "@/services/mediaService";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { mediaTimeLabel } from "@/components/chat/info/InfoUi";
import { useAuthedSrc } from "@/components/status/statusApi";

/** chat_media_types.dart MediaItem + the message it came from. */
export interface ViewerItem {
  key: string;
  messageId: string;
  url: string;
  mediaId?: string;
  isVideo: boolean;
  sender?: string;
  time?: string;
  caption?: string;
  fileName?: string;
}

/** Every photo / video of the chat, oldest first (the viewer swipes in time order). */
export function buildViewerItems(
  messages: LocalMessage[],
  opts: { selfId?: string; you: string; today: string; yesterday: string; fallbackSender?: string }
): ViewerItem[] {
  const out: ViewerItem[] = [];
  for (const m of messages) {
    if (m.isDeleted || m.meta?.blockedMedia || m.meta?.viewOnce || m.meta?.isViewOnce) continue;
    const own = m.senderId === "me" || (opts.selfId && m.senderId === opts.selfId);
    const sender = own ? opts.you : m.senderName || opts.fallbackSender;
    const time = mediaTimeLabel(m.createdAt, { today: opts.today, yesterday: opts.yesterday });
    const caption = m.meta?.text || undefined;
    const isDocImage =
      m.contentType === "document" &&
      Boolean(m.meta?.mediaUrl) &&
      Boolean(m.meta?.mimeType?.startsWith("image/") || /\.(jpe?g|png|gif|webp|bmp|avif)$/i.test(m.meta?.mediaName || ""));
    const isDocVideo =
      m.contentType === "document" &&
      Boolean(m.meta?.mediaUrl) &&
      Boolean(m.meta?.mimeType?.startsWith("video/") || /\.(mp4|mov|webm|m4v|mkv)$/i.test(m.meta?.mediaName || ""));
    if ((m.contentType === "image" || m.contentType === "video" || isDocImage || isDocVideo) && m.meta?.mediaUrl) {
      out.push({
        key: m.id,
        messageId: m.id,
        url: m.meta.mediaUrl,
        mediaId: m.meta.mediaId ?? m.mediaId ?? undefined,
        isVideo: m.contentType === "video" || isDocVideo,
        sender,
        time,
        caption,
        fileName: m.meta.mediaName,
      });
    } else if (m.contentType === "media_album") {
      (m.meta?.albumItems ?? []).forEach((it, i) => {
        if (!it.mediaUrl) return;
        out.push({
          key: `${m.id}-${i}`,
          messageId: m.id,
          url: it.mediaUrl,
          mediaId: it.mediaId,
          isVideo: it.kind === "video",
          sender,
          time,
          caption,
        });
      });
    }
  }
  return out;
}

function fileNameFor(item: ViewerItem, blobType?: string): string {
  if (item.fileName) return item.fileName;
  const fromUrl = item.url.split("?")[0].split("/").pop() || "";
  if (/\.[a-z0-9]{2,5}$/i.test(fromUrl)) return fromUrl;
  const ext = blobType?.split("/")[1]?.split(";")[0] || (item.isVideo ? "mp4" : "jpg");
  return `IndooChat-${Date.now()}.${ext === "jpeg" ? "jpg" : ext}`;
}

async function fetchBlob(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;

/**
 * media_gallery_viewer.dart + video_player_screen.dart for the web:
 * black backdrop, sender / time / "i / n" + Share in the top bar, caption +
 * Save in the bottom bar, prev / next arrows (and ← → keys, swipe), zoom by
 * wheel / double-click / +−, drag to pan when zoomed, swipe down to close.
 * Web extras: Forward and Show in chat.
 */
export function MediaViewer({
  items,
  index,
  onClose,
  onForward,
  onShowInChat,
}: {
  items: ViewerItem[];
  index: number;
  onClose: () => void;
  onForward?: (item: ViewerItem) => void;
  onShowInChat?: (item: ViewerItem) => void;
}) {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [i, setI] = useState(() => Math.min(Math.max(index, 0), Math.max(items.length - 1, 0)));
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [chrome, setChrome] = useState(true);
  const [dragY, setDragY] = useState(0);
  const [srcOverride, setSrcOverride] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [videoMuted, setVideoMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const pointer = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean; t: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const item = items[i];
  const many = items.length > 1;
  const rawSrc = item ? srcOverride[item.key] ?? item.url : "";
  const authedSrc = useAuthedSrc(rawSrc || null);
  const src = rawSrc.includes("/media/") && !rawSrc.startsWith("blob:") && !rawSrc.startsWith("data:")
    ? (authedSrc ?? "")
    : (authedSrc ?? rawSrc);

  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const go = useCallback(
    (step: number) => {
      setI((v) => Math.min(items.length - 1, Math.max(0, v + step)));
      resetZoom();
    },
    [items.length, resetZoom]
  );

  const changeZoom = useCallback((next: number) => {
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    setZoom(z);
    if (z === 1) setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    rootRef.current?.focus();
  }, []);

  // Keys: Esc closes (and must not also close the chat behind), ← → page, + − 0 zoom.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      } else if (e.key === "ArrowLeft") {
        if (zoom === 1) go(document.dir === "rtl" ? 1 : -1);
      } else if (e.key === "ArrowRight") {
        if (zoom === 1) go(document.dir === "rtl" ? -1 : 1);
      } else if (e.key === "+" || e.key === "=") {
        changeZoom(zoom + 0.5);
      } else if (e.key === "-") {
        changeZoom(zoom - 0.5);
      } else if (e.key === "0") {
        resetZoom();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, go, zoom, changeZoom, resetZoom]);

  if (!item) return null;

  const onMediaError = async () => {
    const key = item.key;
    if (!srcOverride[key] && item.mediaId) {
      const fresh = await mediaService.getDownloadUrl(item.mediaId).catch(() => null);
      if (fresh && fresh !== item.url) {
        setSrcOverride((m) => ({ ...m, [key]: fresh }));
        return;
      }
    }
    setFailed((m) => ({ ...m, [key]: true }));
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await fetchBlob(src);
      if (blob) {
        const href = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = href;
        a.download = fileNameFor(item, blob.type);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 4000);
        showToast(t("web_media_downloaded", undefined, "Downloaded"));
      } else {
        // Cross-origin storage without CORS: let the browser handle it.
        window.open(src, "_blank", "noopener,noreferrer");
      }
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      const blob = await fetchBlob(src);
      if (blob && nav.share && nav.canShare) {
        const file = new File([blob], fileNameFor(item, blob.type), { type: blob.type });
        if (nav.canShare({ files: [file] })) {
          await nav.share({ files: [file] }).catch(() => undefined);
          return;
        }
      }
      if (nav.share) {
        await nav.share({ url: src }).catch(() => undefined);
        return;
      }
      await navigator.clipboard.writeText(src);
      showToast(t("chat_link_copied"));
    } catch {
      showToast(t("media_save_failed"));
    } finally {
      setBusy(false);
    }
  };

  // Pointer: drag pans when zoomed; otherwise horizontal swipe pages and a
  // downward swipe closes (the phone's swipe-down-to-close).
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointer.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y, moved: false, t: Date.now() };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = pointer.current;
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) p.moved = true;
    if (zoom > 1) setPan({ x: p.panX + dx, y: p.panY + dy });
    else if (Math.abs(dy) > Math.abs(dx)) setDragY(Math.max(0, dy));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const p = pointer.current;
    pointer.current = null;
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (zoom === 1) {
      if (dy > 120 && Math.abs(dy) > Math.abs(dx)) {
        onClose();
        return;
      }
      setDragY(0);
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
        const rtl = document.dir === "rtl";
        go((dx < 0) !== rtl ? 1 : -1);
        return;
      }
    }
    if (!p.moved && !item.isVideo) setChrome((c) => !c);
  };

  const progress = Math.min(1, dragY / 400);
  const showChrome = chrome && dragY === 0;
  const subtitle = [item.time, many ? `${i + 1} / ${items.length}` : null].filter(Boolean).join("  ·  ");
  const iconBtn = "flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/10 disabled:opacity-40";

  const content = (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      data-state="open"
      aria-label={item.sender || t("web_image_preview", undefined, "Image Preview")}
      tabIndex={-1}
      className="fixed inset-0 z-[70] select-none outline-none"
      style={{ background: `rgba(0,0,0,${1 - progress * 0.85})` }}
    >
      {/* Media */}
      <div
        className="absolute inset-0 flex items-center justify-center overflow-hidden"
        onPointerDown={item.isVideo ? undefined : onPointerDown}
        onPointerMove={item.isVideo ? undefined : onPointerMove}
        onPointerUp={item.isVideo ? undefined : onPointerUp}
        onPointerCancel={() => {
          pointer.current = null;
          setDragY(0);
        }}
        onWheel={(e) => {
          if (item.isVideo) return;
          changeZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
        }}
        onDoubleClick={() => {
          if (item.isVideo) return;
          if (zoom > 1) resetZoom();
          else changeZoom(2.5);
        }}
        style={{
          transform: `translateY(${dragY}px) scale(${1 - progress * 0.25})`,
          cursor: item.isVideo ? "default" : zoom > 1 ? "grab" : "zoom-in",
          touchAction: "none",
        }}
      >
        {failed[item.key] ? (
          <p className="text-[15px] text-white/80">
            {item.isVideo ? t("chat_video_could_not_be_played") : t("media_error_loading_image")}
          </p>
        ) : item.isVideo ? (
          // video_player_screen.dart: plays on open, native controls + mute/speed sync.
          <video
            ref={(el) => {
              videoElRef.current = el;
              if (el) el.playbackRate = playbackRate;
            }}
            key={item.key}
            src={src}
            controls
            autoPlay
            muted={videoMuted}
            playsInline
            onError={() => void onMediaError()}
            className="max-h-full max-w-full"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={item.key}
            src={src}
            alt={item.caption || ""}
            draggable={false}
            onError={() => void onMediaError()}
            className="max-h-full max-w-full object-contain transition-transform duration-75"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          />
        )}
      </div>

      {/* Previous / next */}
      {many && showChrome && zoom === 1 && i > 0 && (
        <button
          type="button"
          onClick={() => go(-1)}
          aria-label={t("web_media_previous", undefined, "Previous")}
          className="absolute start-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"
        >
          <ChevronLeft className="h-7 w-7 rtl:rotate-180" />
        </button>
      )}
      {many && showChrome && zoom === 1 && i < items.length - 1 && (
        <button
          type="button"
          onClick={() => go(1)}
          aria-label={t("web_media_next", undefined, "Next")}
          className="absolute end-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"
        >
          <ChevronRight className="h-7 w-7 rtl:rotate-180" />
        </button>
      )}

      {/* Top bar */}
      <div
        className={cn(
          "absolute inset-x-0 top-0 z-10 flex h-14 items-center gap-1 bg-gradient-to-b from-black/80 to-transparent px-1 transition-opacity",
          showChrome ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      >
        <button type="button" onClick={onClose} aria-label={t("location_back")} className={iconBtn}>
          <ArrowLeft className="h-5 w-5 rtl:rotate-180" />
        </button>
        <div className="min-w-0 flex-1 px-1">
          {item.sender && <p className="truncate text-[16px] font-semibold text-white">{item.sender}</p>}
          {subtitle && <p className="truncate text-[12.5px] text-white/70">{subtitle}</p>}
        </div>
        {item.isVideo ? (
          <>
            <button
              type="button"
              onClick={() => setVideoMuted((m) => !m)}
              title={videoMuted ? t("media_unmute") : t("media_mute")}
              className={iconBtn}
            >
              {videoMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                const next = playbackRate === 1 ? 1.5 : playbackRate === 1.5 ? 2 : 1;
                setPlaybackRate(next);
                if (videoElRef.current) videoElRef.current.playbackRate = next;
              }}
              title={t("media_speed")}
              className="flex h-10 shrink-0 items-center justify-center rounded-full px-2.5 text-[12px] font-bold text-white hover:bg-white/10"
            >
              {playbackRate}x
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => changeZoom(zoom - 0.5)} disabled={zoom <= MIN_ZOOM} title={t("web_media_zoom_out", undefined, "Zoom out")} className={iconBtn}>
              <Minus className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => changeZoom(zoom + 0.5)} disabled={zoom >= MAX_ZOOM} title={t("web_media_zoom_in", undefined, "Zoom in")} className={iconBtn}>
              <Plus className="h-5 w-5" />
            </button>
          </>
        )}
        {onShowInChat && (
          <button type="button" onClick={() => onShowInChat(item)} title={t("web_media_show_in_chat", undefined, "Show in chat")} className={iconBtn}>
            <MessageSquare className="h-5 w-5" />
          </button>
        )}
        {onForward && (
          <button type="button" onClick={() => onForward(item)} title={t("chat_action_forward")} className={iconBtn}>
            <ForwardIcon size={21} color="currentColor" />
          </button>
        )}
        <button type="button" onClick={() => void share()} disabled={busy} title={t("media_share")} className={iconBtn}>
          <Share2 className="h-5 w-5" />
        </button>
        <span className="w-1" />
      </div>

      {/* Bottom bar: caption + save */}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-10 flex items-end gap-2 bg-gradient-to-t from-black/80 to-transparent pb-3 pe-2 ps-4 pt-8 transition-opacity",
          showChrome ? "opacity-100" : "pointer-events-none opacity-0",
          item.isVideo && "pb-16"
        )}
      >
        <p className="line-clamp-4 min-w-0 flex-1 whitespace-pre-wrap text-[15px] leading-[1.35] text-white">
          {item.caption?.trim() || ""}
        </p>
        <button type="button" onClick={() => void save()} disabled={busy} title={t("web_media_download", undefined, "Download")} className={iconBtn}>
          <Download className="h-5 w-5" />
        </button>
      </div>
    </div>
  );

  return typeof document === "undefined" ? null : createPortal(content, document.body);
}

/** Video thumbnail for bubbles: first frame, play icon, duration (video_bubble). */
export function VideoThumb({
  src,
  poster,
  durationSecs,
  onOpen,
  onError,
  className,
}: {
  src: string;
  poster?: string;
  durationSecs?: number;
  onOpen: () => void;
  onError?: () => void;
  className?: string;
}) {
  const [dur, setDur] = useState<number | undefined>(durationSecs);
  const [readyForSrc, setReadyForSrc] = useState<string | null>(null);
  const videoReady = readyForSrc === src;
  const label = dur && dur > 0 ? `${Math.floor(dur / 60)}:${String(Math.round(dur) % 60).padStart(2, "0")}` : null;
  return (
    <button type="button" onClick={onOpen} className={cn("relative block overflow-hidden bg-black", className)}>
      {poster && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={poster} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
      )}
      {/* #t=0.1 makes Safari paint the first frame; keep video hidden until decoded when poster exists. */}
      <video
        src={src.includes("#") ? src : `${src}#t=0.1`}
        poster={poster}
        preload="metadata"
        muted
        playsInline
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (!durationSecs && Number.isFinite(d)) setDur(d);
        }}
        onLoadedData={() => setReadyForSrc(src)}
        onError={onError}
        className={cn(
          "pointer-events-none relative h-full w-full object-cover transition-opacity duration-150",
          poster && !videoReady ? "opacity-0" : "opacity-100"
        )}
      />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white">
          <Play className="ms-0.5 h-6 w-6 fill-white" />
        </span>
      </span>
      {label && (
        <span className="absolute bottom-1.5 start-1.5 rounded-full bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white">{label}</span>
      )}
    </button>
  );
}
