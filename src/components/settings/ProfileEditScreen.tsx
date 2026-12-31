"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight3, Camera, Edit2, Eye, User } from "iconsax-react";
import { userService } from "@/services/userService";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { useAvatarSrc } from "@/components/common/Avatar";
import { DpViewerModal } from "@/components/common/DpViewerModal";
import type { UserProfile } from "@/types/api";
import { useT } from "@/lib/i18n";
import { AppLimits } from "@/lib/limits";
import { cn } from "@/lib/utils";
import { SettingsScaffold, Sheet, Spinner } from "./ui";

const EDIT_PROFILE_EVENT = "indoo:open-profile-editor";
let pendingEditProfile = false;

export function requestEditProfile() {
  pendingEditProfile = true;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EDIT_PROFILE_EVENT));
  }
}

const DEFAULT_ABOUT = "Talking across languages on IndooChat";

/** displayAboutText (shared/utils/about_text.dart). */
function displayAboutText(about?: string | null): string {
  const t = about?.trim() ?? "";
  if (!t) return "";
  const normalized = t.toLowerCase().replace(/[.!\s]+$/, "");
  return normalized === "hey there! i am using indoochat" ? DEFAULT_ABOUT : t;
}

/** "+918929071632" → "+91 89290 71632" (AuthRepository.formatPhoneForDisplay). */
function formatPhone(raw?: string | null): string {
  const v = (raw || "").trim();
  const m = /^\+?91(\d{5})(\d{5})$/.exec(v.replace(/\s+/g, ""));
  return m ? `+91 ${m[1]} ${m[2]}` : v;
}

function FieldTile({
  label,
  value,
  muted,
  onClick,
  showChevron = true,
}: {
  label: string;
  value: string;
  muted?: boolean;
  onClick?: () => void;
  showChevron?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      className={cn("mb-2 flex w-full items-center bg-[var(--bg-primary)] px-4 py-4 text-start", onClick && "indoo-pressable hover:bg-[var(--chatlist-active)]")}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-medium text-[var(--primary)]">{label}</span>
        <span className={cn("mt-1.5 line-clamp-3 block text-[15px]", muted ? "text-[var(--text-tertiary)]" : "text-[var(--text-primary)]")}>{value}</span>
      </span>
      {showChevron && onClick && <ArrowRight3 size={16} color="color-mix(in srgb, var(--text-tertiary) 50%, transparent)" className="rtl:rotate-180" />}
    </button>
  );
}

/** _EditFieldSheet: Cancel · title · Save, then one text field. */
function EditFieldSheet({
  open,
  title,
  initial,
  maxLength,
  multiline,
  hint,
  onCancel,
  onSave,
}: {
  open: boolean;
  title: string;
  initial: string;
  maxLength: number;
  multiline?: boolean;
  hint?: string;
  onCancel: () => void;
  onSave: (v: string) => void;
}) {
  const t = useT();
  const [value, setValue] = useState(initial);
  useEffect(() => {
    if (open) setValue(initial);
  }, [open, initial]);
  const field =
    "w-full rounded-[12px] border border-[var(--text-tertiary)] bg-transparent px-3 py-3 text-[17px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)] focus:border-2 focus:border-[var(--primary)]";
  return (
    <Sheet open={open} onClose={onCancel} title={title} centered>
      <div className="flex items-center pb-2 pe-2 ps-4 pt-4">
        <button type="button" onClick={onCancel} className="indoo-pressable rounded-[20px] px-3 py-2 text-[15px] text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)]">
          {t("common_cancel")}
        </button>
        <p className="flex-1 text-center text-[17px] font-semibold text-[var(--text-primary)]">{title}</p>
        <button
          type="button"
          onClick={() => onSave(value)}
          className="indoo-pressable rounded-[20px] px-3 py-2 text-[15px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
        >
          {t("profile_save")}
        </button>
      </div>
      <div className="px-4 pb-6">
        {multiline ? (
          <textarea autoFocus rows={4} maxLength={maxLength} value={value} placeholder={hint} onChange={(e) => setValue(e.target.value)} className={cn(field, "resize-none")} />
        ) : (
          <input
            autoFocus
            maxLength={maxLength}
            value={value}
            placeholder={hint}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onSave(value)}
            className={field}
          />
        )}
        <p className="mt-1 text-end text-[12px] text-[var(--text-tertiary)]">{`${value.length}/${maxLength}`}</p>
      </div>
    </Sheet>
  );
}

