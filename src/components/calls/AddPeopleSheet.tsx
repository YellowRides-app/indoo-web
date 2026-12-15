"use client";

import { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check } from "lucide-react";
import { CallAdd, SearchNormal } from "iconsax-react";
import { chatService } from "@/services/chatService";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CallAvatar, CallColors } from "./callUi";

interface PickContact {
  userId: string;
  name: string;
  phone: string;
  avatarUrl?: string | null;
}

/**
 * Pick contacts to ring into the ongoing call (phone: add_people_sheet.dart).
 * `exclude` = people already in the call. Resolves with the picked user ids.
 */
export function AddPeopleSheet({
  open,
  exclude,
  onClose,
  onRing,
}: {
  open: boolean;
  exclude: Set<string>;
  onClose: () => void;
  onRing: (userIds: string[]) => void;
}) {
  const t = useT();
  const [contacts, setContacts] = useState<PickContact[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    setPicked(new Set());
    setQuery("");
    let alive = true;
    chatService
      .getContacts()
      .then((list) => {
        if (!alive) return;
        setContacts(
          list
            .filter((c) => c.userId)
            .map((c) => ({
              userId: c.userId,
              name: c.localName || c.displayName || c.phone || "",
              phone: c.phone || "",
              avatarUrl: c.avatarUrl,
            }))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      })
      .catch(() => alive && setContacts([]));
    return () => {
      alive = false;
    };
  }, [open]);

  const shown = useMemo(() => {
    const q = query.toLowerCase();
    return (contacts ?? [])
      .filter((c) => !exclude.has(c.userId))
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q));
  }, [contacts, exclude, query]);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-[91] mx-auto flex h-[85dvh] w-full max-w-[560px] flex-col rounded-t-[24px] bg-[var(--bg-primary)] pb-[env(safe-area-inset-bottom)] pt-2 text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none"
        >
          <div className="mx-auto mb-2 h-1 w-8 rounded-full bg-[var(--text-tertiary)]/40" />
          <div className="flex items-center gap-3 pb-1 pl-5 pr-4">
            <Dialog.Title className="min-w-0 flex-1 truncate text-[18px] font-bold">{t("calls_add_people")}</Dialog.Title>
            <button
              type="button"
              disabled={picked.size === 0}
              onClick={() => onRing([...picked])}
              className={cn(
                "flex h-9 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold transition-colors",
                picked.size === 0 ? "bg-[var(--bg-secondary)] text-[var(--text-secondary)]" : "text-white"
              )}
              style={picked.size ? { backgroundColor: CallColors.accept } : undefined}
            >
              <CallAdd size={16} color="currentColor" />
              {picked.size === 0 ? t("calls_add_people_ring") : t("calls_add_people_ring_count", { count: picked.size })}
            </button>
          </div>
          <div className="px-4 py-2">
            <label className="flex items-center gap-2 rounded-full bg-[var(--bg-secondary)] px-4 py-2.5">
              <SearchNormal size={18} color="var(--text-secondary)" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value.trim())}
                placeholder={t("calls_add_people_search")}
                className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--text-secondary)]"
              />
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {contacts === null ? (
              <div className="flex h-full items-center justify-center">
                <span className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />
              </div>
            ) : shown.length === 0 ? (
              <p className="flex h-full items-center justify-center text-[15px] text-[var(--text-secondary)]">
                {t("calls_add_people_empty")}
              </p>
            ) : (
              shown.map((c) => {
                const on = picked.has(c.userId);
                return (
                  <button
                    key={c.userId}
                    type="button"
                    onClick={() => toggle(c.userId)}
                    className="flex w-full items-center gap-4 px-4 py-2.5 text-left hover:bg-[var(--chatlist-active)]"
                  >
                    <CallAvatar name={c.name} src={c.avatarUrl} size={44} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{c.name}</span>
                      {c.phone && <span className="block text-[12px] text-[var(--text-secondary)]">{c.phone}</span>}
                    </span>
                    <span
                      className={cn(
                        "flex h-6 w-6 items-center justify-center rounded-full border-2 transition-colors duration-150",
                        on ? "border-[var(--primary)] bg-[var(--primary)]" : "border-[var(--text-secondary)]/50"
                      )}
                    >
                      {on && <Check className="h-4 w-4 text-white" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
