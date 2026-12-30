"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useLiveQuery } from "dexie-react-hooks";
import { Loader2, MessageSquare, Search, Users, X } from "lucide-react";
import { indooDb, type LocalMessage } from "@/db/indooDb";
import { chatService } from "@/services/chatService";
import { useChatStore } from "@/store/useChatStore";
import { formatChatTimestamp } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { messageMatchesQuery } from "@/lib/searchMatch";

export function GlobalSearchModal() {
  const t = useT();
  const open = useChatStore((s) => s.globalSearchModalOpen);
  const setOpen = useChatStore((s) => s.setGlobalSearchModalOpen);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const setActiveNavTab = useChatStore((s) => s.setActiveNavTab);
  const lockedChatIds = useChatStore((s) => s.lockedChatIds);

  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [remoteGroups, setRemoteGroups] = useState<Array<{ id: string; name: string; conversationId?: string }>>([]);
  const [remoteUsers, setRemoteUsers] = useState<
    Array<{ userId?: string; id?: string; displayName?: string; phone?: string }>
  >([]);

  const localMessages = useLiveQuery(
    () =>
      query.trim().length >= 2
        ? indooDb.messages
            .filter(
              (m) =>
                !lockedChatIds.includes(m.conversationId) &&
                messageMatchesQuery(m, query)
            )
            .toArray()
        : Promise.resolve([] as LocalMessage[]),
    [query, lockedChatIds],
    [] as LocalMessage[]
  );
  const chats = useLiveQuery(() => indooDb.chats.toArray(), [], []);
  const lockedPeerIds = new Set(
    (chats ?? []).filter((c) => lockedChatIds.includes(c.id) && c.peerUserId).map((c) => c.peerUserId as string)
  );
  const visibleChats = (chats ?? []).filter((c) => !lockedChatIds.includes(c.id));
  const chatMap = new Map(visibleChats.map((c) => [c.id, c.title]));
  const q = query.trim().toLowerCase();
  const chatHits = q.length >= 1 ? visibleChats.filter((c) => c.title.toLowerCase().includes(q)).slice(0, 20) : [];
  const chatHitIds = new Set(chatHits.map((c) => c.id));
  const groupHits = remoteGroups.filter(
    (g) => !chatHitIds.has(g.conversationId || g.id) && !lockedChatIds.includes(g.conversationId || g.id)
  );
  const visibleRemoteUsers = remoteUsers.filter((u) => !lockedPeerIds.has(u.userId || u.id || ""));

  const openChat = (id: string) => {
    useChatStore.setState({ activeCommunityId: null, settingsPaneOpen: false, settingsDrawerOpen: false });
    setActiveNavTab("chats");
    setActiveChatId(id);
    setOpen(false);
  };

  const handleSearch = async (val: string) => {
    setQuery(val);
    if (val.trim().length < 2) {
      setRemoteUsers([]);
      setRemoteGroups([]);
      return;
    }
    setBusy(true);
    try {
      const res = await chatService.globalSearch(val.trim());
      setRemoteUsers(res.users ?? []);
      setRemoteGroups(
        ((res.groups ?? []) as Array<{ id: string; name: string; conversationId?: string }>).filter((g) => g && g.id)
      );
    } catch {
      // keep local results
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[82vh] w-[94vw] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-5 text-[var(--text-primary)] shadow-[var(--shadow-modal)]">
          <div className="flex items-center justify-between border-b border-[var(--appbar-border)] pb-3">
            <Dialog.Title className="text-[17px] font-semibold">{t("web_global_search_title", undefined, "Search Chats & People")}</Dialog.Title>
            <Dialog.Close aria-label={t("common_close", undefined, "Close")} className="pointer-coarse:p-2.5 indoo-pressable rounded-full p-1.5 text-[var(--appbar-icons)] hover:bg-[var(--chatlist-active)]">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div className="mt-3 flex items-center gap-2 rounded-[20px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 py-2.5 focus-within:border-2 focus-within:border-[var(--primary)]">
            <Search className="h-4 w-4 text-[var(--input-placeholder)]" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder={t("web_global_search_hint", undefined, "Search messages, contacts, or groups...")}
              className="flex-1 bg-transparent text-[14px] outline-none placeholder:text-[var(--input-placeholder)]"
            />
            {busy && <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" />}
          </div>

          <div className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1">
            {chatHits.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
                  {t("web_global_search_chats", undefined, "Chats")}
                </p>
                {chatHits.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => openChat(c.id)}
                    className="flex w-full items-center gap-2.5 rounded-[12px] bg-[var(--bg-primary)] px-3 py-2 text-left hover:bg-[var(--chatlist-active)]"
                  >
                    {c.kind === "group" ? (
                      <Users className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                    ) : (
                      <MessageSquare className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                    )}
                    <p className="min-w-0 truncate text-[13.5px] font-semibold">{c.title}</p>
                  </button>
                ))}
              </div>
            )}

            {groupHits.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
                  {t("web_global_search_groups", undefined, "Groups")}
                </p>
                {groupHits.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => openChat(g.conversationId || g.id)}
                    className="flex w-full items-center gap-2.5 rounded-[12px] bg-[var(--bg-primary)] px-3 py-2 text-left hover:bg-[var(--chatlist-active)]"
                  >
                    <Users className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                    <p className="min-w-0 truncate text-[13.5px] font-semibold">{g.name}</p>
                  </button>
                ))}
              </div>
            )}

            {visibleRemoteUsers.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
                  {t("web_global_search_people", undefined, "People")}
                </p>
                {visibleRemoteUsers.map((u) => {
                  const uid = u.userId || u.id || "";
                  return (
                    <button
                      key={uid}
                      type="button"
                      onClick={async () => {
                        if (!uid) return;
                        const chat = await chatService.createDirectConversation(uid);
                        openChat(chat.id);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-[12px] bg-[var(--bg-primary)] px-3 py-2 text-left hover:bg-[var(--chatlist-active)]"
                    >
                      <Users className="h-4 w-4 text-[var(--primary)]" />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-semibold">
                          {u.displayName || u.phone || uid}
                        </p>
                        {u.phone && <p className="text-[11px] text-[var(--text-secondary)]">{u.phone}</p>}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {(localMessages ?? []).length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
                  {t("web_global_search_messages_count", { count: localMessages?.length ?? 0 }, "Messages ({count})")}
                </p>
                {(localMessages ?? []).slice(0, 40).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      useChatStore.getState().setPendingJumpMessageId(m.id);
                      openChat(m.conversationId);
                    }}
                    className="flex w-full items-start gap-2.5 rounded-[12px] bg-[var(--bg-primary)] px-3 py-2 text-left hover:bg-[var(--chatlist-active)]"
                  >
                    <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                        <span className="font-semibold text-[var(--primary)]">
                          {chatMap.get(m.conversationId) || t("web_global_search_chat_fallback", undefined, "Chat")}
                        </span>
                        <span>{formatChatTimestamp(m.createdAt)}</span>
                      </div>
                      <p className="line-clamp-2 text-[13px]">{m.decodedText}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {query.trim().length >= 2 &&
              !busy &&
              visibleRemoteUsers.length === 0 &&
              chatHits.length === 0 &&
              groupHits.length === 0 &&
              (localMessages ?? []).length === 0 && (
                <p className="py-8 text-center text-[13px] text-[var(--text-secondary)]">
                  {t("web_global_search_no_results", { query }, "No results found for “{query}”")}
                </p>
              )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