/** ProfileEditScreen (profile/screen/profile_edit_screen.dart). */
export function ProfileEditScreen() {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const authUser = useAuthStore((s) => s.user);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<"name" | "about" | "all" | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftAbout, setDraftAbout] = useState("");
  const [dpOpen, setDpOpen] = useState(false);
  const [photoMenuOpen, setPhotoMenuOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    userService
      .getMe()
      .then((p) => setProfile(p))
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const photo = authUser?.avatarUrl || authUser?.avatarThumbnailUrl || profile?.avatarUrl;
  const { shown: avatarShown, broken: avatarBroken, onImgError: onAvatarError } = useAvatarSrc(photo);
  const phone = formatPhone(authUser?.phone || profile?.phone);
  const about = displayAboutText(profile?.about);

  const openFullEditor = useCallback(() => {
    setDraftName(profile?.displayName ?? authUser?.displayName ?? "");
    setDraftAbout(displayAboutText(profile?.about ?? authUser?.about));
    setEditing("all");
  }, [profile?.displayName, profile?.about, authUser?.displayName, authUser?.about]);

  useEffect(() => {
    if (pendingEditProfile && !loading) {
      pendingEditProfile = false;
      openFullEditor();
    }
  }, [loading, openFullEditor]);

  useEffect(() => {
    const onOpen = () => {
      pendingEditProfile = false;
      openFullEditor();
    };
    window.addEventListener(EDIT_PROFILE_EVENT, onOpen);
    return () => window.removeEventListener(EDIT_PROFILE_EVENT, onOpen);
  }, [openFullEditor]);

  const save = async (patch: { displayName?: string; about?: string }) => {
    if (!profile) return;
    setSaving(true);
    try {
      await userService.updateProfile(patch.displayName ?? profile.displayName, patch.about ?? profile.about ?? "");
      setProfile(await userService.getMe());
      showToast(t("profile_updated"));
    } catch (e) {
      showToast(e instanceof Error && e.message ? e.message : t("profile_update_failed"));
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async (file: File) => {
    setSaving(true);
    try {
      await userService.uploadAvatar(file);
      setProfile(await userService.getMe());
      showToast(t("profile_photo_updated"));
    } catch (e) {
      showToast(e instanceof Error && e.message ? e.message : t("profile_photo_upload_failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsScaffold title={t("profile_profile")} titleClassName="text-[18px] font-semibold" bg="var(--bg-tertiary)">
      {loading ? (
        <div className="flex h-full items-center justify-center">
          <Spinner />
        </div>
      ) : error ? (
        <div className="flex h-full flex-col items-center justify-center">
          <p className="text-[15px] text-[var(--text-secondary)]">{t("profile_could_not_load_profile")}</p>
          <button type="button" onClick={load} className="mt-4 rounded-[20px] px-4 py-2 text-[14px] font-medium text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]">
            {t("backup_retry_button")}
          </button>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-[720px]">
          <div className="flex flex-col items-center bg-[var(--bg-primary)] pb-6 pt-6">
            <div className="relative inline-flex items-center justify-center">
              <button
                type="button"
                disabled={saving}
                aria-label={profile?.displayName || authUser?.displayName || t("profile_profile")}
                onClick={() => {
                  if (photo && avatarShown && !avatarBroken) setPhotoMenuOpen((v) => !v);
                  else fileRef.current?.click();
                }}
                className="indoo-pressable relative h-28 w-28 cursor-pointer overflow-hidden rounded-full bg-[var(--bg-secondary)] transition hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              >
                {photo && avatarShown && !avatarBroken ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarShown} alt="" onError={onAvatarError} className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center">
                    <User size={48} color="var(--text-tertiary)" />
                  </span>
                )}
                {saving && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                    <Spinner size={24} color="#FFFFFF" />
                  </span>
                )}
              </button>
              <button
                type="button"
                disabled={saving}
                aria-label={t("web_change_photo", undefined, "Change photo")}
                title={t("web_change_photo", undefined, "Change photo")}
                onClick={() => {
                  setPhotoMenuOpen(false);
                  fileRef.current?.click();
                }}
                className="indoo-pressable absolute -right-1 bottom-1 flex h-9 w-9 items-center justify-center rounded-full bg-[var(--primary)] text-white shadow-md ring-2 ring-[var(--bg-primary)] hover:opacity-95 disabled:opacity-50"
              >
                <Edit2 size={16} color="currentColor" />
              </button>
            </div>
            {photoMenuOpen && photo && avatarShown && !avatarBroken && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-1.5 shadow-sm">
                <button
                  type="button"
                  onClick={() => {
                    setPhotoMenuOpen(false);
                    setDpOpen(true);
                  }}
                  className="indoo-pressable inline-flex items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
                >
                  <Eye size={15} color="var(--primary)" />
                  {t("web_view_photo", undefined, "View photo")}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setPhotoMenuOpen(false);
                    fileRef.current?.click();
                  }}
                  className="indoo-pressable inline-flex items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-[13px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
                >
                  <Camera size={15} color="var(--primary)" />
                  {t("web_change_photo", undefined, "Change photo")}
                </button>
              </div>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                if (photo && avatarShown && !avatarBroken) setPhotoMenuOpen((v) => !v);
                else fileRef.current?.click();
              }}
              className="indoo-pressable mt-2.5 rounded-[20px] px-4 py-1.5 text-[15px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)] disabled:opacity-50"
            >
              {t("profile_edit")}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void uploadAvatar(f);
              }}
            />
          </div>
          <div className="h-2" />
          <FieldTile
            label={t("profile_name")}
            value={profile?.displayName?.trim() ? profile.displayName : t("profile_add_name")}
            muted={!profile?.displayName?.trim()}
            onClick={saving ? undefined : () => setEditing("name")}
          />
          <FieldTile
            label={t("profile_about")}
            value={about || t("profile_add_about")}
            muted={!about}
            onClick={saving ? undefined : () => setEditing("about")}
          />
          <FieldTile label={t("auth_phone_hint")} value={phone || "—"} showChevron={false} />
          <div className="h-8" />
        </div>
      )}

      <EditFieldSheet
        open={editing === "name"}
        title={t("profile_name")}
        initial={profile?.displayName ?? ""}
        maxLength={AppLimits.profileName}
        onCancel={() => setEditing(null)}
        onSave={(v) => {
          setEditing(null);
          const name = v.trim();
          if (!name) {
            showToast(t("profile_name_empty"));
            return;
          }
          if (name === profile?.displayName) return;
          void save({ displayName: name });
        }}
      />
      <EditFieldSheet
        open={editing === "about"}
        title={t("profile_about")}
        initial={about}
        maxLength={AppLimits.about}
        multiline
        hint={t("profile_about_hint")}
        onCancel={() => setEditing(null)}
        onSave={(v) => {
          setEditing(null);
          const next = v.trim();
          if (next === (profile?.about ?? "")) return;
          void save({ about: next });
        }}
      />
      <Sheet open={editing === "all"} onClose={() => setEditing(null)} title={t("profile_edit")} centered>
        <div className="flex items-center pb-2 pe-2 ps-4 pt-4">
          <button
            type="button"
            onClick={() => setEditing(null)}
            className="indoo-pressable rounded-[20px] px-3 py-2 text-[15px] text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)]"
          >
            {t("common_cancel")}
          </button>
          <p className="flex-1 text-center text-[17px] font-semibold text-[var(--text-primary)]">{t("profile_edit")}</p>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              const name = draftName.trim();
              if (!name) {
                showToast(t("profile_name_empty"));
                return;
              }
              setEditing(null);
              void save({ displayName: name, about: draftAbout.trim() });
            }}
            className="indoo-pressable rounded-[20px] px-3 py-2 text-[15px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)] disabled:opacity-50"
          >
            {t("profile_save")}
          </button>
        </div>
        <div className="space-y-4 overflow-y-auto px-5 pb-6 pt-2">
          <div className="flex flex-col items-center">
            <div className="relative inline-flex items-center justify-center">
              <button
                type="button"
                disabled={saving}
                aria-label={draftName || t("profile_profile")}
                onClick={() => {
                  if (photo && avatarShown && !avatarBroken) setPhotoMenuOpen((v) => !v);
                  else fileRef.current?.click();
                }}
                className="indoo-pressable relative h-24 w-24 shrink-0 overflow-hidden rounded-full bg-[var(--bg-secondary)] ring-2 ring-[var(--appbar-border)] transition hover:opacity-95"
              >
                {photo && avatarShown && !avatarBroken ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarShown} alt="" onError={onAvatarError} className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center">
                    <User size={40} color="var(--text-tertiary)" />
                  </span>
                )}
              </button>
              <button
                type="button"
                disabled={saving}
                aria-label={t("web_change_photo", undefined, "Change photo")}
                title={t("web_change_photo", undefined, "Change photo")}
                onClick={() => {
                  setPhotoMenuOpen(false);
                  fileRef.current?.click();
                }}
                className="indoo-pressable absolute -right-1 bottom-0.5 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--primary)] text-white shadow-md ring-2 ring-[var(--bg-primary)] hover:opacity-95 disabled:opacity-50"
              >
                <Edit2 size={14} color="currentColor" />
              </button>
            </div>
            {photoMenuOpen && photo && avatarShown && !avatarBroken && (
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-1.5 shadow-sm">
                <button
                  type="button"
                  onClick={() => {
                    setPhotoMenuOpen(false);
                    setDpOpen(true);
                  }}
                  className="indoo-pressable inline-flex items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
                >
                  <Eye size={15} color="var(--primary)" />
                  {t("web_view_photo", undefined, "View photo")}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setPhotoMenuOpen(false);
                    fileRef.current?.click();
                  }}
                  className="indoo-pressable inline-flex items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-[13px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
                >
                  <Camera size={15} color="var(--primary)" />
                  {t("web_change_photo", undefined, "Change photo")}
                </button>
              </div>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                if (photo && avatarShown && !avatarBroken) setPhotoMenuOpen((v) => !v);
                else fileRef.current?.click();
              }}
              className="indoo-pressable mt-2 rounded-[16px] px-3 py-1 text-[14px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
            >
              {t("profile_edit")}
            </button>
          </div>

          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-[var(--primary)]">{t("profile_name")}</span>
            <div className="relative flex items-center">
              <input
                autoFocus
                maxLength={AppLimits.profileName}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder={t("profile_add_name")}
                className="w-full rounded-[12px] border border-[var(--text-tertiary)] bg-transparent py-2.5 pl-3 pr-9 text-[16px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)] focus:border-2 focus:border-[var(--primary)]"
              />
              <ArrowRight3 size={15} color="var(--text-tertiary)" className="pointer-events-none absolute right-3 opacity-60 rtl:rotate-180" />
            </div>
          </label>

          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-[var(--primary)]">{t("profile_about")}</span>
            <div className="relative flex items-center">
              <textarea
                rows={3}
                maxLength={AppLimits.about}
                value={draftAbout}
                onChange={(e) => setDraftAbout(e.target.value)}
                placeholder={t("profile_about_hint")}
                className="w-full resize-none rounded-[12px] border border-[var(--text-tertiary)] bg-transparent py-2.5 pl-3 pr-9 text-[15px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)] focus:border-2 focus:border-[var(--primary)]"
              />
              <ArrowRight3 size={15} color="var(--text-tertiary)" className="pointer-events-none absolute right-3 top-3.5 opacity-60 rtl:rotate-180" />
            </div>
          </label>
        </div>
      </Sheet>
      <DpViewerModal
        open={dpOpen}
        onClose={() => setDpOpen(false)}
        name={profile?.displayName?.trim() || authUser?.displayName || t("profile_profile")}
        subtitle={phone || undefined}
        src={photo}
      />
    </SettingsScaffold>
  );
}
