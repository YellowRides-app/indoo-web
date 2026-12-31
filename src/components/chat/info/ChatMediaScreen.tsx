"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { DocumentText, Gallery, GallerySlash, Link, Link21, VideoPlay } from "iconsax-react";
import { Check, Download, Video } from "lucide-react";
import { indooDb, type LocalMessage } from "@/db/indooDb";
import { mediaService } from "@/services/mediaService";
import { useAuthedSrc } from "@/components/status/statusApi";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { InfoScreen, formatBytes, mediaTimeLabel } from "./InfoUi";
import { MediaViewer, buildViewerItems } from "@/components/chat/MediaViewer";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";

interface MediaItem {
  id: string;
  url: string;
  thumbUrl?: string;
  mediaId?: string;
  isVideo: boolean;
  durationSecs?: number;
  createdAt: number;
}

interface ChatLink {
  id: string;
  url: string;
  host: string;
  createdAt: number;
}

const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const AUDIO_EXTS = new Set(["m4a", "mp3", "aac", "wav", "ogg", "opus", "caf", "flac", "amr"]);

const extOf = (name: string) => {
  const clean = name.split("?")[0];
  const i = clean.lastIndexOf(".");
  return i >= 0 ? clean.slice(i + 1).toLowerCase() : "";
};

function isAudio(m: LocalMessage): boolean {
  if (m.meta?.mimeType?.startsWith("audio/")) return true;
  return AUDIO_EXTS.has(extOf(m.meta?.mediaName || m.meta?.mediaUrl || ""));
}

/** chat_media_screen.dart ChatMediaContent.from: three tabs, newest first. */
function splitContent(messages: LocalMessage[]) {
  const sorted = [...messages].filter((m) => !m.isDeleted).sort((a, b) => b.createdAt - a.createdAt);
  const media: MediaItem[] = [];
  const links: ChatLink[] = [];
  const docs: LocalMessage[] = [];
  for (const m of sorted) {
    const meta = m.meta;
    if (meta?.viewOnce) continue;
    switch (m.contentType) {
      case "image":
      case "video":
        if (meta?.mediaUrl || meta?.thumbUrl)
          media.push({
            id: m.id,
            url: meta?.mediaUrl || meta?.thumbUrl || "",
            thumbUrl: meta?.thumbUrl,
            mediaId: meta?.mediaId,
            isVideo: m.contentType === "video",
            durationSecs: meta?.durationSecs,
            createdAt: m.createdAt,
          });
        break;
      case "media_album":
        (meta?.albumItems ?? []).forEach((it, i) => {
          if (it.mediaUrl || it.thumbUrl)
            media.push({
              id: `${m.id}-${i}`,
              url: it.mediaUrl || it.thumbUrl || "",
              thumbUrl: it.thumbUrl,
              mediaId: it.mediaId,
              isVideo: it.kind === "video",
              createdAt: m.createdAt,
            });
        });
        break;
      case "document":
        if (!isAudio(m) && meta?.mediaUrl) docs.push(m);
        break;
      case "text":
        for (const match of m.decodedText.match(URL_PATTERN) ?? []) {
          let url = match.replace(/[).,!?;:]+$/, "");
          if (!url.toLowerCase().startsWith("http")) url = `https://${url}`;
          let host = url;
          try {
            host = new URL(url).host.replace(/^www\./, "");
          } catch {}
          links.push({ id: `${m.id}-${links.length}`, url, host, createdAt: m.createdAt });
        }
        break;
      default:
        break;
    }
  }
  return { media, links, docs };
}

