"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Loader2, Megaphone, RotateCw, Search, Send, Trash2, X } from "lucide-react";
import { useChatStore } from "@/store/useChatStore";
import { chatService } from "@/services/chatService";
import { Avatar } from "@/components/common/Avatar";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface Contact {
  userId: string;
  name: string;
  phone: string;
  about?: string | null;
  avatarUrl?: string | null;
}

interface BroadcastList {
  id: string;
  name: string;
  memberIds: string[];
  memberNames: string[];
  lastMessage?: string;
  updatedAt: number;
}

const LOCAL_CONTACTS_KEY = "indoochat-web-contacts";
const BROADCAST_LISTS_KEY = "indoochat-broadcast-lists-v1";

function readLocalContacts(): Contact[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(window.localStorage.getItem(LOCAL_CONTACTS_KEY) || "[]");
    return Array.isArray(v) ? (v as Contact[]) : [];
  } catch {
    return [];
  }
}

function readBroadcastLists(): BroadcastList[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(window.localStorage.getItem(BROADCAST_LISTS_KEY) || "[]");
    return Array.isArray(v) ? (v as BroadcastList[]) : [];
  } catch {
    return [];
  }
}

function saveBroadcastLists(lists: BroadcastList[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BROADCAST_LISTS_KEY, JSON.stringify(lists));
  } catch {
    // ignore quota errors
  }
}

function formatPhone(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.length === 10) return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return raw.startsWith("+") ? raw : `+${raw}`;
}

/**
 * Broadcast lists screen: send one message to multiple contacts privately at once.
 * Each recipient receives it as a normal 1:1 message and replies only to you.
 */
