"use client";

/**
 * group_info_actions.dart: what the rows of the info screens do (mute, save to
 * photos, chat lock, disappearing messages, security, favourites, lists,
 * export, clear chat, report, manage storage, add members).
 */

import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Check } from "lucide-react";
import {
  Add,
  ArrowRight3,
  Folder2,
  Lock1,
  Notification,
  NotificationBing,
  ShieldTick,
  Trash,
} from "iconsax-react";
import { SafetyNumberDialog } from "./SafetyNumberDialog";
import { indooDb, type LocalChat, type LocalMessage } from "@/db/indooDb";
import { chatService } from "@/services/chatService";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { AppDialog, DialogActions, DialogButton } from "@/components/common/Dialogs";
import { useT } from "@/lib/i18n";
import {
  CheckboxRow,
  FilledButton,
  InfoSheet,
  SheetHint,
  SheetRow,
  formatBytes,
  toast,
} from "./InfoUi";

type T = ReturnType<typeof useT>;

// ── Mute ──────────────────────────────────────────────────────────────────

const MUTE_OPTIONS: Array<{ key: string; seconds: number | null }> = [
  { key: "mute_8_hours", seconds: 8 * 3600 },
  { key: "mute_1_week", seconds: 7 * 86400 },
  { key: "mute_always", seconds: null },
];

export function MuteSheet({ chat, open, onClose }: { chat: LocalChat; open: boolean; onClose: () => void }) {
  const t = useT();
  const pick = async (seconds: number | null | "unmute") => {
    onClose();
    const muted = seconds !== "unmute";
    await chatService.updateChatSettings(chat.id, {
      mute: muted,
      ...(muted && typeof seconds === "number" ? { muteDurationSeconds: seconds } : {}),
    });
    toast(muted ? "Muted" : "Unmuted");
  };
  return (
    <InfoSheet open={open} onClose={onClose} title={t("mute_title")}>
      {MUTE_OPTIONS.map((o) => (
        <SheetRow
          key={o.key}
          icon={<NotificationBing size={22} color="currentColor" />}
          label={t(o.key)}
          onClick={() => pick(o.seconds)}
        />
      ))}
      {chat.isMuted && (
        <SheetRow icon={<Notification size={22} color="currentColor" />} label={t("mute_unmute")} onClick={() => pick("unmute")} />
      )}
    </InfoSheet>
  );
}

// ── Save to Photos ────────────────────────────────────────────────────────

export type SaveToPhotos = "byDefault" | "always" | "never";
const saveKey = (id: string) => `indoochat-save-photos-${id}`;

export function readSaveToPhotos(chatId: string): SaveToPhotos {
  if (typeof window === "undefined") return "byDefault";
  const v = localStorage.getItem(saveKey(chatId));
  return v === "always" || v === "never" ? v : "byDefault";
}

export const saveToPhotosLabel = (t: T, v: SaveToPhotos) =>
  v === "always" ? t("save_photos_always") : v === "never" ? t("save_photos_never") : t("save_photos_default");

export function SaveToPhotosSheet({
  chatId,
  open,
  onClose,
  onChanged,
}: {
  chatId: string;
  open: boolean;
  onClose: () => void;
  onChanged: (v: SaveToPhotos) => void;
}) {
  const t = useT();
  const current = open ? readSaveToPhotos(chatId) : "byDefault";
  return (
    <InfoSheet open={open} onClose={onClose} title={t("group_save_to_photos")}>
      {(["byDefault", "always", "never"] as const).map((v) => (
        <SheetRow
          key={v}
          label={saveToPhotosLabel(t, v)}
          trailing={v === current ? <Check className="h-5 w-5 text-[var(--primary)]" /> : null}
          onClick={() => {
            try {
              localStorage.setItem(saveKey(chatId), v);
            } catch {}
            onChanged(v);
            onClose();
          }}
        />
      ))}
      <SheetHint>{t("save_photos_hint")}</SheetHint>
    </InfoSheet>
  );
}

