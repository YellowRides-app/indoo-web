"use client";

import { indooDb, type LocalMessage } from "@/db/indooDb";
import { useT } from "@/lib/i18n";
import { chatService } from "@/services/chatService";
import { startOneToOneCall } from "@/components/calls/callApi";
import { useChatStore } from "@/store/useChatStore";

/**
 * contact_bubble.dart resolveContactUserId: the IndooChat user a shared card
 * points at — contactUserId, else the same phone number (last 10 digits), else
 * one exact, unambiguous name among known contacts.
 */
async function resolveContactUserId(meta: LocalMessage["meta"]): Promise<string | null> {
  const id = meta?.contactUserId?.trim();
  if (id) return id;
  const users = await indooDb.contacts.toArray();
  const digits = (s?: string | null) => (s ?? "").replace(/[^0-9]/g, "");
  const last10 = (s: string) => (s.length > 10 ? s.slice(-10) : s);
  const phone = last10(digits(meta?.contactPhone));
  if (phone.length >= 7) {
    const hit = users.find((u) => last10(digits(u.phone)) === phone);
    if (hit) return hit.userId;
  }
  const name = (meta?.contactName ?? "").trim().toLowerCase();
  if (!name) return null;
  const byName = users.filter((u) => (u.displayName ?? "").trim().toLowerCase() === name);
  return byName.length === 1 ? byName[0].userId : null;
}

/** contact_bubble.dart ContactBubble: avatar + name + number, then Message | Call. */
export function ContactBubble({ message, isOwn }: { message: LocalMessage; isOwn: boolean }) {
  const t = useT();
  const meta = message.meta;
  const name = meta?.contactName || meta?.text || message.decodedText || t("chat_contact");
  const phone = meta?.contactPhone ?? "";
  const initial = name.trim() ? name.trim()[0].toUpperCase() : "?";
  const toast = (m: string) => useChatStore.getState().showToast(m);
  const actionColor = isOwn ? "currentColor" : "var(--primary)";

  const onMessage = async () => {
    const userId = await resolveContactUserId(meta);
    if (!userId) {
      toast(t("web_contact_not_on_app", undefined, "This contact is not on IndooChat yet."));
      return;
    }
    try {
      const chat = await chatService.createDirectConversation(userId);
      const s = useChatStore.getState();
      s.setActiveNavTab("chats");
      s.setActiveChatId(chat.id);
    } catch {
      toast(t("web_contact_open_failed", undefined, "Could not open the chat. Check your connection."));
    }
  };

  const onCall = async () => {
    const userId = await resolveContactUserId(meta);
    if (userId) {
      await startOneToOneCall({ userId, name, avatarUrl: null }, "audio");
    } else if (phone) {
      // Not on IndooChat: fall back to the dialer.
      window.location.href = `tel:${phone.replace(/\s+/g, "")}`;
    } else {
      toast(t("web_contact_not_on_app", undefined, "This contact is not on IndooChat yet."));
    }
  };

  return (
    <div className="w-[240px] max-w-full">
      <div className="flex items-center px-2.5 py-2">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--bg-secondary)] text-[16px] font-bold text-[var(--primary)]"
        >
          {initial}
        </span>
        <div className="ms-2.5 min-w-0 flex-1">
          <p className="truncate text-[15px] font-bold">{name}</p>
          {phone && <p className="mt-px truncate text-[11px] opacity-70">{phone}</p>}
        </div>
      </div>
      <div className="h-px bg-current opacity-15" />
      <div
        className="flex items-center rounded-b-[8px]"
        style={{ background: isOwn ? "rgba(0,0,0,0.14)" : "color-mix(in srgb, currentColor 5%, transparent)" }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void onMessage();
          }}
          className="flex-1 py-2.5 text-center text-[13px] font-semibold hover:bg-black/5"
          style={{ color: actionColor }}
        >
          {t("chat_message")}
        </button>
        <span className="h-[22px] w-[0.8px] bg-current opacity-20" />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void onCall();
          }}
          className="flex-1 py-2.5 text-center text-[13px] font-semibold hover:bg-black/5"
          style={{ color: actionColor }}
        >
          {t("chat_call")}
        </button>
      </div>
    </div>
  );
}
