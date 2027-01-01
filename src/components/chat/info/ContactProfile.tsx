"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { BellOff, LockOpen, Phone, User as UserIcon, X } from "lucide-react";
import {
  ArrowRight3,
  Brush2,
  Call,
  Dislike,
  Edit,
  Global,
  Image as ImageIcon,
  LanguageSquare,
  MessageText,
  Notification,
  ReceiveSquare,
  SearchNormal,
  Timer1,
  Trash,
  Video,
} from "iconsax-react";
import { indooDb, type LocalChat } from "@/db/indooDb";
import { useAuthStore } from "@/store/useAuthStore";
import { chatService } from "@/services/chatService";
import { userService } from "@/services/userService";
import {
  getAutoSaveToDevicePref,
  persistSavedContact,
  removeStoredContact,
  saveContactEverywhere,
  setAutoSaveToDevicePref,
} from "@/services/deviceContacts";
import { startOneToOneCall } from "@/components/calls/callApi";
import { ConfirmDialog } from "@/components/common/Dialogs";
import { DpViewerModal } from "@/components/common/DpViewerModal";
import { ReportModal, type ReportTarget } from "@/components/chat/ReportModal";
import type { UserProfile } from "@/types/api";
import { useT } from "@/lib/i18n";
import { AppLimits } from "@/lib/limits";
import { AppBarIconButton, InfoScreen, InfoSheet, Switch, toast } from "./InfoUi";
import type { InfoRoute } from "./routes";
import { DisappearingSheet, disappearLabel } from "./infoActions";

const LANG_NAMES: Record<string, string> = {
  hi: "Hindi",
  en: "English",
  bn: "Bengali",
  te: "Telugu",
  mr: "Marathi",
  ta: "Tamil",
  gu: "Gujarati",
  kn: "Kannada",
  ml: "Malayalam",
  pa: "Punjabi",
  ur: "Urdu",
  or: "Odia",
  as: "Assamese",
  sd: "Sindhi",
  ne: "Nepali",
  sa: "Sanskrit",
  ar: "Arabic",
  es: "Spanish",
  fr: "French",
  de: "German",
  pt: "Portuguese",
  ru: "Russian",
  ja: "Japanese",
  ko: "Korean",
  zh: "Chinese",
  it: "Italian",
  tr: "Turkish",
  th: "Thai",
};
const langDisplayName = (code?: string | null) => {
  if (!code) return "Hindi";
  if (LANG_NAMES[code]) return LANG_NAMES[code];
  try {
    const name = new Intl.DisplayNames(["en"], { type: "language" }).of(code.replace("_", "-"));
    if (name && name.toLowerCase() !== code.toLowerCase()) return name;
  } catch {
    /* unknown code */
  }
  return code;
};

/** about_text.dart displayAboutText. */
function displayAboutText(about?: string | null): string {
  const t = about?.trim() ?? "";
  if (!t) return "";
  if (t.toLowerCase().replace(/[.!\s]+$/, "") === "hey there! i am using indoochat") {
    return "Talking across languages on IndooChat";
  }
  return t;
}

/** AuthRepository.formatPhoneForDisplay: 917320082348 → +91 73200 82348. */
function formatPhoneForDisplay(raw?: string | null): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10 && !raw.trim().startsWith("+")) return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  return `+${digits}`;
}

const cardStyle = {
  background: "var(--bg-secondary)",
  boxShadow: "0 4px 10px rgba(0,0,0,0.03)",
};

