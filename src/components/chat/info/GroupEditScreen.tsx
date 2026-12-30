"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CloseCircle, Edit2, Gallery, Trash } from "iconsax-react";
import { indooDb, type LocalChat } from "@/db/indooDb";
import { apiRequest, GATEWAY_BASE_URL } from "@/services/apiClient";
import { chatService } from "@/services/chatService";
import { mediaService } from "@/services/mediaService";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { InfoScreen, InfoSheet, SheetRow, serverMessage, toast } from "./InfoUi";
import { GroupAvatar } from "./GroupProfile";
import { fetchGroupRaw } from "./groupSheets";

/** GroupEditScreen (group_profile_screen.dart): name, description, photo. */
export function GroupEditScreen({
  chat,
  onBack,
  onSaved,
}: {
  chat: LocalChat;
  onBack: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const [title, setTitle] = useState(chat.title);
  const [description, setDescription] = useState("");
  const [original, setOriginal] = useState({ title: chat.title, description: "" });
  const [avatarUrl, setAvatarUrl] = useState(chat.avatarUrl?.startsWith("http") ? chat.avatarUrl : "");
  const [focused, setFocused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchGroupRaw(chat.id)
      .then((g) => {
        const name = typeof g.name === "string" ? g.name : chat.title;
        const desc = typeof g.description === "string" ? g.description : "";
        const avatar = String(g.avatarThumbnailUrl ?? g.iconUrl ?? "");
        setOriginal({ title: name, description: desc });
        setTitle(name);
        setDescription(desc);
        if (avatar.startsWith("http")) setAvatarUrl(avatar);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id]);

  const nameLength = Array.from(title).length;
  const isNameValid = title.trim().length > 0;
  const isWarning = nameLength >= 40 && nameLength < 48;
  const isCritical = nameLength >= 48;

  const saveIcon = async (url: string) => {
    await apiRequest(`/groups/${encodeURIComponent(chat.id)}`, {
      method: "PUT",
      body: { iconUrl: url, avatarThumbnailUrl: url },
    });
    await indooDb.chats.update(chat.id, { avatarUrl: url || null });
    setAvatarUrl(url);
    onSaved();
  };

  const onPicked = async (file?: File | null) => {
    if (!file) return;
    setSaving(true);
    try {
      // group_profile_controller.dart updateAvatarFromFile: upload via
      // /media/upload-direct and store `<base>/media/{id}/file` (a stable URL,
      // unlike a presigned download link) as iconUrl + avatarThumbnailUrl.
      const up = await mediaService.uploadFile(file, file.name, file.type || "image/jpeg");
      await saveIcon(up.mediaId ? `${GATEWAY_BASE_URL}/media/${up.mediaId}/file` : up.url);
    } catch (e) {
      toast(serverMessage(e, t("group_photo_failed")));
    } finally {
      setSaving(false);
    }
  };

  const handleDone = async () => {
    if (!isNameValid || saving) return;
    (document.activeElement as HTMLElement | null)?.blur();
    const name = title.trim();
    const desc = description.trim();
    const changes: { name?: string; description?: string } = {
      ...(name !== original.title ? { name } : {}),
      ...(desc !== original.description ? { description: desc } : {}),
    };
    if (Object.keys(changes).length === 0) {
      onBack();
      return;
    }
    setSaving(true);
    try {
      await chatService.updateGroup(chat.id, changes);
      onSaved();
      onBack();
    } catch (e) {
      toast(serverMessage(e, t("group_edit_failed")));
    } finally {
      setSaving(false);
    }
  };

  const enabled = isNameValid && !saving;
  return (
    <InfoScreen
      title={<span className="font-bold">{t("group_edit_title")}</span>}
      leading={
        <button
          type="button"
          onClick={onBack}
          disabled={saving}
          className="ml-1 rounded-full px-3 py-2 text-[15px] text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
        >
          {t("common_cancel")}
        </button>
      }
      actions={
        <button
          type="button"
          onClick={handleDone}
          disabled={!enabled}
          className={cn(
            "indoo-pressable mr-2 flex h-9 min-w-[64px] items-center justify-center rounded-full px-4 text-[13px] font-extrabold transition-colors",
            enabled
              ? "bg-[var(--primary)] text-[var(--on-primary)] shadow-[0_4px_10px_color-mix(in_srgb,var(--primary)_20%,transparent)]"
              : "bg-[color-mix(in_srgb,var(--bg-secondary)_80%,transparent)] text-[var(--text-secondary)]"
          )}
        >
          {saving ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--on-primary)] border-t-transparent" />
          ) : (
            t("profile_setup_done")
          )}
        </button>
      }
    >
      <div className="flex flex-col items-center px-4 pb-8 pt-3">
        <button aria-label={t("web_a11y_change_photo", undefined, "Change photo")} type="button" onClick={() => !saving && setPhotoSheet(true)} className="relative transition-transform active:scale-[0.96]">
          <GroupAvatar url={avatarUrl} size={112} ring />
          <span
            className="absolute bottom-0 right-0 rounded-full bg-[var(--primary)] p-2.5"
            style={{ border: "3px solid var(--bg-primary)", boxShadow: "0 4px 10px color-mix(in srgb, var(--text-primary) 18%, transparent)" }}
          >
            <Edit2 size={16} color="var(--on-primary)" />
          </span>
        </button>
        <p className="mt-4 text-[12px] font-semibold text-[var(--text-secondary)]">{t("group_add_photo_optional")}</p>

        <div className="mt-8 flex w-full items-end justify-between">
          <span className="text-[11px] font-extrabold uppercase text-[var(--primary)]">{t("group_name_label")}</span>
          <span
            className={cn("text-[11px]", isWarning || isCritical ? "font-bold" : "font-medium")}
            style={{ color: isCritical ? "var(--error)" : isWarning ? "#F59E0B" : "var(--text-secondary)" }}
          >
            {t("groups_namelength_50", { nameLength })}
          </span>
        </div>
        <div
          className="mt-2 flex w-full items-center rounded-[12px] px-4 transition-colors"
          style={{
            background: focused
              ? "color-mix(in srgb, var(--primary) 5%, transparent)"
              : "color-mix(in srgb, var(--bg-secondary) 35%, transparent)",
            border: focused ? "1.5px solid var(--primary)" : "1px solid color-mix(in srgb, var(--text-primary) 12%, transparent)",
          }}
        >
          <input
            autoFocus
            value={title}
            maxLength={50}
            onChange={(e) => setTitle(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => e.key === "Enter" && handleDone()}
            placeholder={t("group_name_hint")}
            className="h-12 min-w-0 flex-1 bg-transparent text-[15px] font-medium text-[var(--text-primary)] outline-none placeholder:font-normal placeholder:text-[var(--text-secondary)]"
          />
          <button
            type="button"
            onClick={() => setTitle("")}
            disabled={!title}
            aria-label="Clear"
            className={cn("p-1 transition-opacity", title ? "opacity-100" : "pointer-events-none opacity-0")}
          >
            <CloseCircle size={20} variant="Bold" color="var(--text-secondary)" />
          </button>
        </div>
        {!isNameValid && (
          <p className="mt-1.5 w-full pl-1 text-[12px] font-semibold" style={{ color: "#F59E0B" }}>
            {t("group_name_validation")}
          </p>
        )}

        <span className="mt-6 w-full text-[11px] font-extrabold uppercase text-[var(--text-secondary)]">{t("group_description_label")}</span>
        <div
          className="mt-2 w-full rounded-[12px] px-4 py-1"
          style={{
            background: "color-mix(in srgb, var(--bg-secondary) 20%, transparent)",
            border: "1px solid color-mix(in srgb, var(--text-primary) 12%, transparent)",
          }}
        >
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t("group_description_hint")}
            className="w-full resize-none bg-transparent py-2 text-[13px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]"
          />
        </div>
        <p className="mt-3 w-full text-[12px] text-[var(--text-secondary)]">{t("group_description_helper")}</p>
      </div>

      <input ref={galleryRef} type="file" accept="image/*" hidden onChange={(e) => onPicked(e.target.files?.[0])} />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onPicked(e.target.files?.[0])} />
      <InfoSheet open={photoSheet} onClose={() => setPhotoSheet(false)} title={t("group_edit_title")}>
        <SheetRow
          icon={<Gallery size={22} color="currentColor" />}
          label={t("group_photo_gallery")}
          onClick={() => {
            setPhotoSheet(false);
            galleryRef.current?.click();
          }}
        />
        <SheetRow
          icon={<Camera size={22} color="currentColor" />}
          label={t("group_photo_camera")}
          onClick={() => {
            setPhotoSheet(false);
            cameraRef.current?.click();
          }}
        />
        {avatarUrl && (
          <SheetRow
            icon={<Trash size={22} color="currentColor" />}
            label={t("group_photo_remove")}
            color="var(--error)"
            onClick={async () => {
              setPhotoSheet(false);
              setSaving(true);
              try {
                await saveIcon("");
              } catch (e) {
                toast(serverMessage(e, t("group_photo_failed")));
              } finally {
                setSaving(false);
              }
            }}
          />
        )}
      </InfoSheet>
    </InfoScreen>
  );
}