// ── Manage storage (this chat) ────────────────────────────────────────────

export function ManageStorageSheet({ chatId, open, onClose }: { chatId: string; open: boolean; onClose: () => void }) {
  const t = useT();
  const messages = useLiveQuery(
    async (): Promise<LocalMessage[]> => (open ? indooDb.messages.where("conversationId").equals(chatId).toArray() : []),
    [open, chatId],
    [] as LocalMessage[]
  );
  const mediaUrls = useMemo(
    () => (messages ?? []).map((m) => m.meta?.mediaUrl).filter((u): u is string => Boolean(u)),
    [messages]
  );
  const bytes = useMemo(
    () => (messages ?? []).reduce((sum, m) => sum + (m.meta?.mediaUrl ? m.meta?.fileSize ?? 0 : 0), 0),
    [messages]
  );
  const clear = async () => {
    onClose();
    // The browser keeps fetched media in its HTTP/Cache Storage; drop this chat's.
    try {
      if (typeof caches !== "undefined") {
        const names = await caches.keys();
        for (const n of names) {
          const c = await caches.open(n);
          for (const u of mediaUrls) await c.delete(u);
        }
      }
    } catch {}
    toast(t("profile_cache_cleared"));
  };
  return (
    <InfoSheet open={open} onClose={onClose} title={t("group_manage_storage")}>
      <SheetRow
        icon={<Folder2 size={22} color="currentColor" />}
        label={bytes === 0 ? t("storage_empty") : formatBytes(bytes)}
        subtitle={t("storage_clear_chat_body")}
      />
      {bytes > 0 && (
        <SheetRow icon={<Trash size={22} color="currentColor" />} label={t("storage_clear")} color="var(--error)" onClick={clear} />
      )}
    </InfoSheet>
  );
}

// ── Chat lock ─────────────────────────────────────────────────────────────

/**
 * The phone asks for Face ID / the device passcode before changing the lock;
 * the web asks for the chat-lock passcode (set here the first time).
 */
export function ChatLockDialog({ chat, open, onClose }: { chat: LocalChat; open: boolean; onClose: () => void }) {
  const t = useT();
  const locked = useChatStore((s) => s.lockedChatIds.includes(chat.id));
  const hasLockedChats = useChatStore((s) => s.lockedChatIds.length > 0);
  const passcode = useChatStore((s) => s.chatLockPasscode);
  const needsExisting = Boolean(passcode) && (hasLockedChats || locked);
  const toggleChatLock = useChatStore((s) => s.toggleChatLock);
  const setChatLockPasscode = useChatStore((s) => s.setChatLockPasscode);
  const [pin, setPin] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    if (open) {
      setPin("");
      setError(false);
    }
  }, [open]);

  const submit = () => {
    const entered = pin.trim();
    if (needsExisting) {
      if (entered !== passcode) {
        setError(true);
        return;
      }
    } else {
      if (entered.length < 4) {
        setError(true);
        return;
      }
      setChatLockPasscode(entered);
    }
    toggleChatLock(chat.id);
    onClose();
    toast(locked ? t("chat_lock_off") : t("chat_lock_on"));
  };

  return (
    <AppDialog open={open} onOpenChange={(o) => !o && onClose()} title={locked ? t("chat_lock_reason_off") : t("chat_lock_reason_on")}>
      <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
        {needsExisting
          ? t("web_locked_chats_enter_pin", undefined, "Enter your passcode to continue.")
          : t("web_chat_lock_create_pin", undefined, "Create a 4–6 digit passcode to lock this chat.")}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          type="password" autoComplete="new-password"
          inputMode="numeric"
          autoFocus
          aria-label={t("web_chat_passcode", undefined, "Passcode")}
          maxLength={6}
          value={pin}
          placeholder={t("web_chat_passcode", undefined, "Passcode")}
          onChange={(e) => {
            setPin(e.target.value.replace(/\D/g, ""));
            setError(false);
          }}
          className="mt-4 h-[46px] w-full rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 text-center text-[18px] tracking-[0.4em] outline-none focus:border-2 focus:border-[var(--primary)]"
          style={error ? { borderColor: "var(--error)" } : undefined}
        />
        {error && (
          <p className="mt-2 text-center text-[12px] font-medium text-[var(--error,#E5484D)]">
            {t("web_app_lock_incorrect", undefined, "Incorrect passcode. Try again.")}
          </p>
        )}
        <DialogActions>
          <DialogButton onClick={onClose}>{t("common_cancel")}</DialogButton>
          <button
            type="submit"
            disabled={pin.length < 4}
            className="indoo-pressable min-h-[40px] rounded-[24px] bg-[var(--primary)] px-4 text-[14px] font-semibold text-[var(--on-primary)] disabled:opacity-50"
          >
            {t("chat_done")}
          </button>
        </DialogActions>
      </form>
    </AppDialog>
  );
}