/** contact_profile_screen.dart: the 1:1 "Contact info" screen. */
export function ContactProfile({
  chat,
  onClose,
  onOpenSearch,
  push,
}: {
  chat: LocalChat;
  onClose: () => void;
  onOpenSearch?: () => void;
  push: (r: InfoRoute) => void;
}) {
  const t = useT();
  const userId = chat.peerUserId || chat.id;
  const self = useAuthStore((s) => s.user);
  const [remote, setRemote] = useState<UserProfile | null>(null);
  const [isBlocked, setIsBlocked] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [blockConfirm, setBlockConfirm] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [preview, setPreview] = useState(false);
  const [disappearOpen, setDisappearOpen] = useState(false);

  const contact = useLiveQuery(
    async () => (userId && userId !== self?.userId ? indooDb.contacts.get(userId) : undefined),
    [userId, self?.userId]
  );

  useEffect(() => {
    if (!userId) return;
    userService.getUserById(userId).then(setRemote).catch(() => undefined);
    userService.getBlockStatus(userId).then(setIsBlocked).catch(() => undefined);
  }, [userId]);

  const deleted = Boolean(chat.isPeerDeleted);
  const savedName = !deleted && contact?.displayName?.trim() ? contact.displayName.trim() : null;
  const ownName = !deleted ? (remote?.displayName?.trim() ?? "") : "";
  const name = deleted ? t("deleted_account_name") : chat.title;
  const displayName = deleted ? t("deleted_account_name") : (savedName || ownName || name);
  const displayPhone = remote?.phone || contact?.phone || "";
  const displayImage = remote?.avatarUrl || contact?.avatarUrl || chat.avatarUrl || null;
  const displayAbout = displayAboutText(remote?.about ?? contact?.about);
  const theirLang = langDisplayName(remote?.preferredLang);
  const myLang = langDisplayName(self?.preferredLang || "en");

  const startCall = async (callType: "VOICE" | "VIDEO") => {
    onClose();
    // Same path as the phone (POST /calls + LiveKit), so phones can join.
    await startOneToOneCall({ userId, name, avatarUrl: displayImage }, callType === "VIDEO" ? "video" : "audio");
  };

  const toggleBlock = async () => {
    if (isBlocked) {
      try {
        await userService.unblockUser(userId);
        setIsBlocked(false);
        toast(t("profile_name_unblocked", { name }));
      } catch {
        toast(t("profile_could_not_unblock_try_again"));
      }
      return;
    }
    setBlockConfirm(true);
  };

  return (
    <InfoScreen
      title={t("contacts_contact_info")}
      onBack={onClose}
      bg="var(--bg-primary)"
      actions={
        !deleted ? (
          <AppBarIconButton onClick={() => setEditOpen(true)} label={t("contacts_edit_contact")}>
            <Edit size={22} color="currentColor" />
          </AppBarIconButton>
        ) : undefined
      }
    >
      {/* Profile header */}
      <div className="flex w-full flex-col items-center pb-6 pt-4 text-center">
        <button
          type="button"
          onClick={() => displayImage && setPreview(true)}
          aria-label={t("web_a11y_open_photo", undefined, "Open photo")}
          className="indoo-pressable flex h-[108px] w-[108px] cursor-pointer items-center justify-center overflow-hidden rounded-full bg-[var(--bg-secondary)]"
        >
          {displayImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={displayImage} alt="" className="h-full w-full object-cover" />
          ) : (
            <UserIcon className="h-[54px] w-[54px] fill-current text-[var(--text-tertiary)]" />
          )}
        </button>
        <h3 className="mt-4 px-6 text-[20px] font-bold text-[var(--text-primary)]">{displayName}</h3>
        {displayPhone && (
          <p className="mt-1 text-[15px] font-medium text-[var(--primary)]">{formatPhoneForDisplay(displayPhone)}</p>
        )}
        {savedName && ownName && ownName !== savedName && (
          <p className="mt-1 text-[14px] text-[var(--text-secondary)]">{`~${ownName}`}</p>
        )}
        {displayAbout && (
          <p className="mt-2 px-8 text-[13px] text-[var(--text-secondary)]">{displayAbout}</p>
        )}
        <div
          className="mt-4 flex items-center gap-2 rounded-[20px] px-4 py-2"
          style={{ background: "color-mix(in srgb, var(--primary) 10%, transparent)" }}
        >
          <Global size={16} color="var(--primary)" />
          <span className="text-[12px] font-bold tracking-[0.5px] text-[var(--primary)]">
            SPEAKS {langDisplayName(remote?.preferredLang ?? "hi").toUpperCase()}
          </span>
        </div>
      </div>

      {/* Quick actions */}
      <div className="flex justify-evenly px-4 py-6">
        {!deleted && (
          <>
            <ActionIcon icon={<MessageText size={28} color="currentColor" />} label={t("chat_message")} onClick={onClose} />
            <ActionIcon icon={<Call size={28} variant="Bold" color="currentColor" />} label={t("contacts_voice")} onClick={() => startCall("VOICE")} />
            <ActionIcon icon={<Video size={28} variant="Bold" color="currentColor" />} label={t("calls_control_video")} onClick={() => startCall("VIDEO")} />
          </>
        )}
        <ActionIcon
          icon={<SearchNormal size={28} color="currentColor" />}
          label={t("chat_action_search")}
          onClick={() => {
            onOpenSearch?.();
            onClose();
          }}
        />
      </div>

      {/* Language settings */}
      <div className="mx-4 rounded-[20px] p-4" style={cardStyle}>
        <p className="text-[15px] font-bold text-[var(--text-primary)]">{t("contacts_language_settings")}</p>
        <div className="mt-4">
          <LanguageRow
            icon={<LanguageSquare size={22} color="var(--primary)" />}
            title={t("contacts_displayname_sends_in", { displayName: remote?.displayName ?? name })}
            language={theirLang}
          />
          <div className="my-3 ml-14 h-px bg-[var(--appbar-border)]" />
          <LanguageRow icon={<ReceiveSquare size={22} color="var(--primary)" />} title={t("contacts_you_receive_in")} language={myLang} />
        </div>
        <p className="mt-4 text-[12px] text-[var(--text-tertiary)]">{t("contacts_all_messages_are_automatically_translated")}</p>
      </div>

      {/* Info list (contact_profile_screen.dart _buildInfoList) */}
      <div className="m-4 overflow-hidden rounded-[20px]" style={cardStyle}>
        <InfoTile
          icon={chat.isMuted ? <BellOff className="h-6 w-6" /> : <Notification size={24} color="currentColor" />}
          title={t("contacts_mute_notifications")}
          trailing={
            <Switch
              checked={chat.isMuted}
              label={t("contacts_mute_notifications")}
              onChange={(v) => chatService.updateChatSettings(chat.id, { mute: v })}
            />
          }
        />
        <div className="ml-4 h-px bg-[var(--appbar-border)]" />
        <InfoTile
          icon={<Timer1 size={24} color="currentColor" />}
          title={t("disappear_title")}
          trailing={
            <span className="flex items-center gap-1.5 text-[14px] text-[var(--text-secondary)]">
              {disappearLabel(t, chat.disappearingTtl)}
              <Chevron />
            </span>
          }
          onClick={() => setDisappearOpen(true)}
        />
        <div className="ml-4 h-px bg-[var(--appbar-border)]" />
        <InfoTile icon={<Brush2 size={24} color="currentColor" />} title={t("group_chat_theme")} trailing={<Chevron />} onClick={() => push({ name: "theme" })} />
        <div className="ml-4 h-px bg-[var(--appbar-border)]" />
        <InfoTile
          icon={<ImageIcon size={24} color="currentColor" />}
          title={t("contacts_media_links_and_docs")}
          trailing={<Chevron />}
          onClick={() => push({ name: "media" })}
        />
      </div>
      <DisappearingSheet chat={chat} open={disappearOpen} onClose={() => setDisappearOpen(false)} />

      {/* Danger zone */}
      <div className="space-y-3 px-4 pb-16">
        <DangerButton
          icon={isBlocked ? <LockOpen className="h-[22px] w-[22px]" /> : <X className="h-[22px] w-[22px]" />}
          label={isBlocked ? `${t("profile_unblock")} ${displayName}` : t("contacts_block_name", { name: displayName })}
          onClick={toggleBlock}
        />
        <DangerButton
          icon={<Dislike size={22} color="currentColor" />}
          label={t("contacts_report_contact")}
          onClick={() => setReport({ scope: "user", userId, title: displayName })}
        />
        {savedName && (
          <DangerButton
            icon={<Trash size={22} color="currentColor" />}
            label={t("contacts_delete_contact")}
            onClick={() => setDeleteConfirm(true)}
          />
        )}
      </div>

      <ConfirmDialog
        open={blockConfirm}
        title={`Block ${displayName}?`}
        message="This person will no longer be able to send you messages."
        confirmLabel={t("contacts_block")}
        onCancel={() => setBlockConfirm(false)}
        onConfirm={async () => {
          setBlockConfirm(false);
          try {
            await userService.blockUser(userId);
            setIsBlocked(true);
            toast(t("contacts_contact_blocked"));
          } catch {
            toast(t("contacts_could_not_block_contact_try"));
          }
        }}
      />
      <ConfirmDialog
        open={deleteConfirm}
        title={t("contacts_delete_name", { name: savedName || displayName })}
        message={t("contacts_delete_app_only")}
        confirmLabel={t("contacts_delete_contact")}
        onCancel={() => setDeleteConfirm(false)}
        onConfirm={async () => {
          setDeleteConfirm(false);
          await removeStoredContact(userId, displayPhone);
          toast(t("contacts_deleted_app_only"));
        }}
      />
      <EditContactSheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        userId={userId}
        currentName={displayName}
        currentPhone={displayPhone}
      />
      <ReportModal
        target={report}
        onClose={() => {
          setReport(null);
          userService.getBlockStatus(userId).then(setIsBlocked).catch(() => undefined);
        }}
      />
      <DpViewerModal
        open={preview}
        onClose={() => setPreview(false)}
        name={displayName}
        subtitle={displayPhone ? formatPhoneForDisplay(displayPhone) : undefined}
        src={displayImage}
      />
    </InfoScreen>
  );
}

