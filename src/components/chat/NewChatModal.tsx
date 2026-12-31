"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, CalendarPlus, Check, Download, Loader2, Megaphone, QrCode, RotateCw, Search, Smartphone, UserPlus, Users, X } from "lucide-react";
import { People } from "iconsax-react";
import { useChatStore } from "@/store/useChatStore";
import { chatService } from "@/services/chatService";
import { indooDb } from "@/db/indooDb";
import { CreateCommunityScreen } from "@/components/community/CreateCommunityDialog";
import { ProfileQrDialog } from "@/components/settings/ProfileQrDialog";
import {
  canPickDeviceContacts,
  formatPhoneDisplay,
  getAutoSaveToDevicePref,
  pickFromDeviceContacts,
  readStoredContacts,
  saveContactEverywhere,
  saveToDeviceContactsFile,
  setAutoSaveToDevicePref,
  type SavedWebContact,
} from "@/services/deviceContacts";
import { Avatar } from "@/components/common/Avatar";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Contact = SavedWebContact;

/**
 * "Select contact" (phone: contacts/screen/contact_selection_screen.dart), opened
 * by "+", "New chat" and "New group": New group, New contact, then your contacts.
 */
export function NewChatModal() {
  const t = useT();
  const open = useChatStore((s) => s.newChatModalOpen);
  const setOpen = useChatStore((s) => s.setNewChatModalOpen);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const initialSheet = useChatStore((s) => s.newChatInitialSheet);
  const showToast = useChatStore((s) => s.showToast);
  const onlineUsers = useChatStore((s) => s.onlineUsers);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<"none" | "group" | "contact" | "event">("none");
  const [communityOpen, setCommunityOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [groupName, setGroupName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventWhen, setEventWhen] = useState("");
  const [eventWhere, setEventWhere] = useState("");
  const [eventRecipientId, setEventRecipientId] = useState<string>("");
  const [saveToDevice, setSaveToDevice] = useState(() => getAutoSaveToDevicePref());
  const canImportPhone = useMemo(() => canPickDeviceContacts(), []);

  const toast = useCallback((msg: string) => showToast?.(msg), [showToast]);

  const load = useCallback(async (manualRefresh = false) => {
    setLoading(true);
    const local = readStoredContacts();
    const dbContacts = await indooDb.contacts.toArray().catch(() => []);
    const merged = new Map<string, Contact>();
    for (const c of dbContacts) {
      if (!c.userId) continue;
      merged.set(c.userId, {
        userId: c.userId,
        name: c.displayName || c.phone || "",
        phone: c.phone || "",
        about: c.about ?? null,
        avatarUrl: c.avatarUrl ?? null,
        isRegistered: !c.userId.startsWith("unreg:"),
      });
    }
    for (const c of local) {
      const prev = merged.get(c.userId);
      merged.set(c.userId, {
        ...prev,
        ...c,
        name: c.name || prev?.name || c.phone || "",
      });
    }

    const names = new Map([...merged.values()].map((c) => [c.userId, c.name]));
    try {
      const remote = await chatService.getContacts();
      for (const c of remote) {
        merged.set(c.userId, {
          userId: c.userId,
          name: names.get(c.userId) || c.localName || c.displayName || c.phone || "",
          phone: c.phone || "",
          about: c.about ?? null,
          avatarUrl: c.avatarUrl,
          isRegistered: true,
        });
      }
      setContacts([...merged.values()].sort((a, b) => a.name.localeCompare(b.name)));
      if (manualRefresh) toast(t("web_contacts_refreshed", undefined, "Contacts refreshed"));
    } catch {
      setContacts([...merged.values()].sort((a, b) => a.name.localeCompare(b.name)));
      if (manualRefresh) toast(t("web_contacts_refreshed", undefined, "Contacts refreshed"));
    } finally {
      setLoading(false);
    }
  }, [t, toast]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSearching(false);
    setSheet("none");
    setQrOpen(false);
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
    const qDigits = q.replace(/\D/g, "");
    return contacts.filter((c) => {
      if (c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)) return true;
      return Boolean(qDigits && c.phone.replace(/\D/g, "").includes(qDigits));
    });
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

  // Phone: ContactsRepository.addContact — syncs to server account (Web+App), saves locally, and exports .vcf for device contacts.
  const saveContact = async () => {
    const name = contactName.trim();
    const phone = contactPhone.trim();
    if (!name || !phone) return;
    setBusy(true);
    try {
      const res = await saveContactEverywhere({ name, phone, saveToDevice });
      setSheet("none");
      setContactName("");
      setContactPhone("");
      await load();
      if (res.registeredOnIndooChat) {
        toast(
          res.exportedDeviceFile
            ? "Saved to IndooChat, App & Device Contacts (.vcf)"
            : "Saved to IndooChat & App Contacts"
        );
        await openChat(res.contact.userId);
      } else {
        toast(
          res.exportedDeviceFile
            ? "Saved to Contacts & Device (.vcf) — invite them to IndooChat"
            : "Saved to Contacts list — not on IndooChat yet"
        );
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save contact");
    } finally {
      setBusy(false);
    }
  };

  const importFromPhone = async () => {
    setBusy(true);
    try {
      const picked = await pickFromDeviceContacts();
      for (const p of picked) {
        await saveContactEverywhere({ name: p.name, phone: p.phone, saveToDevice: false });
      }
      if (picked.length > 0) {
        toast(`${picked.length} contact${picked.length > 1 ? "s" : ""} synced to IndooChat`);
        await load();
      }
    } catch {
      toast("Could not read phone contacts");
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

  const createEvent = async () => {
    const title = eventTitle.trim();
    const peerId = eventRecipientId || contacts.find((c) => c.isRegistered !== false)?.userId;
    if (!title || !peerId) {
      toast(t("event_title_required", undefined, "Enter an event title and pick a contact"));
      return;
    }
    setBusy(true);
    try {
      const chat = await chatService.createDirectConversation(peerId);
      const parts = [`📅 ${title}`];
      if (eventWhen.trim()) parts.push(`🕒 ${eventWhen.trim()}`);
      if (eventWhere.trim()) parts.push(`📍 ${eventWhere.trim()}`);
      await chatService.sendMessage(chat.id, { kind: "text", text: parts.join("\n") }, { kind: chat.kind });
      setEventTitle("");
      setEventWhen("");
      setEventWhere("");
      setEventRecipientId("");
      setSheet("none");
      setActiveChatId(chat.id);
      setOpen(false);
    } catch {
      toast(t("event_send_failed", undefined, "Could not create event"));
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
          onClick={() => void load(true)}
          disabled={loading}
          title="Refresh"
          aria-label="Refresh"
          className="mr-1 flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)] disabled:opacity-60"
        >
          <RotateCw className={cn("h-5 w-5", loading && "animate-spin")} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px]">
          <ActionTile icon={<Users className="h-5 w-5" />} title={t("contacts_new_group")} onClick={() => setSheet("group")} />
          <ActionTile icon={<UserPlus className="h-5 w-5" />} title={t("contacts_new_contact")} onClick={() => setSheet("contact")} />
          <ActionTile icon={<QrCode className="h-5 w-5" />} title={t("qr_scan_code")} onClick={() => setQrOpen(true)} />
          <ActionTile
            icon={<People size={20} color="var(--primary)" variant="Bulk" />}
            title={t("community_new")}
            subtitle={t("contacts_new_community_desc")}
            onClick={() => setCommunityOpen(true)}
          />
          <ActionTile
            icon={<Megaphone className="h-5 w-5" />}
            title={t("broadcast_new")}
            onClick={() => {
              setOpen(false);
              useChatStore.getState().setBroadcastModalOpen(true);
            }}
          />
          <ActionTile
            icon={<CalendarPlus className="h-5 w-5" />}
            title={t("contacts_new_event")}
            onClick={() => {
              const firstReg = contacts.find((c) => c.isRegistered !== false)?.userId ?? "";
              setEventRecipientId(firstReg);
              setSheet("event");
            }}
          />
          {canImportPhone && (
            <ActionTile
              icon={<Smartphone className="h-5 w-5" />}
              title={t("contacts_import_phone", undefined, "Sync from phone contacts")}
              onClick={() => void importFromPhone()}
            />
          )}

          {filtered.filter((c) => c.isRegistered !== false).length > 0 && (
            <>
              <SectionHeader>{t("web_contacts_on_indoochat", undefined, "Contacts on IndooChat")}</SectionHeader>
              {filtered
                .filter((c) => c.isRegistered !== false)
                .map((c) => {
                  const formattedPhone = c.phone ? formatPhoneDisplay(c.phone) : "";
                  const sub = formattedPhone && c.about ? `${formattedPhone} · ${c.about}` : formattedPhone || c.about;
                  return (
                    <div key={c.userId} className="flex w-full items-center hover:bg-[var(--chatlist-active)]">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void openChat(c.userId)}
                        className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-start"
                      >
                        <Avatar name={c.name || c.phone} src={c.avatarUrl} size="md" fallback="initials" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[16px] font-medium">{c.name || formattedPhone}</span>
                          {sub && (
                            <span className="block truncate text-[13px] text-[var(--text-secondary)]">{sub}</span>
                          )}
                        </span>
                        {onlineUsers[c.userId] && <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--online)]" />}
                      </button>
                      {c.phone && (
                        <button
                          type="button"
                          title="Save to device Contacts (.vcf)"
                          onClick={() => {
                            saveToDeviceContactsFile(c.name || formattedPhone, c.phone);
                            toast("Saved .vcf contact card for device Contacts");
                          }}
                          className="me-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--primary)]"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
            </>
          )}

          {filtered.filter((c) => c.isRegistered === false).length > 0 && (
            <>
              <SectionHeader>{t("contacts_invite_section", undefined, "Saved · Invite to IndooChat")}</SectionHeader>
              {filtered
                .filter((c) => c.isRegistered === false)
                .map((c) => {
                  const formattedPhone = c.phone ? formatPhoneDisplay(c.phone) : "";
                  return (
                    <div key={c.userId} className="flex w-full items-center gap-3 px-4 py-2.5">
                      <Avatar name={c.name || c.phone} size="md" fallback="initials" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[16px] font-medium">{c.name || formattedPhone}</p>
                        {formattedPhone && (
                          <p className="truncate text-[13px] text-[var(--text-secondary)]">{formattedPhone}</p>
                        )}
                      </div>
                      {c.phone && (
                        <button
                          type="button"
                          title="Save to device Contacts (.vcf)"
                          onClick={() => {
                            saveToDeviceContactsFile(c.name || formattedPhone, c.phone);
                            toast("Saved .vcf contact card for device Contacts");
                          }}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--primary)]"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await chatService.inviteContact(c.phone).catch(() => undefined);
                          toast("Invite ready for " + (c.name || formattedPhone));
                        }}
                        className="shrink-0 rounded-full border border-[var(--primary)] px-3.5 py-1 text-[12px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
                      >
                        {t("contacts_invite", undefined, "Invite")}
                      </button>
                    </div>
                  );
                })}
            </>
          )}
          {!loading && query && filtered.length === 0 && (
            <p className="px-6 py-10 text-center text-[14px] text-[var(--text-secondary)]">{t("web_contacts_no_match", undefined, "No matching contacts")}</p>
          )}
          {!loading && !query && filtered.length === 0 && (
            <p className="px-6 py-10 text-center text-[14px] text-[var(--text-secondary)]">
              {t("contacts_empty", undefined, "No contacts yet. Tap Refresh or add a New contact.")}
            </p>
          )}
        </div>
      </div>

      {/* Centered modals */}
      {sheet !== "none" && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]" onClick={() => setSheet("none")}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={sheet === "contact" ? t("contacts_new_contact") : t("chat_list_new_group")}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85dvh] w-full max-w-[480px] overflow-y-auto rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] p-5 shadow-[var(--shadow-modal)]"
          >
            {sheet === "contact" ? (
              <>
                <div className="mb-4 flex items-center justify-between">
                  <p className="text-[18px] font-bold">{t("contacts_new_contact")}</p>
                  <button type="button" onClick={() => setSheet("none")} aria-label="Close" className="rounded-full p-1.5 text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)]">
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <Field label={t("contacts_full_name")} value={contactName} onChange={setContactName} autoFocus />
                <Field label={t("contacts_phone_number")} value={contactPhone} onChange={setContactPhone} type="tel" />
                <label className="mb-4 flex cursor-pointer items-start gap-2.5 rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)]/60 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={saveToDevice}
                    onChange={(e) => {
                      setSaveToDevice(e.target.checked);
                      setAutoSaveToDevicePref(e.target.checked);
                    }}
                    className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-[var(--text-primary)]">
                      {t("contacts_save_device_toggle", undefined, "Also save to phone / device Contacts")}
                    </span>
                    <span className="block text-[11px] leading-snug text-[var(--text-secondary)]">
                      {t(
                        "contacts_save_device_hint",
                        undefined,
                        "Syncs to IndooChat Web + App account and downloads a .vcf card for your device contact list."
                      )}
                    </span>
                  </span>
                </label>
                <PrimaryButton busy={busy} onClick={() => void saveContact()}>
                  {t("contacts_save_contact")}
                </PrimaryButton>
              </>
            ) : sheet === "event" ? (
              <>
                <div className="mb-4 flex items-center justify-between">
                  <p className="text-[18px] font-bold">{t("contacts_new_event")}</p>
                  <button type="button" onClick={() => setSheet("none")} aria-label="Close" className="rounded-full p-1.5 text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)]">
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <Field label={t("event_title_label", undefined, "Event name")} value={eventTitle} onChange={setEventTitle} autoFocus maxLength={80} placeholder="Team sync / Dinner" />
                <Field label={t("event_when_label", undefined, "Date & time (optional)")} value={eventWhen} onChange={setEventWhen} placeholder="Tomorrow · 6:00 PM" />
                <Field label={t("event_location_label", undefined, "Location or link (optional)")} value={eventWhere} onChange={setEventWhere} placeholder="IndooChat video call" />
                <p className="mb-2 mt-1 text-[13px] font-semibold text-[var(--text-secondary)]">{t("event_send_to", undefined, "Send invite to")}</p>
                <div className="mb-4 max-h-[30dvh] overflow-y-auto space-y-1">
                  {contacts
                    .filter((c) => c.isRegistered !== false)
                    .map((c) => {
                      const on = eventRecipientId === c.userId;
                      return (
                        <button
                          key={c.userId}
                          type="button"
                          onClick={() => setEventRecipientId(c.userId)}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-[12px] px-2.5 py-2 text-start",
                            on ? "bg-[var(--badge-primary-bg)]" : "hover:bg-[var(--chatlist-active)]"
                          )}
                        >
                          <Avatar name={c.name || c.phone} src={c.avatarUrl} size="sm" />
                          <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{c.name || c.phone}</span>
                          {on && <Check className="h-4 w-4 text-[var(--primary)]" />}
                        </button>
                      );
                    })}
                </div>
                <PrimaryButton busy={busy} onClick={() => void createEvent()}>
                  {t("contacts_new_event")}
                </PrimaryButton>
              </>
            ) : (
              <>
                <div className="mb-4 flex items-center justify-between">
                  <p className="text-[18px] font-bold">{t("contacts_new_group")}</p>
                  <button type="button" onClick={() => setSheet("none")} aria-label="Close" className="rounded-full p-1.5 text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)]">
                    <X className="h-5 w-5" />
                  </button>
                </div>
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
                            on ? "border-[var(--primary)] bg-[var(--primary)] text-white" : "border-[var(--appbar-border)]"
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
      <CreateCommunityScreen
        open={communityOpen}
        onClose={() => setCommunityOpen(false)}
        onCreated={(c) => {
          setCommunityOpen(false);
          setOpen(false);
          const st = useChatStore.getState();
          st.bumpCommunities();
          st.setActiveNavTab("community");
          st.setActiveChatId(null);
          st.setActiveCommunityId(c.id);
        }}
      />
      <ProfileQrDialog open={qrOpen} onOpenChange={setQrOpen} initialTab="scan" />
    </div>
  );
}

function ActionTile({
  icon,
  title,
  subtitle,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-4 px-4 py-3 text-start hover:bg-[var(--chatlist-active)]">
      <span className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full border border-[var(--appbar-border)] bg-[var(--bg-secondary)] text-[var(--primary)]">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-medium">{title}</span>
        {subtitle && <span className="block truncate text-[13px] text-[var(--text-secondary)]">{subtitle}</span>}
      </span>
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
