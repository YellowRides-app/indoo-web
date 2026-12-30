"use client";

import { useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useLiveQuery } from "dexie-react-hooks";
import { Check, Loader2, X, XCircle } from "lucide-react";
import { Forward, SearchNormal1, Send } from "iconsax-react";
import { indooDb, type LocalMessage } from "@/db/indooDb";
import { chatService } from "@/services/chatService";
import { useChatStore } from "@/store/useChatStore";
import { Avatar } from "@/components/common/Avatar";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * forward_picker.dart ForwardPicker: bottom sheet (88% high) with the
 * message preview, chat search, the picked chats in a row, "Recent chats"
 * and a "Forward to N" button. Up to 5 chats.
 */
export function ForwardModal({
  sourceChatId,
  messages,
  onClose,
  onDone,
}: {
  sourceChatId: string;
  messages: LocalMessage[] | null;
  onClose: () => void;
  onDone: (targetIds: string[]) => void;
}) {
  const t = useT();
  const chats = useLiveQuery(
    () => indooDb.chats.orderBy("lastMessageAt").reverse().filter((c) => !c.isArchived).toArray(),
    [],
    []
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [sending, setSending] = useState(false);
  const limit = 5;

  const filtered = useMemo(
    () => (chats ?? []).filter((c) => c.title.toLowerCase().includes(query.toLowerCase())),
    [chats, query]
  );
  const selectedChats = (chats ?? []).filter((c) => selectedIds.includes(c.id));

  const close = () => {
    setSelectedIds([]);
    setQuery("");
    onClose();
  };

  if (!messages || messages.length === 0) return null;
  const forwardable = messages.filter((m) => !m.meta?.viewOnce && !m.meta?.isViewOnce);
  const first = forwardable[0] ?? messages[0];
  const hasOftenForwarded = forwardable.some((m) => (m.meta?.forwardCount ?? 0) >= 5);
  const dynamicLimit =
    forwardable.length === 0
      ? 0
      : hasOftenForwarded
        ? 1
        : Math.max(1, Math.min(5, Math.floor(30 / forwardable.length)));
  const previewText =
    forwardable.length > 1 ? `${forwardable.length} messages` : first.decodedText.trim() || "Attachment";
  const full = selectedIds.length >= dynamicLimit;
  const count = selectedIds.length;
  const enabled = count > 0 && !sending && forwardable.length > 0;

  const toggle = (id: string) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= dynamicLimit ? prev : [...prev, id]
    );

  const forward = async () => {
    if (!enabled) return;
    const targets = [...selectedIds];
    setSending(true);
    try {
      for (const m of forwardable) {
        await chatService.forwardMessage(sourceChatId, m, targets);
      }
      setSelectedIds([]);
      setQuery("");
      onDone(targets);
    } catch {
      useChatStore.getState().showToast("Forwarding did not complete. Check your chats before retrying.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[88dvh] w-full max-w-[560px] flex-col rounded-t-[24px] bg-[var(--bg-primary)] text-[var(--text-primary)] outline-none"
        >
          <div className="mx-auto mt-2.5 h-1 w-9 rounded-[2px] bg-[color-mix(in_srgb,var(--text-primary)_15%,transparent)]" />
          <div className="flex items-start pe-3 ps-5 pt-4">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-[17px] font-bold">
                {messages.length > 1 ? `Forward ${messages.length} messages` : t("chat_action_forward")}
              </Dialog.Title>
              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                {dynamicLimit === 0
                  ? t("chat_view_once_hint")
                  : `Pick up to ${dynamicLimit} ${dynamicLimit === 1 ? "chat" : "chats"}`}
              </p>
            </div>
            <button aria-label={t("common_close", undefined, "Close")}
              type="button"
              onClick={close}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-secondary)] text-[var(--text-secondary)]"
            >
              <X className="h-[22px] w-[22px]" />
            </button>
          </div>

          {/* Preview */}
          <div className="mx-5 mt-3 flex items-center gap-2.5 rounded-[14px] border-s-[3px] border-[var(--primary)] bg-[var(--bg-secondary)] px-3 py-2.5">
            <Forward size={18} color="var(--primary)" />
            <p className="line-clamp-2 flex-1 text-[15px]">{previewText}</p>
          </div>

          {/* Search */}
          <div className="mx-5 mt-3 flex items-center gap-2 rounded-[14px] bg-[var(--bg-secondary)] px-3">
            <SearchNormal1 size={18} color="var(--text-tertiary)" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("chat_search_chats")}
              className="h-11 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--text-tertiary)]"
            />
            {query && (
              <button aria-label={t("web_a11y_clear_search", undefined, "Clear search")} type="button" onClick={() => setQuery("")} className="text-[var(--text-tertiary)]">
                <XCircle className="h-[18px] w-[18px] fill-current text-[var(--bg-secondary)]" />
              </button>
            )}
          </div>

          {/* Picked chats */}
          {selectedChats.length > 0 && (
            <div className="flex h-[92px] shrink-0 gap-3 overflow-x-auto px-5 pt-3">
              {selectedChats.map((c) => (
                <button key={c.id} type="button" onClick={() => toggle(c.id)} className="w-[60px] shrink-0 text-center">
                  <span className="relative inline-block">
                    <Avatar name={c.title} src={c.avatarUrl} size="md" isGroup={c.kind !== "direct"} />
                    <span className="absolute -end-0.5 -top-0.5 rounded-full border-2 border-[var(--bg-primary)] bg-[var(--text-secondary)] p-0.5">
                      <X className="h-3 w-3 text-white" />
                    </span>
                  </span>
                  <span className="mt-1 block truncate text-[12px]">{c.title}</span>
                </button>
              ))}
            </div>
          )}

          <p className="px-5 pb-1 pt-3 text-[12px] font-semibold text-[var(--text-tertiary)]">Recent chats</p>

          <div className="min-h-0 flex-1 overflow-y-auto pb-2">
            {filtered.length === 0 ? (
              <p className="pt-10 text-center text-[15px] text-[var(--text-secondary)]">{t("chat_no_chats_found")}</p>
            ) : (
              filtered.map((c) => {
                const isSelected = selectedIds.includes(c.id);
                const disabled = full && !isSelected;
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggle(c.id)}
                    className={cn(
                      "flex w-full items-center gap-3 px-5 py-2 text-left hover:bg-[var(--chatlist-active)]",
                      disabled && "opacity-45"
                    )}
                  >
                    <Avatar name={c.title} src={c.avatarUrl} size="md" isGroup={c.kind !== "direct"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-semibold">{c.title}</span>
                      {c.lastMessagePreview?.trim() && (
                        <span className="mt-0.5 block truncate text-[12px] text-[var(--text-secondary)]">
                          {c.lastMessagePreview.trim()}
                        </span>
                      )}
                    </span>
                    <span
                      className={cn(
                        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition",
                        isSelected
                          ? "border-[var(--primary)] bg-[var(--primary)]"
                          : "border-[color-mix(in_srgb,var(--text-primary)_20%,transparent)]"
                      )}
                    >
                      {isSelected && <Check className="h-[15px] w-[15px] text-white" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] px-4 py-3">
            <button
              type="button"
              disabled={!enabled}
              onClick={forward}
              className={cn(
                "flex h-[52px] w-full items-center justify-center gap-2 rounded-[16px] text-[16px] font-bold",
                enabled ? "bg-[var(--primary)] text-[var(--on-primary)]" : "bg-[var(--bg-secondary)] text-[var(--text-tertiary)]"
              )}
            >
              {sending ? (
                <Loader2 className="h-[22px] w-[22px] animate-spin text-white" />
              ) : (
                <>
                  {count === 0 ? "Select chats" : `${t("chat_action_forward")} to ${count}`}
                  {enabled && <Send size={18} color="#FFFFFF" />}
                </>
              )}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