const formatDuration = (secs?: number) => {
  if (!secs || secs <= 0) return null;
  const s = Math.round(secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Loads the stored URL (with bearer auth if needed), falling back to thumbUrl or /media/{id}. */
function StoredMedia({ item, className, controls }: { item: MediaItem; className?: string; controls?: boolean }) {
  const [src, setSrc] = useState(item.url);
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState(false);
  const authedSrc = useAuthedSrc(src || null);
  const effectiveSrc = authedSrc ?? src;

  const onError = async () => {
    if (!tried && item.mediaId) {
      setTried(true);
      const fresh = await mediaService.getDownloadUrl(item.mediaId).catch(() => null);
      if (fresh && fresh !== src) {
        setSrc(fresh);
        return;
      }
    }
    setFailed(true);
  };

  if (failed && item.thumbUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={item.thumbUrl} alt="" className={className} />;
  }
  if (failed) {
    return (
      <div className={cn("flex items-center justify-center bg-[var(--bg-secondary)]", className)}>
        <GallerySlash size={24} color="var(--text-tertiary)" />
      </div>
    );
  }
  return item.isVideo ? (
    <video
      src={effectiveSrc}
      poster={item.thumbUrl}
      preload="metadata"
      controls={controls}
      onError={onError}
      className={className}
    />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={effectiveSrc} alt="" onError={onError} className={className} />
  );
}

function Empty({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="flex h-full min-h-[300px] flex-col items-center justify-center p-8 text-center">
      <span className="opacity-60">{icon}</span>
      <p className="mt-3 text-[15px] text-[var(--text-secondary)]">{text}</p>
    </div>
  );
}

/** "Media, links and docs" (chat_media_screen.dart). */
export function ChatMediaScreen({
  chatId,
  title,
  onBack,
  onShowInChat,
  onForward,
}: {
  chatId: string;
  title?: string;
  onBack: () => void;
  /** Web extra: close info and jump to the message in the chat. */
  onShowInChat?: (messageId: string) => void;
  onForward?: (message: LocalMessage) => void;
}) {
  const t = useT();
  const selfId = useAuthStore((s) => s.user?.userId);
  const showToast = useChatStore((s) => s.showToast);
  const [tab, setTab] = useState<0 | 1 | 2>(0);
  const [viewer, setViewer] = useState<number | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [savingCount, setSavingCount] = useState<{ done: number; total: number } | null>(null);
  const messages = useLiveQuery(
    () => indooDb.messages.where("conversationId").equals(chatId).toArray(),
    [chatId]
  );
  const content = useMemo(() => (messages ? splitContent(messages) : null), [messages]);
  const viewerItems = useMemo(
    () =>
      buildViewerItems([...(messages ?? [])].sort((a, b) => a.createdAt - b.createdAt), {
        selfId,
        you: t("common_you"),
        today: t("common_today"),
        yesterday: t("common_yesterday"),
      }),
    [messages, selfId, t]
  );
  const labels = { today: t("common_today"), yesterday: t("common_yesterday") };
  const tabs = [t("chat_media_tab_media"), t("chat_media_tab_links"), t("chat_media_tab_docs")];

  const tabBar = (
    <div
      className="flex shrink-0 border-b-[0.5px]"
      style={{ borderColor: "color-mix(in srgb, var(--appbar-border) 25%, transparent)" }}
    >
      {tabs.map((label, i) => (
        <button
          key={label}
          type="button"
          onClick={() => setTab(i as 0 | 1 | 2)}
          className={cn(
            "relative flex-1 py-3 text-[15px] transition-colors hover:bg-[color-mix(in_srgb,var(--primary)_6%,transparent)]",
            tab === i ? "font-semibold text-[var(--primary)]" : "font-medium text-[var(--text-secondary)]"
          )}
        >
          {label}
          {tab === i && (
            <span className="absolute bottom-[5px] left-7 right-7 h-[3px] rounded-[3px] bg-[var(--primary)]" />
          )}
        </button>
      ))}
    </div>
  );

  const downloadSelectedMedia = async (itemsToSave: MediaItem[]) => {
    if (itemsToSave.length === 0 || savingCount) return;
    setSavingCount({ done: 0, total: itemsToSave.length });
    let saved = 0;
    for (let i = 0; i < itemsToSave.length; i++) {
      const m = itemsToSave[i];
      try {
        const res = await fetch(m.url);
        if (res.ok) {
          const blob = await res.blob();
          const href = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = href;
          const ext = blob.type.split("/")[1]?.split(";")[0] || (m.isVideo ? "mp4" : "jpg");
          a.download = `IndooChat-${m.id}.${ext === "jpeg" ? "jpg" : ext}`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.setTimeout(() => URL.revokeObjectURL(href), 3000);
          saved++;
        }
      } catch {
        // skip failed item
      }
      setSavingCount({ done: i + 1, total: itemsToSave.length });
    }
    setSavingCount(null);
    setSelectMode(false);
    setSelectedIds(new Set());
    showToast(
      saved === itemsToSave.length
        ? t("media_saved_count", { count: String(saved) })
        : t("media_saved_some", { saved: String(saved), count: String(itemsToSave.length) })
    );
  };

  let body: ReactNode;
  if (!content) {
    body = (
      <div className="flex justify-center p-10">
        <span className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />
      </div>
    );
  } else if (tab === 0) {
    // The viewer swipes oldest → newest, the grid shows newest first.
    body =
      content.media.length === 0 ? (
        <Empty icon={<Gallery size={48} color="var(--text-tertiary)" />} text={t("chat_media_empty_media")} />
      ) : (
        <div className="flex flex-col">
          <div className="flex items-center justify-between border-b border-[var(--appbar-border)] px-3 py-2 text-[13px]">
            <button
              type="button"
              onClick={() => {
                setSelectMode((v) => !v);
                setSelectedIds(new Set());
              }}
              className="font-semibold text-[var(--primary)] hover:underline"
            >
              {selectMode ? t("common_cancel") : t("media_select")}
            </button>
            <button
              type="button"
              disabled={savingCount !== null}
              onClick={() =>
                void downloadSelectedMedia(
                  selectMode && selectedIds.size > 0
                    ? content.media.filter((m) => selectedIds.has(m.id))
                    : content.media
                )
              }
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--badge-primary-bg)] px-3 py-1 text-[12.5px] font-bold text-[var(--primary)] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {savingCount
                ? t("media_saving", { done: String(savingCount.done), count: String(savingCount.total) })
                : selectMode && selectedIds.size > 0
                  ? t("media_save_count", { count: String(selectedIds.size) })
                  : t("media_save_all", { count: String(content.media.length) })}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-[2px] p-[2px] min-[600px]:grid-cols-4">
            {content.media.map((m, i) => {
              const checked = selectedIds.has(m.id);
              return (
                <button
                  key={m.id}
                  aria-label={t("web_a11y_open_media", undefined, "Open media")}
                  type="button"
                  onClick={() => {
                    if (selectMode) {
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(m.id)) next.delete(m.id);
                        else next.add(m.id);
                        return next;
                      });
                      return;
                    }
                    const idx = viewerItems.findIndex((v) => v.key === m.id);
                    setViewer(idx >= 0 ? idx : i);
                  }}
                  className="relative aspect-square overflow-hidden bg-[var(--bg-secondary)]"
                >
                  <StoredMedia item={m} className="h-full w-full object-cover" />
                  {selectMode && (
                    <span
                      className={cn(
                        "absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 shadow",
                        checked ? "border-white bg-[var(--primary)] text-white" : "border-white bg-black/45"
                      )}
                    >
                      {checked && <Check className="h-3 w-3" strokeWidth={3} />}
                    </span>
                  )}
                  {m.isVideo && (
                    <span className="absolute bottom-1 left-1.5 flex items-center gap-[3px] text-white [text-shadow:0_0_4px_rgba(0,0,0,.8)]">
                      <Video className="h-4 w-4 fill-white drop-shadow" />
                      {formatDuration(m.durationSecs) && (
                        <span className="text-[11.5px] font-semibold">{formatDuration(m.durationSecs)}</span>
                      )}
                    </span>
                  )}
                  {m.isVideo && !m.url && (
                    <span className="absolute inset-0 flex items-center justify-center">
                      <VideoPlay size={24} color="var(--text-tertiary)" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      );
  } else if (tab === 1) {
    body =
      content.links.length === 0 ? (
        <Empty icon={<Link size={48} color="var(--text-tertiary)" />} text={t("chat_media_empty_links")} />
      ) : (
        <div>
          {content.links.map((l, i) => (
            <div key={l.id}>
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-4 px-4 py-3 hover:bg-[var(--chatlist-active)]"
              >
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px]"
                  style={{ background: "color-mix(in srgb, var(--primary) 14%, transparent)" }}
                >
                  <Link21 size={24} color="var(--primary)" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-[var(--text-primary)]">{l.host}</span>
                  <span className="line-clamp-2 break-all text-[12.5px] text-[var(--text-tertiary)]">
                    {l.url}
                    <br />
                    {mediaTimeLabel(l.createdAt, labels)}
                  </span>
                </span>
              </a>
              {i < content.links.length - 1 && <Divider />}
            </div>
          ))}
        </div>
      );
  } else {
    body =
      content.docs.length === 0 ? (
        <Empty icon={<DocumentText size={48} color="var(--text-tertiary)" />} text={t("chat_media_empty_docs")} />
      ) : (
        <div>
          {content.docs.map((m, i) => {
            const text = m.decodedText.trim();
            const name = m.meta?.mediaName?.trim() || (text && !text.startsWith("[") ? text : t("chat_document"));
            const ext = extOf(name).toUpperCase();
            const size = formatBytes(m.meta?.fileSize);
            return (
              <div key={m.id}>
                <a
                  href={m.meta?.mediaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-4 px-4 py-3 hover:bg-[var(--chatlist-active)]"
                >
                  <span
                    className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-[10px]"
                    style={{ background: "color-mix(in srgb, var(--primary) 14%, transparent)" }}
                  >
                    <DocumentText size={20} color="var(--primary)" />
                    {ext && ext.length <= 4 && (
                      <span className="text-[9px] font-bold leading-none text-[var(--primary)]">{ext}</span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] text-[var(--text-primary)]">{name}</span>
                    <span className="block text-[12.5px] text-[var(--text-tertiary)]">
                      {[size, mediaTimeLabel(m.createdAt, labels)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </a>
                {i < content.docs.length - 1 && <Divider />}
              </div>
            );
          })}
        </div>
      );
  }

  return (
    <>
      <InfoScreen title={<span className="font-semibold">{title ?? t("group_media_links_docs")}</span>} centerTitle={false} onBack={onBack} bottom={tabBar}>
        {body}
      </InfoScreen>
      {viewer !== null && content && (
        <MediaViewer
          items={viewerItems}
          index={viewer}
          onClose={() => setViewer(null)}
          onShowInChat={onShowInChat ? (it) => onShowInChat(it.messageId) : undefined}
          onForward={
            onForward
              ? (it) => {
                  const msg = messages?.find((x) => x.id === it.messageId);
                  setViewer(null);
                  if (msg) onForward(msg);
                }
              : undefined
          }
        />
      )}
    </>
  );
}

function Divider() {
  return <div className="ml-[72px] h-px" style={{ background: "color-mix(in srgb, var(--appbar-border) 30%, transparent)" }} />;
}
