"use client";
/* eslint-disable @next/next/no-img-element -- blob: and gateway media URLs, not optimisable by next/image */

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Call, People, User, Video } from "iconsax-react";
import { PhoneCall } from "lucide-react";
import { useChatStore } from "@/store/useChatStore";
import { chatService } from "@/services/chatService";
import { useT } from "@/lib/i18n";
import { callDetail, fetchCallHistory, formatRelative, startOneToOneCall, type CallInfo } from "./callApi";
import { NewCallPicker } from "./NewCallPicker";
import { startGroupCall } from "./groupCallController";
import { useAvatarSrc } from "@/components/common/Avatar";

/**
 * Calls tab (phone: features/calls/screen/calls_screen.dart): "New call"
 * button, "Recent" list from GET /calls/history, tap the icon to call back,
 * tap the row to open the person / group.
 */
export function CallsPanel() {
  const t = useT();
  const setMissedCallBadgeCount = useChatStore((s) => s.setMissedCallBadgeCount);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const setActiveNavTab = useChatStore((s) => s.setActiveNavTab);
  const activeCall = useChatStore((s) => s.activeCall);

  const [history, setHistory] = useState<CallInfo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const load = useCallback(async () => {
    const items = await fetchCallHistory();
    setHistory(items);
    setLoaded(true);
    setMissedCallBadgeCount(
      items.filter((c) => c.direction === "incoming" && (c.status === "MISSED" || c.status === "CANCELLED")).length
    );
  }, [setMissedCallBadgeCount]);

  useEffect(() => {
    void load();
  }, [load]);

  // A call that just finished shows up in the list (phone invalidates callHistoryProvider).
  const callId = activeCall?.callId;
  useEffect(() => {
    if (callId) return;
    const id = window.setTimeout(() => void load(), 1500);
    return () => window.clearTimeout(id);
  }, [callId, load]);

  const openChat = async (c: CallInfo) => {
    if (c.isGroup) {
      if (c.conversationId) {
        setActiveChatId(c.conversationId);
        setActiveNavTab("chats");
      }
      return;
    }
    const peer = c.otherParty;
    if (!peer?.userId) return;
    try {
      const chat = await chatService.createDirectConversation(peer.userId);
      setActiveChatId(chat.id);
      setActiveNavTab("chats");
    } catch {
      // offline
    }
  };

  const callBack = (c: CallInfo) => {
    if (c.isGroup) {
      // Phone: groupCallController.start (joins the call if one is running there).
      if (c.conversationId) void startGroupCall(c.conversationId, c.type);
      return;
    }
    if (!c.otherParty) return;
    void startOneToOneCall(c.otherParty, c.type);
  };

  return (
    <aside className="flex h-full w-full flex-col border-r border-[var(--appbar-border)] bg-[var(--chatlist-bg)]">
      <header className="flex h-[64px] shrink-0 items-center justify-between bg-[var(--chatlist-bg)] px-4">
        <span className="text-[22px] font-bold text-[var(--text-primary)]">{t("calls_screen_title")}</span>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="indoo-pressable flex h-[40px] w-[40px] items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--text-primary)_5%,transparent)] text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
          title={t("calls_new_call")}
        >
          <PhoneCall className="h-[18px] w-[18px]" />
        </button>
      </header>

      <div className="px-4 py-3 text-[14px] font-semibold text-[var(--text-secondary)]">{t("calls_recent_title")}</div>

      <div className="flex-1 overflow-y-auto">
        {loaded && history.length === 0 ? (
          <div className="flex h-full items-center justify-center px-6 pb-16 text-center text-[16px] text-[var(--text-secondary)]">
            {t("calls_empty_history")}
          </div>
        ) : (
          history.map((c, idx) => <CallRow key={c.id || idx} call={c} onOpen={() => void openChat(c)} onCall={() => callBack(c)} />)
        )}
      </div>

      {pickerOpen && <NewCallPicker onClose={() => setPickerOpen(false)} />}
    </aside>
  );
}

function CallRow({ call: c, onOpen, onCall }: { call: CallInfo; onOpen: () => void; onCall: () => void }) {
  const t = useT();
  const isMissed = c.direction === "incoming" && (c.status === "MISSED" || c.status === "CANCELLED");
  const isOutgoing = c.direction === "outgoing";
  const name = c.otherParty?.name ?? "";
  const { shown, broken, onImgError } = useAvatarSrc(c.otherParty?.avatarUrl);
  const image = broken ? null : shown;
  const detail = callDetail(c);
  const color = isMissed ? "var(--error)" : "var(--primary)";
  return (
    <div className="flex items-center px-4 py-3">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-4 rounded-[12px] text-left hover:bg-[var(--chatlist-active)]"
      >
        <span className="flex h-[48px] w-[48px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--bg-secondary)]">
          {image ? (
            <img src={image} alt="" onError={onImgError} className="h-full w-full object-cover" />
          ) : c.isGroup ? (
            <People size={24} color="var(--text-tertiary)" />
          ) : (
            <User size={24} color="var(--text-tertiary)" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span
            className="block truncate text-[16px] font-semibold"
            style={{ color: isMissed ? "var(--error)" : "var(--text-primary)" }}
          >
            {name}
          </span>
          <span className="mt-1 flex items-center gap-1">
            {isOutgoing ? <ArrowRight size={14} color={color} /> : <ArrowLeft size={14} color={color} />}
            <span className="truncate text-[12px] text-[var(--text-tertiary)]">
              {[detail, formatRelative(c.createdAt)].filter(Boolean).join(" · ")}
            </span>
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={onCall}
        title={c.type === "video" ? t("calls_action_video_call") : t("calls_action_voice_call")}
        className="indoo-pressable ml-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
      >
        {c.type === "video" ? <Video size={24} color="var(--primary)" /> : <Call size={24} color="var(--primary)" />}
      </button>
    </div>
  );
}
