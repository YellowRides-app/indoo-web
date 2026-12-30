"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Chart2,
  Copy,
  DocumentText,
  Edit2,
  Forward,
  Image as ImageIcon,
  InfoCircle,
  Location,
  Microphone2,
  PlayCircle,
  Refresh,
  Send2,
  Star1,
  StarSlash,
  Translate,
  Trash,
  User,
  VideoPlay,
} from "iconsax-react";
import { Flag, Pin } from "lucide-react";
import type { LocalMessage } from "@/db/indooDb";
import { useT } from "@/lib/i18n";
import { useChatStore } from "@/store/useChatStore";
import { mediaTimeLabel } from "@/components/chat/info/InfoUi";

/** message_actions_menu.dart: the 8 quick reactions. */
export const SHEET_REACTIONS = ["❤️", "👍", "😂", "😮", "😢", "🙏", "🔥", "✨"];

const clean = (s?: string | null) => {
  const v = (s ?? "").trim();
  return v.startsWith("[") && v.endsWith("]") ? "" : v;
};

function Tile({ icon, color = "var(--primary)", label }: { icon: ReactNode; color?: string; label?: string }) {
  return (
    <div
      className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-[12px]"
      style={{ background: `color-mix(in srgb, ${color} 14%, transparent)`, color }}
    >
      {icon}
      {label && <span className="mt-0.5 text-[10px] font-bold">{label}</span>}
    </div>
  );
}

function Row({ leading, title, subtitle }: { leading: ReactNode; title: string; subtitle?: string }) {
  return (
    <div className="flex items-center gap-3">
      {leading}
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[15px] font-medium text-[color-mix(in_srgb,var(--text-primary)_92%,transparent)]">{title}</p>
        {subtitle && <p className="mt-1 truncate text-[12px] text-[var(--text-tertiary)]">{subtitle}</p>}
      </div>
    </div>
  );
}

/** MessagePreviewCard: who sent it and when, then a compact card for its type. */
export function MessagePreviewCard({ message, isOwn, text }: { message: LocalMessage; isOwn: boolean; text: string }) {
  const t = useT();
  const meta = message.meta;
  const sender = isOwn ? t("common_you") : message.senderName || "";
  const when = mediaTimeLabel(message.createdAt, { today: t("common_today"), yesterday: t("common_yesterday") });
  const replyText = clean(meta?.replyTo?.preview);

  const content = (() => {
    switch (message.contentType) {
      case "image":
      case "media_album":
      case "gif":
      case "video": {
        const isVideo = message.contentType === "video";
        const isGif = message.contentType === "gif";
        const thumb = isVideo ? undefined : meta?.gifUrl || meta?.mediaUrl || meta?.albumItems?.[0]?.mediaUrl;
        const icon = isVideo ? <VideoPlay size={26} color="currentColor" /> : isGif ? <PlayCircle size={26} color="currentColor" /> : <ImageIcon size={26} color="currentColor" />;
        return (
          <Row
            leading={
              thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumb} alt="" className="h-16 w-16 shrink-0 rounded-[12px] object-cover" />
              ) : (
                <Tile icon={icon} />
              )
            }
            title={text || (isVideo ? t("chat_preview_video") : isGif ? t("chat_gif") : t("chat_preview_photo"))}
          />
        );
      }
      case "audio":
        return <Row leading={<Tile icon={<Microphone2 size={26} color="currentColor" />} />} title={t("chat_preview_voice")} />;
      case "document": {
        const name = meta?.mediaName || "";
        const ext = name.includes(".") ? name.split(".").pop()!.toUpperCase() : "";
        return (
          <Row
            leading={<Tile icon={<DocumentText size={26} color="currentColor" />} label={ext && ext.length <= 4 ? ext : undefined} />}
            title={name || t("chat_document")}
          />
        );
      }
      case "location":
      case "live_location":
        return (
          <Row
            leading={<Tile icon={<Location size={26} color="currentColor" variant="Bold" />} color="var(--error, #E5484D)" />}
            title={meta?.address || t("chat_location")}
          />
        );
      case "contact":
        return (
          <Row
            leading={<Tile icon={<User size={26} color="currentColor" />} />}
            title={meta?.contactName || t("chat_contact")}
            subtitle={meta?.contactPhone}
          />
        );
      case "poll": {
        const q = meta?.pollQuestion || text;
        return (
          <Row
            leading={<Tile icon={<Chart2 size={26} color="currentColor" />} />}
            title={q || t("chat_poll")}
            subtitle={`${t("chat_poll")} · ${t("chat_preview_poll_options", { count: meta?.pollOptions?.length ?? 0 })}`}
          />
        );
      }
      default: {
        if (!text) return <p className="text-[15px] text-[var(--text-tertiary)]">{t("chat_preview_message")}</p>;
        const emojiOnly = [...text].length <= 6 && !/[\p{L}\p{N}]/u.test(text);
        return emojiOnly ? (
          <p className="text-[40px] leading-[1.15]">{text}</p>
        ) : (
          <p className="line-clamp-5 whitespace-pre-wrap break-words text-[15px] text-[color-mix(in_srgb,var(--text-primary)_92%,transparent)]">
            {text}
          </p>
        );
      }
    }
  })();

  return (
    <div className="flex flex-col">
      <div className="flex min-w-0 items-center">
        <span className="truncate text-[13px] font-semibold text-[var(--primary)]">{sender}</span>
        <span className="shrink-0 whitespace-pre text-[12px] text-[var(--text-tertiary)]">{`  ·  ${when}`}</span>
      </div>
      <div className="h-2" />
      {(replyText || meta?.replyTo) && (
        <div className="mb-2 rounded-[8px] border-l-[3px] border-[var(--primary)] bg-[color-mix(in_srgb,var(--bg-secondary)_60%,transparent)] px-2 py-1.5">
          {meta?.replyTo?.senderName && (
            <p className="truncate text-[12px] font-semibold text-[var(--primary)]">{meta.replyTo.senderName}</p>
          )}
          <p className="truncate text-[12px] text-[var(--text-secondary)]">{replyText || t("chat_preview_message")}</p>
        </div>
      )}
      {content}
    </div>
  );
}

