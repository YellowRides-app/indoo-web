"use client";

import { useEffect, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useLiveQuery } from "dexie-react-hooks";
import { Loader2, Star, X } from "lucide-react";
import { DocumentText, Gallery, Location, Microphone2, Star1 } from "iconsax-react";
import { indooDb, type LocalMessage } from "@/db/indooDb";
import { chatService } from "@/services/chatService";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { formatChatTimestamp } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { InfoScreen, mediaTimeLabel } from "@/components/chat/info/InfoUi";

const cleanText = (s?: string | null) => {
  const t = s?.trim() ?? "";
  return t.startsWith("[") && t.endsWith("]") ? "" : t;
};

/** message_actions_menu.dart MessagePreviewCard: "Sender · time" then the message. */
function MessagePreviewCard({ message }: { message: LocalMessage }) {
  const t = useT();
  const selfId = useAuthStore((s) => s.user?.userId);
  const sender = message.senderId === selfId ? t("common_you") : message.senderName || "";
  const text = cleanText(message.meta?.text ?? message.decodedText);
  const meta = message.meta;
  let body: ReactNode = text ? (
    <p className="whitespace-pre-wrap break-words text-[15px] text-[var(--text-primary)]">{text}</p>
  ) : null;
  if ((message.contentType === "image" || message.contentType === "video") && meta?.mediaUrl) {
    body = (
      <div className="space-y-2">
        {message.contentType === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={meta.mediaUrl} alt="" className="max-h-48 rounded-[10px] object-cover" />
        ) : (
          <video src={meta.mediaUrl} preload="metadata" className="max-h-48 rounded-[10px]" />
        )}
        {text && <p className="text-[15px] text-[var(--text-primary)]">{text}</p>}
      </div>
    );
  } else if (message.contentType === "document" || message.contentType === "audio" || message.contentType === "voice_note") {
    const isAudio = message.contentType !== "document";
    body = (
      <div className="flex items-center gap-2 text-[15px] text-[var(--text-primary)]">
        {isAudio ? <Microphone2 size={20} color="var(--primary)" /> : <DocumentText size={20} color="var(--primary)" />}
        <span className="truncate">{meta?.mediaName || (isAudio ? t("chat_voice_message", undefined, "Voice message") : t("chat_document"))}</span>
      </div>
    );
  } else if ((message.contentType === "location" || message.contentType === "live_location") && meta) {
    body = (
      <div className="flex items-center gap-2 text-[15px] text-[var(--text-primary)]">
        <Location size={20} color="var(--primary)" />
        <span className="truncate">{meta.address || `${meta.latitude?.toFixed(4)}, ${meta.longitude?.toFixed(4)}`}</span>
      </div>
    );
  } else if (!body && message.contentType === "media_album") {
    body = <Gallery size={20} color="var(--primary)" />;
  }
  return (
    <div className="pr-6">
      <div className="mb-1.5 flex min-w-0 items-baseline">
        <span className="truncate text-[13px] font-semibold text-[var(--primary)]">{sender}</span>
        <span className="shrink-0 whitespace-pre text-[12px] text-[var(--text-tertiary)]">
          {"  ·  "}
          {mediaTimeLabel(message.createdAt, { today: t("common_today"), yesterday: t("common_yesterday") })}
        </span>
      </div>
      {body}
    </div>
  );
}

