"use client";

import { useEffect } from "react";
import { ArrowLeft, BadgeCheck, Loader2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useChatStore } from "@/store/useChatStore";
import { officialService, useOfficialFeed } from "@/services/officialService";

/** Round IndooChat logo used for the official account everywhere. */
export function OfficialAvatar({ size = 48 }: { size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/logo.png"
      alt="IndooChat"
      width={size}
      height={size}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  );
}

/** Blue-tick mark next to the official account's name (Icons.verified_rounded). */
export function OfficialBadge({ size = 16 }: { size?: number }) {
  // Filled seal with a white tick, like Icons.verified_rounded.
  return (
    <BadgeCheck
      className="shrink-0"
      fill="var(--primary)"
      color="var(--bg-primary, #fff)"
      strokeWidth={2.2}
      style={{ width: size, height: size }}
    />
  );
}

function sameDay(a: number, b: number) {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

/** Read-only "IndooChat" chat (phone: official_chat_screen.dart). Only IndooChat can post here. */
export function OfficialChat() {
  const t = useT();
  const messages = useOfficialFeed((s) => s.messages);
  const loaded = useOfficialFeed((s) => s.loaded);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);

  useEffect(() => {
    void officialService.refresh().then(() => officialService.markRead());
  }, []);

  // Opened while a new one arrives: it is read.
  useEffect(() => {
    if (messages.length) officialService.markRead();
  }, [messages.length]);

  const dayLabel = (at: number) => {
    const now = Date.now();
    if (sameDay(at, now)) return t("common_today");
    if (sameDay(at, now - 86_400_000)) return t("common_yesterday");
    return new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  };

  return (
    <div className="flex h-full flex-col bg-[var(--bg-primary)]">
      <header className="flex h-[56px] shrink-0 items-center gap-2.5 border-b border-[var(--appbar-border)] bg-[var(--appbar-bg)] px-2 sm:px-4">
        <button
          type="button"
          onClick={() => setActiveChatId(null)}
          aria-label={t("common_back", undefined, "Back")}
          className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--appbar-text)] hover:bg-[var(--chatlist-active)] min-[600px]:hidden"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <OfficialAvatar size={36} />
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <span className="text-[17px] font-semibold text-[var(--appbar-text)]">IndooChat</span>
            <OfficialBadge size={16} />
          </div>
          <p className="text-[12px] text-[var(--text-secondary)]">{t("official_account")}</p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 py-3 pr-12">
        {!loaded && messages.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--primary)]" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full items-center justify-center p-8 text-center text-[var(--text-secondary)]">
            {t("official_empty")}
          </div>
        ) : (
          <div className="mx-auto max-w-[720px]">
            {messages.map((m, i) => {
              const newDay = i === 0 || !sameDay(messages[i - 1].createdAt, m.createdAt);
              return (
                <div key={m.id}>
                  {newDay && (
                    <div className="flex justify-center py-2">
                      <span className="rounded-[8px] bg-[var(--sys-msg-bg,var(--bg-secondary))] px-2.5 py-1 text-[12px] text-[var(--text-secondary)]">
                        {dayLabel(m.createdAt)}
                      </span>
                    </div>
                  )}
                  <div className="my-[3px] max-w-[75%] rounded-[12px] rounded-tl-[3px] border-[0.5px] border-[var(--bubble-in-border,var(--appbar-border))] bg-[var(--bubble-in-bg)] px-3 pb-1.5 pt-2 text-[var(--bubble-in-text)] min-[600px]:max-w-[65%]">
                    {m.title && <p className="mb-1 text-[15px] font-bold">{m.title}</p>}
                    <p className="whitespace-pre-wrap break-words text-[15px] leading-[1.35]">{m.body}</p>
                    <p className="mt-1 text-right text-[11px] text-[var(--text-timestamp)]">
                      {new Date(m.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="shrink-0 bg-[var(--inputbar-bg)] px-4 py-3.5 text-center text-[13px] text-[var(--text-secondary)]">
        {t("official_only_indoochat_can_send")}
      </div>
    </div>
  );
}
