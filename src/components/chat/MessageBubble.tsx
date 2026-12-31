"use client";

import { signalService } from "@/services/signal/signalService";
import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Bookmark,
  Check,
  CheckCheck,
  CheckCircle2,
  Circle,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  EyeOff,
  FileText,
  Languages,
  Loader2,
  Mic,
  RefreshCw,
  Reply,
  ShieldAlert,
  SmilePlus,
  Star,
  Globe,
  Play,
} from "lucide-react";
import { indooDb, type LocalMessage } from "@/db/indooDb";
import { useT } from "@/lib/i18n";
import { cn, formatMessageTime } from "@/lib/utils";
import { useChatStore } from "@/store/useChatStore";
import { VoiceNotePlayer } from "@/components/chat/VoiceNotePlayer";
import { PollBubble } from "@/components/chat/bubbles/PollBubble";
import { ContactBubble } from "@/components/chat/bubbles/ContactBubble";
import { ViewOnceBubble } from "@/components/chat/bubbles/ViewOnceBubble";
import { LocationBubble } from "@/components/chat/bubbles/LocationBubble";
import { useBubbleGestures } from "@/components/chat/bubbles/useBubbleGestures";
import { MessageActionsSheet } from "@/components/chat/MessageActionsSheet";
import { VideoThumb } from "@/components/chat/MediaViewer";
import { mediaService } from "@/services/mediaService";
import { chatService } from "@/services/chatService";
import { EDIT_WINDOW_MS } from "@/services/messageControl";
import { soundService } from "@/services/soundService";
import { looksForeign } from "@/services/foreignText";
import { resolveReactionStyle, useAnimationPrefs, type ReactionStyle } from "@/components/settings/animationPrefs";
import { renderReactionFrame, rxDurationMs } from "@/components/settings/ReactionCanvas";
import { wsClient } from "@/services/wsClient";
import { useE2eeMediaSrc } from "@/services/e2eeMedia";
import { useAuthedSrc } from "@/components/status/statusApi";
import { TRANSLATION_LANGUAGES, translationService } from "@/services/translationService";

const EMOJI_ONLY_RE =
  /^(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}|\uFE0F|\u200D|\s){1,12}$/u;

/** external_media.dart: blocks third-party image/video/gif URLs on incoming messages until tapped. */
function isExternalMediaUrl(rawUrl?: string | null): boolean {
  const u = (rawUrl || "").trim();
  if (!u) return false;
  if (u.startsWith("blob:") || u.startsWith("data:") || u.startsWith("/")) return false;
  try {
    const parsed = new URL(u);
    const host = parsed.hostname.toLowerCase();
    if (
      host === "api.indoochat.com" ||
      host === "indoochat.com" ||
      host.endsWith(".indoochat.com") ||
      host === "giphy.com" ||
      host.endsWith(".giphy.com") ||
      host === "localhost" ||
      host === "127.0.0.1"
    ) {
      return false;
    }
    if (typeof window !== "undefined" && host === window.location.hostname.toLowerCase()) {
      return false;
    }
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

async function audioUrlToBase64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Read failed"));
    reader.onload = () => {
      const s = typeof reader.result === "string" ? reader.result : "";
      const comma = s.indexOf(",");
      resolve(comma >= 0 ? s.slice(comma + 1) : s);
    };
    reader.readAsDataURL(blob);
  });
}

function renderLinkifiedText(text: string, isOwn: boolean) {
  const tokenRe =
    /(https?:\/\/[^\s]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|\+?\d[\d\s-]{7,}\d)/g;
  const parts = text.split(tokenRe);
  if (parts.length <= 1) return text;
  const linkClass = isOwn
    ? "underline decoration-white/70 hover:text-white"
    : "text-[var(--text-link)] underline decoration-[var(--text-link)]/50 hover:opacity-80";

  return parts.map((part, i) => {
    if (!part) return null;
    if (/^https?:\/\//i.test(part)) {
      return (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          {part}
        </a>
      );
    }
    if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(part)) {
      return (
        <a key={i} href={`mailto:${part}`} className={linkClass}>
          {part}
        </a>
      );
    }
    if (/^\+?\d[\d\s-]{7,}\d$/.test(part)) {
      return (
        <a key={i} href={`tel:${part.replace(/\s+/g, "")}`} className={linkClass}>
          {part}
        </a>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

/** translation_ux.dart translationLanguageLabel: romanized, Hinglish, mixed. */
function translationLanguageLabel(code: string, t: ReturnType<typeof useT>): string {
  const c = code.toLowerCase();
  if (c === "hinglish" || c === "hi-en" || c === "hi-latn-en") return t("translation_lang_hinglish");
  if (c === "mixed" || c === "mul") return t("translation_lang_mixed");
  const base = c.split("-")[0];
  const name = TRANSLATION_LANGUAGES.find((l) => l.code === base)?.name || base.toUpperCase();
  if (c.endsWith("-latn")) return base === "hi" ? t("translation_lang_hinglish") : t("translation_lang_roman", { language: name });
  return name;
}

function AlbumTile({
  item,
  extraCount,
  onClick,
}: {
  item: { kind?: "image" | "video"; mediaUrl: string; thumbUrl?: string };
  extraCount: number;
  onClick: () => void;
}) {
  const t = useT();
  const authed = useAuthedSrc(item.mediaUrl);
  const src = item.mediaUrl.includes("/media/") ? authed : (authed ?? item.mediaUrl);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={item.kind === "video" ? t("web_a11y_open_video", undefined, "Open video") : t("web_a11y_open_photo", undefined, "Open photo")}
      className="relative aspect-square overflow-hidden bg-black/20"
    >
      {!src ? (
        item.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.thumbUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="block h-full w-full bg-black/15" />
        )
      ) : item.kind === "video" ? (
        <>
          {item.thumbUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.thumbUrl} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
          )}
          <video src={src.includes("#") ? src : `${src}#t=0.1`} poster={item.thumbUrl} preload="metadata" muted playsInline className="pointer-events-none relative h-full w-full object-cover" />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white">
              <Play className="ms-0.5 h-4 w-4 fill-white" />
            </span>
          </span>
        </>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover" />
      )}
      {extraCount > 0 && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-[18px] font-bold text-white">
          +{extraCount}
        </div>
      )}
    </button>
  );
}

interface MessageBubbleProps {
  message: LocalMessage;
  isOwn: boolean;
  sameSenderAsPrev?: boolean;
  showSenderName?: boolean;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (msg: LocalMessage) => void;
  /** Forward in the actions menu enters selection mode with this message ticked. */
  onStartSelectMode?: (msg: LocalMessage, intent: "delete" | "forward") => void;
  onDelete?: (msg: LocalMessage) => void;
  onJumpToReply?: (replyMessageId: string) => void;
  onReply: (msg: LocalMessage) => void;
  onReact: (msg: LocalMessage, emoji: string) => void;
  onStar: (msg: LocalMessage) => void;
  onPin?: (msg: LocalMessage) => void;
  onMessageInfo: (msg: LocalMessage) => void;
  onReport: (msg: LocalMessage) => void;
  /** Opens the full-screen media viewer at this message (album: item index). */
  onPreviewImage: (url: string, message: LocalMessage, albumIndex?: number) => void;
  onOpenLocation: (msg: LocalMessage) => void;
}

