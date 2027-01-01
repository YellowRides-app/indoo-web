"use client";
/* eslint-disable @next/next/no-img-element -- loads decrypted view-once image onto 60fps canvas */

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ShieldCheck, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { soundService } from "@/services/soundService";
import { useAnimationPrefs, type OnceStyle } from "@/components/settings/animationPrefs";
import { paintOnceFrame, type FogStroke } from "@/components/settings/OnceCanvas";
import { useAuthedSrc } from "@/components/status/statusApi";
import { useE2eeMediaSrc } from "@/services/e2eeMedia";
import { useCaptureShield } from "@/components/common/useCaptureShield";
import type { LocalMessage } from "@/db/indooDb";

const ONCE_STYLE_BADGES: Record<OnceStyle, string> = {
  normal: "View Once",
  patang: "Patang",
  chiththi: "Chiththi",
  diya: "Diya",
  ret: "Ret",
  parda: "Parda",
  bhaap: "Bhaap",
  bulbula: "Bulbula",
  titli: "Titli",
  kamal: "Kamal",
  syahi: "Syahi",
  tijori: "Tijori",
  camera: "Camera",
};

/**
 * Style-aware ephemeral viewer for View Once photos/videos (features/chat/once/).
 * Runs all 13 60fps Canvas open/close transitions and interactive Bhaap steam wiping.
 */
