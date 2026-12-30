"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useAvatarSrc } from "@/components/common/Avatar";

interface DpViewerModalProps {
  open: boolean;
  onClose: () => void;
  name: string;
  subtitle?: string | null;
  src?: string | null;
}

/** Fullscreen DP preview modal showing the profile photo along with the owner's name. */
export function DpViewerModal({ open, onClose, name, subtitle, src }: DpViewerModalProps) {
  const { shown, broken, onImgError } = useAvatarSrc(src);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !src || !shown || broken || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={name || "Profile photo"}
      onClick={onClose}
      className="fixed inset-0 z-[110] flex flex-col bg-[#0E161A]/95 backdrop-blur-md"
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
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center p-4 sm:p-8">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={shown}
          alt={name}
          onError={onImgError}
          onClick={(e) => e.stopPropagation()}
          className="max-h-[82vh] max-w-[92vw] rounded-2xl bg-[#073B4C]/30 object-contain shadow-2xl ring-1 ring-white/10"
        />
      </div>
    </div>,
    document.body
  );
}
