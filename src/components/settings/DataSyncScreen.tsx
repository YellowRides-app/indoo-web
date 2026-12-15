"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  ArchiveBook,
  CloudChange,
  CloudPlus,
  DocumentText,
  GalleryTick,
  Image as ImageIcon,
  Mobile,
  Speedometer,
  VideoPlay,
} from "iconsax-react";
import { Trash } from "lucide-react";
import { indooDb } from "@/db/indooDb";
import { useChatStore } from "@/store/useChatStore";
import { ConfirmDialog } from "@/components/common/Dialogs";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useDevicePrefs } from "./prefs";
import {
  Column,
  SectionLabel,
  SettingsHeader,
  SettingsItem,
  SettingsScaffold,
  SettingsSection,
  SettingsToggle,
  Spinner,
  useSettingsNav,
} from "./ui";

/** formatBytes (chat_backup_settings_screen.dart). */
export function formatBytes(bytes: number): string {
  if (bytes >= 1 << 30) return `${(bytes / (1 << 30)).toFixed(1)} GB`;
  if (bytes >= 1 << 20) return `${(bytes / (1 << 20)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

/** LocalStorageUsage._format */
function usedLabel(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB used`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB used`;
  return `${(bytes / 1024).toFixed(0)} KB used`;
}

/** What this browser stores for IndooChat (IndexedDB + cached media). */
function useStorageUsage(): [string | null, () => void] {
  const [label, setLabel] = useState<string | null>(null);
  const refresh = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
      setLabel(usedLabel(0));
      return;
    }
    navigator.storage
      .estimate()
      .then((e) => setLabel(usedLabel(e.usage ?? 0)))
      .catch(() => setLabel(usedLabel(0)));
  }, []);
  useEffect(refresh, [refresh]);
  return [label, refresh];
}

/** DataCloudSyncScreen (settings/data_cloud_sync_screen.dart). */
export function DataSyncScreen() {
  const t = useT();
  const nav = useSettingsNav();
  const prefs = useDevicePrefs();
  const sendInHd = useChatStore((s) => s.sendInHd);
  const setSendInHd = useChatStore((s) => s.setSendInHd);
  const lowDataMode = useChatStore((s) => s.lowDataMode);
  const setLowDataMode = useChatStore((s) => s.setLowDataMode);
  const [usage] = useStorageUsage();

  return (
    <SettingsScaffold title={t("data_sync_screen_title")}>
      <Column className="pb-10 pt-4">
        <SettingsHeader icon={CloudChange} color="var(--primary)" title={t("data_sync_header_title")} subtitle={t("data_sync_header_subtitle")} />
        <div className="mt-8">
          <SettingsSection title={t("data_sync_storage_insights")}>
            <SettingsItem icon={ArchiveBook} title={t("data_sync_manage_storage")} trailing={usage ?? "…"} indent={60} onClick={() => nav.push("storage")} />
            <SettingsItem
              icon={CloudPlus}
              title={t("data_sync_cloud_backup")}
              trailing={t("web_backup_trailing_phone", undefined, "On phone")}
              indent={60}
              isLast
              onClick={() => nav.push("backup")}
            />
          </SettingsSection>
        </div>
        <div className="mt-6">
          <SettingsSection title={t("data_sync_media_auto_download")}>
            <SettingsToggle
              icon={ImageIcon}
              title={t("data_sync_photos")}
              subtitle={t("data_sync_photos_desc")}
              value={prefs.autoDownloadPhotos}
              onChange={(v) => prefs.set({ autoDownloadPhotos: v })}
              indent={60}
            />
            <SettingsToggle
              icon={VideoPlay}
              title={t("data_sync_videos")}
              subtitle={t("data_sync_videos_desc")}
              value={prefs.autoDownloadVideos}
              onChange={(v) => prefs.set({ autoDownloadVideos: v })}
              indent={60}
            />
            <SettingsToggle
              icon={DocumentText}
              title={t("data_sync_documents")}
              subtitle={t("data_sync_documents_desc")}
              value={prefs.autoDownloadDocuments}
              onChange={(v) => prefs.set({ autoDownloadDocuments: v })}
              isLast
            />
          </SettingsSection>
        </div>
        <div className="mt-6">
          <SettingsSection title={t("data_sync_upload_quality")}>
            <SettingsToggle icon={GalleryTick} title={t("data_sync_hd_upload")} subtitle={t("data_sync_hd_upload_desc")} value={sendInHd} onChange={setSendInHd} isLast />
          </SettingsSection>
        </div>
        <div className="mt-6">
          <SettingsSection title={t("data_sync_network_usage")}>
            <SettingsToggle icon={Speedometer} title={t("data_sync_low_data")} subtitle={t("data_sync_low_data_desc")} value={lowDataMode} onChange={setLowDataMode} isLast />
          </SettingsSection>
        </div>
      </Column>
    </SettingsScaffold>
  );
}

/* ───────────────────────────── Manage storage ───────────────────────────── */

interface ChatUsage {
  id: string;
  title: string;
  bytes: number;
  urls: string[];
}

async function chatUsage(): Promise<ChatUsage[]> {
  const [messages, chats] = await Promise.all([indooDb.messages.toArray(), indooDb.chats.toArray()]);
  const titles = new Map(chats.map((c) => [c.id, c.title]));
  const byChat = new Map<string, ChatUsage>();
  for (const m of messages) {
    const meta = m.meta;
    const urls = [meta?.mediaUrl, ...(meta?.albumItems?.map((a) => a.mediaUrl) ?? [])].filter((u): u is string => !!u);
    if (urls.length === 0 || m.isDeleted) continue;
    const row = byChat.get(m.conversationId) ?? { id: m.conversationId, title: titles.get(m.conversationId) ?? "", bytes: 0, urls: [] };
    row.bytes += meta?.fileSize ?? 0;
    row.urls.push(...urls);
    byChat.set(m.conversationId, row);
  }
  return [...byChat.values()].filter((r) => r.bytes > 0 || r.urls.length > 0).sort((a, b) => b.bytes - a.bytes);
}

/** Removes cached copies of media (service-worker caches); messages stay. */
async function clearCachedMedia(urls: string[] | null) {
  if (typeof caches === "undefined") return;
  const names = await caches.keys();
  for (const name of names) {
    if (name.includes("precache")) continue; // the app itself
    if (urls == null) {
      await caches.delete(name);
      continue;
    }
    const cache = await caches.open(name);
    await Promise.all(urls.map((u) => cache.delete(u, { ignoreSearch: true })));
  }
}

/** ManageStorageScreen (settings/manage_storage_screen.dart). */
export function ManageStorageScreen() {
  const t = useT();
  const [total, refreshTotal] = useStorageUsage();
  const [rows, setRows] = useState<ChatUsage[] | null>(null);
  const [confirm, setConfirm] = useState<{ id: string | null; name: string; urls: string[] | null } | null>(null);

  const load = useCallback(() => {
    chatUsage()
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);

  return (
    <SettingsScaffold title={t("data_sync_manage_storage")} centerTitle={false} titleClassName="text-[20px] font-normal">
      <Column>
        <div className="px-4 py-3">
          <p className="text-[16px] font-bold text-[var(--text-primary)]">{total ?? "…"}</p>
          <p className="text-[14px] text-[var(--text-secondary)]">{t("storage_limit_note")}</p>
        </div>
        <button
          type="button"
          onClick={() => setConfirm({ id: null, name: "", urls: null })}
          className="indoo-pressable flex min-h-[56px] w-full items-center gap-4 px-4 text-start hover:bg-[var(--chatlist-active)]"
        >
          <Trash className="h-6 w-6" color="var(--error)" />
          <span className="text-[16px] text-[var(--error)]">{t("storage_clear_all")}</span>
        </button>
        <div className="my-2 h-px bg-[var(--chatlist-divider)]" />
        <p className="px-4 pb-1 pt-2 text-[12px] font-bold text-[var(--text-secondary)]">{t("storage_chats_header")}</p>
        {rows == null ? (
          <div className="flex justify-center p-6">
            <Spinner />
          </div>
        ) : rows.length === 0 ? (
          <p className="px-4 py-4 text-[16px] text-[var(--text-primary)]">{t("storage_empty")}</p>
        ) : (
          rows.map((r) => {
            const name = r.title || t("storage_other_media");
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setConfirm({ id: r.id, name, urls: r.urls })}
                className="indoo-pressable flex min-h-[56px] w-full items-center gap-4 px-4 text-start hover:bg-[var(--chatlist-active)]"
              >
                <span className="min-w-0 flex-1 truncate text-[16px] text-[var(--text-primary)]">{name}</span>
                <span className="text-[14px] text-[var(--text-secondary)]">{formatBytes(r.bytes)}</span>
              </button>
            );
          })
        )}
      </Column>
      <ConfirmDialog
        open={!!confirm}
        title={confirm ? (confirm.id == null ? t("storage_clear_all") : t("storage_clear_chat_title", { name: confirm.name })) : ""}
        message={t("storage_clear_chat_body")}
        confirmLabel={t("storage_clear")}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const c = confirm;
          setConfirm(null);
          if (!c) return;
          await clearCachedMedia(c.urls).catch(() => undefined);
          refreshTotal();
          load();
        }}
      />
    </SettingsScaffold>
  );
}

/* ───────────────────────────── Chat backup ───────────────────────────── */

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-[24px] bg-[color-mix(in_srgb,var(--bg-secondary)_35%,transparent)] p-4", className)}>{children}</div>;
}

/**
 * Chat backup (phone: chat_backup_settings_screen.dart) copies the phone's own
 * message database to Google Drive / iCloud. A browser has neither that database
 * nor those accounts, so on the web this screen explains where to find it.
 */
export function ChatBackupScreen() {
  const t = useT();
  const steps = [
    t("web_backup_step_open", undefined, "Open IndooChat on your phone"),
    t("web_backup_step_path", undefined, "Go to You > Data & Cloud Sync > Chat backup"),
    t("web_backup_step_run", undefined, 'Choose your Google account (iCloud on iPhone) and tap "Back up"'),
  ];
  return (
    <SettingsScaffold title={t("backup_chat_backup")}>
      <Column className="px-4 py-2 pb-8">
        <Card>
          <div className="flex items-center gap-4">
            <Mobile size={32} color="var(--primary)" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-bold text-[var(--text-primary)]">{t("web_backup_on_phone_title", undefined, "Chat backup runs on your phone")}</p>
              <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
                {t(
                  "web_backup_on_phone_body",
                  undefined,
                  "Your phone backs up your chats to Google Drive or iCloud. IndooChat on the web shows the messages your phone receives, so there is nothing to back up here."
                )}
              </p>
            </div>
          </div>
        </Card>
        <SectionLabel className="mt-4 ps-2">{t("web_backup_how_title", undefined, "To back up or restore")}</SectionLabel>
        <Card>
          <ol className="flex flex-col gap-3">
            {steps.map((s, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[12px] font-bold text-[var(--primary)]">
                  {i + 1}
                </span>
                <span className="text-[14px] text-[var(--text-primary)]">{s}</span>
              </li>
            ))}
          </ol>
        </Card>
        <div className="mt-4 flex items-start gap-3 px-2">
          <CloudChange size={18} color="var(--text-secondary)" className="mt-0.5 shrink-0" />
          <p className="text-[12px] text-[var(--text-secondary)]">{t("backup_chats_groups_and_translations_are")}</p>
        </div>
      </Column>
    </SettingsScaffold>
  );
}