export function OnceViewerModal({
  message,
  onClose,
}: {
  message: LocalMessage | null;
  onClose: () => void;
}) {
  const t = useT();
  const onceStyle = useAnimationPrefs((s) => s.onceStyle);
  const onceSound = useAnimationPrefs((s) => s.onceSound);
  const hydrate = useAnimationPrefs((s) => s.hydrate);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const fogRef = useRef<{ wiping: boolean; strokes: FogStroke[]; tip: [number, number] | null; wipePlayed: boolean }>({
    wiping: false,
    strokes: [],
    tip: null,
    wipePlayed: false,
  });
  const closingRef = useRef<{ active: boolean; start: number }>({ active: false, start: 0 });
  const [imgReady, setImgReady] = useState(false);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const meta = message?.meta;
  const isE2ee = Boolean(meta?.e2ee?.k && meta?.mediaUrl);
  const e2eeMedia = useE2eeMediaSrc(
    isE2ee ? meta?.mediaUrl : undefined,
    meta?.e2ee,
    meta?.mimeType
  );
  const authedDirect = useAuthedSrc(!isE2ee ? (meta?.mediaUrl ?? null) : null);
  const mediaSrc = isE2ee ? e2eeMedia.src : (authedDirect ?? meta?.mediaUrl);
  const isVideo = message?.contentType === "video" || Boolean(meta?.viewOnce?.video);
  const badgeTitle = ONCE_STYLE_BADGES[onceStyle] ?? "View Once";

  const handleClose = () => {
    if (closingRef.current.active) return;
    soundService.playOnce(onceStyle, onceSound, "close");
    if (isVideo || !imgReady) {
      onClose();
      return;
    }
    closingRef.current = { active: true, start: performance.now() };
  };

  const { shielded, triggerShield } = useCaptureShield({
    active: Boolean(message),
    onEscape: handleClose,
    toastMessage: t("chat_view_once_no_capture"),
    strictModShift: true,
  });

  useEffect(() => {
    if (!message) return;
    setImgReady(false);
    imgRef.current = null;
    fogRef.current = { wiping: false, strokes: [], tip: null, wipePlayed: false };
    closingRef.current = { active: false, start: 0 };
    soundService.playOnce(onceStyle, onceSound, "open");
  }, [message, onceStyle, onceSound]);

  useEffect(() => {
    if (!mediaSrc || isVideo) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imgRef.current = img;
      setImgReady(true);
    };
    img.src = mediaSrc;
  }, [mediaSrc, isVideo]);

  useEffect(() => {
    if (!message || isVideo || !imgReady || !imgRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const art = imgRef.current;
    const openMs = onceStyle === "normal" ? 220 : 950;
    const closeMs = onceStyle === "normal" ? 200 : 880;
    const openStart = performance.now();
    let raf = 0;

    const step = (now: number) => {
      const parent = canvas.parentElement;
      const w = parent?.clientWidth || canvas.clientWidth || 360;
      const h = parent?.clientHeight || canvas.clientHeight || 420;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const p = Math.min(1, (now - openStart) / openMs);
      let q = 0;
      if (closingRef.current.active) {
        q = Math.min(1, (now - closingRef.current.start) / closeMs);
        if (q >= 1) {
          onClose();
          return;
        }
      }

      paintOnceFrame(ctx, w, h, art, onceStyle, p, q, {
        fogStrokes: fogRef.current.strokes,
        fogSteam: 1,
        fogTip: fogRef.current.tip,
      });

      raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [message, isVideo, imgReady, onceStyle, onClose]);

  const wipeAt = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || onceStyle !== "bhaap") return;
    const rect = canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const f = fogRef.current;
    if (f.strokes.length === 0) f.strokes.push({ pts: [] });
    f.strokes[f.strokes.length - 1].pts.push([nx, ny]);
    f.tip = [nx, ny];
    if (!f.wipePlayed) {
      f.wipePlayed = true;
      soundService.playOnce("bhaap", onceSound, "wipe");
    }
  };

  if (!message) return null;

  return (
    <Dialog.Root open onOpenChange={(o) => !o && handleClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/95 print:hidden" />
        <Dialog.Content
          aria-describedby={undefined}
          onContextMenu={(e) => {
            e.preventDefault();
            triggerShield(true);
          }}
          onDragStart={(e) => e.preventDefault()}
          className="fixed inset-0 z-[81] flex select-none flex-col items-center justify-between p-4 text-white outline-none print:hidden"
          style={{ WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
        >
          <Dialog.Title className="sr-only">{t("chat_view_once")}</Dialog.Title>
          <div className="flex w-full max-w-[680px] items-center justify-between">
            <div className="flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-[12px] font-semibold">
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-white text-[11px] font-extrabold">
                1
              </span>
              <span>{badgeTitle}</span>
            </div>
            <button
              type="button"
              onClick={handleClose}
              aria-label={t("legal_close")}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="relative flex h-[70dvh] w-full max-w-[540px] items-center justify-center overflow-hidden">
            {!mediaSrc || (!isVideo && !imgReady) ? (
              <div className="flex h-60 w-60 items-center justify-center text-[13px] text-white/75">
                {t("common_loading")}…
              </div>
            ) : isVideo ? (
              <video
                src={mediaSrc}
                autoPlay
                playsInline
                controls
                controlsList="nodownload noplaybackrate noremoteplayback"
                disablePictureInPicture
                disableRemotePlayback
                onContextMenu={(e) => {
                  e.preventDefault();
                  triggerShield(true);
                }}
                className={`max-h-[70dvh] max-w-full rounded-xl transition duration-100 ${
                  shielded ? "scale-95 blur-2xl brightness-0" : ""
                }`}
              />
            ) : (
              <canvas
                ref={canvasRef}
                onPointerDown={(e) => {
                  if (onceStyle !== "bhaap") return;
                  fogRef.current.wiping = true;
                  fogRef.current.strokes.push({ pts: [] });
                  wipeAt(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (onceStyle === "bhaap" && fogRef.current.wiping) wipeAt(e.clientX, e.clientY);
                }}
                onPointerUp={() => {
                  fogRef.current.wiping = false;
                  fogRef.current.tip = null;
                }}
                onPointerCancel={() => {
                  fogRef.current.wiping = false;
                  fogRef.current.tip = null;
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  triggerShield(true);
                }}
                onDragStart={(e) => e.preventDefault()}
                className={`h-full w-full touch-none select-none transition duration-100 ${
                  shielded ? "scale-95 blur-2xl brightness-0" : ""
                }`}
                style={{ cursor: onceStyle === "bhaap" ? "crosshair" : "default" }}
              />
            )}
            {shielded && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-2xl bg-[#0A0F14]/95 px-6 text-center">
                <ShieldCheck className="h-11 w-11 text-[#F4A62A]" />
                <p className="mt-3 text-[16px] font-bold text-white">{t("chat_view_once", undefined, "View Once")}</p>
                <p className="mt-1 text-[13px] text-white/75">{t("chat_view_once_no_capture")}</p>
              </div>
            )}
          </div>

          <div className="flex max-w-[460px] flex-col items-center gap-1 text-center">
            {onceStyle === "bhaap" && !isVideo && (
              <p className="text-[12px] font-medium text-[#F4A62A]">
                {t("chat_view_once_wipe")}
              </p>
            )}
            {meta?.text && <p className="text-[14px] text-white/90">{meta.text}</p>}
            <p className="flex items-center gap-1.5 text-[11.5px] text-white/60">
              <ShieldCheck className="h-3.5 w-3.5 text-[#F4A62A]" />
              {t("chat_view_once_no_capture")}
            </p>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