function Chevron() {
  return (
    <span className="text-[var(--text-tertiary)] opacity-50">
      <ArrowRight3 size={14} color="currentColor" className="rtl:rotate-180" />
    </span>
  );
}

function ActionIcon({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className="indoo-pressable rounded-[16px] p-3 text-[var(--primary)]"
        style={{ background: "color-mix(in srgb, var(--primary) 10%, transparent)" }}
      >
        {icon}
      </button>
      <span className="mt-2 text-[12px] font-semibold text-[var(--text-tertiary)]">{label}</span>
    </div>
  );
}

function LanguageRow({ icon, title, language }: { icon: ReactNode; title: string; language: string }) {
  return (
    <div className="flex items-center gap-4">
      <span className="rounded-[12px] p-2.5" style={{ background: "color-mix(in srgb, var(--primary) 10%, transparent)" }}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-medium text-[var(--text-tertiary)]">{title}</span>
        <span className="block text-[15px] font-bold text-[var(--text-primary)]">{language}</span>
      </span>
      <Chevron />
    </div>
  );
}

function InfoTile({
  icon,
  title,
  trailing,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  trailing: ReactNode;
  onClick?: () => void;
}) {
  const Row = onClick ? "button" : "div";
  return (
    <Row
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className="flex min-h-[56px] w-full items-center gap-4 px-4 text-left transition-colors hover:bg-[var(--chatlist-active)]"
    >
      <span className="text-[var(--text-secondary)]">{icon}</span>
      <span className="min-w-0 flex-1 text-[15px] font-medium text-[var(--text-primary)]">{title}</span>
      {trailing}
    </Row>
  );
}