export function BroadcastListsModal() {
  const t = useT();
  const open = useChatStore((s) => s.broadcastModalOpen);
  const setOpen = useChatStore((s) => s.setBroadcastModalOpen);
  const showToast = useChatStore((s) => s.showToast);
  const onlineUsers = useChatStore((s) => s.onlineUsers);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [lists, setLists] = useState<BroadcastList[]>([]);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [listName, setListName] = useState("");
  const [messageText, setMessageText] = useState("");
  const [sending, setSending] = useState(false);

  const toast = useCallback((msg: string) => showToast?.(msg), [showToast]);

  const load = useCallback(
    async (manualRefresh = false) => {
      setLoading(true);
      const local = readLocalContacts();
      const names = new Map(local.map((c) => [c.userId, c.name]));
      try {
        const remote = await chatService.getContacts();
        const merged = new Map<string, Contact>();
        for (const c of remote) {
          merged.set(c.userId, {
            userId: c.userId,
            name: names.get(c.userId) || c.localName || c.displayName || c.phone || "",
            phone: c.phone || "",
            about: c.about ?? null,
            avatarUrl: c.avatarUrl,
          });
        }
        for (const c of local) if (!merged.has(c.userId)) merged.set(c.userId, c);
        setContacts([...merged.values()].sort((a, b) => a.name.localeCompare(b.name)));
        if (manualRefresh) toast(t("web_contacts_refreshed", undefined, "Contacts refreshed"));
      } catch {
        setContacts(local.sort((a, b) => a.name.localeCompare(b.name)));
        if (manualRefresh) toast(t("web_contacts_refreshed", undefined, "Contacts refreshed"));
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSearching(false);
    setLists(readBroadcastLists());
    void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    const qDigits = q.replace(/\D/g, "");
    return contacts.filter((c) => {
      if (c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)) return true;
      return Boolean(qDigits && c.phone.replace(/\D/g, "").includes(qDigits));
    });
  }, [contacts, query]);

  const toggleContact = (userId: string) => {
    setSelectedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleSendBroadcast = async () => {
    const body = messageText.trim();
    if (selectedIds.length < 2) {
      toast("Pick at least 2 contacts");
      return;
    }
    if (!body) {
      toast("Type a message to send");
      return;
    }
    setSending(true);
    try {
      let sentCount = 0;
      for (const uid of selectedIds) {
        const chat = await chatService.createDirectConversation(uid);
        await chatService.sendMessage(chat.id, { kind: "text", text: body }, { kind: "direct" });
        sentCount += 1;
      }

      const memberNames = selectedIds.map(
        (id) => contacts.find((c) => c.userId === id)?.name || "Contact"
      );
      const title =
        listName.trim() ||
        (memberNames.length <= 2
          ? memberNames.join(", ")
          : `${memberNames.slice(0, 2).join(", ")} +${memberNames.length - 2}`);
      const nextList: BroadcastList = {
        id: `bc-${Date.now()}`,
        name: title,
        memberIds: [...selectedIds],
        memberNames,
        lastMessage: body,
        updatedAt: Date.now(),
      };
      const updated = [nextList, ...lists.filter((l) => l.id !== nextList.id)];
      setLists(updated);
      saveBroadcastLists(updated);
      setMessageText("");
      setListName("");
      toast(t("web_broadcast_sent", { count: sentCount }, "Broadcast sent to {count} contacts"));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not send broadcast");
    } finally {
      setSending(false);
    }
  };

  const deleteList = (id: string) => {
    const updated = lists.filter((l) => l.id !== id);
    setLists(updated);
    saveBroadcastLists(updated);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
      <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-[var(--appbar-border)] bg-[var(--appbar-bg)] px-2">
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label={t("common_back", undefined, "Back")}
          className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
        >
          <ArrowLeft className="h-5 w-5 rtl:rotate-180" />
        </button>
        <div className="min-w-0 flex-1">
          {searching ? (
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("contacts_search_hint", undefined, "Search name or number...")}
                className="w-full bg-transparent text-[15px] outline-none placeholder:text-[var(--text-tertiary)]"
              />
            </div>
          ) : (
            <div className="text-center min-[600px]:text-start">
              <p className="text-[17px] font-bold leading-tight">{t("broadcast_lists")}</p>
              <p className="text-[12px] text-[var(--text-secondary)]">
                {lists.length > 0
                  ? t("broadcast_lists")
                  : t("contacts_count", { count: contacts.length })}
              </p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            if (searching) setQuery("");
            setSearching((v) => !v);
          }}
          aria-label="Search contacts"
          className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
        >
          {searching ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}
        </button>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={loading}
          aria-label="Refresh"
          className="mr-1 flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)] disabled:opacity-60"
        >
          <RotateCw className={cn("h-5 w-5", loading && "animate-spin")} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px] pb-8">
          {/* Explainer card */}
          <div className="mx-4 mt-4 flex items-start gap-3 rounded-[16px] border border-[var(--badge-primary-border)] bg-[var(--badge-primary-bg)] p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)]">
              <Megaphone className="h-5 w-5" />
            </span>
            <p className="text-[13.5px] leading-relaxed text-[var(--text-primary)]">
              {t("broadcast_empty")}
            </p>
          </div>

          {/* Saved Broadcast lists */}
          {lists.length > 0 && (
            <div className="mt-4">
              <p className="px-4 pb-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                {t("web_broadcast_your_lists", undefined, "Your broadcast lists")}
              </p>
              <div className="space-y-1 px-2">
                {lists.map((list) => (
                  <div
                    key={list.id}
                    className="flex items-center gap-3 rounded-[14px] px-3 py-2.5 hover:bg-[var(--chatlist-active)]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedIds(list.memberIds);
                        setListName(list.name);
                        toast(`Loaded "${list.name}" (${list.memberIds.length} contacts)`);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-start"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--bg-secondary)] text-[var(--primary)]">
                        <Megaphone className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-[var(--text-primary)]">
                          {list.name}
                        </span>
                        <span className="block truncate text-[12.5px] text-[var(--text-secondary)]">
                          {t("broadcast_recipients", { count: list.memberIds.length })}
                          {list.lastMessage ? ` · ${list.lastMessage}` : ""}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteList(list.id)}
                      aria-label={`Delete ${list.name}`}
                      className="rounded-full p-2 text-[var(--text-tertiary)] hover:bg-[#FF3B30]/10 hover:text-[#FF3B30]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* New broadcast composer card */}
          <div className="mx-4 mt-4 rounded-[18px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)]/55 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[16px] font-bold text-[var(--text-primary)]">{t("broadcast_new")}</p>
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[12px] font-semibold",
                  selectedIds.length >= 2
                    ? "bg-[var(--primary)] text-[var(--on-primary)]"
                    : "bg-[var(--bg-primary)] text-[var(--text-secondary)]"
                )}
              >
                {t("chat_selection_count", { count: selectedIds.length }, "{count} selected")}
              </span>
            </div>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              {t("broadcast_hint")}
            </p>

            <div className="mt-3 space-y-2.5">
              <input
                type="text"
                value={listName}
                onChange={(e) => setListName(e.target.value)}
                maxLength={50}
                placeholder={t("broadcast_name")}
                className="h-[40px] w-full rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3 text-[14px] outline-none focus:border-2 focus:border-[var(--primary)]"
              />
              <div className="flex items-end gap-2">
                <textarea
                  rows={2}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder={t("web_broadcast_msg_hint", undefined, "Type a message to send to selected contacts...")}
                  className="min-h-[44px] flex-1 resize-none rounded-[14px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3.5 py-2.5 text-[14px] outline-none focus:border-2 focus:border-[var(--primary)]"
                />
                <button
                  type="button"
                  disabled={sending || selectedIds.length < 2 || !messageText.trim()}
                  onClick={() => void handleSendBroadcast()}
                  className="indoo-pressable flex h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--primary)] px-4 text-[14px] font-semibold text-[var(--on-primary)] disabled:opacity-45"
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {t("chat_send", undefined, "Send")}
                </button>
              </div>
            </div>
          </div>

          {/* Contacts list below */}
          <p className="px-4 pb-2 pt-5 text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--text-secondary)]">
            {t("web_broadcast_contacts", undefined, "Contacts")}
          </p>
          {filteredContacts.length > 0 ? (
            filteredContacts.map((c) => {
              const on = selectedIds.includes(c.userId);
              const formattedPhone = c.phone ? formatPhone(c.phone) : "";
              const sub = formattedPhone && c.about ? `${formattedPhone} · ${c.about}` : formattedPhone || c.about;
              return (
                <button
                  key={c.userId}
                  type="button"
                  onClick={() => toggleContact(c.userId)}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-start hover:bg-[var(--chatlist-active)]"
                >
                  <Avatar name={c.name || c.phone} src={c.avatarUrl} size="md" fallback="initials" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate text-[16px] font-medium">
                      <span className="truncate">{c.name || formattedPhone}</span>
                      {onlineUsers[c.userId] && <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--online)]" />}
                    </span>
                    {sub && <span className="block truncate text-[13px] text-[var(--text-secondary)]">{sub}</span>}
                  </span>
                  <span
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border transition",
                      on
                        ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]"
                        : "border-[var(--appbar-border)]"
                    )}
                  >
                    {on && <Check className="h-3.5 w-3.5" />}
                  </span>
                </button>
              );
            })
          ) : (
            <p className="px-6 py-10 text-center text-[14px] text-[var(--text-secondary)]">
              {query ? t("web_broadcast_no_match", undefined, "No matching contacts") : t("web_broadcast_no_contacts", undefined, "No contacts yet")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