/** starred_messages_screen.dart: one chat's starred messages (from group/contact info). */
export function StarredMessagesScreen({ chatId, onBack }: { chatId: string; onBack: () => void }) {
  const t = useT();
  const starred = useLiveQuery(
    () =>
      indooDb.messages
        .where("conversationId")
        .equals(chatId)
        .filter((m) => Boolean(m.isStarred && !m.isDeleted))
        .toArray()
        .then((l) => l.sort((a, b) => b.createdAt - a.createdAt)),
    [chatId]
  );
  return (
    <InfoScreen title={<span className="font-normal">{t("starred_title")}</span>} centerTitle={false} onBack={onBack}>
      {!starred ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-7 w-7 animate-spin text-[var(--primary)]" />
        </div>
      ) : starred.length === 0 ? (
        <div className="flex min-h-[60vh] flex-col items-center justify-center p-8 text-center">
          <Star1 size={48} color="var(--text-tertiary)" className="opacity-60" />
          <p className="mt-3 text-[15px] text-[var(--text-secondary)]">{t("starred_empty")}</p>
        </div>
      ) : (
        <div className="space-y-3 p-4">
          {starred.map((m) => (
            <div
              key={m.id}
              className="group relative rounded-[16px] p-4"
              style={{ background: "color-mix(in srgb, var(--bg-secondary) 50%, transparent)" }}
            >
              <MessagePreviewCard message={m} />
              <Star className="absolute right-4 top-4 h-4 w-4 fill-[#F5B400] text-[#F5B400]" />
              {/* The phone swipes left to unstar. */}
              <button
                type="button"
                onClick={() => chatService.starMessage(m.conversationId, m.id, false)}
                className="absolute bottom-3 right-4 rounded-full px-2 py-1 text-[13px] text-[var(--error)] opacity-0 transition-opacity hover:bg-[color-mix(in_srgb,var(--error)_10%,transparent)] focus:opacity-100 group-hover:opacity-100"
              >
                {t("unstar_action")}
              </button>
            </div>
          ))}
        </div>
      )}
    </InfoScreen>
  );
}

export function StarredMessagesModal() {
  const t = useT();
  const open = useChatStore((s) => s.starredModalOpen);
  const setOpen = useChatStore((s) => s.setStarredModalOpen);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const setActiveNavTab = useChatStore((s) => s.setActiveNavTab);
  const lockedChatIds = useChatStore((s) => s.lockedChatIds);

  const [remoteStarred, setRemoteStarred] = useState<LocalMessage[]>([]);
  const [loading, setLoading] = useState(false);

  const localStarred = useLiveQuery(
    () => indooDb.messages.filter((m) => Boolean(m.isStarred && !m.isDeleted)).toArray(),
    [],
    []
  );
  const chats = useLiveQuery(() => indooDb.chats.toArray(), [], []);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    chatService
      .getStarredMessages()
      .then(setRemoteStarred)
      .finally(() => setLoading(false));
  }, [open]);

  const combined = (() => {
    const map = new Map<string, LocalMessage>();
    for (const m of remoteStarred) {
      if (!lockedChatIds.includes(m.conversationId)) map.set(m.id, m);
    }
    for (const m of localStarred ?? []) {
      if (!lockedChatIds.includes(m.conversationId)) map.set(m.id, m);
    }
    return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
  })();

  const chatTitleMap = new Map((chats ?? []).map((c) => [c.id, c.title]));

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[82vh] w-[94vw] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-5 text-[var(--text-primary)] shadow-[var(--shadow-modal)]">
          <div className="flex items-center justify-between border-b border-[var(--appbar-border)] pb-3">
            <div className="flex items-center gap-2">
              <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
              <Dialog.Title className="text-[17px] font-semibold">{t("starred_title")}</Dialog.Title>
            </div>
            <Dialog.Close aria-label={t("common_close", undefined, "Close")} className="pointer-coarse:p-2.5 indoo-pressable rounded-full p-1.5 text-[var(--appbar-icons)] hover:bg-[var(--chatlist-active)]">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
            {loading && combined.length === 0 ? (
              <div className="flex justify-center py-10">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />
              </div>
            ) : combined.length === 0 ? (
              <div className="py-10 text-center">
                <Star className="mx-auto h-9 w-9 text-[var(--text-tertiary)]" />
                <p className="mt-2 text-[14px] font-semibold">{t("web_starred_empty_title", undefined, "No starred messages yet")}</p>
                <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                  {t("starred_empty")}
                </p>
              </div>
            ) : (
              combined.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setActiveChatId(m.conversationId);
                    setActiveNavTab("chats");
                    setOpen(false);
                  }}
                  className="indoo-pressable w-full rounded-[14px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] p-3 text-left hover:bg-[var(--chatlist-active)]"
                >
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                    <span className="font-semibold text-[var(--primary)]">
                      {chatTitleMap.get(m.conversationId) || t("web_starred_conversation_fallback", undefined, "Conversation")}
                    </span>
                    <span>{formatChatTimestamp(m.createdAt)}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[13.5px] text-[var(--text-primary)]">
                    {m.decodedText}
                  </p>
                </button>
              ))
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

