"use client";
/* eslint-disable @next/next/no-img-element -- blob: and gateway media URLs, not optimisable by next/image */

import { useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Music, Send } from "iconsax-react";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { MAX_PHOTO_MUSIC_MS, MAX_VIDEO_MUSIC_MS, musicLabel, statusApi, type SelectedMusic } from "./statusApi";
import { MusicPicker } from "./MusicPicker";
import { StatusMusicChip, useClipPlayer } from "./statusWidgets";

/**
 * Preview of a picked photo/video with a caption and optional song, shown
 * before the status is published (phone: status_composer_screen.dart).
 */
export function MediaStatusComposer({
  file,
  onClose,
}: {
  file: File;
  /** `true` when the status was posted. */
  onClose: (posted: boolean) => void;
}) {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const isVideo = file.type.startsWith("video/");
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  const [caption, setCaption] = useState("");
  const [posting, setPosting] = useState(false);
  const [music, setMusic] = useState<SelectedMusic | null>(null);
  const [picking, setPicking] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const clip = useClipPlayer();
  const musicUrl = useMemo(
    () => (music?.file ? URL.createObjectURL(music.file) : music?.remoteUrl ?? null),
    [music]
  );

  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  useEffect(
    () => () => {
      if (musicUrl?.startsWith("blob:")) URL.revokeObjectURL(musicUrl);
    },
    [musicUrl]
  );

  // With a song, the video's own sound is muted (as in WhatsApp).
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = Boolean(music);
    if (!music || !musicUrl || picking) {
      if (!music) clip.stop();
      else clip.pause();
      return;
    }
    clip.play(musicUrl, music.startMs, music.durationMs);
  }, [music, musicUrl, picking, clip]);

  const post = async () => {
    if (posting) return;
    setPosting(true);
    try {
      await statusApi.createMedia(file, caption, music);
      clip.stop();
      onClose(true);
    } catch {
      setPosting(false);
      showToast(t("status_status_could_not_be_posted"));
    }
  };

  return (
    <Dialog.Root open onOpenChange={(o) => !o && !posting && onClose(false)}>
      <Dialog.Portal>
        <Dialog.Content aria-describedby={undefined} className="fixed inset-0 z-[60] bg-black text-white outline-none">
          <Dialog.Title className="sr-only">{t("status_add_a_caption")}</Dialog.Title>
          <div className="absolute inset-0 flex items-center justify-center">
            {isVideo ? (
              <video ref={videoRef} src={url} autoPlay loop playsInline className="max-h-full max-w-full" />
            ) : (
              <img src={url} alt="" className="max-h-full max-w-full object-contain" />
            )}
          </div>

          <button aria-label={t("common_close", undefined, "Close")}
            type="button"
            onClick={() => onClose(false)}
            className="absolute left-[10px] top-[10px] flex h-12 w-12 items-center justify-center rounded-full hover:bg-white/10"
          >
            <X className="h-6 w-6" />
          </button>
          <button
            type="button"
            title={t("status_music_add")}
            disabled={posting}
            onClick={() => setPicking(true)}
            className="absolute right-[10px] top-[10px] flex h-12 w-12 items-center justify-center rounded-full hover:bg-white/10"
          >
            <Music size={24} color="#fff" />
          </button>
          {music && (
            <div className="absolute inset-x-12 top-[62px] flex justify-center">
              <StatusMusicChip
                label={musicLabel(music)}
                onTap={posting ? undefined : () => setPicking(true)}
                onRemove={posting ? undefined : () => setMusic(null)}
              />
            </div>
          )}
          {posting && (
            <p className="absolute inset-x-0 top-4 text-center text-[13px]">{t("status_posting")}</p>
          )}

          <div className="absolute inset-x-4 bottom-[max(8px,env(safe-area-inset-bottom))] mx-auto flex max-w-[640px] items-center gap-3">
            <input
              value={caption}
              disabled={posting}
              onChange={(e) => setCaption(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void post();
              }}
              placeholder={t("status_add_a_caption")}
              className="min-w-0 flex-1 rounded-full border border-white/25 bg-black/50 px-5 py-3 text-[15px] text-white caret-white outline-none placeholder:text-white/60"
            />
            <button aria-label={t("chat_send", undefined, "Send")}
              type="button"
              disabled={posting}
              onClick={() => void post()}
              className="indoo-pressable flex h-14 w-14 shrink-0 items-center justify-center rounded-[16px] bg-[var(--primary)] shadow-lg"
            >
              {posting ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
              ) : (
                <Send size={24} color="#fff" />
              )}
            </button>
          </div>

          {picking && (
            <MusicPicker
              maxClipMs={isVideo ? MAX_VIDEO_MUSIC_MS : MAX_PHOTO_MUSIC_MS}
              onClose={() => setPicking(false)}
              onPicked={(m) => {
                setMusic(m);
                setPicking(false);
              }}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
