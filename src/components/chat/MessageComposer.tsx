"use client";

import {
  Add,
  Camera as CameraBold,
  Chart21,
  DocumentText,
  Gallery,
  Location as LocationBold,
  Microphone2,
  ProfileCircle,
  Send2,
} from "iconsax-react";

import { useEffect, useRef, useState } from "react";
import {
  FileText,
  Loader2,
  Lock,
  Mic,
  Pause,
  Plus,
  SendHorizontal,
  Sparkles,
  StopCircle,
  Trash2,
  X,
} from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { indooDb, type ChatKind, type LocalMessage } from "@/db/indooDb";
import { useChatStore } from "@/store/useChatStore";
import { useAuthStore } from "@/store/useAuthStore";
import { chatService } from "@/services/chatService";
import { clearChatDraft, getChatDraft, setChatDraft } from "@/services/chatDrafts";
import { uploadChatMedia, type E2eeMediaInfo } from "@/services/e2eeMedia";
import { soundService } from "@/services/soundService";
import { wsClient } from "@/services/wsClient";
import { useAnimationPrefs } from "@/components/settings/animationPrefs";
import { VoiceRecordingCanvas } from "@/components/settings/VoiceCanvas";
import { AppDialog, DialogActions, DialogButton } from "@/components/common/Dialogs";
import { GifPickerSheet } from "@/components/chat/GifPickerSheet";
import { LocationPickerModal } from "@/components/chat/LocationModal";
import { PollModal } from "@/components/chat/PollModal";
import { cn } from "@/lib/utils";
import { VoiceNotePlayer, VoicePlayback } from "@/components/chat/VoiceNotePlayer";
import { useVoiceRecorder, type VoiceDraft } from "@/components/chat/useVoiceRecorder";
import { useT } from "@/lib/i18n";
import { AppLimits } from "@/lib/limits";

type AttachmentType = "photos" | "camera" | "audio" | "document" | "contact" | "location" | "poll" | "gif";

/** Icons.gif_box_rounded */
function GifBoxIcon({ size = 27, color }: { size?: number | string; color?: string; variant?: string }) {
  const px = Number(size);
  return (
    <span
      className="flex items-center justify-center rounded-[5px] font-extrabold leading-none text-white"
      style={{ width: px * 0.82, height: px * 0.82, background: color, fontSize: px * 0.3 }}
    >
      GIF
    </span>
  );
}

const ATTACH_ITEMS: Array<{
  type: AttachmentType;
  labelKey: string;
  color: string;
  Icon: React.ComponentType<{ size?: number | string; color?: string; variant?: "Bold" }>;
}> = [
  { type: "photos", labelKey: "data_sync_photos", color: "#2196F3", Icon: Gallery },
  { type: "camera", labelKey: "calls_control_camera", color: "#FF5252", Icon: CameraBold },
  { type: "audio", labelKey: "chat_audio", color: "#FF4081", Icon: Microphone2 },
  { type: "document", labelKey: "chat_document", color: "#7C4DFF", Icon: DocumentText },
  { type: "contact", labelKey: "chat_contact", color: "#40C4FF", Icon: ProfileCircle },
  { type: "location", labelKey: "chat_location", color: "#00E676", Icon: LocationBold },
  { type: "poll", labelKey: "chat_poll", color: "#FFAB40", Icon: Chart21 },
  { type: "gif", labelKey: "chat_gif", color: "#00BFA5", Icon: GifBoxIcon },
];

interface MessageComposerProps {
  chatId: string;
  chatKind: ChatKind;
  lastIncomingMessage?: LocalMessage | null;
  lastSentMessage?: LocalMessage | null;
  lockReason?: string | null;
}

interface PendingMediaItem {
  id: string;
  file: File;
  previewUrl: string;
  thumbUrl?: string;
  durationSecs?: number;
  kind: "image" | "video" | "document" | "audio";
  caption: string;
}

const IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|heic|bmp|avif)$/i;
const VIDEO_EXT_RE = /\.(mp4|mov|webm|m4v|mkv|avi|3gp)$/i;
const PDF_EXT_RE = /\.pdf$/i;

function inferMediaKind(file: File): "image" | "video" | null {
  if (file.type.startsWith("video/") || VIDEO_EXT_RE.test(file.name)) return "video";
  if (file.type.startsWith("image/") || IMAGE_EXT_RE.test(file.name)) return "image";
  return null;
}

function formatDocBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function docExtLabel(file: File): string {
  const m = file.name.match(/\.([A-Za-z0-9]{1,6})$/);
  if (m) return m[1].toUpperCase();
  const sub = file.type.split("/")[1]?.split(";")[0];
  return sub ? sub.slice(0, 6).toUpperCase() : "FILE";
}