function MenuItem({ icon, label, onClick, danger }: { icon: ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  const color = danger ? "var(--error, #E5484D)" : "var(--text-primary)";
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13.5px] font-medium transition hover:bg-[var(--chatlist-active)]"
      style={{ color }}
    >
      <span className="shrink-0 opacity-80">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}

export interface MessageActionsSheetProps {
  open: boolean;
  onClose: () => void;
  message: LocalMessage;
  isOwn: boolean;
  anchorPoint?: { x: number; y: number } | null;
  anchorRect?: { left: number; right: number; top: number; bottom: number } | null;
  /** The translation shown for this message, if any. */
  translatedText?: string | null;
  /** Original text currently expanded under the translation. */
  isExpanded: boolean;
  canTranslate: boolean;
  onReply: () => void;
  onEdit?: () => void;
  onStar: () => void;
  onPin?: () => void;
  onInfo?: () => void;
  onForward: () => void;
  onReport: () => void;
  onTranslate: () => void;
  onSeeOriginal: () => void;
  onTranslateAgain: () => void;
  onDelete: () => void;
  onToggleReaction: (emoji: string) => void;
}

/** Compact floating message actions menu anchored beside the message bubble. */
export function MessageActionsSheet(p: MessageActionsSheetProps) {
  const t = useT();
  const { message, isOwn, anchorPoint, anchorRect } = p;
  const text = clean(p.translatedText) || clean(message.decodedText);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: 80,
    left: 16,
    ready: false,
  });

  useLayoutEffect(() => {
    if (!p.open) return;
    const place = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pad = 12;
      const el = menuRef.current;
      const menuW = el?.offsetWidth || 216;
      const menuH = el?.offsetHeight || 320;

      let left: number;
      let top: number;

      if (anchorPoint) {
        left = anchorPoint.x;
        top = anchorPoint.y;
        if (left + menuW > vw - pad) left = anchorPoint.x - menuW;
        if (top + menuH > vh - pad) top = anchorPoint.y - menuH;
      } else if (anchorRect) {
        const spaceRight = vw - anchorRect.right - pad;
        const spaceLeft = anchorRect.left - pad;
        if (isOwn) {
          left = spaceLeft >= menuW ? anchorRect.left - menuW - 8 : anchorRect.right - menuW;
        } else {
          left = spaceRight >= menuW ? anchorRect.right + 8 : anchorRect.left;
        }
        top = anchorRect.top;
        if (top + menuH > vh - pad) {
          top = Math.max(pad, anchorRect.bottom - menuH);
        }
      } else {
        left = (vw - menuW) / 2;
        top = (vh - menuH) / 2;
      }

      left = Math.max(pad, Math.min(left, vw - menuW - pad));
      top = Math.max(pad, Math.min(top, vh - menuH - pad));
      setPos({ top, left, ready: true });
    };

    place();
    const raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  }, [p.open, anchorPoint, anchorRect, isOwn]);

  const act = (fn: () => void) => () => {
    p.onClose();
    fn();
  };

  return (
    <Dialog.Root open={p.open} onOpenChange={(o) => !o && p.onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/10" />
        <Dialog.Content
          ref={menuRef}
          aria-describedby={undefined}
          onClick={(e) => e.stopPropagation()}
          style={{
            top: pos.top,
            left: pos.left,
            opacity: pos.ready ? 1 : 0,
          }}
          className="fixed z-50 w-[216px] max-w-[calc(100vw-24px)] max-h-[82vh] overflow-y-auto rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] py-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.18)] outline-none transition-opacity duration-75"
        >
          <Dialog.Title className="sr-only">{t("chat_react")}</Dialog.Title>
          <div className="flex items-center justify-between gap-0.5 px-2.5 py-1.5">
            {SHEET_REACTIONS.slice(0, 6).map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={act(() => p.onToggleReaction(emoji))}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[17px] leading-none transition hover:scale-115 hover:bg-[var(--bg-secondary)]"
              >
                {emoji}
              </button>
            ))}
          </div>
          <div className="my-1 h-[0.8px] bg-[color-mix(in_srgb,var(--appbar-border)_40%,transparent)]" />
          <MenuItem icon={<Send2 size={16} color="currentColor" />} label={t("chat_action_reply")} onClick={act(p.onReply)} />
          {p.onEdit && isOwn && !message.isDeleted && message.contentType === "text" && (
            <MenuItem icon={<Edit2 size={16} color="currentColor" />} label={t("common_edit", undefined, "Edit")} onClick={act(p.onEdit)} />
          )}
          <MenuItem
            icon={message.isStarred ? <StarSlash size={16} color="currentColor" /> : <Star1 size={16} color="currentColor" />}
            label={message.isStarred ? t("unstar_action") : t("star_action")}
            onClick={act(p.onStar)}
          />
          {p.onInfo && isOwn && (
            <MenuItem icon={<InfoCircle size={16} color="currentColor" />} label={t("chat_action_info")} onClick={act(p.onInfo)} />
          )}
          {message.contentType !== "view_once" && (
            <MenuItem icon={<Forward size={16} color="currentColor" />} label={t("chat_action_forward")} onClick={act(p.onForward)} />
          )}
          {p.onPin && !message.isDeleted && (
            <MenuItem
              icon={<Pin className="h-4 w-4" />}
              label={message.meta?.pinnedAt ? t("chat_action_unpin") : t("chat_action_pin")}
              onClick={act(p.onPin)}
            />
          )}
          {text && (message.contentType === "text" || Boolean(message.meta?.text)) && (
            <MenuItem
              icon={<Copy size={16} color="currentColor" />}
              label={t("chat_link_copy")}
              onClick={act(() => {
                void navigator.clipboard
                  ?.writeText(text)
                  .then(() => useChatStore.getState().showToast(t("chat_link_copied")))
                  .catch(() => undefined);
              })}
            />
          )}
          {!isOwn && <MenuItem icon={<Flag className="h-4 w-4" />} label="Report" onClick={act(p.onReport)} />}
          {p.canTranslate && !p.translatedText && (
            <MenuItem icon={<Translate size={16} color="currentColor" />} label={t("chat_translate")} onClick={act(p.onTranslate)} />
          )}
          {p.translatedText && !isOwn && (
            <>
              <MenuItem
                icon={<Translate size={16} color="currentColor" />}
                label={p.isExpanded ? "Hide original" : "See original"}
                onClick={act(p.onSeeOriginal)}
              />
              <MenuItem
                icon={<Refresh size={16} color="currentColor" />}
                label={t("chat_action_translate_again")}
                onClick={act(p.onTranslateAgain)}
              />
            </>
          )}
          <div className="my-1 h-[0.8px] bg-[color-mix(in_srgb,var(--appbar-border)_40%,transparent)]" />
          <MenuItem icon={<Trash size={16} color="currentColor" />} label={t("chat_action_delete")} onClick={act(p.onDelete)} danger />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