export function MessageBubble({
  message,
  isOwn,
  sameSenderAsPrev = false,
  showSenderName,
  selectionMode = false,
  selected = false,
  onToggleSelect,
  onStartSelectMode,
  onDelete,
  onJumpToReply,
  onReply,
  onReact,
  onStar,
  onPin,
  onMessageInfo,
  onReport,
  onPreviewImage,
  onOpenLocation,
}: MessageBubbleProps) {
  const t = useT();
  const preferredTranslateLang = useChatStore((s) => s.preferredTranslateLang);
  const autoTranslate = useChatStore((s) => s.autoTranslate);
  const autoTranscribeSince = useChatStore((s) => s.autoTranscribeSince);
  const privacyMode = useChatStore((s) => s.privacyMode);
  const deliveryPulse = useChatStore((s) => s.deliveryPulse);
  const [translatedPreview, setTranslatedPreview] = useState<string | null>(null);
  const [translatedLang, setTranslatedLang] = useState<string>(preferredTranslateLang);
  const [detectedSourceLang, setDetectedSourceLang] = useState<string | null>(
    message.meta?.translatedFrom || null
  );
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [consentPendingLang, setConsentPendingLang] = useState<string | null>(null);
  const [showOriginalExpanded, setShowOriginalExpanded] = useState(false);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [transcriptTranslation, setTranscriptTranslation] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeConsentOpen, setTranscribeConsentOpen] = useState(false);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [transcribeAttempted, setTranscribeAttempted] = useState(false);
  const [externalRevealed, setExternalRevealed] = useState(false);
  const [resolvedMediaUrl, setResolvedMediaUrl] = useState<string | undefined>(
    message.meta?.mediaUrl
  );
  const [triedUrlRefresh, setTriedUrlRefresh] = useState(false);
  const [mediaLoadError, setMediaLoadError] = useState(false);
  const [scamDismissed, setScamDismissed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const reactionStyle = useAnimationPrefs((s) => s.reactionStyle);
  const reactionSound = useAnimationPrefs((s) => s.reactionSound);
  const [activeReactionFx, setActiveReactionFx] = useState<{ emoji: string; key: number } | null>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);

  const triggerReactionFx = (emoji: string) => {
    soundService.playReaction(reactionStyle, reactionSound, emoji);
    if (reactionStyle === "normal") return;
    setActiveReactionFx({ emoji, key: Date.now() });
  };
  const [menuAnchor, setMenuAnchor] = useState<{
    point?: { x: number; y: number } | null;
    rect?: { left: number; right: number; top: number; bottom: number } | null;
  }>({});

  const openActionsMenu = (point?: { x: number; y: number }) => {
    if (point) {
      setMenuAnchor({ point, rect: null });
    } else {
      const r = bubbleRef.current?.getBoundingClientRect();
      setMenuAnchor({
        point: null,
        rect: r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null,
      });
    }
    setMenuOpen(true);
  };

  // Phone-encrypted media (meta.e2ee): downloaded and decrypted in the browser.
  const e2eeMedia = useE2eeMediaSrc(
    message.meta?.e2ee?.k ? message.meta?.mediaUrl : undefined,
    message.meta?.e2ee,
    message.meta?.mimeType
  );
  const isE2eeMedia = Boolean(message.meta?.e2ee?.k && message.meta?.mediaUrl);
  const authedDirectSrc = useAuthedSrc(!isE2eeMedia ? (resolvedMediaUrl || message.meta?.mediaUrl) : null);

  const activeVoiceSrc =
    message.contentType === "voice_note" || message.contentType === "audio"
      ? isE2eeMedia
        ? e2eeMedia.src
        : authedDirectSrc || resolvedMediaUrl || message.meta?.mediaUrl
      : undefined;

  const executeVoiceTranscribe = async (audioSrc?: string) => {
    const src = audioSrc || activeVoiceSrc;
    if (!src || transcribing) return;
    setTranscribeConsentOpen(false);
    setTranscribeError(null);
    setTranscribeAttempted(true);
    setTranscribing(true);
    try {
      try {
        if (typeof window !== "undefined") {
          window.localStorage.setItem("indoochat-voice-consent-accepted", "1");
        }
      } catch {}
      const cached = await indooDb.translations.get(`voice-transcript:${message.id}`).catch(() => undefined);
      if (cached?.translatedText) {
        setTranscript(cached.translatedText);
        return;
      }
      const b64 = await audioUrlToBase64(src);
      const res = await translationService.transcribeVoice(b64);
      if (!res.text) {
        setTranscribeError(t("voice_translate_failed"));
        return;
      }
      setTranscript(res.text);
      await indooDb.translations
        .put({
          key: `voice-transcript:${message.id}`,
          messageId: message.id,
          targetLang: "transcript",
          sourceLang: res.language || "auto",
          translatedText: res.text,
          cachedAt: Date.now(),
        })
        .catch(() => undefined);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (/402|limit|quota/i.test(msg)) setTranscribeError(t("voice_translate_limit"));
      else if (/503|unavailable/i.test(msg)) setTranscribeError(t("voice_translate_unavailable"));
      else setTranscribeError(t("voice_translate_failed"));
    } finally {
      setTranscribing(false);
    }
  };

  useEffect(() => {
    if (message.contentType !== "voice_note" && message.contentType !== "audio") return;
    let cancelled = false;
    indooDb.translations
      .get(`voice-transcript:${message.id}`)
      .then((cached) => {
        if (!cancelled && cached?.translatedText) {
          setTranscript(cached.translatedText);
          setTranscribeAttempted(true);
        } else if (
          !cancelled &&
          !isOwn &&
          !transcribeAttempted &&
          autoTranscribeSince !== null &&
          message.createdAt >= autoTranscribeSince &&
          activeVoiceSrc
        ) {
          void executeVoiceTranscribe(activeVoiceSrc);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.id, message.contentType, autoTranscribeSince, activeVoiceSrc]);

  useEffect(() => {
    setResolvedMediaUrl(message.meta?.mediaUrl);
    setTriedUrlRefresh(false);
    setMediaLoadError(false);
  }, [message.id, message.meta?.mediaUrl]);

  const tryRefreshMediaUrl = async () => {
    const mediaId = message.meta?.mediaId;
    if (!triedUrlRefresh && mediaId) {
      setTriedUrlRefresh(true);
      const freshUrl = await mediaService.getDownloadUrl(mediaId);
      if (freshUrl && freshUrl !== resolvedMediaUrl) {
        setResolvedMediaUrl(freshUrl);
        if (message.meta) {
          await indooDb.messages.update(message.id, {
            meta: { ...message.meta, mediaUrl: freshUrl },
          });
        }
        return;
      }
    }
    setMediaLoadError(true);
  };

  const effectiveTranslateTarget = (rawLang: string) =>
    rawLang === "hi" && /[\u0900-\u097F]/.test(message.decodedText) ? "en" : rawLang;

  const executeCloudTranslate = async (rawTargetLang: string, skipCache = false) => {
    const targetLang = effectiveTranslateTarget(rawTargetLang);
    setConsentPendingLang(null);
    setTranslatedLang(targetLang);
    setTranslateError(null);

    const cacheKey = `${message.id}:${targetLang}`;
    if (!skipCache) {
      const cached = await indooDb.translations.get(cacheKey).catch(() => undefined);
      if (cached?.translatedText) {
        setTranslatedPreview(cached.translatedText);
        setShowOriginalExpanded(false);
        if (cached.sourceLang) setDetectedSourceLang(cached.sourceLang);
        return;
      }
    }

    setTranslating(true);
    try {
      let res = await translationService.translate(
        message.decodedText,
        "auto",
        targetLang,
        message.id
      );

      // Bridge Hinglish (Latin-script Hindi like "kaise ho") via Hindi when translating to non-Hindi languages
      const unchanged =
        res.translatedText.trim().toLowerCase() === message.decodedText.trim().toLowerCase();
      const isAsciiLatin = /^[a-zA-Z0-9\s.,?!'"()-]+$/.test(message.decodedText.trim());
      if (unchanged && targetLang !== "hi" && isAsciiLatin) {
        const hiStep = await translationService.translate(
          message.decodedText,
          "auto",
          "hi",
          message.id
        );
        if (/[\u0900-\u097F]/.test(hiStep.translatedText)) {
          res = await translationService.translate(
            hiStep.translatedText,
            "hi",
            targetLang,
            message.id
          );
        }
      }

      setTranslatedPreview(res.translatedText);
      setShowOriginalExpanded(false);
      const src = res.fromLang || detectedSourceLang || "auto";
      setDetectedSourceLang(src);
      await indooDb.translations
        .put({
          key: cacheKey,
          messageId: message.id,
          targetLang,
          sourceLang: src,
          translatedText: res.translatedText,
          cachedAt: Date.now(),
        })
        .catch(() => undefined);
    } catch {
      try {
        const isAsciiLatin = /^[a-zA-Z0-9\s.,?!'"()-]+$/.test(message.decodedText.trim());
        if (targetLang !== "hi" && isAsciiLatin) {
          const hiStep = await translationService.translate(
            message.decodedText,
            "auto",
            "hi",
            message.id
          );
          if (/[\u0900-\u097F]/.test(hiStep.translatedText)) {
            const bridged = await translationService.translate(
              hiStep.translatedText,
              "hi",
              targetLang,
              message.id
            );
            setTranslatedPreview(bridged.translatedText);
            return;
          }
        }
        setTranslateError(
          targetLang === "en" && isAsciiLatin
            ? t("web_translate_already_english", undefined, "Already in English — try selecting Hindi or another language.")
            : typeof navigator !== "undefined" && !navigator.onLine
              ? t("translation_status_offline_private")
              : t("chat_couldn_t_translate_this_message")
        );
      } catch {
        setTranslateError(
          typeof navigator !== "undefined" && !navigator.onLine
            ? t("translation_status_offline_private")
            : t("chat_couldn_t_translate_this_message")
        );
      }
    } finally {
      setTranslating(false);
    }
  };

  const handleTranslateTo = async (rawTargetLang: string, explicitUserTap = true) => {
    const targetLang = effectiveTranslateTarget(rawTargetLang);
    const cacheKey = `${message.id}:${targetLang}`;
    const cached = await indooDb.translations.get(cacheKey).catch(() => undefined);
    if (cached?.translatedText) {
      setTranslatedLang(targetLang);
      setTranslatedPreview(cached.translatedText);
      setShowOriginalExpanded(false);
      if (cached.sourceLang) setDetectedSourceLang(cached.sourceLang);
      return;
    }

    // §8.2 PrivacyMode: Private & On-demand require per-message consent before sending to cloud
    if (explicitUserTap && privacyMode !== "smart") {
      setConsentPendingLang(targetLang);
      return;
    }

    await executeCloudTranslate(targetLang);
  };

  // Auto-translate only when privacyMode === "smart" (or cached in IndexedDB)
  useEffect(() => {
    if (
      (privacyMode === "smart" || autoTranslate) &&
      !isOwn &&
      message.contentType === "text" &&
      !message.isDeleted &&
      !message.meta?.translatedTo &&
      message.decodedText.trim()
    ) {
      void executeCloudTranslate(preferredTranslateLang);
    } else if (!isOwn && message.contentType === "text") {
      // Load cached translation silently if previously translated
      const defaultTarget = effectiveTranslateTarget(preferredTranslateLang);
      indooDb.translations
        .get(`${message.id}:${defaultTarget}`)
        .then((cached) => {
          if (cached?.translatedText) {
            setTranslatedLang(defaultTarget);
            setTranslatedPreview(cached.translatedText);
            if (cached.sourceLang) setDetectedSourceLang(cached.sourceLang);
          }
        })
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTranslate, privacyMode, preferredTranslateLang, message.id]);

  const handleSaveSticker = async () => {
    await indooDb.savedStickers.put({
      id: `stk-${message.id}`,
      label: message.meta?.stickerLabel || "Saved Sticker",
      emoji: message.meta?.text || "✨",
      url: message.meta?.stickerUrl || "sticker://custom",
      packName: "Saved",
      savedAt: Date.now(),
    });
  };

  const renderTicks = () => {
    if (!isOwn) return null;
    if (message.status === -2) {
      return (
        <button
          type="button"
          title={t("web_message_failed_tap_retry", undefined, "Message failed to send. Click to retry.")}
          onClick={async (e) => {
            e.stopPropagation();
            const ok = await chatService.retryFailedMessage(message).catch(() => false);
            if (!ok) useChatStore.getState().showToast(t("web_message_failed_to_send", undefined, "Message failed to send"));
          }}
          className="inline-flex items-center rounded-full text-[#FF3B30] hover:scale-110"
        >
          <AlertCircle className="h-3.5 w-3.5" />
        </button>
      );
    }
    if (message.status < 0) {
      return <Clock className="h-3.5 w-3.5 opacity-70" style={{ color: "var(--bubble-out-text)" }} />;
    }
    if (message.status === 0) {
      return (
        <Check
          className={cn("h-3.5 w-3.5 opacity-75", deliveryPulse && "animate-pulse")}
          style={{ color: "var(--bubble-out-text)" }}
        />
      );
    }
    if (message.status === 1) {
      return <CheckCheck className="h-3.5 w-3.5 opacity-75" style={{ color: "var(--bubble-out-text)" }} />;
    }
    return <CheckCheck className="h-3.5 w-3.5" style={{ color: "var(--tick-read-out, #B3E5FC)" }} />;
  };

  const renderContent = () => {
    if (message.isDeleted) {
      return (
        <p className="py-0.5 text-xs italic text-slate-500 dark:text-slate-400">
          🚫 {t("web_message_deleted", undefined, "This message was deleted")}
        </p>
      );
    }

    const meta = message.meta;
    const rawDirect = resolvedMediaUrl || meta?.mediaUrl;
    const needsAuthWait = Boolean(rawDirect && rawDirect.includes("/media/") && !rawDirect.startsWith("blob:") && !rawDirect.startsWith("data:"));
    const mediaSrc = isE2eeMedia
      ? e2eeMedia.src
      : needsAuthWait
        ? (authedDirectSrc ?? undefined)
        : (authedDirectSrc || rawDirect);
    const isUploadingMedia = Boolean(meta?.uploading);

    // Media still loading/decrypting from encrypted store or authenticated media cache:
    // render thumbnail preview + spinner instead of falling back to plain text.
    if (
      ((isE2eeMedia && !e2eeMedia.src) || (!isE2eeMedia && needsAuthWait && !mediaSrc)) &&
      ["image", "video", "document", "voice_note", "audio"].includes(message.contentType)
    ) {
      return (
        <div className="space-y-1.5">
          <div
            className={cn(
              "relative flex h-40 w-[240px] max-w-full items-center justify-center overflow-hidden rounded-xl text-[12px]",
              isOwn ? "bg-black/15 text-white/85" : "bg-[var(--bg-secondary)] text-[var(--text-secondary)]"
            )}
          >
            {(meta?.thumbUrl || meta?.e2ee?.p) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={meta.thumbUrl || `data:image/jpeg;base64,${meta.e2ee?.p}`}
                alt=""
                className={cn("absolute inset-0 h-full w-full object-cover", !meta.thumbUrl && "scale-110 blur-md")}
              />
            )}
            <div className={cn("relative z-10 flex flex-col items-center gap-2", (meta?.thumbUrl || meta?.e2ee?.p) && "rounded-full bg-black/50 p-2.5 text-white")}>
              {isE2eeMedia && e2eeMedia.failed ? (
                t("media_error_loading_image", undefined, "Error loading image")
              ) : (
                <>
                  <span className="h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  {isUploadingMedia && <span className="text-[11px] font-semibold">{t("web_message_sending", undefined, "Sending…")}</span>}
                </>
              )}
            </div>
          </div>
          {meta?.text && message.contentType !== "document" && <p className="text-[14px]">{meta.text}</p>}
        </div>
      );
    }

    // Unsupported message type from a newer version of IndooChat
    if (message.contentType === "unsupported") {
      return (
        <div className="space-y-1.5 py-0.5">
          <div className="flex items-center gap-1.5 text-[13px] italic opacity-85">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{t("msg_update_app")}</span>
          </div>
        </div>
      );
    }

    // §7.3 / §16 Undecryptable E2EE placeholder (unreadable_message.dart)
    if (message.contentType === "undecryptable") {
      const openFailed = meta?.openFailed === true;
      const askToResend = () => {
        const retried = signalService.retryGroupKey(message.ciphertext, message.conversationId);
        if (!retried) {
          wsClient.send({
            type: "sender_key_request",
            conversationId: message.conversationId,
            messageId: message.id,
          });
        }
        useChatStore.getState().showToast(t("msg_resend_asked"));
      };
      const tryAgain = async () => {
        if (signalService.retryGroupKey(message.ciphertext, message.conversationId)) return;
        await chatService.syncMessages(message.conversationId).catch(() => undefined);
        const latest = await indooDb.messages.get(message.id).catch(() => undefined);
        if (!latest || latest.contentType === "undecryptable") {
          useChatStore.getState().showToast(t("msg_open_failed"));
        }
      };

      return (
        <div className="space-y-1.5 py-0.5">
          <p className="text-[14px] font-medium opacity-90">
            {openFailed ? t("msg_open_failed") : t("msg_waiting", undefined, t("chat_waiting_for_this_message"))}
          </p>
          {!openFailed && <p className="text-[12px] opacity-75">{t("chat_this_may_take_a_while")}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => void (openFailed ? tryAgain() : askToResend())}
              className="inline-flex items-center gap-1 rounded-[10px] border border-current/25 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide hover:bg-black/10"
            >
              <RefreshCw className="h-3 w-3" />
              {openFailed ? t("msg_try_again") : t("chat_retry_encryption")}
            </button>
            {openFailed && (
              <button
                type="button"
                onClick={askToResend}
                className="inline-flex items-center gap-1 rounded-[10px] border border-current/25 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide hover:bg-black/10"
              >
                {t("msg_ask_resend")}
              </button>
            )}
          </div>
        </div>
      );
    }

    // view_once_bubble.dart
    if (message.contentType === "view_once") {
      return <ViewOnceBubble message={message} isOwn={isOwn} />;
    }

    // contact_bubble.dart
    if (message.contentType === "contact") {
      return <ContactBubble message={message} isOwn={isOwn} />;
    }

    // §7.3 / §16 Blocked media safety overlay
    if (meta?.blockedMedia && (message.contentType === "image" || message.contentType === "video")) {
      return (
        <div className="flex w-full max-w-[260px] flex-col items-center justify-center gap-1.5 rounded-[14px] border border-[#FF3B30]/35 bg-[#FF3B30]/10 p-4 text-center">
          <ShieldAlert className="h-6 w-6 text-[#FF3B30]" />
          <p className="text-[13px] font-semibold text-[#FF3B30]">{t("web_message_image_blocked", undefined, "This image was blocked")}</p>
          <p className="text-[11px] opacity-80">{t("web_message_hidden_by_moderation", undefined, "Hidden by IndooChat safety moderation.")}</p>
        </div>
      );
    }

    // §7.3 Media Album (2-4 grid + "+N")
    if (message.contentType === "media_album" && meta?.albumItems && meta.albumItems.length > 0) {
      const items = meta.albumItems;
      const visible = items.slice(0, 4);
      const extraCount = items.length - 4;
      return (
        <div className="space-y-1.5">
          <div className="grid max-w-[280px] grid-cols-2 gap-1 overflow-hidden rounded-[14px]">
            {visible.map((item, idx) => (
              <AlbumTile
                key={idx}
                item={item}
                extraCount={idx === 3 && extraCount > 0 ? extraCount : 0}
                onClick={() => onPreviewImage(item.mediaUrl, message, idx)}
              />
            ))}
          </div>
          {meta.text && <p className="text-[14px]">{meta.text}</p>}
        </div>
      );
    }

    if (message.contentType === "poll") {
      return <PollBubble message={message} isOwn={isOwn} />;
    }

    if (message.contentType === "sticker") {
      return (
        <div className="flex flex-col items-center gap-1.5 py-1">
          <div className="flex h-24 w-24 items-center justify-center rounded-2xl bg-slate-900/5 text-6xl shadow-inner dark:bg-white/[0.04]">
            {meta?.text || "✨"}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              {meta?.stickerLabel || t("web_message_sticker", undefined, "Sticker")}
            </span>
            <button
              type="button"
              onClick={handleSaveSticker}
              title={t("web_message_save_sticker", undefined, "Save to Saved Stickers")}
              className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] text-emerald-700 hover:bg-slate-300 dark:bg-white/10 dark:text-emerald-300 dark:hover:bg-white/20"
            >
              <Bookmark className="h-2.5 w-2.5" />
              {t("profile_save")}
            </button>
          </div>
        </div>
      );
    }

    if (message.contentType === "gif" && meta?.gifUrl) {
      if (!isOwn && !externalRevealed && isExternalMediaUrl(meta.gifUrl)) {
        return (
          <button
            type="button"
            onClick={() => setExternalRevealed(true)}
            className="flex w-[220px] flex-col items-center gap-1.5 rounded-xl border border-dashed border-[var(--appbar-border)] bg-[var(--bg-secondary)]/80 px-4 py-4 text-center"
          >
            <EyeOff className="h-5 w-5 text-[var(--text-secondary)]" />
            <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">{t("external_media_hidden")}</span>
            <span className="text-[11px] text-[var(--text-secondary)]">{t("external_media_hidden_hint")}</span>
          </button>
        );
      }
      return (
        <div className="overflow-hidden rounded-xl">
          <img
            src={meta.gifUrl}
            alt={meta.text || t("chat_gif")}
            className="max-h-56 w-full rounded-xl object-cover"
          />
        </div>
      );
    }

    if (message.contentType === "image" && mediaSrc) {
      if (!isOwn && !isE2eeMedia && !externalRevealed && isExternalMediaUrl(rawDirect)) {
        return (
          <button
            type="button"
            onClick={() => setExternalRevealed(true)}
            className="flex w-[220px] flex-col items-center gap-1.5 rounded-xl border border-dashed border-[var(--appbar-border)] bg-[var(--bg-secondary)]/80 px-4 py-4 text-center"
          >
            <EyeOff className="h-5 w-5 text-[var(--text-secondary)]" />
            <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">{t("external_media_hidden")}</span>
            <span className="text-[11px] text-[var(--text-secondary)]">{t("external_media_hidden_hint")}</span>
          </button>
        );
      }
      const imgUrl = mediaSrc;
      return (
        <div className="space-y-1.5">
          {mediaLoadError ? (
            <div
              className={cn(
                "flex w-full max-w-[220px] flex-col gap-1.5 rounded-[14px] border p-3 text-[12px]",
                isOwn
                  ? "border-white/25 bg-black/15 text-white"
                  : "border-[var(--appbar-border)] bg-[var(--bg-secondary)] text-[var(--text-primary)]"
              )}
            >
              <span className="font-semibold">
                {t("web_message_preview_unavailable", { name: meta?.mediaName || t("chat_preview_photo") }, "{name} (preview unavailable)")}
              </span>
              <span className="text-[11px] opacity-80">
                {t("web_message_photo_retry", undefined, "Tap to retry or re-send this photo.")}
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onPreviewImage(imgUrl, message)}
              className="relative block overflow-hidden rounded-xl"
            >
              <img
                src={imgUrl}
                alt={meta?.mediaName || t("chat_preview_photo")}
                onError={() => void tryRefreshMediaUrl()}
                className="max-h-72 w-full max-w-[260px] sm:max-w-[280px] rounded-xl object-cover transition hover:brightness-95"
              />
              {isUploadingMedia && (
                <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/35 text-[11px] font-semibold text-white">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <span>{t("web_message_sending", undefined, "Sending…")}</span>
                </span>
              )}
            </button>
          )}
          {meta?.text && (
            <p className={cn("text-[14px]", isOwn ? "text-[var(--bubble-out-text)]" : "text-[var(--text-primary)]")}>
              {meta.text}
            </p>
          )}
        </div>
      );
    }

    if (message.contentType === "video" && mediaSrc) {
      if (!isOwn && !isE2eeMedia && !externalRevealed && isExternalMediaUrl(rawDirect)) {
        return (
          <button
            type="button"
            onClick={() => setExternalRevealed(true)}
            className="flex w-[220px] flex-col items-center gap-1.5 rounded-xl border border-dashed border-[var(--appbar-border)] bg-[var(--bg-secondary)]/80 px-4 py-4 text-center"
          >
            <EyeOff className="h-5 w-5 text-[var(--text-secondary)]" />
            <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">{t("external_media_hidden")}</span>
            <span className="text-[11px] text-[var(--text-secondary)]">{t("external_media_hidden_hint")}</span>
          </button>
        );
      }
      const vidUrl = mediaSrc;
      return (
        <div className="space-y-1.5">
          {mediaLoadError ? (
            <div
              className={cn(
                "flex w-full max-w-[220px] flex-col gap-1.5 rounded-[14px] border p-3 text-[12px]",
                isOwn
                  ? "border-white/25 bg-black/15 text-white"
                  : "border-[var(--appbar-border)] bg-[var(--bg-secondary)] text-[var(--text-primary)]"
              )}
            >
              <span className="font-semibold">
                {t("web_message_preview_unavailable", { name: meta?.mediaName || t("chat_preview_video") }, "{name} (preview unavailable)")}
              </span>
              <span className="text-[11px] opacity-80">
                {t("web_message_video_resend", undefined, "Please re-send this video to upload again.")}
              </span>
            </div>
          ) : (
            <div className="relative overflow-hidden rounded-xl">
              <VideoThumb
                src={vidUrl}
                poster={meta?.thumbUrl}
                durationSecs={meta?.durationSecs}
                onOpen={() => onPreviewImage(vidUrl, message)}
                onError={() => void tryRefreshMediaUrl()}
                className="aspect-video max-h-72 w-[260px] max-w-full sm:w-[290px] rounded-xl"
              />
              {isUploadingMedia && (
                <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/40 text-[11px] font-semibold text-white">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <span>{t("web_message_sending", undefined, "Sending…")}</span>
                </span>
              )}
            </div>
          )}
          {meta?.text && (
            <p className={cn("text-[14px]", isOwn ? "text-[var(--bubble-out-text)]" : "text-[var(--text-primary)]")}>
              {meta.text}
            </p>
          )}
        </div>
      );
    }

    if (message.contentType === "document") {
      const fileName = meta?.mediaName || t("chat_document");
      const isImageDoc = Boolean(
        mediaSrc && (meta?.mimeType?.startsWith("image/") || /\.(jpe?g|png|gif|webp|bmp|avif|svg)$/i.test(fileName))
      );
      const isPdfDoc = Boolean(
        mediaSrc && (meta?.mimeType === "application/pdf" || /\.pdf$/i.test(fileName))
      );
      const isVideoDoc = Boolean(
        mediaSrc && (meta?.mimeType?.startsWith("video/") || /\.(mp4|mov|webm|m4v|mkv)$/i.test(fileName))
      );
      const extMatch = fileName.match(/\.([A-Za-z0-9]{1,6})$/);
      const extBadge = extMatch ? extMatch[1].toUpperCase() : "FILE";
      const sizeText = meta?.fileSize
        ? meta.fileSize >= 1024 * 1024
          ? `${(meta.fileSize / (1024 * 1024)).toFixed(1)} MB`
          : `${(meta.fileSize / 1024).toFixed(1)} KB`
        : meta?.mimeType || t("web_message_file", undefined, "File");

      return (
        <div className="space-y-1.5">
          <div
            className={cn(
              "w-full max-w-[270px] min-w-[220px] overflow-hidden rounded-[14px] border transition",
              isOwn
                ? "border-white/25 bg-black/15 text-white"
                : "border-[var(--appbar-border)] bg-[var(--bg-secondary)] text-[var(--text-primary)]"
            )}
          >
            {isImageDoc && mediaSrc && (
              <button
                type="button"
                onClick={() => onPreviewImage(mediaSrc, message)}
                className="relative block w-full overflow-hidden border-b border-white/10 bg-black/20"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={mediaSrc}
                  alt={fileName}
                  className="h-[144px] w-full object-cover transition hover:brightness-95"
                />
                {isUploadingMedia && (
                  <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/40 text-[11px] font-semibold text-white">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>{t("web_message_sending", undefined, "Sending…")}</span>
                  </span>
                )}
              </button>
            )}

            {!isImageDoc && isVideoDoc && mediaSrc && (
              <button
                type="button"
                onClick={() => onPreviewImage(mediaSrc, message)}
                className="relative block h-[144px] w-full overflow-hidden border-b border-white/10 bg-black/30"
              >
                <video
                  src={mediaSrc}
                  poster={meta?.thumbUrl}
                  muted
                  playsInline
                  preload="metadata"
                  className="h-full w-full object-cover"
                />
                <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-white">
                  {isUploadingMedia ? <Loader2 className="h-6 w-6 animate-spin" /> : <Play className="h-7 w-7 fill-white/90" />}
                </span>
              </button>
            )}

            {!isImageDoc && !isVideoDoc && isPdfDoc && mediaSrc && (
              <a
                href={mediaSrc}
                target="_blank"
                rel="noopener noreferrer"
                className="relative block h-[132px] w-full overflow-hidden border-b border-black/10 bg-white"
              >
                <iframe
                  src={`${mediaSrc}#toolbar=0&navpanes=0&scrollbar=0&page=1`}
                  title={fileName}
                  className="pointer-events-none h-full w-full border-0"
                />
                <span className="absolute left-2 top-2 rounded-md bg-[#0E161A]/80 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  PDF
                </span>
                {isUploadingMedia && (
                  <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/40 text-[11px] font-semibold text-white">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>{t("web_message_sending", undefined, "Sending…")}</span>
                  </span>
                )}
              </a>
            )}

            <a
              href={mediaSrc || "#"}
              download={fileName}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "flex items-center gap-3 p-3 transition",
                isOwn ? "hover:bg-black/15" : "hover:bg-[var(--chatlist-active)]"
              )}
            >
              <div
                className={cn(
                  "flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-[12px] text-[10px] font-bold",
                  isOwn ? "bg-white/20 text-white" : "bg-[var(--badge-primary-bg)] text-[var(--primary)]"
                )}
              >
                {extBadge && extBadge.length <= 4 ? extBadge : <FileText className="h-5 w-5" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className={cn("truncate text-[13px] font-semibold", isOwn ? "text-white" : "text-[var(--text-primary)]")}>
                  {fileName}
                </p>
                <p className={cn("text-[11px]", isOwn ? "text-white/75" : "text-[var(--text-secondary)]")}>
                  {isUploadingMedia ? `${t("web_message_sending", undefined, "Sending…")} · ${sizeText}` : `${sizeText} · ${extBadge}`}
                </p>
              </div>
              {isUploadingMedia ? (
                <Loader2 className={cn("h-4 w-4 shrink-0 animate-spin", isOwn ? "text-white/90" : "text-[var(--primary)]")} />
              ) : (
                <Download className={cn("h-4 w-4 shrink-0", isOwn ? "text-white/85" : "text-[var(--appbar-icons)]")} />
              )}
            </a>
          </div>
          {meta?.text && meta.text !== meta.mediaName && (
            <p className={cn("text-[14px]", isOwn ? "text-[var(--bubble-out-text)]" : "text-[var(--text-primary)]")}>
              {meta.text}
            </p>
          )}
        </div>
      );
    }

    if (message.contentType === "voice_note" || message.contentType === "audio") {
      // audio_bubble.dart: file name, inline player, and voice-note transcription.
      const handleRequestTranscribe = () => {
        const consented =
          typeof window !== "undefined" &&
          window.localStorage.getItem("indoochat-voice-consent-accepted") === "1";
        if (consented || autoTranscribeSince !== null) {
          void executeVoiceTranscribe(mediaSrc);
        } else {
          setTranscribeConsentOpen(true);
        }
      };

      const handleTranslateTranscript = async () => {
        if (!transcript) return;
        try {
          const res = await translationService.translate(
            transcript,
            "auto",
            preferredTranslateLang,
            message.id
          );
          if (res.translatedText.trim()) setTranscriptTranslation(res.translatedText);
        } catch {
          setTranscribeError(t("voice_translate_failed"));
        }
      };

      return (
        <div className="w-full min-w-0 max-w-[280px] space-y-1.5">
          <p className="truncate text-[13px] font-semibold">
            {message.contentType === "audio" && meta?.mediaName ? meta.mediaName : t("chat_preview_voice")}
          </p>
          <VoiceNotePlayer
            src={mediaSrc}
            durationSecs={meta?.durationSecs}
            isOwn={isOwn}
            onLoadError={() => void tryRefreshMediaUrl()}
          />

          {transcript && (
            <div
              className={cn(
                "rounded-[10px] px-2.5 py-2 text-[12.5px] leading-snug",
                isOwn ? "bg-black/15 text-white" : "bg-[var(--bg-secondary)] text-[var(--text-primary)]"
              )}
            >
              <p className="whitespace-pre-wrap break-words">{transcriptTranslation || transcript}</p>
              {looksForeign(transcript, preferredTranslateLang) && !transcriptTranslation && (
                <button
                  type="button"
                  onClick={() => void handleTranslateTranscript()}
                  className={cn(
                    "mt-1 inline-flex items-center gap-1 text-[11px] font-semibold",
                    isOwn ? "text-white/90 underline" : "text-[var(--text-link)]"
                  )}
                >
                  <Languages className="h-3 w-3" />
                  {t("chat_translate")}
                </button>
              )}
            </div>
          )}

          {transcribeConsentOpen && (
            <div className="rounded-[12px] border border-[var(--pill-border)] bg-[var(--pill-bg)] p-2.5 text-[11.5px] text-[var(--pill-text)]">
              <p className="font-semibold">{t("voice_translate_consent_title")}</p>
              <p className="mt-0.5 opacity-85">{t("voice_translate_consent_body")}</p>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void executeVoiceTranscribe(mediaSrc)}
                  className="rounded-full bg-[var(--primary)] px-3 py-1 text-[11px] font-semibold text-white"
                >
                  {t("web_transcribe", undefined, "Transcribe")}
                </button>
                <button
                  type="button"
                  onClick={() => setTranscribeConsentOpen(false)}
                  className="rounded-full px-2.5 py-1 text-[11px] font-medium hover:bg-black/10"
                >
                  {t("common_cancel")}
                </button>
              </div>
            </div>
          )}

          {!transcript && !transcribeConsentOpen && mediaSrc && (
            <div className="flex items-center justify-between gap-2">
              {transcribing ? (
                <span className="inline-flex items-center gap-1 text-[11px] opacity-80">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {t("web_transcribing", undefined, "Transcribing…")}
                </span>
              ) : transcribeError ? (
                <button
                  type="button"
                  onClick={handleRequestTranscribe}
                  className="inline-flex items-center gap-1 text-[11px] text-rose-400 underline"
                >
                  <AlertTriangle className="h-3 w-3" />
                  {transcribeError}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRequestTranscribe}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    isOwn
                      ? "bg-white/15 text-white hover:bg-white/25"
                      : "bg-[var(--bg-secondary)] text-[var(--primary)] hover:bg-[var(--chatlist-active)]"
                  )}
                >
                  <Mic className="h-3 w-3" />
                  {t("web_transcribe", undefined, "Transcribe")}
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    if (message.contentType === "location" || message.contentType === "live_location") {
      return <LocationBubble message={message} isOwn={isOwn} onOpen={() => onOpenLocation(message)} />;
    }

    const originalText = meta?.originalText;
    const hasMetaTranslation = Boolean(meta?.translatedTo);
    const translatedBody = translatedPreview ?? (hasMetaTranslation ? message.decodedText : null);
    const originalBody = translatedPreview ? message.decodedText : originalText || null;
    const displayedBody =
      showOriginalExpanded && originalBody ? originalBody : translatedBody ?? message.decodedText;
    const isEmojiOnly = !translatedPreview && EMOJI_ONLY_RE.test(displayedBody.trim());

    return (
      <div className="space-y-1.5">
        {/* §7.3 Status reply header */}
        {(message.contentType === "status_reply" || meta?.statusReply || meta?.statusReplyThumb) && (
          <div
            className={cn(
              "mb-1 flex items-center gap-2 rounded-[10px] border-l-[3px] px-2.5 py-1.5 text-[12px]",
              isOwn
                ? "border-white/75 bg-black/15 text-white"
                : "border-[var(--primary)] bg-[var(--bg-secondary)] text-[var(--text-primary)]"
            )}
          >
            {(meta?.statusReplyThumb || (meta?.statusReply && meta.statusReply.type !== "text" && meta.statusReply.mediaUrl)) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={meta.statusReplyThumb || meta.statusReply?.mediaUrl || ""}
                alt=""
                className="h-9 w-9 rounded-[6px] object-cover"
              />
            )}
            <div className="min-w-0">
              <p className="text-[11px] font-semibold opacity-90">{t("web_message_status_reply", undefined, "Status reply")}</p>
              {(meta?.statusReplyText || meta?.statusReply?.text) && (
                <p className="truncate text-[11px] opacity-75">{meta.statusReplyText || meta.statusReply?.text}</p>
              )}
            </div>
          </div>
        )}

        {/* §16 On-device ML scam warning banner */}
        {meta?.scamWarning && !isOwn && !scamDismissed && (
          <div className="mb-1 flex items-center justify-between gap-2 rounded-[10px] border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
            <span className="flex items-center gap-1.5 font-medium">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
              {meta.scamWarning}
            </span>
            <button
              type="button"
              onClick={() => setScamDismissed(true)}
              className="shrink-0 font-semibold underline"
            >
              {t("common_remove")}
            </button>
          </div>
        )}

        <p
          className={cn(
            "whitespace-pre-wrap break-words leading-[1.5]",
            isEmojiOnly ? "text-[36px] leading-[1.2] tracking-wide" : "text-[16px]"
          )}
        >
          {typeof displayedBody === "string"
            ? renderLinkifiedText(displayedBody, isOwn)
            : displayedBody}
        </p>

        {/* §7.3 Link Preview Card */}
        {meta?.linkPreview && (
          <a
            href={meta.linkPreview.url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "mt-1 block overflow-hidden rounded-[12px] border p-2.5 text-[12px] transition",
              isOwn
                ? "border-white/25 bg-black/15 text-white hover:bg-black/25"
                : "border-[var(--appbar-border)] bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="line-clamp-1 font-semibold">{meta.linkPreview.title || meta.linkPreview.url}</p>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" />
            </div>
            {meta.linkPreview.description && (
              <p className="mt-0.5 line-clamp-2 opacity-80">{meta.linkPreview.description}</p>
            )}
          </a>
        )}

        {/* §8.2 Privacy Mode Consent Prompt (Private / On-demand) */}
        {consentPendingLang && (
          <div className="rounded-[12px] border border-[var(--pill-border)] bg-[var(--pill-bg)] p-2.5 text-[12px] text-[var(--pill-text)]">
            <p className="font-semibold">{t("translation_consent_title")}</p>
            <p className="mt-0.5 text-[11px] opacity-85">
              {t("web_translate_consent_body", {
                language:
                  TRANSLATION_LANGUAGES.find((l) => l.code === consentPendingLang)?.name ||
                  consentPendingLang,
              }, "Only this message will be sent to translate to {language}.")}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void executeCloudTranslate(consentPendingLang)}
                className="shrink-0 whitespace-nowrap rounded-full bg-[var(--primary)] px-3 py-1 text-[11px] font-semibold text-[var(--on-primary)]"
              >
                {t("chat_translate")}
              </button>
              <button
                type="button"
                onClick={() => setConsentPendingLang(null)}
                className="shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium hover:bg-black/10"
              >
                {t("translation_consent_cancel")}
              </button>
            </div>
          </div>
        )}


      </div>
    );
  };

  const hasTranslationForMeta =
    message.contentType === "text" && (Boolean(translatedPreview) || Boolean(message.meta?.translatedTo));
  // The server answers "auto" when it could not name the source language.
  const knownSourceLang = detectedSourceLang && detectedSourceLang !== "auto" ? detectedSourceLang : null;
  const sourceLabelForMeta = knownSourceLang
    ? translationLanguageLabel(knownSourceLang, t)
    : t("translation_language_unknown", undefined, "another language");
  const targetLabelForPill =
    TRANSLATION_LANGUAGES.find((l) => l.code === (translatedPreview ? translatedLang : preferredTranslateLang))?.name ||
    preferredTranslateLang;

  /** translation_pill.dart: below the bubble, g_translate · "Translated from X" · Show original. */
  const renderTranslationPill = () => {
    if (message.isDeleted || message.contentType !== "text") return null;
    const pill =
      "mt-[2px] inline-flex flex-wrap items-center gap-x-[6px] gap-y-[2px] rounded-[13px] border border-[var(--pill-border)] bg-[color-mix(in_srgb,var(--pill-bg)_95%,transparent)] px-[10px] py-[5px] text-[11px] font-medium text-[var(--pill-text)]";
    if (translating) {
      return (
        <div className={cn(pill, "mx-1")} aria-live="polite">
          <Loader2 className="h-[11px] w-[11px] animate-spin" />
          <span>{t("translation_status_translating", undefined, "Translating…")}</span>
        </div>
      );
    }
    if (translateError) {
      return (
        <button
          type="button"
          onClick={() => void executeCloudTranslate(translatedLang || preferredTranslateLang, true)}
          className={cn(pill, "mx-1")}
        >
          <AlertTriangle className="h-[13px] w-[13px]" />
          <span>{translateError}</span>
          <span className="font-semibold text-[var(--text-link)]">· {t("translation_retry", undefined, "Try again")}</span>
        </button>
      );
    }
    if (!hasTranslationForMeta) {
      if (
        !isOwn &&
        message.contentType === "text" &&
        !message.isDeleted &&
        message.decodedText.trim() &&
        looksForeign(message.decodedText, preferredTranslateLang)
      ) {
        return (
          <button
            type="button"
            onClick={() => void handleTranslateTo(preferredTranslateLang, true)}
            className={cn(pill, "mx-1 font-semibold text-[var(--text-link)]")}
          >
            <Languages className="h-[13px] w-[13px]" />
            <span>{t("chat_translate")}</span>
          </button>
        );
      }
      return null;
    }
    return (
      <button type="button" onClick={() => setShowOriginalExpanded((v) => !v)} className={cn(pill, "mx-1")}>
        <Languages className="h-[13px] w-[13px]" />
        <span>
          {knownSourceLang
            ? t("translation_pill_from", { language: sourceLabelForMeta })
            : `${t("chat_translated_label")} · ${targetLabelForPill}`}
        </span>
        <span className="font-semibold text-[var(--text-link)]">
          ·{" "}
          {showOriginalExpanded
            ? t("translation_pill_show_translation", undefined, "Show translation")
            : t("translation_pill_show_original", undefined, "Show original")}
        </span>
      </button>
    );
  };

  const gestures = useBubbleGestures({
    enabled: !message.isDeleted || selectionMode,
    swipeEnabled: !selectionMode && !message.isDeleted,
    onReply: () => onReply(message),
    onLongPress: () => {
      if (selectionMode) onToggleSelect?.(message);
      else if (!message.isDeleted) openActionsMenu();
    },
  });

  const reactionEntries = Object.entries(message.reactions ?? {}).filter(
    ([, users]) => users.length > 0
  );

  return (
    <div
      {...gestures.handlers}
      onClick={() => {
        if (selectionMode && onToggleSelect) {
          onToggleSelect(message);
        }
      }}
      onContextMenu={(e) => {
        if (message.isDeleted) return;
        // Outside the row's own DOM (a sheet rendered through a portal): leave it alone.
        if (!e.currentTarget.contains(e.target as Node)) return;
        e.preventDefault();
        // Touch long-press is handled by the gesture hook (Android also sends contextmenu).
        if ((e.nativeEvent as PointerEvent).pointerType === "touch") return;
        if (selectionMode) onToggleSelect?.(message);
        else openActionsMenu({ x: e.clientX, y: e.clientY });
      }}
      style={{ touchAction: "pan-y" }}
      className={cn(
        "group relative flex w-full items-center gap-2 px-2.5 [-webkit-touch-callout:none] pointer-coarse:select-none sm:px-4",
        sameSenderAsPrev ? "pt-[2px]" : "pt-[8px]",
        reactionEntries.length > 0 ? "pb-2" : "pb-[1px]",
        selectionMode && "cursor-pointer pl-[48px] sm:pl-[48px]",
        isOwn ? "justify-end" : "justify-start"
      )}
    >
      {selectionMode && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect?.(message);
          }}
          className="absolute inset-y-0 left-0 flex w-[48px] items-center justify-center"
        >
          {selected ? (
            <CheckCircle2 className="h-[26px] w-[26px] fill-[var(--primary)] text-[var(--bg-primary)]" />
          ) : (
            <Circle className="h-[26px] w-[26px] text-[color-mix(in_srgb,var(--text-tertiary)_50%,transparent)]" />
          )}
        </button>
      )}

      {/* swipe_reply.dart: the reply icon grows in behind the dragged bubble */}
      {(gestures.dragging || gestures.offset > 0) && (
        <span
          aria-hidden
          className="pointer-events-none absolute start-4 top-1/2 flex -translate-y-1/2 items-center justify-center rounded-full p-2 transition-[background-color,color] duration-150"
          style={{
            opacity: Math.min(1, gestures.offset / 64),
            transform: `translateY(-50%) scale(${(0.4 + 0.6 * Math.min(1, gestures.offset / 64)) * (gestures.armed ? 1.15 : 1)})`,
            background: `color-mix(in srgb, var(--primary) ${gestures.armed ? 18 : 10}%, transparent)`,
            color: gestures.armed ? "var(--primary)" : "var(--text-tertiary)",
          }}
        >
          <Reply className="h-5 w-5" />
        </span>
      )}

      {/* Quick hover React + Reply beside outgoing bubbles (§19) */}
      {!message.isDeleted && isOwn && !selectionMode && (
        <HoverReact onReact={(emoji) => onReact(message, emoji)} onMore={() => openActionsMenu()} label={t("chat_react")} />
      )}
      {!message.isDeleted && isOwn && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onReply(message);
          }}
          title={t("chat_action_reply")}
          className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bg-secondary)]/90 text-[var(--text-tertiary)] shadow-sm hover:text-[var(--primary)] sm:group-hover:flex"
        >
          <Reply className="h-3.5 w-3.5" />
        </button>
      )}

      <div
        ref={bubbleRef}
        className={cn(
          "flex min-w-0 flex-col max-w-[84%] min-[600px]:max-w-[70%] lg:max-w-[min(65%,560px)]",
          isOwn ? "items-end" : "items-start"
        )}
        style={{
          transform: gestures.offset ? `translateX(${gestures.offset}px)` : undefined,
          transition: gestures.dragging ? "none" : "transform 320ms cubic-bezier(0.2, 1.3, 0.4, 1)",
        }}
      >
      <div
        ref={bubbleRef}
        className={cn(
          "relative max-w-full transition",
          message.contentType === "sticker"
            ? "bg-transparent shadow-none px-1"
            : cn("bubble", isOwn ? "out" : "in", reactionEntries.length > 0 && "pb-[13px]")
        )}
      >
        {activeReactionFx && (
          <LiveBubbleReactionCanvas
            key={activeReactionFx.key}
            reactionStyle={reactionStyle}
            emoji={activeReactionFx.emoji}
            isOwn={isOwn}
            onDone={() => setActiveReactionFx(null)}
          />
        )}
        {/* Opens the actions sheet (the phone's long-press) on touch screens and on hover */}
        {!message.isDeleted && !selectionMode && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openActionsMenu();
            }}
            className="absolute right-1.5 top-1.5 z-10 hidden h-6 w-6 items-center justify-center rounded-full bg-[var(--bg-secondary)]/85 text-[var(--text-primary)] opacity-75 shadow backdrop-blur group-hover:flex"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Forwarded Tag */}
        {message.meta?.forwarded && (
          <div className="mb-1 text-[11px] italic text-[var(--text-secondary)]">↪ {t("chat_forwarded")}</div>
        )}

        {/* Sender Name in Groups */}
        {showSenderName && !isOwn && (
          <p className="mb-0.5 text-[13px] font-semibold text-[var(--text-sender-name)]">
            {message.senderName || t("web_message_unknown_user", { id: message.senderId.slice(0, 6) }, "User {id}")}
          </p>
        )}

        {/* Reply Quote Block (click scrolls to quoted message) */}
        {message.meta?.replyTo && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (message.meta?.replyTo?.id && onJumpToReply) {
                onJumpToReply(message.meta.replyTo.id);
              }
            }}
            className={cn(
              "mb-1.5 block w-full rounded-[10px] border-l-[3px] px-2.5 py-1.5 text-left text-[13px] transition hover:brightness-95",
              isOwn
                ? "border-white/75 bg-black/15 text-white"
                : "border-[var(--primary)] bg-[var(--bg-secondary)] text-[var(--text-primary)]"
            )}
          >
            <p className={cn("text-[12px] font-semibold", isOwn ? "text-white" : "text-[var(--primary)]")}>
              {message.meta.replyTo.senderName}
            </p>
            <p className="truncate opacity-80">{message.meta.replyTo.preview}</p>
          </button>
        )}

        {/* Body */}
        {renderContent()}

        {/* Footer: Edited badge, Starred icon, Timestamp & Ticks */}
        <div
          className={cn(
            "mt-1 flex items-center justify-end gap-1.5 text-[12px] select-none",
            isOwn ? "text-[var(--bubble-out-text)]/70" : "text-[var(--text-timestamp)]"
          )}
        >
          {message.isStarred && <Star className="h-3 w-3 fill-amber-400 text-amber-400" />}
          {message.isEdited && (
            <span className="text-[11px] font-medium opacity-80">Edited</span>
          )}
          {!isOwn && hasTranslationForMeta && (
            <span className="inline-flex items-center gap-0.5 font-medium text-[var(--text-link)]">
              {!showOriginalExpanded && <Globe className="h-3.5 w-3.5" />}
              {showOriginalExpanded
                ? t("chat_translation_original", { language: sourceLabelForMeta })
                : t("chat_translated_label")}
            </span>
          )}
          <span
            className={cn(!isOwn && hasTranslationForMeta && "text-[color-mix(in_srgb,var(--text-link)_85%,transparent)]")}
          >
            {formatMessageTime(message.createdAt)}
          </span>
          {renderTicks()}
        </div>

        {/* Reactions Pill Row */}
        {reactionEntries.length > 0 && (
          <div
            className={cn(
              "mt-1 -mb-3 flex flex-wrap gap-1",
              isOwn ? "justify-end" : "justify-start"
            )}
          >
            {reactionEntries.map(([emoji, users]) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  triggerReactionFx(emoji);
                  onReact(message, emoji);
                }}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border border-[var(--appbar-border)] bg-[var(--bg-secondary)] px-2 py-0.5 text-[12px] text-[var(--text-primary)] shadow-[var(--shadow-card)] hover:bg-[var(--chatlist-active)]",
                  `indoo-rx-${resolveReactionStyle(reactionStyle, emoji)}`
                )}
              >
                <span>{emoji}</span>
                {users.length > 1 && <span className="text-[11px] text-[var(--text-secondary)]">{users.length}</span>}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                triggerReactionFx("👍");
                onReact(message, "👍");
              }}
              className="hidden items-center rounded-full border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-1 text-[var(--text-tertiary)] group-hover:inline-flex"
            >
              <SmilePlus className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>
      {renderTranslationPill()}
      </div>

      {/* Quick hover Reply icon beside incoming bubbles */}
      {!message.isDeleted && !isOwn && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onReply(message);
          }}
          title={t("chat_action_reply")}
          className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bg-secondary)]/90 text-[var(--text-tertiary)] shadow-sm hover:text-[var(--primary)] sm:group-hover:flex"
        >
          <Reply className="h-3.5 w-3.5" />
        </button>
      )}
      {!message.isDeleted && !isOwn && !selectionMode && (
        <HoverReact
          onReact={(emoji) => {
            triggerReactionFx(emoji);
            onReact(message, emoji);
          }}
          onMore={() => openActionsMenu()}
          label={t("chat_react")}
        />
      )}
      {menuOpen && (
        <MessageActionsSheet
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          message={message}
          isOwn={isOwn}
          anchorPoint={menuAnchor.point}
          anchorRect={menuAnchor.rect}
          translatedText={translatedPreview}
          isExpanded={showOriginalExpanded}
          canTranslate={!isOwn && message.contentType === "text" && Boolean(message.decodedText.trim())}
          onReply={() => onReply(message)}
          onEdit={
            isOwn && !message.isDeleted && message.contentType === "text" && message.status >= 0 && Date.now() - message.createdAt < EDIT_WINDOW_MS
              ? () => useChatStore.getState().setEditingMessage(message)
              : undefined
          }
          onStar={() => onStar(message)}
          onPin={onPin ? () => onPin(message) : undefined}
          onInfo={isOwn ? () => onMessageInfo(message) : undefined}
          onForward={() => onStartSelectMode?.(message, "forward")}
          onReport={() => onReport(message)}
          onTranslate={() => void handleTranslateTo(preferredTranslateLang, true)}
          onSeeOriginal={() => setShowOriginalExpanded((v) => !v)}
          onTranslateAgain={() => void executeCloudTranslate(translatedLang || preferredTranslateLang, true)}
          onDelete={() => (onDelete ? onDelete(message) : onStartSelectMode?.(message, "delete"))}
          onToggleReaction={(emoji) => {
            triggerReactionFx(emoji);
            onReact(message, emoji);
          }}
        />
      )}
    </div>
  );
}

