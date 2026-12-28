"use client";
/* eslint-disable @next/next/no-img-element -- blob: and gateway media URLs, not optimisable by next/image */

import { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft } from "lucide-react";
import { Eye, Flag, Heart, More, Send, Trash, VolumeHigh, VolumeSlash } from "iconsax-react";
import { useChatStore } from "@/store/useChatStore";
import { chatService } from "@/services/chatService";
import { ConfirmDialog } from "@/components/common/Dialogs";
import { useT } from "@/lib/i18n";
import {
  isMediaStatus,
  isVideoStatus,
  musicLabel,
  statusApi,
  statusBackground,
  statusTimeLabel,
  useAuthedSrc,
  type StatusFeedUser,
  type StatusItem,
  type StatusViewer as Viewer,
} from "./statusApi";
import { statusFontStyle } from "./statusFonts";
import { BottomSheet, SheetTile, StatusMusicChip, useClipPlayer } from "./statusWidgets";
import { useAvatarSrc } from "@/components/common/Avatar";

/** One person in the viewer (phone: StatusUser). Segments are oldest first. */
export interface ViewerUser {
  userId: string;
  name: string;
  imageUrl?: string | null;
  segments: StatusItem[];
  isMine: boolean;
  isOfficial: boolean;
}

export function viewerUserFromFeed(u: StatusFeedUser): ViewerUser {
  return {
    userId: u.userId,
    name: u.displayName || "Unknown",
    imageUrl: u.avatarUrl,
    isMine: false,
    isOfficial: u.official,
    segments: [...u.statuses].reverse(),
  };
}

export function myViewerUser(statuses: StatusItem[], name: string, avatarUrl?: string | null): ViewerUser {
  return {
    userId: "",
    name,
    imageUrl: avatarUrl,
    isMine: true,
    isOfficial: false,
    segments: [...statuses].reverse(),
  };
}

const SEGMENT_MS = 5000;

/**
 * Full-screen story viewer (phone: status_viewer_screen.dart): progress bars,
 * tap left/right, hold to pause, reply / heart for others, "Seen by" and
 * delete for my own, mute / report menu.
 */