function DangerButton({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="indoo-pressable flex w-full items-center justify-center gap-3 rounded-[20px] py-4 text-[16px] font-bold tracking-[0.2px] text-[var(--error)]"
      style={cardStyle}
    >
      {icon}
      {label}
    </button>
  );
}

/** _showEditContactSheet. */
function EditContactSheet({
  open,
  onClose,
  userId,
  currentName,
  currentPhone,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  currentName: string;
  currentPhone: string;
}) {
  const t = useT();
  const [name, setName] = useState(currentName);
  const [phone, setPhone] = useState(currentPhone);
  const [saveToDevice, setSaveToDevice] = useState(() => getAutoSaveToDevicePref());
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) {
      setName(currentName);
      setPhone(currentPhone);
      setSaveToDevice(getAutoSaveToDevicePref());
      setSaving(false);
    }
  }, [open, currentName, currentPhone]);

  const save = async () => {
    const newName = name.trim();
    const newPhone = phone.trim();
    if (!newName || !newPhone) return;
    setSaving(true);
    try {
      const digits = newPhone.replace(/\D/g, "");
      const formatted =
        digits.length === 10 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : newPhone.startsWith("+") ? newPhone : `+${newPhone}`;
      if (digits.length >= 7) {
        const res = await saveContactEverywhere({
          name: newName,
          phone: newPhone,
          saveToDevice,
        });
        if (res.contact.userId !== userId) {
          await persistSavedContact({
            userId,
            name: newName,
            phone: formatted,
            isRegistered: !userId.startsWith("unreg:"),
          });
        }
        toast(
          res.exportedDeviceFile
            ? "Saved to IndooChat, App & Device Contacts (.vcf)"
            : "Saved to IndooChat & App Contacts"
        );
      } else {
        await persistSavedContact({
          userId,
          name: newName,
          phone: formatted,
          isRegistered: !userId.startsWith("unreg:"),
        });
        toast("Saved to IndooChat Contacts");
      }
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save contact");
    } finally {
      setSaving(false);
    }
  };

  const field = "h-14 w-full rounded-[12px] border border-[var(--appbar-border)] bg-transparent pl-12 pr-4 text-[15px] text-[var(--text-primary)] outline-none focus:border-2 focus:border-[var(--primary)]";
  return (
    <InfoSheet
      open={open}
      onClose={onClose}
      title={t("contacts_edit_contact")}
      headerTrailing={
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]">
          <X className="h-5 w-5" />
        </button>
      }
    >
      <div className="space-y-4 px-6 pb-6 pt-2">
        <label className="relative block">
          <span className="sr-only">{t("contacts_full_name")}</span>
          <UserIcon className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input autoFocus maxLength={AppLimits.contactName} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("contacts_full_name")} className={field} />
        </label>
        <label className="relative block">
          <span className="sr-only">{t("contacts_phone_number")}</span>
          <Phone className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input type="tel" maxLength={AppLimits.phoneInput} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("contacts_phone_number")} className={field} />
        </label>
        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-[var(--text-primary)]">
          <input
            type="checkbox"
            checked={saveToDevice}
            onChange={(e) => {
              setSaveToDevice(e.target.checked);
              setAutoSaveToDevicePref(e.target.checked);
            }}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          <span>{t("contacts_save_device_toggle", undefined, "Also save to phone / device Contacts")}</span>
        </label>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="indoo-pressable h-[52px] w-full rounded-[24px] bg-[var(--primary)] text-[15px] font-semibold text-[var(--on-primary)] disabled:opacity-60"
        >
          {saving ? "…" : t("contacts_save_contact")}
        </button>
      </div>
    </InfoSheet>
  );
}
