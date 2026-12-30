"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ShieldCheck, X } from "lucide-react";
import { useAvatarSrc } from "@/components/common/Avatar";
import { useChatStore } from "@/store/useChatStore";

interface DpViewerModalProps {
  open: boolean;
  onClose: () => void;
  name: string;
  subtitle?: string | null;
  src?: string | null;
}

/**
 * Fullscreen DP preview modal rendered onto a protected canvas (no right-click,
 * drag, save, print, or unshielded blur/focus-loss capture).
 */
export function DpViewerModal({ open, onClose, name, subtitle, src }: DpViewerModalProps) {
  const { shown, broken, onImgError } = useAvatarSrc(src);
  const showToast = useChatStore((s) => s.showToast);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imgReady, setImgReady] = useState(false);
  const [shielded, setShielded] = useState(false);
  const shieldTimerRef = useRef<number | null>(null);

  const triggerShield = useCallback(
    (notify = true) => {
      setShielded(true);
      if (shieldTimerRef.current) window.clearTimeout(shieldTimerRef.current);
      if (notify) {
        showToast("Screenshots and saving are restricted for profile photos");
      }
      shieldTimerRef.current = window.setTimeout(() => {
        if (typeof document !== "undefined" && document.hasFocus() && document.visibilityState === "visible") {
          setShielded(false);
        }
      }, 1800);
    },
    [showToast]
  );

  useEffect(() => {
    if (!open || !shown) {
      setImgReady(false);
      setShielded(false);
      imgRef.current = null;
      return;
    }
    let cancelled = false;
    setImgReady(false);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      setImgReady(true);
    };
    img.onerror = () => {
      if (!cancelled) onImgError();
    };
    img.src = shown;
    return () => {
      cancelled = true;
    };
  }, [open, shown, onImgError]);

  useEffect(() => {
    if (!open || !imgReady || !imgRef.current) return;
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const draw = () => {
      const parent = canvas.parentElement;
      const maxW = Math.min(parent?.clientWidth || window.innerWidth * 0.9, 640);
      const maxH = Math.min(parent?.clientHeight || window.innerHeight * 0.78, 640);
      const scale = Math.min(maxW / (img.naturalWidth || 1), maxH / (img.naturalHeight || 1), 1.5);
      const w = Math.max(160, Math.round((img.naturalWidth || 320) * scale));
      const h = Math.max(160, Math.round((img.naturalHeight || 320) * scale));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
    };

    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [open, imgReady]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      const key = e.key.toLowerCase();
      const mod = e.metaKey || e.ctrlKey;
      const isPrintScreen = e.key === "PrintScreen" || e.code === "PrintScreen";
      const isScreenshotCombo =
        isPrintScreen ||
        ((e.metaKey || e.ctrlKey) && e.shiftKey && ["3", "4", "5", "6", "s", "r", "p"].includes(key)) ||
        (mod && ["s", "p", "c", "u"].includes(key));

      if (isScreenshotCombo) {
        e.preventDefault();
        e.stopPropagation();
        if (isPrintScreen && navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText("").catch(() => undefined);
        }
        triggerShield(true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "PrintScreen" || e.code === "PrintScreen") {
        e.preventDefault();
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText("").catch(() => undefined);
        }
        triggerShield(true);
      }
    };

    const onBlur = () => setShielded(true);
    const onFocus = () => {
      if (document.visibilityState === "visible") setShielded(false);
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") setShielded(true);
      else if (document.hasFocus()) setShielded(false);
    };
    const onBeforePrint = () => setShielded(true);
    const onCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      triggerShield(true);
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("beforeprint", onBeforePrint);
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("copy", onCopy);

    return () => {
      if (shieldTimerRef.current) window.clearTimeout(shieldTimerRef.current);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("beforeprint", onBeforePrint);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("copy", onCopy);
    };
  }, [open, onClose, triggerShield]);

  if (!open || !src || !shown || broken || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={name || "Profile photo"}
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        triggerShield(true);
      }}
      onDragStart={(e) => e.preventDefault()}
      className="fixed inset-0 z-[110] flex select-none flex-col bg-[#0E161A]/95 backdrop-blur-md print:hidden"
      style={{ WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-3 sm:px-5"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-10 w-10 items-center justify-center rounded-full text-[#E8EEF0] transition hover:bg-white/10"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-semibold leading-tight text-[#E8EEF0]">{name}</p>
          {subtitle && <p className="truncate text-[12px] text-[#B4C6CB]">{subtitle}</p>}
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-[#E8EEF0]/90">
          <ShieldCheck className="h-3.5 w-3.5 text-[#16C79A]" />
          <span className="hidden sm:inline">View only</span>
        </span>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center p-4 sm:p-8">
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative flex items-center justify-center overflow-hidden rounded-2xl bg-[#073B4C]/30 shadow-2xl ring-1 ring-white/10"
        >
          <canvas
            ref={canvasRef}
            onContextMenu={(e) => {
              e.preventDefault();
              triggerShield(true);
            }}
            onDragStart={(e) => e.preventDefault()}
            className={`block max-h-[80vh] max-w-[92vw] transition duration-150 ${
              shielded ? "scale-95 blur-2xl brightness-0" : ""
            }`}
          />
          {!imgReady && (
            <div className="flex h-64 w-64 items-center justify-center text-[13px] text-[#B4C6CB]">
              Loading photo…
            </div>
          )}
          {shielded && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0E161A]/90 px-6 text-center text-[#E8EEF0]">
              <ShieldCheck className="h-10 w-10 text-[#16C79A]" />
              <p className="mt-3 text-[15px] font-semibold">Protected Profile Photo</p>
              <p className="mt-1 text-[12px] text-[#B4C6CB]">
                Screenshots, saving, and screen capture are restricted.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