export function StatusViewer({
  users,
  initialIndex,
  mutedIds,
  onToggleMute,
  onClose,
  onViewed,
  onDeleted,
}: {
  users: ViewerUser[];
  initialIndex: number;
  mutedIds: string[];
  onToggleMute: (userId: string) => void;
  onClose: () => void;
  onViewed: (statusId: string) => void;
  onDeleted: () => void;
}) {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [userIdx, setUserIdx] = useState(initialIndex);
  const [segIdx, setSegIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [videoMs, setVideoMs] = useState<number | null>(null);
  const [reply, setReply] = useState("");
  const [replyFocused, setReplyFocused] = useState(false);
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const [likePulse, setLikePulse] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [confirm, setConfirm] = useState<"none" | "report" | "delete">("none");
  const [viewers, setViewers] = useState<Viewer[] | null>(null);
  const [viewersError, setViewersError] = useState(false);

  const reported = useRef(new Set<string>());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pressRef = useRef<{ at: number; x: number; held: boolean; timer: number | null } | null>(null);
  const clip = useClipPlayer();

  const user = users[userIdx];
  const segment = user?.segments[Math.min(segIdx, (user?.segments.length ?? 1) - 1)];
  const isText = segment ? !isMediaStatus(segment) : false;
  const isVideo = segment ? isVideoStatus(segment) : false;
  const mediaSrc = useAuthedSrc(segment && !isText ? segment.mediaUrl : null);
  const musicSrc = useAuthedSrc(segment?.music?.audioUrl ?? null);
  const { shown: avatarSrc, broken: avatarBroken, onImgError: onAvatarError } = useAvatarSrc(user?.imageUrl ?? null);

  const holding = paused || replyFocused || menuOpen || viewersOpen || confirm !== "none";

  const durationMs = (() => {
    if (isVideo && videoMs) return Math.min(30000, Math.max(1000, videoMs));
    if (segment && !isText && !isVideo && segment.music)
      return Math.min(15000, Math.max(SEGMENT_MS, segment.music.durationMs));
    return SEGMENT_MS;
  })();

  const close = useCallback(() => {
    clip.stop();
    onClose();
  }, [clip, onClose]);

  const goUser = useCallback(
    (next: number) => {
      if (next < 0) return;
      if (next >= users.length) {
        close();
        return;
      }
      setUserIdx(next);
      setSegIdx(0);
      setProgress(0);
      setVideoMs(null);
    },
    [users.length, close]
  );

  const nextSegment = useCallback(() => {
    if (!user) return;
    if (segIdx < user.segments.length - 1) {
      setSegIdx((i) => i + 1);
      setProgress(0);
      setVideoMs(null);
    } else {
      goUser(userIdx + 1);
    }
  }, [user, segIdx, userIdx, goUser]);

  const prevSegment = useCallback(() => {
    if (replyFocused) return;
    if (segIdx > 0) {
      setSegIdx((i) => i - 1);
      setProgress(0);
      setVideoMs(null);
    } else if (userIdx > 0) {
      goUser(userIdx - 1);
    } else {
      setProgress(0);
    }
  }, [replyFocused, segIdx, userIdx, goUser]);

  // Progress timer (50 ms ticks, like the phone).
  useEffect(() => {
    if (!segment || holding) return;
    const id = window.setInterval(() => {
      setProgress((p) => p + 50 / durationMs);
    }, 50);
    return () => window.clearInterval(id);
  }, [segment, holding, durationMs]);

  useEffect(() => {
    if (progress >= 1) nextSegment();
  }, [progress, nextSegment]);

  // Seen receipt. My own statuses are only remembered locally (greys the
  // "My status" ring); the server gets no view from the owner.
  useEffect(() => {
    if (!user || !segment?.id) return;
    if (reported.current.has(segment.id)) return;
    reported.current.add(segment.id);
    if (user.isMine) statusApi.rememberOwnViewed(segment.id);
    else void statusApi.markViewed(segment.id);
    onViewed(segment.id);
  }, [user, segment?.id, onViewed]);

  // Music clip for the current segment.
  useEffect(() => {
    const music = segment?.music;
    if (!music || isText || !musicSrc) {
      clip.stop();
      return;
    }
    clip.play(musicSrc, music.startMs, music.durationMs);
  }, [segment?.id, musicSrc, isText, segment?.music, clip]);

  // Pause / resume media with the timer.
  useEffect(() => {
    if (holding) {
      videoRef.current?.pause();
      clip.pause();
    } else {
      videoRef.current?.play().catch(() => undefined);
      if (segment?.music && !isText) clip.resume();
    }
  }, [holding, clip, segment?.music, isText]);

  // Live view count for my own status.
  useEffect(() => {
    setViewers(null);
    setViewersError(false);
    if (!user?.isMine || !segment?.id) return;
    let cancelled = false;
    statusApi
      .getViewers(segment.id)
      .then((v) => !cancelled && setViewers(v))
      .catch(() => !cancelled && setViewersError(true));
    return () => {
      cancelled = true;
    };
  }, [user?.isMine, segment?.id, viewersOpen]);

  // Keyboard: ←/→ segments, ↑/↓ people (the phone swipes vertically), Esc closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (replyFocused || menuOpen || viewersOpen || confirm !== "none") return;
      if (e.key === "ArrowRight") nextSegment();
      else if (e.key === "ArrowLeft") prevSegment();
      else if (e.key === "ArrowDown") goUser(userIdx + 1);
      else if (e.key === "ArrowUp") goUser(userIdx - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [replyFocused, menuOpen, viewersOpen, confirm, nextSegment, prevSegment, goUser, userIdx]);

  if (!user || !segment) return null;

  const sendToOwner = async (text: string) => {
    if (!user.userId) return;
    try {
      const chat = await chatService.createDirectConversation(user.userId);
      // Same shape as the phone's status reply (a normal chat message with meta.statusReply).
      await chatService.sendMessage(chat.id, {
        kind: "text",
        text,
        statusReply: {
          owner: user.name,
          type: isText ? "text" : (segment.mediaType ?? "image").toLowerCase(),
          text: segment.textContent ?? "",
          mediaUrl: isText ? "" : segment.mediaUrl ?? "",
          bg: isText && segment.backgroundColor ? segment.backgroundColor : null,
        },
      });
    } catch {
      showToast(t("status_could_not_send_try_again"));
    }
  };

  const sendReply = async () => {
    const text = reply.trim();
    if (!text) return;
    setReply("");
    (document.activeElement as HTMLElement | null)?.blur();
    await sendToOwner(text);
  };

  // The heart reacts to the status itself (the owner sees it in "Seen by");
  // unlike a typed reply it is not sent into the chat. Tap again to undo.
  const isLiked = liked[segment.id] ?? Boolean(segment.myReaction);
  const like = async () => {
    const id = segment.id;
    const next = !isLiked;
    setLiked((m) => ({ ...m, [id]: next }));
    if (next) {
      setLikePulse(true);
      window.setTimeout(() => setLikePulse(false), 200);
    }
    try {
      await statusApi.react(id, next ? "❤️" : null);
      segment.myReaction = next ? "❤️" : null;
    } catch {
      setLiked((m) => ({ ...m, [id]: !next }));
      showToast(t("status_could_not_send_try_again"));
    }
  };

  const doReport = async () => {
    setConfirm("none");
    try {
      await statusApi.reportUser(user.userId, segment.id);
      showToast(t("status_thanks_the_status_has_been"));
    } catch {
      showToast(t("status_could_not_send_the_report"));
    }
    close();
  };

  const doDelete = async () => {
    setConfirm("none");
    try {
      await statusApi.deleteStatus(segment.id);
      onDeleted();
    } catch {
      showToast(t("status_could_not_delete_status"));
    }
    close();
  };

  const muted = mutedIds.includes(user.userId);
  const viewCount = viewers ? viewers.length : segment.viewCount;

  // Tap = left third back / else forward; hold = pause.
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("[data-no-tap]")) return;
    const timer = window.setTimeout(() => {
      if (pressRef.current) {
        pressRef.current.held = true;
        setPaused(true);
      }
    }, 250);
    pressRef.current = { at: Date.now(), x: e.clientX, held: false, timer };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const p = pressRef.current;
    pressRef.current = null;
    if (!p) return;
    if (p.timer) window.clearTimeout(p.timer);
    if (p.held) {
      setPaused(false);
      return;
    }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (e.clientX - rect.left < rect.width / 3) prevSegment();
    else nextSegment();
  };

  return (
    <Dialog.Root open onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            if (replyFocused) e.preventDefault();
          }}
          className="fixed inset-0 z-[60] bg-black text-white outline-none"
        >
          <Dialog.Title className="sr-only">{user.isMine ? "My status" : user.name}</Dialog.Title>
          <div
            className="relative mx-auto h-full w-full max-w-[560px] select-none overflow-hidden"
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={() => {
              if (pressRef.current?.timer) window.clearTimeout(pressRef.current.timer);
              pressRef.current = null;
              setPaused(false);
            }}
          >
            {/* Background */}
            {isText ? (
              <div
                className="absolute inset-0 flex items-center justify-center px-10"
                style={{ backgroundColor: statusBackground(segment) }}
              >
                <p className="whitespace-pre-wrap break-words text-center" style={statusFontStyle(segment.fontStyle, 32)}>
                  {segment.textContent}
                </p>
              </div>
            ) : !mediaSrc ? (
              <div className="absolute inset-0 flex items-center justify-center bg-[#121B22]">
                <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              </div>
            ) : isVideo ? (
              <video
                key={segment.id}
                ref={videoRef}
                src={mediaSrc}
                autoPlay
                playsInline
                muted={Boolean(segment.music)}
                onLoadedMetadata={(e) => {
                  const ms = Math.round((e.currentTarget.duration || 0) * 1000);
                  if (ms > 0) {
                    setVideoMs(ms);
                    setProgress(0);
                  }
                }}
                className="absolute inset-0 h-full w-full object-contain"
              />
            ) : (
              <img src={mediaSrc} alt="" className="absolute inset-0 h-full w-full object-contain" draggable={false} />
            )}

            {/* Caption over a photo/video */}
            {!isText && (segment.textContent ?? "").trim() && (
              <div className="absolute inset-x-4 bottom-[96px] rounded-[12px] bg-black/45 px-4 py-3 text-center text-[15px]">
                {segment.textContent}
              </div>
            )}

            {/* Gradient overlay */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "linear-gradient(to bottom, rgba(0,0,0,0.6) 0%, transparent 20%, transparent 80%, rgba(0,0,0,0.4) 100%)",
              }}
            />

            {/* Progress bars */}
            <div className="absolute inset-x-[10px] top-[10px] flex">
              {user.segments.map((s, i) => (
                <div key={s.id || i} className="flex-1 px-[2px]">
                  <div className="h-[2px] overflow-hidden rounded-[2px] bg-white/30">
                    <div
                      className="h-full bg-white"
                      style={{
                        width: `${(i < segIdx ? 1 : i === segIdx ? Math.min(1, Math.max(0, progress)) : 0) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Header */}
            <div data-no-tap className="absolute inset-x-4 top-[32px] flex items-center">
              <button
                type="button"
                onClick={close}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10"
                aria-label={t("common_back", undefined, "Back")}
              >
                <ArrowLeft className="h-6 w-6" />
              </button>
              <div className="ml-1 flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/15 text-[16px] font-bold">
                {avatarSrc && !avatarBroken ? (
                  <img src={avatarSrc} alt="" onError={onAvatarError} className="h-full w-full object-cover" />
                ) : (
                  (user.name.trim()[0] ?? "?").toUpperCase()
                )}
              </div>
              <div className="ml-3 min-w-0 flex-1">
                <p className="truncate text-[16px] font-bold">{user.isMine ? "My status" : user.name}</p>
                <p className="text-[12px] text-white/80">{statusTimeLabel(segment.createdAt)}</p>
                {segment.music && !isText && (
                  <div className="mt-1">
                    <StatusMusicChip label={musicLabel(segment.music)} />
                  </div>
                )}
              </div>
              {user.isMine ? (
                <button
                  type="button"
                  onClick={() => setConfirm("delete")}
                  className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10"
                  aria-label={t("chat_action_delete")}
                >
                  <Trash size={22} color="#fff" />
                </button>
              ) : (
                user.userId && (
                  <button aria-label={t("web_a11y_more_options", undefined, "More options")}
                    type="button"
                    onClick={() => setMenuOpen(true)}
                    className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10"
                  >
                    <More size={22} color="#fff" />
                  </button>
                )
              )}
            </div>

            {/* Bottom bar */}
            <div data-no-tap className="absolute inset-x-4 bottom-4 pb-[env(safe-area-inset-bottom)]">
              {user.isMine ? (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setViewersOpen(true)}
                    className="flex items-center gap-2 rounded-full px-3 py-2 text-[15px] hover:bg-white/10"
                  >
                    <Eye size={20} color="#fff" />
                    {viewCount === 0 ? "No views yet" : `${viewCount} view${viewCount === 1 ? "" : "s"}`}
                  </button>
                </div>
              ) : user.isOfficial ? null : (
                <div className="flex items-center gap-4">
                  <div className="flex min-w-0 flex-1 items-center rounded-full border border-white/25 bg-white/15 backdrop-blur-md">
                    <input
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      onFocus={() => setReplyFocused(true)}
                      onBlur={() => setReplyFocused(false)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void sendReply();
                      }}
                      placeholder={t("chat_action_reply")}
                      className="min-w-0 flex-1 bg-transparent px-5 py-3 text-[15px] text-white outline-none placeholder:text-white/60"
                    />
                    {reply.trim() && (
                      <button aria-label={t("chat_send", undefined, "Send")} type="button" onClick={() => void sendReply()} className="mr-2 p-2">
                        <Send size={20} color="#fff" />
                      </button>
                    )}
                  </div>
                  <button aria-label={t("web_a11y_like", undefined, "Like")}
                    type="button"
                    onClick={() => void like()}
                    className="rounded-full p-2 transition-transform duration-200"
                    style={{
                      transform: likePulse ? "scale(1.5)" : "scale(1)",
                      backgroundColor: isLiked ? "rgba(244,67,54,0.2)" : "transparent",
                    }}
                  >
                    <Heart
                      size={22}
                      variant={isLiked ? "Bold" : "Linear"}
                      color={isLiked ? "#F44336" : "#fff"}
                    />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Mute / report menu */}
          <BottomSheet open={menuOpen} onClose={() => setMenuOpen(false)} title={user.name}>
            <SheetTile
              icon={muted ? <VolumeHigh size={22} color="currentColor" /> : <VolumeSlash size={22} color="currentColor" />}
              title={muted ? `Unmute ${user.name}` : `Mute ${user.name}`}
              subtitle={muted ? "Their updates will show again" : "Hide their updates from this device"}
              onClick={() => {
                setMenuOpen(false);
                onToggleMute(user.userId);
                close();
              }}
            />
            <SheetTile
              icon={<Flag size={22} color="currentColor" />}
              title={t("status_report_status")}
              danger
              onClick={() => {
                setMenuOpen(false);
                setConfirm("report");
              }}
            />
          </BottomSheet>

          {/* "Seen by" */}
          <BottomSheet open={viewersOpen} onClose={() => setViewersOpen(false)} title="Seen by">
            <div className="px-4 pb-1 pt-2">
              {viewersError ? (
                <p className="p-4 text-[15px]">{t("status_could_not_load_viewers")}</p>
              ) : !viewers ? (
                <div className="flex justify-center p-6">
                  <span className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--primary)]/30 border-t-[var(--primary)]" />
                </div>
              ) : (
                <>
                  <p className="text-[15px] font-bold">
                    {viewers.length === 0 ? "No views yet" : `Seen by ${viewers.length}`}
                  </p>
                  <div className="mt-2">
                    {viewers.map((v) => (
                      <div key={v.userId} className="flex items-center gap-4 py-2">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-secondary)] text-[15px]">
                          {(v.displayName.trim()[0] ?? "?").toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-[15px]">{v.displayName}</p>
                          <p className="text-[12px] text-[var(--text-secondary)]">{statusTimeLabel(v.viewedAt)}</p>
                        </div>
                        {v.reaction && <span className="ml-auto text-[20px]">{v.reaction}</span>}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </BottomSheet>

          <ConfirmDialog
            open={confirm === "report"}
            title={t("status_report_this_status")}
            message={t("status_the_status_and_name_will", { name: user.name })}
            confirmLabel={t("chat_action_report")}
            onConfirm={() => void doReport()}
            onCancel={() => setConfirm("none")}
          />
          <ConfirmDialog
            open={confirm === "delete"}
            title={t("status_delete_status")}
            message={t("status_this_status_will_be_removed")}
            confirmLabel={t("chat_action_delete")}
            onConfirm={() => void doDelete()}
            onCancel={() => setConfirm("none")}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
