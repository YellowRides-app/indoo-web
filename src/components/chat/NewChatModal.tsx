"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Loader2, RotateCw, Search, Share2, UserPlus, Users, UsersRound, X } from "lucide-react";
import { useChatStore } from "@/store/useChatStore";
import { chatService } from "@/services/chatService";
import { requestCreateCommunity } from "@/services/communityService";
import { Avatar } from "@/components/common/Avatar";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** A registered IndooChat contact (GET /contacts, or saved here via "New contact"). */
interface Contact {
  userId: string;
  name: string;
  phone: string;
  about?: string | null;
  avatarUrl?: string | null;
}

/** Web stand-in for the phone's address book: names you saved with "New contact". */
const LOCAL_CONTACTS_KEY = "indoochat-web-contacts";

function readLocalContacts(): Contact[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(window.localStorage.getItem(LOCAL_CONTACTS_KEY) || "[]");
    return Array.isArray(v) ? (v as Contact[]) : [];
  } catch {
    return [];
  }
}

function saveLocalContact(c: Contact) {
  const rest = readLocalContacts().filter((x) => x.userId !== c.userId);
  window.localStorage.setItem(LOCAL_CONTACTS_KEY, JSON.stringify([...rest, c]));
}

/** "9876543210" → "+91 98765 43210", as the phone formats a saved contact. */
function formatPhone(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.length === 10) return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return raw.startsWith("+") ? raw : `+${raw}`;
}

/**
 * "Select contact" (phone: contacts/screen/contact_selection_screen.dart), opened
 * by "+", "New chat" and "New group": New group, New contact, then your contacts.
 */
