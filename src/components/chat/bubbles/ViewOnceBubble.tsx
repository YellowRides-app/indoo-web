"use client";

import type { LocalMessage } from "@/db/indooDb";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * view_once_bubble.dart: a ring with a 1 in it, or an empty dashed one after it
 * was opened. View-once media can be sent from Web, but never opened/viewed on Web —
 * only on the phone.
 */
export function ViewOnceBubble({ message, isOwn }: { message: LocalMessage; isOwn: boolean }) {
  const t = useT();
  const { video = false, opened = false } = message.meta?.viewOnce ?? {};
  return (
    <div className="flex select-none items-center gap-2.5 py-0.5">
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
        {!isOwn && !opened && (
          <p className="text-[12px] opacity-75">{t("web_view_once_open_on_phone", undefined, "Open It on Your Phone")}</p>
        )}
      </div>
    </div>
  );
}
