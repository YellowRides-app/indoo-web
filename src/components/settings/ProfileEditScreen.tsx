"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight3, User } from "iconsax-react";
import { userService } from "@/services/userService";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import type { UserProfile } from "@/types/api";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { SettingsScaffold, Sheet, Spinner } from "./ui";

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
    <Sheet open={open} onClose={onCancel} title={title}>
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
  const [editing, setEditing] = useState<"name" | "about" | null>(null);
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

  const photo = authUser?.avatarUrl || authUser?.avatarThumbnailUrl || profile?.avatarUrl;
  const phone = formatPhone(authUser?.phone || profile?.phone);
  const about = displayAboutText(profile?.about);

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
            <div className="relative h-28 w-28 overflow-hidden rounded-full bg-[var(--bg-secondary)]">
              {photo && !photo.startsWith("/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo} alt="" className="h-full w-full object-cover" />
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
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => fileRef.current?.click()}
              className="indoo-pressable mt-3 rounded-[20px] px-4 py-2 text-[15px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)] disabled:opacity-50"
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
            label={t("profile_about")}
            value={about || t("profile_add_about")}
            muted={!about}
            onClick={saving ? undefined : () => setEditing("about")}
          />
          <FieldTile
            label={t("profile_name")}
            value={profile?.displayName?.trim() ? profile.displayName : t("profile_add_name")}
            muted={!profile?.displayName?.trim()}
            onClick={saving ? undefined : () => setEditing("name")}
          />
          <FieldTile label={t("auth_phone_hint")} value={phone || "—"} showChevron={false} />
          <div className="h-8" />
        </div>
      )}

      <EditFieldSheet
        open={editing === "name"}
        title={t("profile_name")}
        initial={profile?.displayName ?? ""}
        maxLength={25}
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
        maxLength={139}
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
    </SettingsScaffold>
  );
}
