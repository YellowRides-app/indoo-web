"use client";

import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Music, X } from "lucide-react";
import { translate } from "@/lib/i18n";

/** "♪ Title · Artist" pill over a status with music (phone: StatusMusicChip). */
export function StatusMusicChip({
  label,
  onTap,
  onRemove,
}: {
  label: string;
  onTap?: () => void;
  onRemove?: () => void;
}) {
  return (
    <div
      onClick={onTap}
      className="inline-flex max-w-full items-center gap-1 rounded-full bg-black/45 px-3 py-1 text-[12px] text-white"
      style={{ cursor: onTap ? "pointer" : undefined }}
    >
      <Music className="h-[14px] w-[14px] shrink-0" />
      <span className="truncate">{label}</span>
      {onRemove && (
        <button aria-label={translate("common_remove", undefined, "Remove")}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="shrink-0"
        >
          <X className="h-[14px] w-[14px]" />
        </button>
      )}
    </div>
  );
}

/**
 * Plays `durationMs` of a song from `startMs`, looping (phone: StatusClipPlayer).
 * Failures stay silent: a status without its music is still worth showing.
 */
export function useClipPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rangeRef = useRef({ start: 0, end: 0 });

  const ensure = useCallback(() => {
    if (!audioRef.current && typeof Audio !== "undefined") {
      const a = new Audio();
      a.preload = "auto";
      a.addEventListener("timeupdate", () => {
        const { start, end } = rangeRef.current;
        if (end > 0 && a.currentTime * 1000 >= end) a.currentTime = start / 1000;
      });
      audioRef.current = a;
    }
    return audioRef.current;
  }, []);

  const play = useCallback(
    (src: string, startMs: number, durationMs: number) => {
      const a = ensure();
      if (!a) return;
      rangeRef.current = { start: startMs, end: startMs + durationMs };
      if (a.src !== src) a.src = src;
      const seek = () => {
        try {
          a.currentTime = startMs / 1000;
        } catch {
          // not seekable yet
        }
        a.play().catch(() => undefined);
      };
      if (a.readyState >= 1) seek();
      else a.addEventListener("loadedmetadata", seek, { once: true });
    },
    [ensure]
  );

  const pause = useCallback(() => audioRef.current?.pause(), []);
  const resume = useCallback(() => {
    if (audioRef.current?.src) audioRef.current.play().catch(() => undefined);
  }, []);
  const stop = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    a.pause();
    a.removeAttribute("src");
    a.load();
  }, []);

  useEffect(() => () => stop(), [stop]);
  return useMemo(() => ({ play, pause, resume, stop }), [play, pause, resume, stop]);
}

/** Material bottom sheet (showModalBottomSheet) on theme.surface. */
export function BottomSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-[91] mx-auto max-h-[80dvh] w-full max-w-[560px] overflow-y-auto rounded-t-[28px] bg-[var(--bg-primary)] pb-[max(8px,env(safe-area-inset-bottom))] pt-2 text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none"
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          <div className="mx-auto mb-2 h-1 w-8 rounded-full bg-[var(--text-tertiary)]/40" />
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** ListTile inside a BottomSheet. */
export function SheetTile({
  icon,
  title,
  subtitle,
  danger,
  onClick,
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-[var(--chatlist-active)]"
    >
      {icon && (
        <span className={danger ? "text-[var(--error)]" : "text-[var(--text-primary)]"}>{icon}</span>
      )}
      <span className="min-w-0 flex-1">
        <span className={`block text-[15px] ${danger ? "text-[var(--error)]" : ""}`}>{title}</span>
        {subtitle && <span className="block text-[12px] text-[var(--text-secondary)]">{subtitle}</span>}
      </span>
    </button>
  );
}