// ── Disappearing messages ─────────────────────────────────────────────────

const DISAPPEAR_OPTIONS: Array<{ key: string; ttl: number }> = [
  { key: "disappear_24h", ttl: 86400 },
  { key: "disappear_7d", ttl: 7 * 86400 },
  { key: "disappear_90d", ttl: 90 * 86400 },
  { key: "disappear_off", ttl: 0 },
];

export function disappearLabel(t: T, ttl?: number | null): string {
  if (!ttl) return t("disappear_off");
  const h = Math.round(ttl / 3600);
  if (h === 24) return t("disappear_24h");
  if (h === 168) return t("disappear_7d");
  if (h === 2160) return t("disappear_90d");
  return `${h} h`;
}

export function DisappearingSheet({ chat, open, onClose }: { chat: LocalChat; open: boolean; onClose: () => void }) {
  const t = useT();
  const current = chat.disappearingTtl ?? 0;
  const [saving, setSaving] = useState(false);
  const pick = async (ttl: number) => {
    if (saving) return;
    setSaving(true);
    try {
      await chatService.setDisappearingMessages(chat.id, ttl);
      onClose();
    } catch {
      toast(t("profile_could_not_save_check_your"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <InfoSheet open={open} onClose={onClose} title={t("disappear_title")}>
      <SheetHint>{t("disappear_hint")}</SheetHint>
      <div role="group" aria-label={t("disappear_title")} aria-busy={saving}>
      {DISAPPEAR_OPTIONS.map((o) => (
        <SheetRow
          key={o.key}
          label={t(o.key)}
          selected={o.ttl === current}
          disabled={saving}
          trailing={o.ttl === current ? <Check className="h-5 w-5 text-[var(--primary)]" /> : null}
          onClick={() => pick(o.ttl)}
        />
      ))}
      </div>
    </InfoSheet>
  );
}

// ── Security ──────────────────────────────────────────────────────────────

export function SecuritySheet({
  open,
  onClose,
  members,
}: {
  open: boolean;
  onClose: () => void;
  members: Array<{ userId: string; name: string }>;
}) {
  const t = useT();
  const [verify, setVerify] = useState<{ userId: string; name: string } | null>(null);
  return (
    <>
      <InfoSheet open={open} onClose={onClose} title={t("profile_privacy")}>
        <div className="flex justify-center pt-1">
          <Lock1 size={44} color="var(--primary)" />
        </div>
        <p className="p-4 text-center text-[15px] text-[var(--text-primary)]">{t("chat_encryption_notice")}</p>
        <p className="px-4 pb-1 pt-2 text-[14px] font-semibold text-[var(--text-secondary)]">{t("security_verify_members")}</p>
        {members.map((m) => (
          <SheetRow
            key={m.userId}
            icon={<ShieldTick size={22} color="currentColor" />}
            label={m.name}
            trailing={<ArrowRight3 size={16} color="var(--text-tertiary)" />}
            onClick={() => setVerify(m)}
          />
        ))}
      </InfoSheet>
      <SafetyNumberDialog
        open={verify !== null}
        onClose={() => setVerify(null)}
        userId={verify?.userId ?? ""}
        userName={verify?.name ?? ""}
      />
    </>
  );
}

// ── Favourites ────────────────────────────────────────────────────────────

export async function toggleFavourite(t: T, chat: LocalChat) {
  const wasFav = Boolean(chat.isFavourite);
  await chatService.toggleFavourite(chat.id, !wasFav);
  toast(wasFav ? t("fav_removed") : t("fav_added"));
}

// ── Add to list ───────────────────────────────────────────────────────────

export function AddToListSheet({ chatId, open, onClose }: { chatId: string; open: boolean; onClose: () => void }) {
  const t = useT();
  const [names, setNames] = useState<string[]>([]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (!open) return;
    const lists = useChatStore.getState().customLists;
    setNames(lists.map((l) => l.name));
    setSel(new Set(lists.filter((l) => l.chatIds.includes(chatId)).map((l) => l.name)));
    setDraft("");
  }, [open, chatId]);

  const add = () => {
    const name = draft.trim();
    if (!name) return;
    setNames((n) => (n.includes(name) ? n : [...n, name]));
    setSel((s) => new Set(s).add(name));
    setDraft("");
  };

  const done = () => {
    const store = useChatStore.getState();
    for (const name of sel) {
      if (!store.customLists.some((l) => l.name === name)) store.createCustomList(name);
    }
    for (const list of useChatStore.getState().customLists) {
      const want = sel.has(list.name);
      if (want !== list.chatIds.includes(chatId)) useChatStore.getState().toggleChatInCustomList(list.id, chatId);
    }
    onClose();
    toast(t("lists_saved"));
  };

  return (
    <InfoSheet
      open={open}
      onClose={onClose}
      title={t("chat_action_add_to_list")}
      headerTrailing={<FilledButton onClick={done}>{t("lists_done")}</FilledButton>}
    >
      <form
        className="px-4 pb-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <div className="flex items-center border-b border-[var(--appbar-border)] focus-within:border-[var(--primary)]">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("lists_new_hint")}
            className="h-12 min-w-0 flex-1 bg-transparent text-[15px] text-[var(--text-primary)] outline-none placeholder:text-[var(--input-placeholder)]"
          />
          <button type="submit" aria-label="Add" className="p-2 text-[var(--text-primary)]">
            <Add size={24} color="currentColor" />
          </button>
        </div>
      </form>
      {names.map((n) => (
        <CheckboxRow
          key={n}
          title={n}
          checked={sel.has(n)}
          onChange={(v) =>
            setSel((s) => {
              const next = new Set(s);
              if (v) next.add(n);
              else next.delete(n);
              return next;
            })
          }
        />
      ))}
    </InfoSheet>
  );
}

// ── Export chat ───────────────────────────────────────────────────────────

/** Plain-text export, WhatsApp style: "19/10/26, 9:05 - Ravi: hello". */
export function chatExportText(title: string, messages: LocalMessage[], selfId: string | undefined, youLabel: string) {
  const sorted = [...messages].sort((a, b) => a.createdAt - b.createdAt);
  const two = (n: number) => String(n).padStart(2, "0");
  let out = `IndooChat — ${title}\n\n`;
  for (const m of sorted) {
    if (m.contentType === "system" || m.isDeleted) continue;
    const d = new Date(m.createdAt);
    const when = `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear() % 100}, ${d.getHours()}:${two(d.getMinutes())}`;
    const who = m.senderId === selfId ? youLabel : m.senderName || m.senderId;
    const text = (m.meta?.text ?? m.decodedText ?? "").trim();
    const meta = m.meta;
    let body: string;
    switch (m.contentType) {
      case "image":
      case "media_album":
        body = !text || text.startsWith("[") ? "<photo>" : `<photo> ${text}`;
        break;
      case "video":
        body = !text || text.startsWith("[") ? "<video>" : `<video> ${text}`;
        break;
      case "document":
        body = `<file: ${meta?.mediaName ?? "attachment"}>`;
        break;
      case "location":
      case "live_location":
        body = `<location: ${meta?.address ?? `${meta?.latitude}, ${meta?.longitude}`}>`;
        break;
      case "contact":
        body = `<contact: ${meta?.contactName ?? ""}>`;
        break;
      default:
        body = text;
    }
    out += `${when} - ${who}: ${body}\n`;
  }
  return out;
}

export async function exportChat(chat: LocalChat, youLabel: string) {
  const messages = await indooDb.messages.where("conversationId").equals(chat.id).toArray();
  const selfId = useAuthStore.getState().user?.userId;
  const text = chatExportText(chat.title, messages, selfId, youLabel);
  const safe = chat.title.replace(/[^\w\- ]/g, "").trim();
  const name = `IndooChat - ${safe || "chat"}.txt`;
  const file = new File([text], name, { type: "text/plain" });
  // The phone opens the share sheet; browsers that can share files do the same.
  try {
    if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return;
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── Clear chat ────────────────────────────────────────────────────────────

export function ClearChatDialog({ chatId, open, onClose }: { chatId: string; open: boolean; onClose: () => void }) {
  const t = useT();
  const [keepStarred, setKeepStarred] = useState(true);
  useEffect(() => {
    if (open) setKeepStarred(true);
  }, [open]);
  const clear = async () => {
    onClose();
    const n = await indooDb.messages
      .where("conversationId")
      .equals(chatId)
      .filter((m) => !keepStarred || !m.isStarred)
      .count();
    await chatService.clearChat(chatId, keepStarred);
    toast(t("clear_chat_done", { count: n }));
  };
  return (
    <AppDialog open={open} onOpenChange={(o) => !o && onClose()} title={t("clear_chat_title")}>
      <p className="mt-3 text-[14px] leading-relaxed text-[var(--text-secondary)]">{t("clear_chat_body")}</p>
      <label className="mt-2 flex cursor-pointer items-center gap-3 py-2 text-[15px]">
        <input
          type="checkbox"
          checked={keepStarred}
          onChange={(e) => setKeepStarred(e.target.checked)}
          className="h-[18px] w-[18px] accent-[var(--primary)]"
        />
        <span className="flex-1">{t("clear_chat_keep_starred")}</span>
      </label>
      <DialogActions>
        <DialogButton onClick={onClose}>{t("common_cancel")}</DialogButton>
        <DialogButton variant="danger" onClick={clear}>
          {t("chat_action_clear")}
        </DialogButton>
      </DialogActions>
    </AppDialog>
  );
}

// ── Report (group) ────────────────────────────────────────────────────────

const GROUP_REPORT_REASONS: Array<[string, string]> = [
  ["spam", "report_spam"],
  ["abuse", "report_abuse"],
  ["fraud", "report_fraud"],
  ["other", "report_other"],
];

export function GroupReportSheet({
  chatId,
  open,
  onClose,
  onLeft,
}: {
  chatId: string;
  open: boolean;
  onClose: () => void;
  onLeft: () => void;
}) {
  const t = useT();
  const [leave, setLeave] = useState(false);
  useEffect(() => {
    if (open) setLeave(false);
  }, [open]);
  const submit = async (reason: string) => {
    onClose();
    try {
      await chatService.reportTarget({ scope: "group", groupId: chatId }, reason);
      toast(t("report_sent"));
    } catch {
      toast(t("report_failed"));
      return;
    }
    if (leave) {
      await chatService.leaveGroup(chatId).catch(() => undefined);
      onLeft();
    }
  };
  return (
    <InfoSheet open={open} onClose={onClose} title={t("report_title")}>
      <SheetHint>{t("report_hint")}</SheetHint>
      {GROUP_REPORT_REASONS.map(([code, key]) => (
        <SheetRow key={code} label={t(key)} onClick={() => submit(code)} />
      ))}
      <CheckboxRow checked={leave} onChange={setLeave} title={t("report_and_exit")} />
    </InfoSheet>
  );
}
