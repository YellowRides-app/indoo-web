"use client";

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Camera,
  Check,
  CircleDot,
  Loader2,
  RefreshCw,
  Send,
  Square,
  Upload,
  Video,
  X,
} from "lucide-react";
import { indooDb } from "@/db/indooDb";
import { useChatStore } from "@/store/useChatStore";
import { uploadChatMedia } from "@/services/e2eeMedia";
import { mediaService } from "@/services/mediaService";
import { chatService } from "@/services/chatService";
import { statusService } from "@/services/statusService";
import { Avatar } from "@/components/common/Avatar";
import { formatDuration } from "@/lib/utils";
import { useT } from "@/lib/i18n";

interface QuickCameraModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type CaptureStep = "choose" | "photo" | "video" | "review";

export function QuickCameraModal({ open, onOpenChange }: QuickCameraModalProps) {
  const t = useT();
  const chats = useLiveQuery(() => indooDb.chats.toArray(), [], []);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const sendInHd = useChatStore((s) => s.sendInHd);

  const [step, setStep] = useState<CaptureStep>("choose");
  const [facingMode, setFacingMode] = useState<"user" | "environment">("environment");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const [capturedMedia, setCapturedMedia] = useState<{
    blob: Blob;
    previewUrl: string;
    kind: "image" | "video";
    filename: string;
    mimeType: string;
  } | null>(null);
  const [caption, setCaption] = useState("");
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  const [statusPosted, setStatusPosted] = useState(false);

  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const photoFallbackInputRef = useRef<HTMLInputElement | null>(null);
  const videoFallbackInputRef = useRef<HTMLInputElement | null>(null);

  const stopTracks = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.onstop = null;
      recorderRef.current.stop();
    }
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setRecording(false);
    setRecordSecs(0);
  };

  const resetAll = () => {
    stopTracks();
    if (capturedMedia) URL.revokeObjectURL(capturedMedia.previewUrl);
    setCapturedMedia(null);
    setCaption("");
    setCameraError(null);
    setSendingTo(null);
    setStatusPosted(false);
    setStep("choose");
  };

  useEffect(() => {
    if (!open) {
      resetAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const startLiveStream = async (mode: "photo" | "video", facing = facingMode) => {
    stopTracks();
    setCameraError(null);
    setStep(mode);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(t("web_camera_api_unavailable", undefined, "Camera API unavailable in this browser. Use Upload / Device Camera below."));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing },
        audio: mode === "video",
      });
      streamRef.current = stream;
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
      }
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? t("web_camera_error_use_fallback", { error: err.message }, "{error} — Use Device Camera / Upload below.")
          : t("web_camera_access_failed", undefined, "Could not access camera. Use Device Camera / Upload below.")
      );
    }
  };

  const snapPhoto = () => {
    const vid = videoPreviewRef.current;
    if (!vid || !vid.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        stopTracks();
        setCapturedMedia({
          blob,
          previewUrl: URL.createObjectURL(blob),
          kind: "image",
          filename: `photo-${Date.now()}.jpg`,
          mimeType: "image/jpeg",
        });
        setStep("review");
      },
      "image/jpeg",
      0.92
    );
  };

  const startVideoRecording = () => {
    const stream = streamRef.current;
    if (!stream) return;
    try {
      // H.264 MP4 first: iPhones can't play WebM, and the server refuses it.
      const preferredMime =
        ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/webm;codecs=vp8,opus"].find((m) =>
          MediaRecorder.isTypeSupported(m)
        ) ?? "video/webm";
      const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || "video/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        stopTracks();
        setCapturedMedia({
          blob,
          previewUrl: URL.createObjectURL(blob),
          kind: "video",
          filename: `video-${Date.now()}.${mime.includes("mp4") ? "mp4" : "webm"}`,
          mimeType: mime.split(";")[0],
        });
        setStep("review");
      };
      recorder.start();
      setRecording(true);
      setRecordSecs(0);
      timerRef.current = setInterval(() => setRecordSecs((s) => s + 1), 1000);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : t("web_camera_record_start_failed", undefined, "Could not start video recording"));
    }
  };

  const stopVideoRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  };

  const handleFallbackFile = (file: File, kind: "image" | "video") => {
    stopTracks();
    setCapturedMedia({
      blob: file,
      previewUrl: URL.createObjectURL(file),
      kind,
      filename: file.name,
      mimeType: file.type || (kind === "video" ? "video/mp4" : "image/jpeg"),
    });
    setStep("review");
  };

  const sendToChat = async (chatId: string) => {
    if (!capturedMedia) return;
    setSendingTo(chatId);
    setCameraError(null);
    try {
      const targetChat = chats.find((c) => c.id === chatId);
      const uploaded = await uploadChatMedia(capturedMedia.blob, capturedMedia.filename, capturedMedia.mimeType, {
        chatKind: targetChat?.kind ?? "direct",
        chatId,
        hd: sendInHd,
        compress: capturedMedia.kind === "image",
      });
      await chatService.sendMessage(
        chatId,
        {
          kind: capturedMedia.kind,
          text: caption.trim() || undefined,
          mediaId: uploaded.mediaId,
          mediaUrl: uploaded.url,
          mediaName: capturedMedia.filename,
          mimeType: capturedMedia.mimeType,
          fileSize: uploaded.fileSize,
          e2ee: uploaded.e2ee,
        },
        { kind: targetChat?.kind ?? "direct", mediaId: uploaded.mediaId, mediaKey: null }
      );
      setActiveChatId(chatId);
      onOpenChange(false);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : t("web_camera_send_failed", undefined, "Failed to send media"));
      setSendingTo(null);
    }
  };

  const postToStatus = async () => {
    if (!capturedMedia) return;
    setSendingTo("status");
    setCameraError(null);
    try {
      const uploaded = await mediaService.uploadFile(
        capturedMedia.blob,
        capturedMedia.filename,
        capturedMedia.mimeType,
        undefined,
        undefined,
        { hd: sendInHd, compress: capturedMedia.kind === "image" }
      );
      await statusService.createStatus({
        textContent: caption.trim() || undefined,
        mediaUrl: uploaded.url,
        mediaType: capturedMedia.kind === "video" ? "VIDEO" : "IMAGE",
        privacy: "CONTACTS",
      });
      setStatusPosted(true);
      setTimeout(() => onOpenChange(false), 700);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : t("web_camera_post_status_failed", undefined, "Failed to post status"));
      setSendingTo(null);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs" />

        {step === "choose" ? (
          /* Exact bottom-sheet style chooser from APK screenshot ("Take photo" / "Record video") */
          <Dialog.Content className="fixed bottom-0 left-1/2 z-50 w-full max-w-[460px] -translate-x-1/2 rounded-t-[24px] sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-4 pb-6 text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none">
            <Dialog.Title className="sr-only">{t("web_camera_options", undefined, "Camera options")}</Dialog.Title>
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--text-tertiary)]/50 sm:hidden" />

            <input
              ref={photoFallbackInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFallbackFile(file, "image");
                e.target.value = "";
              }}
            />
            <input
              ref={videoFallbackInputRef}
              type="file"
              accept="video/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFallbackFile(file, "video");
                e.target.value = "";
              }}
            />

            <div className="space-y-1">
              <button
                type="button"
                onClick={() => void startLiveStream("photo")}
                className="indoo-pressable flex w-full items-center gap-4 rounded-[16px] px-4 py-3.5 text-left text-[15px] font-medium hover:bg-[var(--chatlist-active)]"
              >
                <Camera className="h-5 w-5 text-[var(--text-primary)]" />
                <span>{t("chat_take_photo")}</span>
              </button>
              <button
                type="button"
                onClick={() => void startLiveStream("video")}
                className="indoo-pressable flex w-full items-center gap-4 rounded-[16px] px-4 py-3.5 text-left text-[15px] font-medium hover:bg-[var(--chatlist-active)]"
              >
                <Video className="h-5 w-5 text-[var(--text-primary)]" />
                <span>{t("chat_record_video")}</span>
              </button>
            </div>
          </Dialog.Content>
        ) : (
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[92dvh] w-[94vw] max-w-[520px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none">
            <div className="flex items-center justify-between border-b border-[var(--appbar-border)] px-4 py-3">
              <Dialog.Title className="text-[16px] font-semibold">
                {step === "photo"
                  ? t("chat_take_photo")
                  : step === "video"
                    ? t("chat_record_video")
                    : t("web_camera_send_captured", undefined, "Send captured media")}
              </Dialog.Title>
              <button aria-label={t("common_close", undefined, "Close")}
                type="button"
                onClick={() => onOpenChange(false)}
                className="rounded-full p-1.5 text-[var(--text-tertiary)] hover:bg-[var(--chatlist-active)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {cameraError && (
              <div className="border-b border-[#FF3B30]/25 bg-[#FF3B30]/10 px-4 py-2 text-[12px] text-[var(--error)]">
                {cameraError}
              </div>
            )}

            {step !== "review" ? (
              <div className="flex flex-col items-center bg-black p-4">
                <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-[16px] bg-[#0b0f14]">
                  <video
                    ref={videoPreviewRef}
                    autoPlay
                    muted
                    playsInline
                    className="h-full w-full object-cover"
                  />
                  {recording && (
                    <div className="absolute top-3 left-3 flex items-center gap-2 rounded-full bg-black/65 px-3 py-1 text-[12px] font-semibold text-white">
                      <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--error-fill)]" />
                      <span className="tabular-nums">{formatDuration(recordSecs)}</span>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex w-full items-center justify-between px-2">
                  <button
                    type="button"
                    onClick={() =>
                      step === "photo"
                        ? photoFallbackInputRef.current?.click()
                        : videoFallbackInputRef.current?.click()
                    }
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-2 text-[12px] font-medium text-white hover:bg-white/20"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {step === "photo"
                      ? t("web_camera_device_camera_file", undefined, "Device Camera / File")
                      : t("web_camera_device_video_file", undefined, "Device Video / File")}
                  </button>

                  {step === "photo" ? (
                    <button
                      type="button"
                      onClick={snapPhoto}
                      className="flex h-14 w-14 items-center justify-center rounded-full border-4 border-white bg-[var(--primary)] text-[var(--on-primary)] shadow-lg transition active:scale-95"
                      title={t("web_camera_capture_photo", undefined, "Capture photo")}
                    >
                      <Camera className="h-6 w-6" />
                    </button>
                  ) : recording ? (
                    <button
                      type="button"
                      onClick={stopVideoRecording}
                      className="flex h-14 w-14 items-center justify-center rounded-full border-4 border-white bg-[var(--error-fill)] text-white shadow-lg transition active:scale-95"
                      title={t("web_camera_stop_recording", undefined, "Stop recording")}
                    >
                      <Square className="h-5 w-5 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={startVideoRecording}
                      className="flex h-14 w-14 items-center justify-center rounded-full border-4 border-white bg-[var(--error-fill)] text-white shadow-lg transition active:scale-95"
                      title={t("web_camera_start_recording", undefined, "Start recording")}
                    >
                      <CircleDot className="h-6 w-6" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const next = facingMode === "user" ? "environment" : "user";
                      setFacingMode(next);
                      void startLiveStream(step, next);
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                    title={t("web_camera_flip", undefined, "Flip camera")}
                  >
                    <RefreshCw className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : (
              capturedMedia && (
                <div className="flex flex-1 flex-col overflow-y-auto p-4 space-y-3">
                  <div className="flex max-h-[240px] justify-center overflow-hidden rounded-[16px] bg-black">
                    {capturedMedia.kind === "video" ? (
                      <video src={capturedMedia.previewUrl} controls className="max-h-[240px]" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={capturedMedia.previewUrl} alt={t("web_camera_captured", undefined, "Captured")} className="max-h-[240px] object-contain" />
                    )}
                  </div>

                  <input
                    type="text"
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder={t("status_add_a_caption")}
                    className="h-[42px] w-full rounded-[20px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 text-[14px] outline-none focus:border-2 focus:border-[var(--primary)]"
                  />

                  <button
                    type="button"
                    disabled={Boolean(sendingTo)}
                    onClick={postToStatus}
                    className="flex h-[42px] w-full items-center justify-center gap-2 rounded-[16px] bg-[var(--badge-primary-bg)] text-[13px] font-semibold text-[var(--primary)]"
                  >
                    {sendingTo === "status" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : statusPosted ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    {statusPosted
                      ? t("web_camera_posted_to_status", undefined, "Posted to My Status!")
                      : t("web_camera_post_to_status", undefined, "Post to My Status (Updates)")}
                  </button>

                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
                      {t("web_camera_send_to_conversation", undefined, "Send to conversation")}
                    </p>
                    <div className="max-h-44 space-y-1 overflow-y-auto">
                      {chats
                        .filter((c) => !c.isOfficial && !(c.kind === "channel" && !c.isAdmin))
                        .map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            disabled={Boolean(sendingTo)}
                            onClick={() => void sendToChat(c.id)}
                            className="flex w-full items-center justify-between gap-2 rounded-[12px] px-3 py-2 text-left hover:bg-[var(--chatlist-active)]"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Avatar name={c.title} src={c.avatarUrl} size="sm" isGroup={c.kind !== "direct"} />
                              <span className="truncate text-[14px] font-medium">{c.title}</span>
                            </div>
                            {sendingTo === c.id ? (
                              <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" />
                            ) : (
                              <Send className="h-3.5 w-3.5 text-[var(--primary)]" />
                            )}
                          </button>
                        ))}
                    </div>
                  </div>
                </div>
              )
            )}
          </Dialog.Content>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