function captureVideoThumbnail(file: File): Promise<{ thumbUrl?: string; durationSecs?: number }> {
  if (typeof document === "undefined") return Promise.resolve({});
  return new Promise((resolve) => {
    const objUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    let settled = false;
    let fallbackDur: number | undefined;
    const finish = (res: { thumbUrl?: string; durationSecs?: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(objUrl);
      video.removeAttribute("src");
      video.load();
      resolve(res);
    };
    const captureFrame = (allowDark: boolean): string | null => {
      try {
        const vw = video.videoWidth || 320;
        const vh = video.videoHeight || 180;
        if (video.videoWidth === 0 || video.videoHeight === 0) return null;
        const scale = Math.min(1, 360 / Math.max(vw, vh));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(vw * scale));
        canvas.height = Math.max(1, Math.round(vh * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        if (!allowDark) {
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let sum = 0;
          const step = Math.max(4, Math.floor(pixels.length / 400) * 4);
          for (let i = 0; i < pixels.length; i += step) {
            sum += pixels[i] + pixels[i + 1] + pixels[i + 2];
          }
          const avg = sum / Math.max(1, Math.ceil(pixels.length / step));
          if (avg < 8) return null;
        }
        const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
        return dataUrl && dataUrl.length > 64 ? dataUrl : null;
      } catch {
        return null;
      }
    };

    const timer = setTimeout(() => {
      const fallbackImg = captureFrame(true);
      finish({ thumbUrl: fallbackImg ?? undefined, durationSecs: fallbackDur });
    }, 8000);

    video.onerror = () => finish({});
    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : undefined;
      fallbackDur = dur;
      const tryTimes = video.duration && Number.isFinite(video.duration)
        ? [Math.min(0.25, video.duration * 0.1), Math.min(1.0, video.duration * 0.25), 0.05]
        : [0.1];
      let attempt = 0;

      const seekNext = () => {
        if (attempt >= tryTimes.length) {
          const img = captureFrame(true);
          finish({ thumbUrl: img ?? undefined, durationSecs: dur });
          return;
        }
        try {
          video.currentTime = tryTimes[attempt];
        } catch {
          const img = captureFrame(true);
          finish({ thumbUrl: img ?? undefined, durationSecs: dur });
        }
      };

      video.onseeked = () => {
        const isLast = attempt >= tryTimes.length - 1;
        const img = captureFrame(isLast);
        if (img || isLast) {
          finish({ thumbUrl: img ?? undefined, durationSecs: dur });
        } else {
          attempt += 1;
          seekNext();
        }
      };

      video.onloadeddata = () => {
        if (attempt === 0 && video.readyState >= 2) {
          const img = captureFrame(false);
          if (img) finish({ thumbUrl: img, durationSecs: dur });
        }
      };

      seekNext();
    };
    video.src = objUrl;
  });
}

export function MessageComposer({
  chatId,
  chatKind,
  lockReason,
}: MessageComposerProps) {
  const t = useT();
  const replyingTo = useChatStore((s) => s.replyingTo);
  const setReplyingTo = useChatStore((s) => s.setReplyingTo);
  const editingMessage = useChatStore((s) => s.editingMessage);
  const setEditingMessage = useChatStore((s) => s.setEditingMessage);
  const defaultHd = useChatStore((s) => s.sendInHd);
  const selfId = useAuthStore((s) => s.user?.userId);

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [gifOpen, setGifOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [contactQuery, setContactQuery] = useState("");
  const [draggingOver, setDraggingOver] = useState(false);

  // Media send preview modal state (§7.6)
  const [pendingMedia, setPendingMedia] = useState<PendingMediaItem[]>([]);
  const [activeMediaIdx, setActiveMediaIdx] = useState(0);
  const [hdQuality, setHdQuality] = useState(defaultHd);
  const [viewOnce, setViewOnce] = useState(false);
  const [onceIntroOpen, setOnceIntroOpen] = useState(false);
  const voiceStyle = useAnimationPrefs((s) => s.voiceStyle);
  const voiceSound = useAnimationPrefs((s) => s.voiceSound);
  const pendingThumbPromisesRef = useRef<Map<string, Promise<{ thumbUrl?: string; durationSecs?: number }>>>(new Map());

  // Live translation state
  const [uploadError, setUploadError] = useState<string | null>(null);

  // voice_note_session.dart port: hold / hands-free recording, lock, pause, review.
  const voice = useVoiceRecorder((msg) => useChatStore.getState().showToast(msg));
  const [cancelArmed, setCancelArmed] = useState(false);
  const [voiceSending, setVoiceSending] = useState(false);
  const releaseSendRef = useRef(false);
  const holdRef = useRef<{ pointerId: number; x: number; y: number; timer: ReturnType<typeof setTimeout> | null; holding: boolean } | null>(null);
  const cancelArmedRef = useRef(false);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // Reply / edit picked from a message menu: put the cursor in the box (like WhatsApp).
  const replyFocusKey = replyingTo?.id ?? null;
  useEffect(() => {
    if (!replyFocusKey) return;
    const t = setTimeout(() => textareaRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [replyFocusKey]);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentAtRef = useRef<number>(0);

  const dbContacts = useLiveQuery(() => indooDb.contacts.toArray(), [], []);
  const [fetchedContacts, setFetchedContacts] = useState<Array<{ userId: string; displayName: string; phone?: string | null }>>([]);

  useEffect(() => {
    if (!contactOpen) return;
    let alive = true;
    chatService
      .getContacts()
      .then((list) => {
        if (!alive) return;
        setFetchedContacts(
          list.map((c) => ({
            userId: c.userId,
            displayName: c.localName || c.displayName || c.phone || "IndooChat User",
            phone: c.phone ?? null,
          }))
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [contactOpen]);

  const contacts = (() => {
    const map = new Map<string, { userId: string; displayName: string; phone?: string | null }>();
    for (const c of fetchedContacts) map.set(c.userId, c);
    for (const c of dbContacts ?? []) {
      map.set(c.userId, { userId: c.userId, displayName: c.displayName, phone: c.phone });
    }
    return Array.from(map.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
  })();

  useEffect(() => {
    setHdQuality(defaultHd);
  }, [defaultHd]);

  // Auto-grow textarea up to ~6 lines
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [draft]);

  // Restore persisted draft when switching chats (ignored while inline-editing)
  useEffect(() => {
    if (editingMessage) return;
    setDraft(getChatDraft(chatId));
  }, [chatId, editingMessage]);

  // Load editing text when inline edit starts
  useEffect(() => {
    if (editingMessage) {
      setDraft(editingMessage.decodedText);
    }
  }, [editingMessage]);

  const emitTyping = (isTyping: boolean) => {
    if (chatKind === "channel") return;
    wsClient.sendTyping(chatId, isTyping);
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (!editingMessage) {
      setChatDraft(chatId, value);
    }
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (!value.trim()) {
      lastTypingSentAtRef.current = 0;
      emitTyping(false);
      return;
    }
    const now = Date.now();
    if (now - lastTypingSentAtRef.current > 1200) {
      lastTypingSentAtRef.current = now;
      emitTyping(true);
    }
    typingTimeoutRef.current = setTimeout(() => {
      lastTypingSentAtRef.current = 0;
      emitTyping(false);
    }, 2500);
  };

  const handleSendText = async (overrideText?: string, translationInfo?: { from: string; to: string; original: string }) => {
    const textToSend = (overrideText ?? draft).trim();
    if (!textToSend) return;
    if (textToSend.length > AppLimits.message) {
      useChatStore.getState().showToast(t("limit_message", { count: AppLimits.message }));
      return;
    }

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    lastTypingSentAtRef.current = 0;
    emitTyping(false);

    const activeEdit = editingMessage;
    const activeReply = replyingTo;

    // Clear composer state immediately for smooth, lag-free texting
    setDraft("");
    if (activeEdit) {
      setEditingMessage(null);
    } else {
      clearChatDraft(chatId);
      setReplyingTo(null);
      soundService.play("message_sent", 0.45);
    }

    if (activeEdit) {
      void chatService.editMessage(chatId, activeEdit, textToSend).catch(() => {
        setDraft(textToSend);
        setEditingMessage(activeEdit);
        useChatStore.getState().showToast(t("status_could_not_send_try_again"));
      });
      return;
    }

    void chatService
      .sendMessage(
        chatId,
        {
          kind: "text",
          text: textToSend,
          ...(translationInfo
            ? {
                translatedFrom: translationInfo.from,
                translatedTo: translationInfo.to,
                originalText: translationInfo.original,
              }
            : {}),
          ...(activeReply
            ? {
                replyTo: {
                  id: activeReply.id,
                  senderName: activeReply.senderName || "Message",
                  preview: activeReply.decodedText,
                },
              }
            : {}),
        },
        {
          kind: chatKind,
          replyToMessageId: activeReply?.id ?? null,
        }
      )
      .catch(() => undefined);
  };

  const queueMediaPreview = (files: FileList | File[], forceDoc = false, forceAudio = false) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setAttachOpen(false);
    setUploadError(null);

    if (!forceAudio && pendingMedia.length + arr.length > AppLimits.mediaPerSend) {
      useChatStore.getState().showToast(t("limit_media", { count: AppLimits.mediaPerSend }));
      const room = Math.max(0, AppLimits.mediaPerSend - pendingMedia.length);
      if (room === 0) return;
      arr.splice(room);
    }

    if (forceAudio) {
      arr.forEach((f) => {
        void handleFileUpload(f, forceDoc, forceAudio);
      });
      return;
    }

    const mediaItems: PendingMediaItem[] = [];

    for (const file of arr) {
      const detectedKind = inferMediaKind(file);
      const itemKind: PendingMediaItem["kind"] = forceDoc ? "document" : detectedKind ?? "document";
      const itemId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      mediaItems.push({
        id: itemId,
        file,
        previewUrl: URL.createObjectURL(file),
        kind: itemKind,
        caption: "",
      });
      if (detectedKind === "video") {
        const thumbPromise = captureVideoThumbnail(file).then((info) => {
          pendingThumbPromisesRef.current.delete(itemId);
          if (info.thumbUrl || info.durationSecs) {
            setPendingMedia((prev) =>
              prev.map((m) =>
                m.id === itemId
                  ? { ...m, thumbUrl: info.thumbUrl ?? m.thumbUrl, durationSecs: info.durationSecs ?? m.durationSecs }
                  : m
              )
            );
          }
          return info;
        });
        pendingThumbPromisesRef.current.set(itemId, thumbPromise);
      }
    }

    if (mediaItems.length > 0) {
      setPendingMedia((prev) => {
        const next = [...prev, ...mediaItems];
        if (prev.length === 0) setActiveMediaIdx(0);
        return next;
      });
    }
  };

  // Files dropped anywhere on the chat panel, or pasted while focus is not in a
  // text field (ChatWindow dispatches "indoo:chat-files").
  const queueRef = useRef(queueMediaPreview);
  queueRef.current = queueMediaPreview;
  const lockedRef = useRef(Boolean(lockReason));
  lockedRef.current = Boolean(lockReason);
  useEffect(() => {
    const onFiles = (e: Event) => {
      const d = (e as CustomEvent<{ chatId: string; files: File[] }>).detail;
      if (!d || d.chatId !== chatId || lockedRef.current || d.files.length === 0) return;
      queueRef.current(d.files, false);
    };
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, [contenteditable='true'], [role='dialog']")) return;
      const files = e.clipboardData?.files;
      if (!files || files.length === 0 || lockedRef.current) return;
      e.preventDefault();
      queueRef.current(Array.from(files), false);
    };
    window.addEventListener("indoo:chat-files", onFiles);
    document.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("indoo:chat-files", onFiles);
      document.removeEventListener("paste", onPaste);
    };
  }, [chatId]);

  const clearPendingMedia = () => {
    pendingMedia.forEach((m) => {
      pendingThumbPromisesRef.current.delete(m.id);
      URL.revokeObjectURL(m.previewUrl);
    });
    setPendingMedia([]);
    setActiveMediaIdx(0);
    setViewOnce(false);
  };

  const handleSendPendingMedia = async () => {
    if (pendingMedia.length === 0) return;
    setSending(true);
    setUploadError(null);
    const itemsToSend = pendingMedia.map((m) => ({ ...m }));
    const useHd = hdQuality;
    const isSinglePhotoOrVideo =
      itemsToSend.length === 1 && (itemsToSend[0].kind === "image" || itemsToSend[0].kind === "video");
    const useViewOnce = viewOnce && isSinglePhotoOrVideo && chatKind !== "channel";
    // Keep previewUrls alive until upload completes so optimistic chat previews render cleanly.
    setPendingMedia([]);
    setActiveMediaIdx(0);
    setViewOnce(false);

    // Give fast-resolving video thumbnails up to 1s so optimistic chat previews already carry a frame poster.
    await Promise.all(
      itemsToSend.map(async (item) => {
        if (item.kind !== "video" || item.thumbUrl) return;
        const p = pendingThumbPromisesRef.current.get(item.id) ?? captureVideoThumbnail(item.file);
        const raced = await Promise.race([
          p,
          new Promise<{ thumbUrl?: string; durationSecs?: number }>((resolve) => setTimeout(() => resolve({}), 1000)),
        ]);
        if (raced.thumbUrl) item.thumbUrl = raced.thumbUrl;
        if (raced.durationSecs) item.durationSecs = raced.durationSecs;
      })
    );

    const optimisticIds: string[] = [];
    const completedPreviewUrls = new Set<string>();
    try {
      // Create instant optimistic preview bubbles in chat while uploading.
      for (const item of itemsToSend) {
        const optId = await chatService.createOptimisticMessage(chatId, useViewOnce ? {
          kind: "view_once",
          viewOnce: { video: item.kind === "video", opened: false },
          uploading: true,
        } : {
          kind: item.kind,
          text: item.caption.trim() || undefined,
          mediaUrl: item.previewUrl,
          thumbUrl: item.thumbUrl,
          durationSecs: item.durationSecs,
          mediaName: item.file.name,
          mimeType: item.file.type || (item.kind === "video" ? "video/mp4" : "image/jpeg"),
          fileSize: item.file.size,
          uploading: true,
        });
        optimisticIds.push(optId);
        // If thumbnail capture finishes slightly after optimistic creation, patch the row in Dexie.
        const pendingThumb = !useViewOnce && item.kind === "video" && !item.thumbUrl ? pendingThumbPromisesRef.current.get(item.id) : undefined;
        if (pendingThumb) {
          void pendingThumb.then(async (info) => {
            if (info.thumbUrl) item.thumbUrl = info.thumbUrl;
            if (info.durationSecs) item.durationSecs = info.durationSecs;
            if (!info.thumbUrl && !info.durationSecs) return;
            const row = await indooDb.messages.get(optId).catch(() => undefined);
            if (row?.meta) {
              await indooDb.messages.update(optId, {
                meta: {
                  ...row.meta,
                  thumbUrl: info.thumbUrl ?? row.meta.thumbUrl,
                  durationSecs: info.durationSecs ?? row.meta.durationSecs,
                },
              }).catch(() => undefined);
            }
          });
        }
      }

      const uploadedItems: Array<{
        item: PendingMediaItem;
        optimisticId: string;
        mediaId: string;
        url: string;
        mimeType: string;
        fileSize: number;
        e2ee?: E2eeMediaInfo;
      }> = [];

      for (let idx = 0; idx < itemsToSend.length; idx++) {
        const item = itemsToSend[idx];
        const optimisticId = optimisticIds[idx];
        try {
          const uploaded = await uploadChatMedia(item.file, item.file.name, item.file.type, {
            chatKind,
            chatId,
            hd: useHd,
            compress: item.kind === "image",
          });
          uploadedItems.push({
            item,
            optimisticId,
            mediaId: uploaded.mediaId,
            url: uploaded.url,
            mimeType: uploaded.mimeType,
            fileSize: uploaded.fileSize,
            e2ee: uploaded.e2ee,
          });
        } catch (err) {
          await chatService.failOptimisticMessage(optimisticId);
          throw err;
        }
      }

      // §7.3 Media album when 2+ images/videos are sent together. Encrypted
      // media goes one message per file, like the phone (it has no album type).
      if (uploadedItems.length >= 2 && uploadedItems.every((u) => u.item.kind === "image" || u.item.kind === "video") && !uploadedItems.some((u) => u.e2ee)) {
        const first = uploadedItems[0];
        for (let idx = 1; idx < uploadedItems.length; idx++) {
          await indooDb.messages.delete(uploadedItems[idx].optimisticId);
        }
        const combinedCaption = uploadedItems.map((u) => u.item.caption.trim()).find(Boolean) || undefined;
        await chatService.sendMessage(
          chatId,
          {
            kind: "media_album",
            text: combinedCaption,
            mediaId: first.mediaId,
            mediaUrl: first.url,
            mimeType: first.mimeType,
            albumItems: uploadedItems.map((u) => ({
              kind: u.item.kind === "video" ? "video" : "image",
              mediaId: u.mediaId,
              mediaUrl: u.url,
              thumbUrl: u.item.thumbUrl,
              caption: u.item.caption.trim() || undefined,
              mimeType: u.mimeType,
            })),
          },
          { kind: chatKind, mediaId: first.mediaId, mediaKey: null, optimisticId: first.optimisticId }
        );
        uploadedItems.forEach((u) => completedPreviewUrls.add(u.item.previewUrl));
      } else {
        for (const only of uploadedItems) {
          await chatService.sendMessage(
            chatId,
            {
              kind: only.item.kind,
              text: only.item.caption.trim() || undefined,
              mediaId: only.mediaId,
              mediaUrl: only.url,
              thumbUrl: only.item.thumbUrl,
              durationSecs: only.item.durationSecs,
              mediaName: only.item.file.name,
              mimeType: only.mimeType,
              fileSize: only.fileSize,
              viewOnce: useViewOnce ? { video: only.item.kind === "video", opened: false } : undefined,
              e2ee: only.e2ee,
            },
            { kind: chatKind, mediaId: only.mediaId, mediaKey: null, optimisticId: only.optimisticId }
          );
          completedPreviewUrls.add(only.item.previewUrl);
        }
      }
    } catch (err) {
      for (const id of optimisticIds) {
        await chatService.failOptimisticMessage(id).catch(() => undefined);
      }
      setUploadError(err instanceof Error ? err.message : t("web_composer_media_send_failed", undefined, "Failed to send media"));
    } finally {
      setTimeout(() => {
        // Keep failed/pending previewUrls alive so error bubbles still show their media thumbnail.
        itemsToSend.forEach((m) => {
          pendingThumbPromisesRef.current.delete(m.id);
          if (completedPreviewUrls.has(m.previewUrl)) URL.revokeObjectURL(m.previewUrl);
        });
      }, 2000);
      setSending(false);
    }
  };

  const handleFileUpload = async (file: File, forceDoc = false, forceAudio = false) => {
    if (!file) return;
    setSending(true);
    setUploadError(null);
    setAttachOpen(false);
    const inferredKind = !forceDoc && !forceAudio ? inferMediaKind(file) : null;
    const isImage = inferredKind === "image";
    const isVideo = inferredKind === "video";
    const isAudio = !forceDoc && (forceAudio || file.type.startsWith("audio/"));
    const kind = isImage ? "image" : isVideo ? "video" : isAudio ? "voice_note" : "document";
    let localPreviewUrl: string | undefined;
    let optimisticId: string | undefined;
    let uploadSucceeded = false;
    try {
      let thumbInfo: { thumbUrl?: string; durationSecs?: number } = {};
      if (isImage || isVideo || kind === "document") {
        localPreviewUrl = URL.createObjectURL(file);
        if (isVideo) thumbInfo = await captureVideoThumbnail(file);
        optimisticId = await chatService.createOptimisticMessage(chatId, {
          kind,
          mediaUrl: localPreviewUrl,
          thumbUrl: thumbInfo.thumbUrl,
          durationSecs: thumbInfo.durationSecs,
          mediaName: file.name,
          mimeType: file.type || (isVideo ? "video/mp4" : isImage ? "image/jpeg" : "application/octet-stream"),
          fileSize: file.size,
          uploading: true,
        });
      }
      const uploaded = await uploadChatMedia(file, file.name, file.type, {
        chatKind,
        chatId,
        hd: hdQuality,
        compress: !forceDoc && isImage,
      });

      await chatService.sendMessage(
        chatId,
        {
          kind,
          mediaId: uploaded.mediaId,
          mediaUrl: uploaded.url,
          thumbUrl: thumbInfo.thumbUrl,
          durationSecs: thumbInfo.durationSecs,
          mediaName: file.name,
          mimeType: uploaded.mimeType,
          fileSize: uploaded.fileSize,
          e2ee: uploaded.e2ee,
        },
        {
          kind: chatKind,
          mediaId: uploaded.mediaId,
          mediaKey: null,
          optimisticId,
        }
      );
      uploadSucceeded = true;
    } catch (err) {
      if (optimisticId) await chatService.failOptimisticMessage(optimisticId).catch(() => undefined);
      setUploadError(err instanceof Error ? err.message : t("web_composer_upload_failed", undefined, "Failed to upload file"));
    } finally {
      if (localPreviewUrl && uploadSucceeded) {
        const toRevoke = localPreviewUrl;
        setTimeout(() => URL.revokeObjectURL(toRevoke), 2000);
      }
      setSending(false);
    }
  };

  const voiceSecs = Math.floor(voice.elapsedMs / 1000);
  const voiceTime = `${Math.floor(voiceSecs / 60)}:${String(voiceSecs % 60).padStart(2, "0")}`;

  const setArmed = (v: boolean) => {
    cancelArmedRef.current = v;
    setCancelArmed(v);
  };

  /** Tells the other side "recording audio…" while a voice note is captured (typing_controller.setRecording). */
  const capturing = voice.capturing;
  useEffect(() => {
    if (chatKind === "channel" || !capturing) return;
    const ping = () => wsClient.send({ type: "typing", conversationId: chatId, isTyping: true, activity: "recording" });
    ping();
    const id = setInterval(ping, 4000);
    return () => {
      clearInterval(id);
      wsClient.send({ type: "typing", conversationId: chatId, isTyping: false, activity: "recording" });
    };
  }, [capturing, chatId, chatKind]);

  const sendVoiceDraft = async (draft: VoiceDraft | null = voice.draft) => {
    if (voiceSending || !draft) return;
    setVoiceSending(true);
    VoicePlayback.pause();
    try {
      const ext = draft.mimeType.includes("mp4") ? "m4a" : draft.mimeType.includes("ogg") ? "ogg" : "webm";
      const uploaded = await uploadChatMedia(draft.blob, `voice-note-${Date.now()}.${ext}`, draft.mimeType, {
        chatKind,
        chatId,
        compress: false,
      });
      await chatService.sendMessage(
        chatId,
        {
          kind: "voice_note",
          mediaId: uploaded.mediaId,
          mediaUrl: uploaded.url,
          mimeType: draft.mimeType,
          fileSize: draft.blob.size,
          durationSecs: Math.max(1, Math.round(draft.durationMs / 1000)),
          waveform: draft.waveform.map((v) => Number(v.toFixed(2))),
          e2ee: uploaded.e2ee,
        },
        { kind: chatKind, mediaId: uploaded.mediaId, mediaKey: null }
      );
      voice.sent();
      soundService.playVoice(voiceStyle, voiceSound, "send");
    } catch {
      useChatStore
        .getState()
        .showToast(
          t(
            "web_voice_send_failed_kept",
            undefined,
            "Voice message could not be sent. Your recording is kept here. Tap Send to retry."
          )
        );
    } finally {
      setVoiceSending(false);
    }
  };

  const startRecording = async (handsFree = false) => {
    if (voice.phaseRef.current !== "idle" || voiceSending) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    setAttachOpen(false);
    setArmed(false);
    releaseSendRef.current = false;
    VoicePlayback.pause();
    soundService.playVoice(voiceStyle, voiceSound, "start");
    const ready = await voice.start(handsFree);
    if (releaseSendRef.current && ready) await sendVoiceDraft(ready);
  };

  const releaseRecording = async (cancel: boolean) => {
    if (voice.lockedRef.current && !cancel) return;
    releaseSendRef.current = !cancel;
    if (cancel) soundService.playVoice(voiceStyle, voiceSound, "cancel");
    const ready = await voice.finish(cancel);
    if (releaseSendRef.current && ready) await sendVoiceDraft(ready);
  };

  /** Main button while recording: stop and send at once. */
  const stopAndSend = async () => {
    releaseSendRef.current = true;
    const ready = await voice.finish(false);
    if (ready) await sendVoiceDraft(ready);
  };

  const reviewRecording = async () => {
    releaseSendRef.current = false;
    const ready = await voice.finish(false);
    if (ready) soundService.play("record_stop", 0.25);
  };

  /** Tap = hands-free; hold (500 ms) = record, release to send, slide left to cancel, slide up to lock. */
  const onMicPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (draft.trim() || sending || e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // pointer already released
    }
    const hold = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, timer: null as ReturnType<typeof setTimeout> | null, holding: false };
    hold.timer = setTimeout(() => {
      hold.timer = null;
      hold.holding = true;
      navigator.vibrate?.(15);
      void startRecording(false);
    }, 500);
    holdRef.current = hold;
  };

  const onMicPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const hold = holdRef.current;
    if (!hold || hold.pointerId !== e.pointerId) return;
    const dx = e.clientX - hold.x;
    const dy = e.clientY - hold.y;
    if (hold.timer) {
      // Moving before the long press fires cancels it (Flutter touch slop).
      if (Math.hypot(dx, dy) > 18) {
        clearTimeout(hold.timer);
        holdRef.current = null;
      }
      return;
    }
    if (!hold.holding || voice.lockedRef.current) return;
    const phase = voice.phaseRef.current;
    if (phase !== "recording" && phase !== "paused" && phase !== "starting") return;
    if (dy < -64 && phase !== "starting") {
      voice.lock();
      navigator.vibrate?.(15);
      setArmed(false);
      return;
    }
    const rtl = typeof document !== "undefined" && document.dir === "rtl";
    const armed = rtl ? dx > 72 : dx < -72;
    if (armed !== cancelArmedRef.current) setArmed(armed);
  };

  const onMicPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const hold = holdRef.current;
    if (!hold || hold.pointerId !== e.pointerId) return;
    holdRef.current = null;
    if (hold.timer) {
      // A plain tap.
      clearTimeout(hold.timer);
      if (voice.isRecording) void stopAndSend();
      else void startRecording(true);
      return;
    }
    if (hold.holding) void releaseRecording(cancelArmedRef.current);
  };

  const onMicPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    const hold = holdRef.current;
    if (!hold || hold.pointerId !== e.pointerId) return;
    holdRef.current = null;
    if (hold.timer) clearTimeout(hold.timer);
    else if (hold.holding) void releaseRecording(true);
  };

  const handleSendGif = async (gifUrl: string, title: string) => {
    await chatService.sendMessage(
      chatId,
      {
        kind: "gif",
        gifUrl,
        text: title,
      },
      { kind: chatKind }
    );
  };

  /** message_input_bar.dart _onAttachmentSelected */
  const onAttachmentSelected = (type: AttachmentType) => {
    setAttachOpen(false);
    switch (type) {
      case "photos":
        imageInputRef.current?.click();
        break;
      case "camera":
        cameraInputRef.current?.click();
        break;
      case "audio":
        audioInputRef.current?.click();
        break;
      case "document":
        docInputRef.current?.click();
        break;
      case "contact":
        setContactOpen(true);
        break;
      case "location":
        setLocationOpen(true);
        break;
      case "poll":
        setPollOpen(true);
        break;
      case "gif":
        setGifOpen(true);
        break;
    }
  };

  if (lockReason) {
    return (
      <div className="flex min-h-[56px] items-center justify-center gap-2 border-t-[0.5px] border-[var(--appbar-border)] bg-[var(--inputbar-bg)] px-4 py-3 text-[13px] text-[var(--text-secondary)]">
        <Lock className="h-4 w-4 text-[var(--text-tertiary)]" />
        <span>{lockReason}</span>
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDraggingOver(true);
      }}
      onDragLeave={() => setDraggingOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setDraggingOver(false);
        if (e.dataTransfer.files?.length) {
          queueMediaPreview(e.dataTransfer.files, false);
        }
      }}
      className={cn(
        "relative",
        draggingOver && "ring-2 ring-inset ring-[var(--primary)]"
      )}
    >
      {draggingOver && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[var(--primary)]/10 backdrop-blur-[1px]">
          <span className="rounded-[16px] bg-[var(--bg-secondary)] px-4 py-2 text-[13px] font-semibold text-[var(--primary)] shadow-md">
            {t("web_composer_drop_to_send", undefined, "Drop photos, videos, or documents to send")}
          </span>
        </div>
      )}

      {/* Hidden file inputs */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) queueMediaPreview(e.target.files, false);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*,video/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) queueMediaPreview(e.target.files, false);
          e.target.value = "";
        }}
      />
      <input
        ref={docInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) queueMediaPreview(e.target.files, true);
          e.target.value = "";
        }}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFileUpload(file, false, true);
          e.target.value = "";
        }}
      />

      {/* Upload error banner (e.g. >100MB video or upload failure) */}
      {uploadError && (
        <div className="flex items-center justify-between border-t-[0.5px] border-[#FF3B30]/30 bg-[#FF3B30]/10 px-4 py-2 text-[12px] text-[#FF3B30]">
          <span>{uploadError}</span>
          <button type="button" onClick={() => setUploadError(null)} className="font-semibold underline">
            {t("web_composer_dismiss", undefined, "Dismiss")}
          </button>
        </div>
      )}

      {voice.phase === "ready" && voice.draft ? (
        /* _voicePreview: review the recording, delete it or send it */
        <div className="bg-[var(--inputbar-bg)] p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <div className="flex items-center">
            <Mic className="h-[18px] w-[18px] shrink-0 text-[var(--text-primary)]" />
            <p className="ms-2 min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text-primary)]">
              {t("chat_review_voice_message")}
            </p>
            <button
              type="button"
              disabled={voiceSending}
              onClick={() => {
                VoicePlayback.pause();
                void voice.discard();
              }}
              title={t("chat_delete_recording")}
              aria-label={t("chat_delete_recording")}
              className="indoo-pressable flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--chatlist-active)] disabled:opacity-40"
            >
              <Trash2 className="h-5 w-5" />
            </button>
          </div>
          <VoiceNotePlayer src={voice.draft.url} durationSecs={voice.draft.durationMs / 1000} color="var(--primary)" />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={voiceSending}
              onClick={() => void sendVoiceDraft()}
              className="indoo-pressable inline-flex h-10 items-center gap-2 rounded-full bg-[var(--primary)] px-6 text-[14px] font-medium text-[var(--on-primary)] disabled:opacity-60"
            >
              {voiceSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-[18px] w-[18px]" />}
              {voiceSending
                ? t("web_voice_sending", undefined, "Sending…")
                : t("web_composer_send_voice_message", undefined, "Send voice message")}
            </button>
          </div>
        </div>
      ) : (
        <>
      {/* Locked (hands-free) recording: Cancel · Pause/Resume · Review */}
      {voice.capturing && voice.locked && (
        <div className="flex items-center justify-evenly bg-[var(--inputbar-bg)] py-1">
          <button
            type="button"
            onClick={() => void voice.finish(true)}
            className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-[14px] font-medium text-[var(--primary)] hover:bg-[var(--chatlist-active)]"
          >
            <Trash2 className="h-[18px] w-[18px]" />
            {t("backup_cancel")}
          </button>
          <button
            type="button"
            onClick={voice.togglePause}
            className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-[14px] font-medium text-[var(--primary)] hover:bg-[var(--chatlist-active)]"
          >
            {voice.phase === "paused" ? <Mic className="h-[18px] w-[18px]" /> : <Pause className="h-[18px] w-[18px]" />}
            {voice.phase === "paused" ? t("web_voice_resume", undefined, "Resume") : t("web_voice_pause", undefined, "Pause")}
          </button>
          <button
            type="button"
            onClick={() => void reviewRecording()}
            className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-[14px] font-medium text-[var(--primary)] hover:bg-[var(--chatlist-active)]"
          >
            <StopCircle className="h-[18px] w-[18px]" />
            {t("chat_review")}
          </button>
        </div>
      )}

      {/* _ReplyPreview (an inline edit keeps the same card) */}
      {(replyingTo || editingMessage) && (
        <div className="bg-[color-mix(in_srgb,var(--inputbar-bg)_95%,transparent)] px-3 pb-2 pt-2">
          <div className="flex items-center rounded-[12px] border-[0.5px] border-[var(--appbar-border)] bg-[color-mix(in_srgb,var(--bg-primary)_90%,transparent)] p-2 shadow-[0_-4px_10px_rgba(0,0,0,0.05)]">
            <span className="h-10 w-1 shrink-0 rounded-[2px] bg-[var(--primary)]" />
            <div className="ms-3 min-w-0 flex-1">
              <p className="text-[12px] font-bold text-[var(--primary)]">
                {editingMessage
                  ? t("common_you")
                  : replyingTo && (replyingTo.senderId === "me" || replyingTo.senderId === selfId)
                    ? t("common_you")
                    : replyingTo?.senderName || ""}
              </p>
              <p className="truncate text-[13px] text-[var(--text-secondary)]">{(editingMessage || replyingTo)?.decodedText}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setReplyingTo(null);
                if (editingMessage) {
                  setEditingMessage(null);
                  setDraft("");
                }
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--chatlist-active)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Composer Row (min-height 56px, inputbar-bg, safe-area bottom) */}
      <div
        className={cn(
          "flex items-end bg-[color-mix(in_srgb,var(--inputbar-bg)_95%,transparent)] p-2 backdrop-blur-md",
          !attachOpen && "border-t-[0.5px] border-[var(--appbar-border)] pb-[max(8px,env(safe-area-inset-bottom))]"
        )}
      >
            {/* attachment_picker_button.dart: 34px circle, turns red and rotates 45 deg when open */}
            <button
              type="button"
              disabled={voice.isRecording}
              onClick={() => setAttachOpen((v) => !v)}
              aria-label={t("web_composer_attach", undefined, "Attach")}
              className="mx-1 mb-[7px] flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full transition-colors duration-250 disabled:pointer-events-none"
              style={{
                background: attachOpen ? "var(--error)" : "var(--primary)",
                boxShadow: `0 2px 8px color-mix(in srgb, ${attachOpen ? "var(--error)" : "var(--primary)"} 30%, transparent)`,
              }}
            >
              <Add
                size={20}
                color="var(--on-primary)"
                className="transition-transform duration-300"
                style={{ transform: attachOpen ? "rotate(45deg)" : "rotate(0deg)" }}
              />
            </button>

            {voice.isRecording ? (
              /* _buildRecordingBar */
              <div
                className={cn(
                  "relative flex min-h-[48px] min-w-0 flex-1 items-center overflow-hidden rounded-[24px] bg-[var(--input-field-bg)] px-2.5",
                  voiceStyle === "taal" && "ring-2 ring-[#F4A62A]/45"
                )}
              >
                {voiceStyle === "lehar" && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-3/4 bg-gradient-to-r from-[#0B6E69]/18 via-[#0F847D]/10 to-transparent"
                  />
                )}
                <Mic
                  className="relative z-10 h-[18px] w-[18px] shrink-0 text-[var(--error,#E53935)] transition-opacity duration-250"
                  style={{
                    opacity: voice.phase === "paused" ? 0.3 : 1,
                    animation: voiceStyle === "taal" ? "indoo-voice-taal 900ms ease-out infinite" : undefined,
                    borderRadius: "9999px",
                  }}
                />
                <span className="relative z-10 ms-1.5 text-[16px] tabular-nums text-[var(--text-primary)]">{voiceTime}</span>
                {voiceStyle === "akshar" && (
                  <span className="relative z-10 ms-2 flex items-center gap-1 text-[12px] font-bold text-[var(--primary)]">
                    <span className="animate-pulse">अ</span>
                    <span className="animate-pulse [animation-delay:120ms]">A</span>
                    <span className="animate-pulse [animation-delay:240ms]">म</span>
                  </span>
                )}
                {voiceStyle === "moti" && (
                  <span className="relative z-10 ms-2 flex items-center gap-1">
                    {[0, 1, 2, 3].map((idx) => (
                      <span
                        key={idx}
                        className="h-1.5 w-1.5 rounded-full bg-[#F4A62A]"
                        style={{ animation: `indoo-splash-float 680ms ${idx * 90}ms ease-in-out infinite` }}
                      />
                    ))}
                  </span>
                )}
                <div className="relative z-10 ms-2 min-w-0 flex-1">
                  <div className="flex h-[32px] items-center">
                    <VoiceRecordingCanvas
                      voiceStyle={voiceStyle}
                      waveform={voice.waveform}
                      live={voice.isRecording && voice.phase !== "paused"}
                    />
                  </div>
                  {!voice.locked && (
                    <p
                      className="pointer-events-none truncate text-center text-[10px]"
                      style={{ color: cancelArmed ? "var(--error, #E53935)" : "var(--text-secondary)" }}
                    >
                      {cancelArmed ? t("chat_voice_release_to_cancel") : t("chat_voice_slide_hint")}
                    </p>
                  )}
                </div>
              </div>
            ) : (
            <div className="flex min-h-[44px] sm:min-h-[48px] min-w-0 flex-1 items-center rounded-[24px] bg-[var(--input-field-bg)] px-3 sm:px-4">
              <textarea
                ref={textareaRef}
                rows={1}
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                onFocus={() => setAttachOpen(false)}
                onPaste={(e) => {
                  const files = e.clipboardData?.files;
                  if (files && files.length > 0) {
                    e.preventDefault();
                    queueMediaPreview(files, false);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendText();
                  }
                }}
                placeholder={t("chat_type_a_message")}
                className="max-h-[120px] min-w-0 flex-1 resize-none bg-transparent py-2 text-[16px] leading-[1.4] text-[var(--text-primary)] placeholder:text-[var(--input-placeholder)] outline-none"
              />
            </div>
            )}

            {/* Send when there is text, otherwise mic: tap = hands-free, hold = record (slide left cancels, up locks) */}
            <button
              type="button"
              disabled={sending || voiceSending}
              onClick={(e) => {
                // Pointer taps are handled in onPointerUp; this is the keyboard path.
                if (draft.trim()) {
                  void handleSendText();
                  return;
                }
                if (e.detail !== 0) return;
                if (voice.isRecording) void stopAndSend();
                else void startRecording(true);
              }}
              onPointerDown={onMicPointerDown}
              onPointerMove={onMicPointerMove}
              onPointerUp={onMicPointerUp}
              onPointerCancel={onMicPointerCancel}
              onContextMenu={(e) => e.preventDefault()}
              aria-label={draft.trim() ? "Send message" : "Voice message"}
              title={draft.trim() ? undefined : "Tap to record hands-free. Hold to record, release to send, swipe up to lock."}
              style={{
                touchAction: draft.trim() ? undefined : "none",
                WebkitTouchCallout: "none",
                ...(draft.trim() ? { boxShadow: "0 4px 8px color-mix(in srgb, var(--primary) 30%, transparent)" } : {}),
              }}
              className={cn(
                "indoo-pressable ms-2 flex h-[46px] w-[46px] shrink-0 select-none items-center justify-center rounded-full transition-all duration-200 active:scale-[0.88] disabled:opacity-50",
                draft.trim()
                  ? "bg-[var(--send-btn-bg)] text-[var(--send-btn-icon)]"
                  : voice.isRecording
                    ? "bg-[color-mix(in_srgb,var(--text-tertiary)_10%,transparent)] text-[var(--error,#E53935)]"
                    : "bg-[color-mix(in_srgb,var(--text-tertiary)_10%,transparent)] text-[var(--text-tertiary)]"
              )}
            >
              {sending ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : draft.trim() || voice.isRecording ? (
                <SendHorizontal className="h-5 w-5" />
              ) : (
                <Mic className="h-5 w-5" />
              )}
            </button>
      </div>
        </>
      )}

      {/* premium_attachment_grid.dart: opens below the input, 2 rows of 4 */}
      {attachOpen && !voice.isRecording && voice.phase !== "ready" && (
        <div className="bg-[color-mix(in_srgb,var(--inputbar-bg)_95%,transparent)] px-2 sm:px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-4 sm:pt-[18px]">
          {[ATTACH_ITEMS.slice(0, 4), ATTACH_ITEMS.slice(4, 8)].map((row, ri) => (
            <div key={ri} className={cn("flex gap-1 sm:gap-2", ri === 1 && "mt-3.5 sm:mt-[18px]")}>
              {row.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => onAttachmentSelected(item.type)}
                  className="flex min-w-0 flex-1 flex-col items-center transition-transform duration-100 active:scale-90"
                >
                  <span
                    className="flex h-[48px] w-[48px] sm:h-[58px] sm:w-[58px] items-center justify-center rounded-[15px] sm:rounded-[18px]"
                    style={{ background: `color-mix(in srgb, ${item.color} 14%, transparent)` }}
                  >
                    <item.Icon size={24} color={item.color} variant="Bold" />
                  </span>
                  <span className="mt-1.5 sm:mt-2 max-w-full truncate px-0.5 text-center text-[11px] sm:text-[12.5px] font-semibold text-[color-mix(in_srgb,var(--text-primary)_75%,transparent)]">
                    {t(item.labelKey)}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}

      <GifPickerSheet
        open={gifOpen}
        onClose={() => setGifOpen(false)}
        onPick={(g) => void handleSendGif(g.url, g.title || "GIF")}
      />

      {/* Media Send Preview Modal (§7.6) */}
      {pendingMedia.length > 0 && pendingMedia[activeMediaIdx] && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm">
          <div className="flex max-h-[92dvh] w-full max-w-[540px] flex-col overflow-hidden rounded-[20px] sm:rounded-[24px] bg-[var(--bg-secondary)] text-[var(--text-primary)] shadow-[var(--shadow-modal)]">
            <div className="flex items-center justify-between border-b border-[var(--appbar-border)] px-4 py-3">
              <button
                type="button"
                onClick={clearPendingMedia}
                className="rounded-full p-1.5 text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)]"
              >
                <X className="h-5 w-5" />
              </button>

              {pendingMedia[activeMediaIdx].kind === "document" ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--badge-primary-bg)] px-3 py-1 text-[12px] font-semibold text-[var(--primary)]">
                  <FileText className="h-3.5 w-3.5" />
                  {t("chat_document")}
                </span>
              ) : (
                /* Standard vs HD toggle (§7.6) */
                <div className="flex items-center gap-1 rounded-full border border-[var(--appbar-border)] bg-[var(--bg-primary)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setHdQuality(false)}
                    className={cn(
                      "rounded-full px-2.5 py-1 font-medium transition",
                      !hdQuality
                        ? "bg-[var(--primary)] text-[var(--on-primary)]"
                        : "text-[var(--text-secondary)]"
                    )}
                  >
                    {t("chat_media_quality_standard")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setHdQuality(true)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold transition",
                      hdQuality
                        ? "bg-[var(--primary)] text-[var(--on-primary)]"
                        : "text-[var(--text-secondary)]"
                    )}
                  >
                    <Sparkles className="h-3 w-3" />
                    {t("chat_media_quality_hd")}
                  </button>
                </div>
              )}
            </div>

            <div className="flex max-h-[340px] items-center justify-center bg-black/90 p-3">
              {(() => {
                const active = pendingMedia[activeMediaIdx];
                const visualKind = inferMediaKind(active.file);
                const isPdf = active.file.type === "application/pdf" || PDF_EXT_RE.test(active.file.name);
                if (active.kind === "video" || (active.kind === "document" && visualKind === "video")) {
                  return (
                    <video
                      src={active.previewUrl}
                      poster={active.thumbUrl}
                      controls
                      muted
                      playsInline
                      preload="auto"
                      className="max-h-[310px] rounded-[12px]"
                    />
                  );
                }
                if (active.kind === "image" || (active.kind === "document" && visualKind === "image")) {
                  return (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={active.previewUrl}
                      alt={active.file.name}
                      className="max-h-[310px] rounded-[12px] object-contain"
                    />
                  );
                }
                if (isPdf) {
                  return (
                    <div className="flex w-full flex-col items-center gap-2">
                      <iframe
                        src={`${active.previewUrl}#toolbar=0&navpanes=0`}
                        title={active.file.name}
                        className="h-[260px] w-full rounded-[12px] bg-white"
                      />
                      <p className="max-w-full truncate text-[12px] text-white/80">
                        {active.file.name} · {formatDocBytes(active.file.size)}
                      </p>
                    </div>
                  );
                }
                return (
                  <div className="flex w-full max-w-[340px] flex-col items-center gap-3 rounded-[18px] border border-white/15 bg-[#0E161A]/90 px-6 py-7 text-center text-white">
                    <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--primary)]/25 text-[14px] font-bold tracking-wide text-[#F4A62A] ring-1 ring-white/15">
                      {docExtLabel(active.file)}
                    </span>
                    <div className="min-w-0 max-w-full">
                      <p className="truncate text-[15px] font-semibold text-white">{active.file.name}</p>
                      <p className="mt-1 text-[12px] text-white/70">
                        {formatDocBytes(active.file.size)} · {active.file.type || t("web_message_file", undefined, "File")}
                      </p>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Thumbnail strip + Add more */}
            <div className="flex items-center gap-2 overflow-x-auto border-t border-[var(--appbar-border)] px-4 py-2.5">
              {pendingMedia.map((m, idx) => (
                <div key={m.id} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveMediaIdx(idx)}
                    className={cn(
                      "h-12 w-12 overflow-hidden rounded-[10px] border-2",
                      idx === activeMediaIdx ? "border-[var(--primary)]" : "border-transparent opacity-70"
                    )}
                  >
                    {(() => {
                      const vk = inferMediaKind(m.file);
                      if (m.kind === "video" || (m.kind === "document" && vk === "video")) {
                        return m.thumbUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={m.thumbUrl} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <div className="relative flex h-full w-full items-center justify-center bg-black text-[10px] text-white">
                            <video
                              src={m.previewUrl}
                              muted
                              playsInline
                              preload="metadata"
                              className="h-full w-full object-cover opacity-80"
                            />
                            <span className="absolute inset-x-0 bottom-0.5 text-center text-[9px] font-semibold tracking-wide text-white/90 drop-shadow">
                              {t("web_composer_video_thumb", undefined, "VID")}
                            </span>
                          </div>
                        );
                      }
                      if (m.kind === "image" || (m.kind === "document" && vk === "image")) {
                        return (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={m.previewUrl} alt="" className="h-full w-full object-cover" />
                        );
                      }
                      return (
                        <div className="flex h-full w-full flex-col items-center justify-center bg-[var(--bg-primary)] text-[10px] font-bold text-[var(--primary)]">
                          <span>{docExtLabel(m.file)}</span>
                        </div>
                      );
                    })()}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(m.previewUrl);
                      setPendingMedia((prev) => {
                        const next = prev.filter((item) => item.id !== m.id);
                        setActiveMediaIdx((a) => Math.max(0, Math.min(a, next.length - 1)));
                        return next;
                      });
                    }}
                    className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/80 text-white"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  pendingMedia[activeMediaIdx].kind === "document"
                    ? docInputRef.current?.click()
                    : imageInputRef.current?.click()
                }
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] border border-dashed border-[var(--appbar-border)] text-[var(--primary)] hover:bg-[var(--chatlist-active)]"
                title={t("web_composer_add_more", undefined, "Add more")}
              >
                <Plus className="h-5 w-5" />
              </button>
            </div>

            {/* Caption + View Once + Send */}
            <div className="flex items-center gap-2 border-t border-[var(--appbar-border)] px-4 py-3">
              <input
                type="text"
                value={pendingMedia[activeMediaIdx].caption}
                onChange={(e) => {
                  const val = e.target.value;
                  setPendingMedia((prev) =>
                    prev.map((m, idx) => (idx === activeMediaIdx ? { ...m, caption: val } : m))
                  );
                }}
                placeholder={t("status_add_a_caption")}
                className="h-[42px] flex-1 rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 text-[14px] text-[var(--text-primary)] outline-none focus:border-2 focus:border-[var(--primary)]"
              />
              {chatKind !== "channel" &&
                pendingMedia.length === 1 &&
                (pendingMedia[0].kind === "image" || pendingMedia[0].kind === "video") && (
                  <button
                    type="button"
                    aria-pressed={viewOnce}
                    title={t("chat_view_once")}
                    onClick={() => {
                      const next = !viewOnce;
                      setViewOnce(next);
                      if (next && typeof window !== "undefined") {
                        try {
                          if (!localStorage.getItem("once_intro_seen_v1")) {
                            localStorage.setItem("once_intro_seen_v1", "1");
                            setOnceIntroOpen(true);
                          }
                        } catch {
                          // ignore storage errors
                        }
                      }
                    }}
                    className={cn(
                      "indoo-pressable flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border-2 text-[14px] font-extrabold transition",
                      viewOnce
                        ? "border-white bg-[#0B6E69] text-white shadow-sm"
                        : "border-[var(--text-secondary)] bg-transparent text-[var(--text-secondary)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                    )}
                  >
                    1
                  </button>
                )}
              <button
                type="button"
                onClick={handleSendPendingMedia}
                className="indoo-pressable flex h-[44px] items-center gap-1.5 rounded-full bg-[var(--primary)] px-4 text-[14px] font-semibold text-[var(--on-primary)]"
              >
                <Send2 size={18} variant="Bold" color="currentColor" />
                {t("web_composer_send_count", { count: pendingMedia.length }, "Send ({count})")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* First-time View Once intro dialog (once_intro_sheet.dart) */}
      <AppDialog
        open={onceIntroOpen}
        onOpenChange={(o) => !o && setOnceIntroOpen(false)}
        title={t("view_once_intro_title")}
      >
        <div className="mt-3 space-y-2.5 text-[13.5px] leading-[1.45] text-[var(--text-secondary)]">
          <p>{t("view_once_intro_disappears")}</p>
          <p>{t("view_once_intro_private")}</p>
        </div>
        <DialogActions>
          <DialogButton variant="primary" onClick={() => setOnceIntroOpen(false)}>
            {t("common_ok", undefined, "OK")}
          </DialogButton>
        </DialogActions>
      </AppDialog>

      {/* Share Contact Picker Modal (§7.3/§7.6) */}
      {contactOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("chat_share_contact")}
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setContactOpen(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-[400px] rounded-[24px] bg-[var(--bg-secondary)] p-5 text-[var(--text-primary)] shadow-[var(--shadow-modal)]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-[16px] font-semibold">{t("chat_share_contact")}</h3>
              <button
                type="button"
                aria-label={t("common_close", undefined, "Close")}
                onClick={() => setContactOpen(false)}
                className="rounded-full p-1 text-[var(--text-tertiary)] hover:bg-[var(--chatlist-active)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              value={contactQuery}
              onChange={(e) => setContactQuery(e.target.value)}
              placeholder={t("calls_add_people_search")}
              className="mb-3 h-[40px] w-full rounded-[20px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-3.5 text-[14px] outline-none focus:border-2 focus:border-[var(--primary)]"
            />
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {contacts
                .filter(
                  (c) =>
                    !contactQuery.trim() ||
                    c.displayName.toLowerCase().includes(contactQuery.toLowerCase()) ||
                    (c.phone || "").includes(contactQuery)
                )
                .map((c) => (
                  <button
                    key={c.userId}
                    type="button"
                    onClick={async () => {
                      setContactOpen(false);
                      await chatService.sendMessage(
                        chatId,
                        {
                          kind: "contact",
                          text: c.displayName,
                          contactName: c.displayName,
                          contactPhone: c.phone || undefined,
                          contactUserId: c.userId,
                        },
                        { kind: chatKind }
                      );
                    }}
                    className="flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left hover:bg-[var(--chatlist-active)]"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-primary)] text-[14px] font-semibold text-[var(--primary)]">
                      {c.displayName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium">{c.displayName}</p>
                      {c.phone && (
                        <p className="truncate text-[12px] text-[var(--text-secondary)]">
                          {c.phone}
                        </p>
                      )}
                    </div>
                  </button>
                ))}
              {contacts.length === 0 && (
                <p className="py-6 text-center text-[13px] text-[var(--text-secondary)]">
                  {t("contacts_empty")}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Location Picker Modal */}
      <LocationPickerModal
        open={locationOpen}
        onOpenChange={setLocationOpen}
        onSendLocation={async (loc) => {
          await chatService.shareLocation(
            chatId,
            loc.latitude,
            loc.longitude,
            loc.isLive,
            loc.liveDurationSeconds,
            loc.address
          );
        }}
      />

      {/* Poll Create Modal */}
      <PollModal
        open={pollOpen}
        onOpenChange={setPollOpen}
        onCreatePoll={async (poll) => {
          await chatService.createPoll(
            chatId,
            poll.question,
            poll.options,
            poll.allowMultipleAnswers,
            false,
            chatKind
          );
        }}
      />
    </div>
  );
}

