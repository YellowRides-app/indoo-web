"use client";
/* eslint-disable @next/next/no-img-element -- blob: and gateway media URLs, not optimisable by next/image */

import { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft } from "lucide-react";
import { Call, Eye, EyeSlash, Flag, Heart, MessageText, More, Notification, NotificationBing, Send, Trash, User, Video } from "iconsax-react";
import { startOneToOneCall } from "@/components/calls/callApi";
import { useChatStore } from "@/store/useChatStore";
import { chatService } from "@/services/chatService";
import { ConfirmDialog } from "@/components/common/Dialogs";
import { useT } from "@/lib/i18n";
import {
  isMediaStatus,
  isVideoStatus,
  musicLabel,
  rememberSeenOwnStatus,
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

const SEGMENT_MS = 8000;
const QUICK_STATUS_REACTIONS = ["🔥", "😍", "😂", "👏", "💯"] as const;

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
  const [bottomHovered, setBottomHovered] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [replyNotice, setReplyNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const [likePulse, setLikePulse] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifyIds, setNotifyIds] = useState<Set<string>>(() => new Set());
  const [togglingNotify, setTogglingNotify] = useState(false);

  useEffect(() => {
    void statusApi
      .getNotifications()
      .then((ids) => setNotifyIds(new Set(ids)))
      .catch(() => undefined);
  }, []);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [confirm, setConfirm] = useState<"none" | "report" | "delete">("none");
  const [viewers, setViewers] = useState<{ viewers: Viewer[]; readReceiptsEnabled: boolean } | null>(null);
  const replyInputRef = useRef<HTMLInputElement | null>(null);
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

  const holding =
    paused ||
    replyFocused ||
    bottomHovered ||
    reply.trim().length > 0 ||
    replyNotice !== null ||
    sendingReply ||
    menuOpen ||
    viewersOpen ||
    confirm !== "none";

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

  // Seen receipt: mark own statuses seen locally (for grey ring), and report feed views to server.
  useEffect(() => {
    if (!user || !segment?.id) return;
    if (reported.current.has(segment.id)) return;
    reported.current.add(segment.id);
    if (user.isMine) {
      rememberSeenOwnStatus(segment.id);
      onViewed(segment.id);
      return;
    }
    void statusApi.markViewed(segment.id);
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

  const showReplyNotice = (kind: "ok" | "err", text: string) => {
    setReplyNotice({ kind, text });
    window.setTimeout(() => {
      setReplyNotice((cur) => (cur?.text === text && cur.kind === kind ? null : cur));
    }, 3500);
  };

  const sendToOwner = async (text: string): Promise<boolean> => {
    if (!user.userId) {
      showReplyNotice("err", t("status_could_not_send_try_again"));
      return false;
    }
    setSendingReply(true);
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
      showReplyNotice("ok", t("status_reply_sent", undefined, "Reply sent"));
      return true;
    } catch (err) {
      const errMsg = err instanceof Error && err.message ? err.message : t("status_could_not_send_try_again");
      showReplyNotice("err", errMsg);
      return false;
    } finally {
      setSendingReply(false);
    }
  };

  const sendReply = async () => {
    if (sendingReply) return;
    const text = reply.trim();
    if (!text) return;
    const sent = await sendToOwner(text);
    if (sent) {
      setReply("");
      setReplyFocused(false);
      replyInputRef.current?.blur();
    }
  };

  const like = async () => {
    if (sendingReply) return;
    const isCurrentlyLiked = liked[segment.id] ?? Boolean(segment.myReaction);
    const nextLiked = !isCurrentlyLiked;
    setLiked((m) => ({ ...m, [segment.id]: nextLiked }));
    setLikePulse(true);
    window.setTimeout(() => setLikePulse(false), 200);
    try {
      await statusApi.react(segment.id, nextLiked ? "❤️" : null);
      if (nextLiked) {
        await sendToOwner("❤️");
      }
    } catch {
      setLiked((m) => ({ ...m, [segment.id]: isCurrentlyLiked }));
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
  const viewCount = viewers ? viewers.viewers.length : segment.viewCount;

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
            className="relative mx-auto h-full w-full max-w-[560px] overflow-hidden"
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
                className="relative h-full w-full select-none overflow-hidden px-10"
                style={{ backgroundColor: statusBackground(segment) }}
              >
                <p
                  className="absolute w-[84%] whitespace-pre-wrap break-words text-center"
                  style={{
                    ...statusFontStyle(segment.fontStyle, 32),
                    left: `${segment.textX ?? 50}%`,
                    top: `${segment.textY ?? 50}%`,
                    transform: "translate(-50%, -50%)",
                  }}
                >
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
            <div
              data-no-tap
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              className="absolute inset-x-4 top-[32px] z-10 flex items-center"
            >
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
                  <button
                    type="button"
                    onClick={() => setMenuOpen(true)}
                    className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10"
                    aria-label={t("web_a11y_more_options", undefined, "More options")}
                  >
                    <More size={22} color="#fff" />
                  </button>
                )
              )}
            </div>

            {/* Bottom bar */}
            <div
              data-no-tap
              onPointerEnter={() => setBottomHovered(true)}
              onPointerLeave={() => setBottomHovered(false)}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-x-4 bottom-4 z-20 pb-[env(safe-area-inset-bottom)]"
            >
              {replyNotice && (
                <div className="mb-2 flex justify-center">
                  <span
                    role="status"
                    className={`indoo-reveal rounded-full px-3.5 py-1 text-[12px] font-semibold text-white shadow-lg ${
                      replyNotice.kind === "err" ? "bg-red-600/90" : "bg-emerald-600/90"
                    }`}
                  >
                    {replyNotice.text}
                  </span>
                </div>
              )}
              {!user.isMine && !user.isOfficial && replyFocused && (
                <div className="indoo-reveal mb-2.5 flex items-center justify-center gap-2">
                  {QUICK_STATUS_REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      disabled={sendingReply}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        void statusApi.react(segment.id, emoji).catch(() => undefined);
                        void sendToOwner(emoji);
                      }}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-black/55 text-[18px] backdrop-blur-md transition hover:scale-110 hover:bg-black/75 active:scale-95 disabled:opacity-40"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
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
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void sendReply();
                  }}
                  className="flex items-center gap-3 sm:gap-4"
                >
                  <div
                    onClick={() => replyInputRef.current?.focus()}
                    className={`flex min-w-0 flex-1 cursor-text items-center rounded-full border backdrop-blur-md transition ${
                      replyFocused
                        ? "border-white/80 bg-black/55 ring-2 ring-white/30"
                        : "border-white/25 bg-white/15 hover:border-white/45"
                    }`}
                  >
                    <input
                      ref={replyInputRef}
                      type="text"
                      value={reply}
                      autoComplete="off"
                      aria-label={t("chat_action_reply")}
                      onChange={(e) => setReply(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Escape") {
                          e.currentTarget.blur();
                        }
                      }}
                      onFocus={() => setReplyFocused(true)}
                      onBlur={() => setReplyFocused(false)}
                      placeholder={replyFocused ? "Type a reply & press Enter..." : t("chat_action_reply")}
                      className="min-w-0 flex-1 select-text bg-transparent px-5 py-3 text-[15px] text-white outline-none placeholder:text-white/60"
                    />
                    <button
                      type="submit"
                      disabled={!reply.trim() || sendingReply}
                      aria-label={t("web_send", undefined, "Send reply")}
                      onPointerDown={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.preventDefault()}
                      className={`mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40 ${
                        reply.trim() ? "bg-[var(--primary)] hover:bg-[var(--primary-dark)]" : "hover:bg-white/15"
                      }`}
                    >
                      <Send size={18} color="#fff" />
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label={t("web_like", undefined, "Like status")}
                    disabled={sendingReply}
                    onClick={() => void like()}
                    className="rounded-full p-2 transition-transform duration-200"
                    style={{
                      transform: likePulse ? "scale(1.5)" : "scale(1)",
                      backgroundColor: (liked[segment.id] ?? Boolean(segment.myReaction)) ? "rgba(244,67,54,0.2)" : "transparent",
                    }}
                  >
                    <Heart
                      size={22}
                      variant={(liked[segment.id] ?? Boolean(segment.myReaction)) ? "Bold" : "Linear"}
                      color={(liked[segment.id] ?? Boolean(segment.myReaction)) ? "#F44336" : "#fff"}
                    />
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Status owner menu (status_viewer_screen.dart) */}
          <BottomSheet open={menuOpen} onClose={() => setMenuOpen(false)} title={user.name}>
            <SheetTile
              icon={<MessageText size={22} color="currentColor" />}
              title={t("status_menu_message")}
              onClick={async () => {
                setMenuOpen(false);
                try {
                  const chat = await chatService.createDirectConversation(user.userId);
                  useChatStore.getState().setActiveNavTab("chats");
                  useChatStore.getState().setActiveChatId(chat.id);
                  close();
                } catch {
                  showToast(t("status_could_not_send_try_again"));
                }
              }}
            />
            <SheetTile
              icon={<Call size={22} color="currentColor" />}
              title={t("status_menu_voice_call")}
              onClick={() => {
                setMenuOpen(false);
                close();
                void startOneToOneCall({ userId: user.userId, name: user.name, avatarUrl: user.imageUrl }, "audio");
              }}
            />
            <SheetTile
              icon={<Video size={22} color="currentColor" />}
              title={t("status_menu_video_call")}
              onClick={() => {
                setMenuOpen(false);
                close();
                void startOneToOneCall({ userId: user.userId, name: user.name, avatarUrl: user.imageUrl }, "video");
              }}
            />
            <SheetTile
              icon={<User size={22} color="currentColor" />}
              title={t("status_menu_view_contact")}
              onClick={async () => {
                setMenuOpen(false);
                try {
                  const chat = await chatService.createDirectConversation(user.userId);
                  useChatStore.getState().setActiveNavTab("chats");
                  useChatStore.getState().setActiveChatId(chat.id);
                  useChatStore.getState().setInfoPanelOpen(true);
                  close();
                } catch {
                  showToast(t("status_could_not_send_try_again"));
                }
              }}
            />
            <SheetTile
              icon={
                notifyIds.has(user.userId) ? (
                  <NotificationBing size={22} color="var(--primary)" />
                ) : (
                  <Notification size={22} color="currentColor" />
                )
              }
              title={
                notifyIds.has(user.userId)
                  ? t("status_menu_notify_off")
                  : t("status_menu_notify_on")
              }
              onClick={async () => {
                if (togglingNotify) return;
                const next = !notifyIds.has(user.userId);
                setTogglingNotify(true);
                setMenuOpen(false);
                try {
                  await statusApi.setNotifications(user.userId, next);
                  setNotifyIds((prev) => {
                    const s = new Set(prev);
                    if (next) s.add(user.userId);
                    else s.delete(user.userId);
                    return s;
                  });
                  showToast(
                    t(next ? "status_menu_notify_on_done" : "status_menu_notify_off_done", {
                      name: user.name,
                    })
                  );
                } catch {
                  showToast(t("status_could_not_send_try_again"));
                } finally {
                  setTogglingNotify(false);
                }
              }}
            />
            <SheetTile
              icon={<EyeSlash size={22} color="currentColor" />}
              title={muted ? t("status_menu_unhide") : t("status_menu_hide")}
              onClick={() => {
                setMenuOpen(false);
                onToggleMute(user.userId);
                showToast(
                  t(muted ? "status_menu_unhidden_done" : "status_menu_hidden_done", {
                    name: user.name,
                  })
                );
                close();
              }}
            />
            <SheetTile
              icon={<Flag size={22} color="currentColor" />}
              title={t("status_menu_report")}
              danger
              onClick={() => {
                setMenuOpen(false);
                setConfirm("report");
              }}
            />
          </BottomSheet>

          {/* "Seen by" */}
          <BottomSheet open={viewersOpen} onClose={() => setViewersOpen(false)} title="Seen by">
            <div className="px-4 pb-4 pt-2">
              {viewersError ? (
                <p className="p-4 text-[15px]">{t("status_could_not_load_viewers")}</p>
              ) : !viewers ? (
                <div className="flex justify-center p-6">
                  <span className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--primary)]/30 border-t-[var(--primary)]" />
                </div>
              ) : !viewers.readReceiptsEnabled ? (
                <div className="space-y-1.5 py-2">
                  <p className="text-[15px] font-bold">{t("status_receipts_off")}</p>
                  <p className="text-[13px] text-[var(--text-secondary)]">{t("status_receipts_off_note")}</p>
                </div>
              ) : (
                <>
                  <p className="text-[15px] font-bold">
                    {viewers.viewers.length === 0 ? "No Views Yet" : `Seen by ${viewers.viewers.length}`}
                  </p>
                  <div className="mt-2">
                    {viewers.viewers.map((v) => (
                      <div key={v.userId} className="flex items-center gap-4 py-2">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-secondary)] text-[15px]">
                          {(v.displayName.trim()[0] ?? "?").toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-[15px]">{v.displayName}</p>
                          <p className="text-[12px] text-[var(--text-secondary)]">{statusTimeLabel(v.viewedAt)}</p>
                        </div>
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
