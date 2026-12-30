"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useVirtualizer } from "@tanstack/react-virtual";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowDown,
  ArrowLeft,
  BellOff,
  CheckSquare,
  FileDown,
  Heart,
  Images,
  ListPlus,
  Palette,
  Timer,
  Trash2,
  ChevronDown,
  ChevronUp,
  Copy,
  Lock,
  MoreVertical,
  Phone,
  Search as SearchIcon,
  ShieldCheck,
  RefreshCw,
  Star,
  Video,
  X,
} from "lucide-react";
import { Forward as ForwardIcon, Trash as TrashIcon } from "iconsax-react";
import { indooDb, type LocalMessage } from "@/db/indooDb";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { chatService } from "@/services/chatService";
import { startOneToOneCall } from "@/components/calls/callApi";
import { startGroupCall } from "@/components/calls/groupCallController";
import { useChatCallLog } from "@/components/chat/useChatCallLog";
import { GroupCallJoinBar } from "@/components/calls/GroupCallScreen";
import { soundService } from "@/services/soundService";
import { wsClient } from "@/services/wsClient";
import { Avatar } from "@/components/common/Avatar";
import { MessageBubble } from "@/components/chat/MessageBubble";
import { PresenceSubtitle } from "@/components/chat/PresenceSubtitle";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { MessageComposer } from "@/components/chat/MessageComposer";
import { ForwardModal } from "@/components/chat/ForwardModal";
import { MediaViewer, buildViewerItems } from "@/components/chat/MediaViewer";
import { LiveLocationViewerModal } from "@/components/chat/LocationModal";
import { ChatInfoDrawer } from "@/components/chat/ChatInfoDrawer";
import { MessageInfoModal } from "@/components/chat/MessageInfoModal";
import { ReportModal, type ReportTarget } from "@/components/chat/ReportModal";
import { SafetyNumberDialog } from "@/components/chat/info/SafetyNumberDialog";
import {
  AddToListSheet,
  ChatLockDialog,
  ClearChatDialog,
  DisappearingSheet,
  MuteSheet,
  exportChat,
  toggleFavourite,
} from "@/components/chat/info/infoActions";
import type { InfoRoute } from "@/components/chat/info/routes";
import { chatWallpaperStyle, argbToCss } from "@/components/settings/chatTheme";
import { useChatWallpaper } from "@/components/chat/chatWallpaper";

/** chat_date_label.dart formatChatDateLabel: Today / Yesterday / "Dec 14" / "Dec 14, 2025". */
function formatChatDateLabel(ts: number, today: string, yesterday: string): string {
  const date = new Date(ts);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startToday - startDay) / 86400000);
  if (diffDays === 0) return today;
  if (diffDays === 1) return yesterday;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

const appBarIconBtn =
  "indoo-pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--appbar-icons)] hover:bg-[var(--chatlist-active)]";
const menuItem =
  "flex cursor-pointer items-center gap-2 rounded-[10px] px-3 py-2.5 outline-none hover:bg-[var(--chatlist-active)] data-[highlighted]:bg-[var(--chatlist-active)]";

