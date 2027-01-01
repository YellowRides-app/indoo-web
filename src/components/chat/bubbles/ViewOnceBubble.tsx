"use client";

import { useState } from "react";
import { indooDb, type LocalMessage } from "@/db/indooDb";
import { OnceViewerModal } from "@/components/chat/OnceViewerModal";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * view_once_bubble.dart: a ring with a 1 in it, or an empty dashed one after it
 * was opened. Opens OnceViewerModal when mediaUrl is present (dev relay / decrypted),
 * otherwise falls back to "Open It on Your Phone".
 */
export function ViewOnceBubble({ message, isOwn }: { message: LocalMessage; isOwn: boolean }) {
  const t = useT();
  const [viewerOpen, setViewerOpen] = useState(false);
  const { video = false, opened = false } = message.meta?.viewOnce ?? {};
  const canOpenHere = !isOwn && !opened && Boolean(message.meta?.mediaUrl);

  const handleClose = async () => {
    setViewerOpen(false);
    await indooDb.messages
      .update(message.id, {
        meta: {
          kind: "view_once",
          viewOnce: { video, opened: true },
        },
      })
      .catch(() => undefined);
  };

  const inner = (
    <div className="flex items-center gap-2.5 py-0.5">
      <span className="sr-only">{t("chat_view_once", undefined, "View Once")}</span>
      <span
        aria-hidden
        className={cn(
          "flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border-[1.6px] border-current text-[14px] font-extrabold leading-none",
          opened && "border-dashed opacity-70"
        )}
      >
        {opened ? null : "1"}
      </span>
      <div className="min-w-0 text-start">
        <p className={cn("text-[15px]", opened && "italic")}>
          {opened
            ? t("chat_view_once_opened", undefined, "Opened")
            : video
              ? t("chat_view_once_video", undefined, "Video")
              : t("chat_view_once_photo", undefined, "Photo")}
        </p>
        {!isOwn && !opened && !canOpenHere && (
          <p className="text-[12px] opacity-75">{t("web_view_once_open_on_phone", undefined, "Open It on Your Phone")}</p>
        )}
      </div>
    </div>
  );

  if (!canOpenHere) return inner;

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setViewerOpen(true);
        }}
        className="indoo-pressable flex w-full items-center text-start"
      >
        {inner}
      </button>
      <OnceViewerModal message={viewerOpen ? message : null} onClose={() => void handleClose()} />
    </>
  );
}
