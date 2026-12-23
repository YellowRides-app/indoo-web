"use client";
/* eslint-disable @next/next/no-img-element -- blob: and gateway media URLs, not optimisable by next/image */

import { useCallback, useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, Phone, Video, X } from "lucide-react";
import { Refresh, SearchNormal, User } from "iconsax-react";
import { chatService } from "@/services/chatService";
import { useT } from "@/lib/i18n";
import { startOneToOneCall, type CallMediaType, type CallPeer } from "./callApi";

interface Contact {
  userId: string;
  name: string;
  phone: string;
  about?: string | null;
  avatarUrl?: string | null;
}

/** Names saved with "New contact" on the web (see NewChatModal). */
function readLocalNames(): Map<string, string> {
  try {
    const v = JSON.parse(window.localStorage.getItem("indoochat-web-contacts") || "[]") as Array<{
      userId: string;
      name: string;
    }>;
    return new Map((Array.isArray(v) ? v : []).map((c) => [c.userId, c.name]));
  } catch {
    return new Map();
  }
}

function formatPhone(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  if (d.length === 10 && !raw.startsWith("+")) return `${d.slice(0, 5)} ${d.slice(5)}`;
  return raw;
}

function initials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((p) => p && !p.startsWith("+"));
  if (!parts.length) return "";
  return ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] ?? "" : "")).toUpperCase();
}

/**
 * "New call" (phone: contacts/select?forCall=true, then a Voice / Video sheet).
 */
export function NewCallPicker({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<CallPeer | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const names = readLocalNames();
    try {
      const remote = await chatService.getContacts();
      setContacts(
        remote
          .filter((c) => c.userId)
          .map((c) => ({
            userId: c.userId,
            name: names.get(c.userId) || c.localName || c.displayName || c.phone || "",
            phone: c.phone || "",
            avatarUrl: c.avatarUrl,
          }))
          .sort((a, b) => a.name.localeCompare(b.name))
      );
    } catch {
      setContacts([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () => (q ? contacts.filter((c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)) : contacts),
    [contacts, q]
  );

  const call = async (type: CallMediaType) => {
    const peer = picked;
    setPicked(null);
    if (!peer) return;
    onClose();
    await startOneToOneCall(peer, type);
  };

  return (
    <Dialog.Root open onOpenChange={(o) => !o && (picked ? setPicked(null) : onClose())}>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[55] flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] outline-none"
        >
          <header className="flex h-[64px] shrink-0 items-center gap-1 border-b border-[var(--appbar-border)] bg-[var(--appbar-bg,var(--bg-primary))] px-2">
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
              aria-label={t("common_back", undefined, "Back")}
            >
              <ArrowLeft className="h-6 w-6" />
            </button>
            {searching ? (
              <div className="flex h-[40px] min-w-0 flex-1 items-center gap-2 rounded-full border border-[var(--appbar-border)] bg-[var(--bg-input)] px-3">
                <SearchNormal size={16} color="var(--text-tertiary)" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("contacts_search_hint")}
                  className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--text-tertiary)]"
                />
              </div>
            ) : (
              <div className="min-w-0 flex-1">
                <Dialog.Title className="text-[18px] font-bold leading-tight">New call</Dialog.Title>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {loading ? t("contacts_syncing") : t("contacts_count", { count: contacts.length })}
                </p>
              </div>
            )}
            {searching && <Dialog.Title className="sr-only">New call</Dialog.Title>}
            <button aria-label={searching ? t("common_close", undefined, "Close") : t("chat_action_search", undefined, "Search")}
              type="button"
              onClick={() => {
                setSearching((v) => !v);
                setQuery("");
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
            >
              {searching ? <X className="h-5 w-5" /> : <SearchNormal size={20} color="var(--text-primary)" />}
            </button>
            <button aria-label={t("web_refresh", undefined, "Refresh")}
              type="button"
              onClick={() => void load()}
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
            >
              <Refresh size={20} color="var(--text-primary)" />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="flex justify-center py-12">
                <span className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--primary)]/30 border-t-[var(--primary)]" />
              </div>
            ) : filtered.length === 0 ? (
              <p className="p-6 text-center text-[14px] text-[var(--text-secondary)]">
                {q
                  ? "No matching contacts"
                  : "No contacts available to call yet. Sync contacts or open a conversation with an IndooChat user."}
              </p>
            ) : (
              <>
                <p className="px-4 pb-[6px] pt-6 text-[11px] font-semibold uppercase tracking-[1.2px] text-[var(--text-secondary)]">
                  Contacts on IndooChat
                </p>
                {filtered.map((c) => (
                  <button
                    key={c.userId}
                    type="button"
                    onClick={() => setPicked({ userId: c.userId, name: c.name || c.phone, avatarUrl: c.avatarUrl })}
                    className="flex w-full items-center gap-3 px-4 py-[10px] text-left hover:bg-[var(--chatlist-active)]"
                  >
                    <span className="flex h-[48px] w-[48px] shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--appbar-border)] bg-[var(--bg-secondary)] text-[13px] font-semibold tracking-[0.5px] text-[var(--text-secondary)]">
                      {c.avatarUrl ? (
                        <img src={c.avatarUrl} alt="" className="h-full w-full object-cover" />
                      ) : initials(c.name) ? (
                        initials(c.name)
                      ) : (
                        <User size={20} color="var(--text-tertiary)" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{c.name || c.phone}</span>
                      <span className="mt-[2px] block truncate text-[12px] text-[var(--text-secondary)]">
                        {c.about || formatPhone(c.phone)}
                      </span>
                    </span>
                  </button>
                ))}
              </>
            )}
          </div>

          {/* Voice / video choice (phone: showNativeAlert sheet) */}
          <Dialog.Root open={Boolean(picked)} onOpenChange={(o) => !o && setPicked(null)}>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/50" />
              <Dialog.Content
                aria-describedby={undefined}
                className="fixed inset-x-0 bottom-0 z-[71] mx-auto w-full max-w-[560px] rounded-t-[28px] bg-[var(--bg-primary)] pb-[max(8px,env(safe-area-inset-bottom))] pt-2 text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none"
              >
                <div className="mx-auto mb-2 h-1 w-8 rounded-full bg-[var(--text-tertiary)]/40" />
                <Dialog.Title className="px-4 py-3 text-[16px]">{picked?.name}</Dialog.Title>
                <button
                  type="button"
                  onClick={() => void call("audio")}
                  className="flex w-full items-center gap-4 px-4 py-3 text-left text-[15px] hover:bg-[var(--chatlist-active)]"
                >
                  <Phone className="h-5 w-5" />
                  {t("calls_action_voice_call")}
                </button>
                <button
                  type="button"
                  onClick={() => void call("video")}
                  className="flex w-full items-center gap-4 px-4 py-3 text-left text-[15px] hover:bg-[var(--chatlist-active)]"
                >
                  <Video className="h-5 w-5" />
                  {t("calls_action_video_call")}
                </button>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