export function ChatWindow({ chatId }: { chatId: string }) {
  const t = useT();
  const user = useAuthStore((s) => s.user);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const typingUsers = useChatStore((s) => s.typingUsers);
  const setReplyingTo = useChatStore((s) => s.setReplyingTo);
  const liveLocationViewer = useChatStore((s) => s.liveLocationViewer);
  const setLiveLocationViewer = useChatStore((s) => s.setLiveLocationViewer);
  const infoPanelOpen = useChatStore((s) => s.infoPanelOpen);
  const setInfoPanelOpen = useChatStore((s) => s.setInfoPanelOpen);
  const hydrateTranslationPrefs = useChatStore((s) => s.hydrateTranslationPrefs);
  const selectedMessageIds = useChatStore((s) => s.selectedMessageIds);
  const toggleSelectedMessage = useChatStore((s) => s.toggleSelectMessage);
  const clearSelectedMessages = useChatStore((s) => s.clearSelectedMessages);
  const lockedChatIds = useChatStore((s) => s.lockedChatIds);
  const chatLockPasscode = useChatStore((s) => s.chatLockPasscode);
  const showToast = useChatStore((s) => s.showToast);
  const { theme: wallpaper, hasOwn: hasOwnWallpaper } = useChatWallpaper(chatId);

  useEffect(() => {
    hydrateTranslationPrefs();
  }, [hydrateTranslationPrefs]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [inChatQuery, setInChatQuery] = useState("");
  const [searchMatchCursor, setSearchMatchCursor] = useState(0);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [infoMessage, setInfoMessage] = useState<LocalMessage | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  /** message_selection_controller.dart selectionModeProvider (can be on with 0 ticked). */
  const [selectionMode, setSelectionMode] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [forwardMessages, setForwardMessages] = useState<LocalMessage[] | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [dropActive, setDropActive] = useState(false);
  const [menuSheet, setMenuSheet] = useState<"mute" | "disappear" | "lock" | "list" | null>(null);
  const [infoRoute, setInfoRoute] = useState<InfoRoute | null>(null);
  const openInfoAt = (r: InfoRoute) => {
    setInfoRoute(r);
    setInfoPanelOpen(true);
  };
  const [groupSendLock, setGroupSendLock] = useState<"none" | "adminsOnly" | "notParticipant">("none");
  const [unlockedThisView, setUnlockedThisView] = useState(false);

  const exitSelection = () => {
    clearSelectedMessages();
    setSelectionMode(false);
  };

  useEffect(() => {
    setUnlockedThisView(false);
    clearSelectedMessages();
    setSelectionMode(false);
    setSearchOpen(false);
    setInChatQuery("");
    setPinInput("");
  }, [chatId, clearSelectedMessages]);

  const chat = useLiveQuery(() => indooDb.chats.get(chatId), [chatId]);

  // groupSendLockedProvider: admins-only groups and groups I was removed from.
  const chatKindForLock = chat?.kind;
  useEffect(() => {
    setGroupSendLock("none");
    if (chatKindForLock !== "group") return;
    let alive = true;
    const refresh = () =>
      void chatService.getGroupSendLock(chatId).then((v) => {
        if (alive) setGroupSendLock(v);
      });
    refresh();
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [chatId, chatKindForLock]);
  const allMessages = useLiveQuery(
    () => indooDb.messages.where("conversationId").equals(chatId).sortBy("createdAt"),
    [chatId],
    []
  );
  // Calls with this person/group, from the server's call history (phone: call_log_sync.dart).
  const callLines = useChatCallLog(chatId, chat?.peerUserId, chat?.kind === "group");
  // Messages this browser cannot read are not shown at all (no "Waiting" bubbles).
  const visibleMessages = useMemo(() => {
    const readable = (allMessages ?? []).filter((m) => m.contentType !== "undecryptable");
    if (callLines.length === 0) return readable;
    return [...readable, ...callLines].sort((a, b) => a.createdAt - b.createdAt);
  }, [allMessages, callLines]);

  /** _performInChatSearch: text, contact name or phone; newest match first. */
  const searchMatches = useMemo(() => {
    const q = inChatQuery.trim().toLowerCase();
    if (!q) return [] as string[];
    const out: string[] = [];
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      const m = visibleMessages[i];
      const contactName = (m.meta?.contactName ?? "").toLowerCase();
      const contactPhone = m.meta?.contactPhone ?? "";
      if (m.decodedText.toLowerCase().includes(q) || contactName.includes(q) || contactPhone.includes(q)) out.push(m.id);
    }
    return out;
  }, [visibleMessages, inChatQuery]);

  type FeedItem =
    | { type: "e2e"; id: string }
    | { type: "date"; id: string; label: string }
    | { type: "msg"; id: string; message: LocalMessage; sameSenderAsPrev: boolean };

  const feedItems = useMemo<FeedItem[]>(() => {
    const items: FeedItem[] = [{ type: "e2e", id: `e2e-${chatId}` }];
    let lastDayKey = "";
    let prevMsg: LocalMessage | null = null;
    for (const msg of visibleMessages) {
      const d = new Date(msg.createdAt);
      const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (dayKey !== lastDayKey) {
        items.push({
          type: "date",
          id: `date-${dayKey}`,
          label: formatChatDateLabel(msg.createdAt, t("common_today"), t("common_yesterday")),
        });
        lastDayKey = dayKey;
        prevMsg = null;
      }
      const sameSenderAsPrev = Boolean(prevMsg && prevMsg.senderId === msg.senderId);
      items.push({ type: "msg", id: msg.id, message: msg, sameSenderAsPrev });
      prevMsg = msg;
    }
    return items;
  }, [visibleMessages, chatId, t]);

  const parentRef = useRef<HTMLDivElement | null>(null);
  const stopHoldRef = useRef<() => void>(() => {});
  const rowVirtualizer = useVirtualizer({
    count: feedItems.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 80,
    overscan: 8,
  });

  const scrollToMessage = (msgId: string) => {
    const idx = feedItems.findIndex((item) => item.type === "msg" && item.message.id === msgId);
    stopHoldRef.current();
    if (idx >= 0) rowVirtualizer.scrollToIndex(idx, { align: "center" });
  };

  /** _maybeJump: scroll to the message and flash it for 1.8 s. */
  const jumpAndFlash = (msgId: string) => {
    scrollToMessage(msgId);
    setHighlightedId(msgId);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlightedId(null), 1800);
  };

  useEffect(() => {
    if (!searchOpen) return;
    setSearchMatchCursor(0);
    if (searchMatches.length > 0) {
      scrollToMessage(searchMatches[0]);
      setHighlightedId(searchMatches[0]);
    } else {
      setHighlightedId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inChatQuery]);

  const navigateMatch = (direction: number) => {
    if (searchMatches.length === 0) return;
    let next = searchMatchCursor + direction;
    if (next < 0) next = searchMatches.length - 1;
    if (next >= searchMatches.length) next = 0;
    setSearchMatchCursor(next);
    scrollToMessage(searchMatches[next]);
    setHighlightedId(searchMatches[next]);
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setInChatQuery("");
    setHighlightedId(null);
  };

  const markVisibleUnreadAsRead = useMemo(
    () => (msgs: LocalMessage[]) => {
      if (!user?.userId || (typeof document !== "undefined" && document.hidden)) return;
      const unread = msgs.filter((m) => m.senderId !== user.userId && m.status < 2 && m.status >= 0);
      if (unread.length === 0) return;
      const last = unread[unread.length - 1];
      chatService.markConversationRead(chatId, last.id, unread);
      const byBucket = new Map<number, string[]>();
      for (const m of unread) {
        const b = m.bucket ?? 0;
        const list = byBucket.get(b) ?? [];
        list.push(m.id);
        byBucket.set(b, list);
      }
      for (const [bucket, ids] of byBucket.entries()) {
        wsClient.sendReadAck(chatId, bucket, ids);
      }
    },
    [chatId, user?.userId]
  );

  useEffect(() => {
    if (!chat) return;
    chatService.syncMessages(chatId, chat.kind).then((synced) => {
      markVisibleUnreadAsRead(synced);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, chat?.kind, markVisibleUnreadAsRead]);

  useEffect(() => {
    markVisibleUnreadAsRead(allMessages ?? []);
    const onFocusOrVisible = () => {
      if (!document.hidden) markVisibleUnreadAsRead(allMessages ?? []);
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [allMessages, markVisibleUnreadAsRead]);

  const lastMsgId = visibleMessages[visibleMessages.length - 1]?.id;
  useEffect(() => {
    if (feedItems.length === 0 || inChatQuery) return;
    rowVirtualizer.scrollToIndex(feedItems.length - 1, { align: "end" });
    // Row heights are estimates until measured, so the first jump can stop short of the
    // newest message. Hold the bottom until they settle, or until the user takes over.
    const el = parentRef.current;
    if (!el) return;
    const until = performance.now() + 600;
    let frame = 0;
    const stop = () => cancelAnimationFrame(frame);
    const hold = () => {
      el.scrollTop = el.scrollHeight;
      if (performance.now() < until) frame = requestAnimationFrame(hold);
    };
    frame = requestAnimationFrame(hold);
    stopHoldRef.current = stop;
    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    inputs.forEach((n) => el.addEventListener(n, stop, { passive: true }));
    return () => {
      stop();
      inputs.forEach((n) => el.removeEventListener(n, stop));
    };
  }, [lastMsgId, feedItems.length, inChatQuery, rowVirtualizer]);

  // Esc leaves selection / search (the media viewer handles its own Esc first).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (selectionMode) exitSelection();
      else if (searchOpen) closeSearch();
      else if (useChatStore.getState().replyingTo) setReplyingTo(null);
      else if (!useChatStore.getState().infoPanelOpen && !document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) {
        // §19 Esc closes the open chat panel (WhatsApp Web).
        setActiveChatId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionMode, searchOpen]);

  /** Every photo / video of this chat for the full-screen viewer (oldest first). */
  const viewerItems = useMemo(
    () =>
      buildViewerItems(visibleMessages, {
        selfId: user?.userId,
        you: t("common_you"),
        today: t("common_today"),
        yesterday: t("common_yesterday"),
        fallbackSender: chat?.kind === "direct" ? chat.title : undefined,
      }),
    [visibleMessages, user?.userId, t, chat?.kind, chat?.title]
  );

  const openViewer = (url: string, message: LocalMessage, albumIndex?: number) => {
    let idx = viewerItems.findIndex((it) =>
      albumIndex !== undefined ? it.key === `${message.id}-${albumIndex}` : it.messageId === message.id
    );
    if (idx < 0) idx = viewerItems.findIndex((it) => it.url === url);
    if (idx >= 0) setViewerIndex(idx);
  };

  const lastSentMessage = useMemo(() => {
    const list = allMessages ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if ((m.senderId === user?.userId || m.senderId === "me") && m.contentType === "text" && !m.isDeleted) return m;
    }
    return null;
  }, [allMessages, user?.userId]);

  if (!chat) {
    return (
      <div className="chat-canvas flex h-full items-center justify-center text-[14px] text-[var(--text-secondary)]">
        {t("web_chat_loading_conversation", undefined, "Loading conversation...")}
      </div>
    );
  }

  const isLockedChat = lockedChatIds.includes(chatId);
  if (isLockedChat && !unlockedThisView) {
    return (
      <div className="chat-canvas flex h-full w-full flex-col items-center justify-center p-6 text-center">
        <div className="w-full max-w-[340px] rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-6 shadow-[var(--shadow-modal)]">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--badge-primary-bg)] text-[var(--primary)]">
            <Lock className="h-6 w-6" />
          </div>
          <h3 className="text-[17px] font-semibold text-[var(--text-primary)]">
            {t("web_chat_locked_title", { name: chat.title }, "{name} is locked")}
          </h3>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            {t("web_chat_locked_body", undefined, "Enter your 4-digit passcode to unlock this chat.")}
          </p>
          <input
            type="password" autoComplete="new-password"
            inputMode="numeric"
            maxLength={6}
            value={pinInput}
            onChange={(e) => {
              const v = e.target.value;
              setPinInput(v);
              if (v === (chatLockPasscode || "0000")) {
                setUnlockedThisView(true);
                setPinInput("");
              }
            }}
            aria-label={t("web_chat_passcode", undefined, "Passcode")}
            placeholder={t("web_chat_passcode", undefined, "Passcode")}
            autoFocus
            className="mt-4 h-[46px] w-full rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 text-center text-[18px] tracking-[0.4em] outline-none focus:border-2 focus:border-[var(--primary)]"
          />
          <button
            type="button"
            onClick={() => setActiveChatId(null)}
            className="mt-3 text-[13px] font-medium text-[var(--primary)] hover:underline"
          >
            {t("web_chat_back_to_conversations", undefined, "Back to conversations")}
          </button>
        </div>
      </div>
    );
  }

  const isGroup = chat.kind === "group";
  const typingMap = typingUsers[chat.id];
  const typerIds = typingMap ? Object.keys(typingMap) : [];
  const isTyping = typerIds.length > 0;
  const selectedMessages = visibleMessages.filter((m) => selectedMessageIds.includes(m.id));
  const hasSelection = selectedMessages.length > 0;
  const canForward = hasSelection && selectedMessages.every((m) => m.contentType !== "view_once");

  // Groups: POST /group-calls (joins the call already running there); 1:1: POST /calls.
  const startCall = (callType: "VOICE" | "VIDEO") => {
    const type = callType === "VIDEO" ? "video" : "audio";
    if (isGroup) void startGroupCall(chat.id, type);
    else void startOneToOneCall({ userId: chat.peerUserId || chat.id, name: chat.title, avatarUrl: chat.avatarUrl }, type);
  };

  const handleReact = async (msg: LocalMessage, emoji: string) => {
    const selfId = user?.userId || "me";
    const already = msg.reactions?.[emoji]?.includes(selfId);
    if (already) {
      await chatService.removeReaction(chatId, msg.id);
    } else {
      soundService.play("reaction", 0.5);
      await chatService.reactToMessage(chatId, msg.id, emoji);
    }
  };

  const refreshEncryption = () => {
    try {
      wsClient.send({ type: "sender_key_request", conversationId: chatId });
      showToast(t("chat_encryption_session_refreshed"));
    } catch (e) {
      showToast(t("chat_failed_to_refresh_session_e", { e: String(e) }));
    }
  };

  const deleteSelected = async (deleteFor: "me" | "everyone" = "me") => {
    setDeleteConfirmOpen(false);
    for (const m of selectedMessages) {
      await chatService.deleteMessage(chatId, m.id, deleteFor);
    }
    exitSelection();
  };
  // "Delete for everyone" only for my own, not-yet-deleted messages (like the phone).
  const canDeleteForEveryone =
    selectedMessages.length > 0 &&
    selectedMessages.every((m) => (m.senderId === user?.userId || m.senderId === "me") && !m.isDeleted && m.status >= 0);

  const lastMessage = visibleMessages[visibleMessages.length - 1];
  const lastIncomingMessage =
    lastMessage && lastMessage.senderId !== user?.userId && lastMessage.senderId !== "me" ? lastMessage : null;

  const wallStyle = chatWallpaperStyle(wallpaper);
  const ownBubble = hasOwnWallpaper && wallpaper.bubbleColor ? argbToCss(wallpaper.bubbleColor) : null;

  const subtitle = isTyping ? (
    <span className="text-[var(--online)]">
      {isGroup
        ? typerIds.length > 1
          ? `${typerIds.length} people are typing…`
          : t("chat_typing")
        : t("chat_typing")}
    </span>
  ) : isGroup ? (
    (chat.memberCount ?? 0) > 0 ? t("chat_membercount_members", { memberCount: chat.memberCount ?? 0 }) : null
  ) : chat.isPeerDeleted ? null : chat.kind === "direct" ? (
    <PresenceSubtitle peerUserId={chat.peerUserId} />
  ) : (
    chat.subtitle || null
  );

  return (
    <div
      className="flex h-full w-full flex-col bg-[var(--bg-secondary)]"
      style={ownBubble ? ({ "--bubble-out-bg": ownBubble, "--bubble-out-text": "#FFFFFF" } as React.CSSProperties) : undefined}
    >
      {/* App bar: selection / search / normal (chat_screen.dart) */}
      <header className="flex h-[56px] shrink-0 items-center gap-1 border-b border-[var(--appbar-border)] bg-[color-mix(in_srgb,var(--appbar-bg)_95%,transparent)] px-1 backdrop-blur-md">
        {selectionMode ? (
          <>
            <button aria-label={t("common_close", undefined, "Close")} type="button" onClick={exitSelection} className={appBarIconBtn}>
              <X className="h-6 w-6" />
            </button>
            <h2 className="min-w-0 flex-1 truncate px-2 text-[17px] font-semibold text-[var(--appbar-text)]">
              {hasSelection ? t("chat_selection_count", { count: selectedMessages.length }) : t("chat_selection_select")}
            </h2>
            {/* Web extras: star / copy the selected messages. */}
            <button
              type="button"
              title={t("star_action")}
              disabled={!hasSelection}
              onClick={async () => {
                const star = selectedMessages.some((m) => !m.isStarred);
                for (const m of selectedMessages) {
                  if (Boolean(m.isStarred) !== star) await chatService.starMessage(chatId, m.id, star);
                }
                exitSelection();
              }}
              className={appBarIconBtn}
            >
              <Star className="h-[21px] w-[21px]" style={{ color: hasSelection ? "var(--appbar-icons)" : "var(--text-tertiary)" }} />
            </button>
            <button
              type="button"
              title={t("chat_link_copy")}
              disabled={!hasSelection}
              onClick={() => {
                const text = selectedMessages
                  .map((m) => (m.meta?.text || m.decodedText || "").trim())
                  .filter((x) => x && !(x.startsWith("[") && x.endsWith("]")))
                  .join("\n");
                if (text) {
                  void navigator.clipboard?.writeText(text).then(() => showToast(t("chat_link_copied"))).catch(() => undefined);
                }
                exitSelection();
              }}
              className={appBarIconBtn}
            >
              <Copy className="h-[20px] w-[20px]" style={{ color: hasSelection ? "var(--appbar-icons)" : "var(--text-tertiary)" }} />
            </button>
            <button
              type="button"
              title={t("chat_action_forward")}
              disabled={!canForward}
              onClick={() => setForwardMessages(selectedMessages)}
              className={appBarIconBtn}
            >
              <ForwardIcon size={22} color={canForward ? "var(--appbar-icons)" : "var(--text-tertiary)"} />
            </button>
            <button
              type="button"
              title={t("chat_action_delete")}
              disabled={!hasSelection}
              onClick={() => setDeleteConfirmOpen(true)}
              className={appBarIconBtn}
            >
              <TrashIcon size={22} color={hasSelection ? "var(--error)" : "var(--text-tertiary)"} />
            </button>
            <span className="w-2" />
          </>
        ) : searchOpen ? (
          <>
            <button aria-label={t("common_back", undefined, "Back")} type="button" onClick={closeSearch} className={appBarIconBtn}>
              <ArrowLeft className="h-5 w-5 rtl:rotate-180" />
            </button>
            <input
              type="text"
              value={inChatQuery}
              onChange={(e) => setInChatQuery(e.target.value)}
              placeholder={t("chat_search_in_chat")}
              autoFocus
              className="min-w-0 flex-1 bg-transparent text-[16px] text-[var(--appbar-text)] outline-none placeholder:text-[var(--text-tertiary)]"
            />
            {searchMatches.length > 0 && (
              <>
                <span className="px-1 text-[13px] font-semibold tabular-nums text-[var(--text-secondary)]">
                  {t("chat_currentmatchindex1_length", {
                    currentMatchIndex1: searchMatchCursor + 1,
                    length: searchMatches.length,
                  })}
                </span>
                <button aria-label={t("web_media_previous", undefined, "Previous")} type="button" onClick={() => navigateMatch(-1)} className={appBarIconBtn}>
                  <ChevronUp className="h-6 w-6" />
                </button>
                <button aria-label={t("web_media_next", undefined, "Next")} type="button" onClick={() => navigateMatch(1)} className={appBarIconBtn}>
                  <ChevronDown className="h-6 w-6" />
                </button>
              </>
            )}
            {inChatQuery && (
              <button aria-label={t("web_a11y_clear_search", undefined, "Clear search")}
                type="button"
                onClick={() => {
                  setInChatQuery("");
                  setHighlightedId(null);
                }}
                className={appBarIconBtn}
              >
                <X className="h-5 w-5" />
              </button>
            )}
            <span className="w-2" />
          </>
        ) : (
          <>
            <button aria-label={t("common_back", undefined, "Back")} type="button" onClick={() => setActiveChatId(null)} className={appBarIconBtn}>
              <ArrowLeft className="h-5 w-5 rtl:rotate-180" />
            </button>
            <button
              type="button"
              onClick={() => setInfoPanelOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-1 text-left"
            >
              <Avatar name={chat.title} src={chat.avatarUrl} size="sm" isGroup={chat.kind !== "direct"} />
              <div className="min-w-0">
                <h2 className="truncate text-[17px] font-semibold leading-tight text-[var(--appbar-text)]">{chat.title}</h2>
                {subtitle && <p className="truncate text-[12px] text-[var(--text-secondary)]">{subtitle}</p>}
              </div>
            </button>
            {(isGroup || (chat.kind === "direct" && chat.peerUserId && !chat.isPeerDeleted)) && (
              <>
                <button type="button" onClick={() => startCall("VIDEO")} title={t("calls_action_video_call")} className={appBarIconBtn}>
                  <Video className="h-[22px] w-[22px]" />
                </button>
                <button type="button" onClick={() => startCall("VOICE")} title={t("calls_action_voice_call")} className={appBarIconBtn}>
                  <Phone className="h-[21px] w-[21px]" />
                </button>
              </>
            )}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button aria-label={t("web_a11y_more_options", undefined, "More options")} type="button" className={appBarIconBtn}>
                  <MoreVertical className="h-[22px] w-[22px]" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={4}
                  className="z-50 min-w-[210px] rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] p-1 text-[15px] text-[var(--text-primary)] shadow-[var(--shadow-modal)]"
                >
                  <DropdownMenu.Item onSelect={() => setSearchOpen(true)} className={menuItem}>
                    <SearchIcon className="h-[18px] w-[18px]" />
                    {t("chat_action_search")}
                  </DropdownMenu.Item>
                  {/* Web: the rest of the spec's ⋮ items (the phone keeps them in chat info). */}
                  <DropdownMenu.Item onSelect={() => openInfoAt({ name: "media" })} className={menuItem}>
                    <Images className="h-[18px] w-[18px]" />
                    {t("group_media_links_docs")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => setSelectionMode(true)} className={menuItem}>
                    <CheckSquare className="h-[18px] w-[18px]" />
                    {t("chat_selection_select")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => setMenuSheet("mute")} className={menuItem}>
                    <BellOff className="h-[18px] w-[18px]" />
                    {chat.isMuted ? t("mute_unmute") : t("chat_action_mute")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => setMenuSheet("disappear")} className={menuItem}>
                    <Timer className="h-[18px] w-[18px]" />
                    {t("disappear_title")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => openInfoAt({ name: "theme" })} className={menuItem}>
                    <Palette className="h-[18px] w-[18px]" />
                    {t("group_chat_theme")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => setMenuSheet("lock")} className={menuItem}>
                    <Lock className="h-[18px] w-[18px]" />
                    {t("chat_action_lock")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => void toggleFavourite(t, chat)} className={menuItem}>
                    <Heart className="h-[18px] w-[18px]" />
                    {chat.isFavourite ? t("fav_remove_row") : t("group_add_to_favourites")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => setMenuSheet("list")} className={menuItem}>
                    <ListPlus className="h-[18px] w-[18px]" />
                    {t("chat_action_add_to_list")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => void exportChat(chat, t("common_you"))} className={menuItem}>
                    <FileDown className="h-[18px] w-[18px]" />
                    {t("chat_action_export")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={refreshEncryption} className={menuItem}>
                    <RefreshCw className="h-[18px] w-[18px]" />
                    {t("chat_refresh_encryption")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => setSafetyOpen(true)} className={menuItem}>
                    <ShieldCheck className="h-[18px] w-[18px]" />
                    {t("chat_verify_safety_number")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => setClearOpen(true)} className={cn(menuItem, "text-[var(--error)]")}>
                    <Trash2 className="h-[18px] w-[18px]" />
                    {t("chat_clear_chat")}
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            <span className="w-1" />
          </>
        )}
      </header>
      {isGroup && <GroupCallJoinBar conversationId={chat.id} />}

      {/* Message feed over the chat wallpaper (ChatWallpaperBackground) */}
      <div
        className="relative min-h-0 flex-1"
        onDragOver={(e) => {
          if (!Array.from(e.dataTransfer.types).includes("Files")) return;
          e.preventDefault();
          if (!dropActive) setDropActive(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropActive(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files?.length) return;
          e.preventDefault();
          setDropActive(false);
          window.dispatchEvent(
            new CustomEvent("indoo:chat-files", { detail: { chatId, files: Array.from(e.dataTransfer.files) } })
          );
        }}
      >
        {dropActive && (
          <div className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-[16px] border-2 border-dashed border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)]">
            <span className="rounded-[16px] bg-[var(--bg-secondary)] px-4 py-2 text-[13px] font-semibold text-[var(--primary)] shadow-md">
              {t("web_composer_drop_to_send", undefined, "Drop photos, videos, or documents to send")}
            </span>
          </div>
        )}
        <div className={cn("absolute inset-0", !wallStyle && "chat-canvas")} style={wallStyle} />
        {wallpaper.dimAmount > 0 && (
          <div className="pointer-events-none absolute inset-0 bg-black" style={{ opacity: wallpaper.dimAmount }} />
        )}
        <div
          ref={parentRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            setShowScrollBottom(el.scrollHeight - el.scrollTop - el.clientHeight > 240);
          }}
          className="absolute inset-0 overflow-y-auto pb-4 pt-4"
        >
          <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, width: "100%", position: "relative" }}>
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const item = feedItems[virtualRow.index];
              const rowStyle = {
                position: "absolute" as const,
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${virtualRow.start}px)`,
              };
              if (item.type === "e2e") {
                return (
                  <div key={item.id} data-index={virtualRow.index} ref={rowVirtualizer.measureElement} style={rowStyle} className="flex justify-center px-8 pb-6 pt-3">
                    <div className="flex max-w-[460px] items-center gap-2 rounded-[12px] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] px-3 py-2">
                      <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                      <span className="text-center text-[12px] text-[var(--text-tertiary)]">{t("chat_encryption_notice")}</span>
                    </div>
                  </div>
                );
              }
              if (item.type === "date") {
                return (
                  <div key={item.id} data-index={virtualRow.index} ref={rowVirtualizer.measureElement} style={rowStyle} className="flex justify-center py-3">
                    <span className="rounded-[16px] border-[0.5px] border-[var(--appbar-border)] bg-[var(--sys-msg-bg)] px-3 py-1.5 text-[12px] font-medium text-[var(--sys-msg-text)]">
                      {item.label}
                    </span>
                  </div>
                );
              }
              const msg = item.message;
              if (msg.contentType === "system") {
                return (
                  <div key={item.id} data-index={virtualRow.index} ref={rowVirtualizer.measureElement} style={rowStyle} className="flex justify-center px-4 py-2">
                    <span className="rounded-[16px] border-[0.5px] border-[var(--appbar-border)] bg-[var(--sys-msg-bg)] px-3 py-1 text-[12px] text-[var(--sys-msg-text)]">
                      {msg.decodedText}
                    </span>
                  </div>
                );
              }
              const isOwn = msg.senderId === user?.userId || msg.senderId === "me";
              return (
                <div key={item.id} data-index={virtualRow.index} ref={rowVirtualizer.measureElement} style={rowStyle}>
                  <div
                    className="transition-colors duration-400"
                    style={{
                      background: msg.id === highlightedId ? "color-mix(in srgb, var(--primary) 18%, transparent)" : "transparent",
                    }}
                  >
                    <MessageBubble
                      message={msg}
                      isOwn={isOwn}
                      sameSenderAsPrev={item.sameSenderAsPrev}
                      showSenderName={isGroup && !item.sameSenderAsPrev}
                      selectionMode={selectionMode}
                      selected={selectedMessageIds.includes(msg.id)}
                      onToggleSelect={(m) => toggleSelectedMessage(m.id)}
                      onStartSelectMode={(m) => {
                        setSelectionMode(true);
                        if (!selectedMessageIds.includes(m.id)) toggleSelectedMessage(m.id);
                      }}
                      onJumpToReply={jumpAndFlash}
                      onReply={(m) => setReplyingTo(m)}
                      onReact={handleReact}
                      onStar={(m) => chatService.starMessage(chatId, m.id, !m.isStarred)}
                      onMessageInfo={(m) => setInfoMessage(m)}
                      onReport={(m) =>
                        setReportTarget({
                          scope: "message",
                          conversationId: chatId,
                          messageId: m.id,
                          title: t("chat_message"),
                          senderId: m.senderId !== user?.userId ? m.senderId : undefined,
                          evidenceText: m.decodedText || undefined,
                        })
                      }
                      onPreviewImage={(url, m, albumIndex) => {
                        if (!selectionMode) openViewer(url, m, albumIndex);
                      }}
                      onOpenLocation={(m) => setLiveLocationViewer(m)}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* typing_bubble.dart */}
          {isTyping && (
            <div className="px-4 py-1.5">
              <div className="bubble in inline-flex items-center gap-1.5 px-3.5 py-2.5">
                <span className="h-2 w-2 animate-bounce rounded-full bg-[var(--text-tertiary)] [animation-delay:0ms]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-[var(--text-tertiary)] [animation-delay:150ms]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-[var(--text-tertiary)] [animation-delay:300ms]" />
              </div>
            </div>
          )}
        </div>

        {showScrollBottom && (
          <button
            type="button"
            onClick={() => {
              if (feedItems.length > 0) rowVirtualizer.scrollToIndex(feedItems.length - 1, { align: "end" });
            }}
            aria-label={t("web_a11y_scroll_down", undefined, "Scroll to latest")}
            className="absolute bottom-4 right-4 z-20 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--appbar-border)] bg-[var(--bg-secondary)] text-[var(--text-primary)] shadow-[var(--shadow-modal)] transition hover:bg-[var(--chatlist-active)]"
          >
            <ArrowDown className="h-4 w-4" />
            {(chat.unreadCount ?? 0) > 0 && (
              <span className="absolute -right-1 -top-2 rounded-full bg-[var(--unread-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--unread-text)]">
                {chat.unreadCount}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Composer, or the selection bottom bar (_SelectionBottomBar) */}
      {selectionMode ? (
        <div className="flex shrink-0 gap-3 border-t border-[var(--appbar-border)] bg-[color-mix(in_srgb,var(--appbar-bg)_95%,transparent)] px-4 py-3 backdrop-blur-md">
          <button
            type="button"
            disabled={!canForward}
            onClick={() => setForwardMessages(selectedMessages)}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-[var(--appbar-border)] text-[15px] font-medium text-[var(--primary)] disabled:opacity-40"
          >
            <ForwardIcon size={20} color="currentColor" />
            {t("chat_action_forward")}
          </button>
          <button
            type="button"
            disabled={!hasSelection}
            onClick={() => setDeleteConfirmOpen(true)}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--error-fill)] text-[15px] font-medium text-white disabled:bg-[color-mix(in_srgb,var(--error)_30%,transparent)]"
          >
            <TrashIcon size={20} color="currentColor" />
            {t("chat_action_delete")}
          </button>
        </div>
      ) : (
        <MessageComposer
          chatId={chatId}
          chatKind={chat.kind}
          lastIncomingMessage={lastIncomingMessage}
          lastSentMessage={lastSentMessage}
          lockReason={
            chat.isOfficial
              ? t("official_only_indoochat_can_send")
              : chat.isPeerDeleted
              ? t("chat_account_deleted")
              : chat.kind === "channel" && !chat.isAdmin
                ? t("chat_only_admins_can_send")
                : isGroup && groupSendLock === "notParticipant"
                  ? t("chat_no_longer_participant")
                  : isGroup && groupSendLock === "adminsOnly"
                    ? t("chat_only_admins_can_send")
                    : null
          }
        />
      )}

      <ForwardModal
        sourceChatId={chatId}
        messages={forwardMessages}
        onClose={() => setForwardMessages(null)}
        onDone={(ids) => {
          setForwardMessages(null);
          showToast(t("chat_forward_success", { count: ids.length }));
          exitSelection();
        }}
      />

      {/* _deleteSelected confirm */}
      <Dialog.Root open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[88vw] max-w-[340px] -translate-x-1/2 -translate-y-1/2 rounded-[24px] bg-[var(--bg-primary)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none">
            <Dialog.Title className="text-[20px] font-semibold">{t("chat_delete_selected_title")}</Dialog.Title>
            <Dialog.Description className="mt-3 text-[14px] text-[var(--text-secondary)]">
              {t("chat_delete_selected_body", { count: selectedMessages.length })}
            </Dialog.Description>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteConfirmOpen(false)} className="rounded-full px-3 py-2 text-[14px] font-medium text-[var(--primary)]">
                {t("common_cancel")}
              </button>
              {canDeleteForEveryone && (
                <button type="button" onClick={() => void deleteSelected("everyone")} className="rounded-full px-3 py-2 text-[14px] font-medium text-[var(--error)]">
                  {t("groups_delete_for_everyone")}
                </button>
              )}
              <button type="button" onClick={() => void deleteSelected("me")} className="rounded-full px-3 py-2 text-[14px] font-medium text-[var(--error)]">
                {t("chat_action_delete")}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <SafetyNumberDialog open={safetyOpen} onClose={() => setSafetyOpen(false)} userId={chat.peerUserId || chatId} userName={chat.title} />
      <ClearChatDialog chatId={chatId} open={clearOpen} onClose={() => setClearOpen(false)} />
      <MuteSheet chat={chat} open={menuSheet === "mute"} onClose={() => setMenuSheet(null)} />
      <DisappearingSheet chat={chat} open={menuSheet === "disappear"} onClose={() => setMenuSheet(null)} />
      <ChatLockDialog chat={chat} open={menuSheet === "lock"} onClose={() => setMenuSheet(null)} />
      <AddToListSheet chatId={chatId} open={menuSheet === "list"} onClose={() => setMenuSheet(null)} />

      <ChatInfoDrawer
        chat={chat}
        open={infoPanelOpen}
        initialRoute={infoRoute}
        onClose={() => {
          setInfoPanelOpen(false);
          setInfoRoute(null);
        }}
        onOpenSearch={() => setSearchOpen(true)}
        onShowInChat={(id) => setTimeout(() => jumpAndFlash(id), 50)}
        onForward={(m) => setForwardMessages([m])}
      />

      <MessageInfoModal message={infoMessage} onClose={() => setInfoMessage(null)} />
      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />

      <LiveLocationViewerModal
        message={liveLocationViewer}
        isOwn={liveLocationViewer?.senderId === user?.userId || liveLocationViewer?.senderId === "me"}
        onClose={() => setLiveLocationViewer(null)}
        onStopSharing={(m) => chatService.stopLiveLocation(chatId, m.id)}
      />

      {viewerIndex !== null && viewerItems.length > 0 && (
        <MediaViewer
          items={viewerItems}
          index={viewerIndex}
          onClose={() => setViewerIndex(null)}
          onForward={(it) => {
            const m = visibleMessages.find((x) => x.id === it.messageId);
            setViewerIndex(null);
            if (m) setForwardMessages([m]);
          }}
          onShowInChat={(it) => {
            setViewerIndex(null);
            jumpAndFlash(it.messageId);
          }}
        />
      )}
    </div>
  );
}