/** Plays Flutter's 60fps Canvas ReactionFx directly around a live message bubble. */
function LiveBubbleReactionCanvas({
  reactionStyle,
  emoji,
  isOwn,
  onDone,
}: {
  reactionStyle: ReactionStyle;
  emoji: string;
  isOwn: boolean;
  onDone: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const padX = 56;
    const padTop = 86;
    const padBot = 44;
    const resolved = resolveReactionStyle(reactionStyle, emoji);
    const dur = rxDurationMs(resolved);
    const start = performance.now();
    let raf = 0;

    const step = (now: number) => {
      const bw = Math.max(80, parent.offsetWidth);
      const bh = Math.max(36, parent.offsetHeight);
      const w = bw + padX * 2;
      const h = bh + padTop + padBot;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const t = Math.min(1, (now - start) / dur);
      const dir = isOwn ? -1 : 1;
      renderReactionFrame(ctx, t, {
        style: resolved,
        emoji,
        bubble: { x: padX, y: padTop, w: bw, h: bh },
        bead: { x: isOwn ? padX + bw - 24 : padX + 24, y: padTop + bh + 12 },
        origin: { x: isOwn ? padX + 16 : padX + bw - 16, y: padTop + bh - 8 },
        dir,
        drawBubbleBox: false,
      });

      if (t >= 1) {
        onDone();
        return;
      }
      raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [reactionStyle, emoji, isOwn, onDone]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute -left-[56px] -right-[56px] -top-[86px] -bottom-[44px] z-30"
    />
  );
}

/** Web: hover smiley beside a bubble, 6 quick reactions + "+" (the full sheet). */
const QUICK_REACTIONS = ["❤️", "👍", "😂", "😮", "😢", "🙏"];
function HoverReact({ onReact, onMore, label }: { onReact: (emoji: string) => void; onMore: () => void; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className={cn("relative shrink-0", open ? "flex" : "hidden sm:group-hover:flex")}
      onMouseLeave={() => setOpen(false)}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        title={label}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--bg-secondary)]/90 text-[var(--text-tertiary)] shadow-sm hover:text-[var(--primary)]"
      >
        <SmilePlus className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div className="absolute bottom-full left-1/2 z-30 mb-1 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-1.5 py-1 shadow-[var(--shadow-modal)]">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                setOpen(false);
                onReact(emoji);
              }}
              className="rounded-full p-1 text-[20px] leading-none transition hover:scale-125"
            >
              {emoji}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onMore();
            }}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--primary)]"
          >
            +
          </button>
        </div>
      )}
    </div>
  );
}