export function NewChatModal() {
  const t = useT();
  const open = useChatStore((s) => s.newChatModalOpen);
  const setOpen = useChatStore((s) => s.setNewChatModalOpen);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const setActiveNavTab = useChatStore((s) => s.setActiveNavTab);
  const initialSheet = useChatStore((s) => s.newChatInitialSheet);
  const showToast = useChatStore((s) => s.showToast);
  const onlineUsers = useChatStore((s) => s.onlineUsers);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<"none" | "group" | "contact">("none");
  const [busy, setBusy] = useState(false);

  const [groupName, setGroupName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");

  const toast = useCallback((msg: string) => showToast?.(msg), [showToast]);

  const load = useCallback(async () => {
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
    } catch {
      setContacts(local.sort((a, b) => a.name.localeCompare(b.name)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSearching(false);
    setSheet(initialSheet === "group" ? "group" : "none");
    void load();
  }, [open, load, initialSheet]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (sheet !== "none") setSheet("none");
      else setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, sheet, setOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q));
  }, [contacts, query]);

  const openChat = async (userId: string) => {
    setBusy(true);
    try {
      const chat = await chatService.createDirectConversation(userId);
      setActiveChatId(chat.id);
      setOpen(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : t("web_could_not_start_conversation", undefined, "Could not start conversation"));
    } finally {
      setBusy(false);
    }
  };

  // Phone: ContactsRepository.addContact — POST /contacts/sync, then open the chat.
  const saveContact = async () => {
    const name = contactName.trim();
    const phone = contactPhone.trim();
    if (!name || !phone) return;
    const digits = phone.replace(/\D/g, "");
    const formatted = formatPhone(phone);
    setBusy(true);
    try {
      const res = (await chatService.syncContacts([digits, `91${digits}`, formatted])) as {
        registered?: Array<{ userId?: string; avatarUrl?: string | null; photoUrl?: string | null }>;
      };
      const hit = (res?.registered ?? []).find((r) => r.userId);
      if (!hit?.userId) {
        toast("This phone number is not registered on IndoChat yet");
        return;
      }
      const contact: Contact = { userId: hit.userId, name, phone: formatted, avatarUrl: hit.avatarUrl ?? hit.photoUrl ?? null };
      saveLocalContact(contact);
      setSheet("none");
      setContactName("");
      setContactPhone("");
      void load();
      await openChat(contact.userId);
    } catch (err) {
      toast(err instanceof Error ? err.message : "This phone number is not registered on IndoChat yet");
    } finally {
      setBusy(false);
    }
  };

  const createGroup = async () => {
    const name = groupName.trim();
    if (!name) {
      toast(t("group_name_validation"));
      return;
    }
    // Phone: a group needs at least one other member.
    if (selected.length === 0) {
      toast(t("group_add_members"));
      return;
    }
    setBusy(true);
    try {
      const chat = await chatService.createGroup(name, "", selected);
      setActiveChatId(chat.id);
      setGroupName("");
      setSelected([]);
      setOpen(false);
    } catch {
      toast(t("contacts_could_not_create_group_try"));
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* App bar */}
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
                placeholder={t("contacts_search_hint")}
                className="w-full bg-transparent text-[15px] outline-none placeholder:text-[var(--text-tertiary)]"
              />
            </div>
          ) : (
            <div className="text-center min-[600px]:text-start">
              <p className="text-[17px] font-bold leading-tight">{t("contacts_title")}</p>
              <p className="text-[12px] text-[var(--text-secondary)]">
                {loading ? t("contacts_syncing") : t("contacts_count", { count: contacts.length })}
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
          aria-label={t("contacts_search_hint")}
          className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
        >
          {searching ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}
        </button>
        <button
          type="button"
          onClick={() => void load()}
          aria-label="Refresh"
          className="mr-1 flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
        >
          <RotateCw className={cn("h-5 w-5", loading && "animate-spin")} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px]">
          <ActionTile icon={<Users className="h-5 w-5" />} title={t("contacts_new_group")} onClick={() => setSheet("group")} />
          <ActionTile icon={<UserPlus className="h-5 w-5" />} title={t("contacts_new_contact")} onClick={() => setSheet("contact")} />
          <ActionTile
            icon={<UsersRound className="h-5 w-5" />}
            title={t("community_new")}
            onClick={() => {
              requestCreateCommunity();
              setOpen(false);
              setActiveChatId(null);
              setActiveNavTab("community");
            }}
          />
          <ActionTile
            icon={<Share2 className="h-5 w-5" />}
            title={t("contacts_invite")}
            onClick={async () => {
              const text = t("invite_share_message", { url: "https://indoochat.com" });
              try {
                if (navigator.share) await navigator.share({ text });
                else {
                  await navigator.clipboard.writeText(text);
                  toast(t("web_invite_copied", undefined, "Invite message copied"));
                }
              } catch {
                // share sheet dismissed
              }
            }}
          />

          {filtered.length > 0 && (
            <>
              <SectionHeader>Contacts on IndooChat</SectionHeader>
              {filtered.map((c) => (
                <button
                  key={c.userId}
                  type="button"
                  disabled={busy}
                  onClick={() => void openChat(c.userId)}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-start hover:bg-[var(--chatlist-active)]"
                >
                  <Avatar name={c.name || c.phone} src={c.avatarUrl} size="md" fallback="initials" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] font-medium">{c.name || c.phone}</span>
                    {(c.about || c.phone) && (
                      <span className="block truncate text-[13px] text-[var(--text-secondary)]">{c.about || c.phone}</span>
                    )}
                  </span>
                  {onlineUsers[c.userId] && <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--online)]" />}
                </button>
              ))}
            </>
          )}
          {!loading && query && filtered.length === 0 && (
            <p className="px-6 py-10 text-center text-[14px] text-[var(--text-secondary)]">No matching contacts</p>
          )}
        </div>
      </div>

      {/* Bottom sheets */}
      {sheet !== "none" && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40" onClick={() => setSheet("none")}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85dvh] w-full max-w-[560px] overflow-y-auto rounded-t-[24px] bg-[var(--bg-primary)] p-5 pb-6 shadow-[var(--shadow-modal)]"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--appbar-border)]" />
            {sheet === "contact" ? (
              <>
                <p className="mb-4 text-[18px] font-bold">{t("contacts_new_contact")}</p>
                <Field label={t("contacts_full_name")} value={contactName} onChange={setContactName} autoFocus />
                <Field label={t("contacts_phone_number")} value={contactPhone} onChange={setContactPhone} type="tel" />
                <PrimaryButton busy={busy} onClick={() => void saveContact()}>
                  {t("contacts_save_contact")}
                </PrimaryButton>
              </>
            ) : (
              <>
                <p className="mb-4 text-[18px] font-bold">{t("contacts_new_group")}</p>
                <Field label={t("contacts_group_name")} value={groupName} onChange={setGroupName} autoFocus maxLength={50} placeholder={t("group_name_hint")} />
                <p className="mb-2 mt-1 text-[14px] font-semibold text-[var(--text-secondary)]">{t("group_add_members")}</p>
                <div className="mb-4 max-h-[40dvh] overflow-y-auto">
                  {contacts.map((c) => {
                    const on = selected.includes(c.userId);
                    return (
                      <button
                        key={c.userId}
                        type="button"
                        onClick={() => setSelected((s) => (on ? s.filter((x) => x !== c.userId) : [...s, c.userId]))}
                        className="flex w-full items-center gap-3 rounded-[12px] px-2 py-2 text-start hover:bg-[var(--chatlist-active)]"
                      >
                        <Avatar name={c.name || c.phone} src={c.avatarUrl} size="sm" />
                        <span className="min-w-0 flex-1 truncate text-[15px]">{c.name || c.phone}</span>
                        <span
                          className={cn(
                            "flex h-5 w-5 items-center justify-center rounded-[6px] border",
                            on ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]" : "border-[var(--appbar-border)]"
                          )}
                        >
                          {on && <Check className="h-3.5 w-3.5" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <PrimaryButton busy={busy} onClick={() => void createGroup()}>
                  {t("contacts_create_group")}
                </PrimaryButton>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ActionTile({ icon, title, onClick }: { icon: React.ReactNode; title: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-4 px-4 py-3 text-start hover:bg-[var(--chatlist-active)]">
      <span className="flex h-[44px] w-[44px] items-center justify-center rounded-full border border-[var(--appbar-border)] bg-[var(--bg-secondary)] text-[var(--text-primary)]">
        {icon}
      </span>
      <span className="text-[16px] font-medium">{title}</span>
    </button>
  );
}

function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-4 pb-2 pt-5 text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--text-secondary)]">{children}</p>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  autoFocus,
  maxLength,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  autoFocus?: boolean;
  maxLength?: number;
  placeholder?: string;
}) {
  return (
    <label className="mb-4 block">
      <span className="mb-1.5 block text-[13px] text-[var(--text-secondary)]">{label}</span>
      <input
        type={type}
        value={value}
        autoFocus={autoFocus}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="h-[48px] w-full rounded-[12px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-3.5 text-[15px] outline-none focus:border-2 focus:border-[var(--primary)]"
      />
    </label>
  );
}

function PrimaryButton({ busy, onClick, children }: { busy: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className="flex h-[50px] w-full items-center justify-center rounded-[25px] bg-[var(--primary)] text-[15px] font-semibold text-[var(--on-primary)] disabled:opacity-60"
    >
      {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : children}
    </button>
  );
}
