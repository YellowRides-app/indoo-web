"use client";
/* eslint-disable @next/next/no-img-element -- blob: and gateway media URLs, not optimisable by next/image */

import { useCallback, useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ArrowRight, Call, People, User, Video } from "iconsax-react";
import { Check, Copy, Link2, Phone, PhoneCall, RefreshCw, Video as VideoIcon, X } from "lucide-react";
import { useChatStore } from "@/store/useChatStore";
import { chatService } from "@/services/chatService";
import { apiRequest, isDevLocalSession } from "@/services/apiClient";
import { useT } from "@/lib/i18n";
import { generateUuid } from "@/lib/utils";
import { PromptDialog } from "@/components/common/Dialogs";
import {
  callDetail,
  fetchCallHistory,
  formatRelative,
  isMeshJoin,
  livekitUrlOf,
  startOneToOneCall,
  type CallInfo,
  type CallMediaType,
} from "./callApi";
import { NewCallPicker } from "./NewCallPicker";
import { startGroupCall } from "./groupCallController";
import { useAvatarSrc } from "@/components/common/Avatar";

function randomCallCode(): string {
  return generateUuid().replace(/-/g, "").slice(0, 10);
}

function parseCallLinkInput(raw: string): { token: string; type: CallMediaType } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let token = trimmed;
  let type: CallMediaType = "video";

  try {
    const normalized = trimmed.startsWith("indoochat://")
      ? trimmed.replace(/^indoochat:\/\//i, "https://www.indoochat.com/")
      : trimmed.startsWith("http")
        ? trimmed
        : `https://www.indoochat.com/${trimmed.replace(/^\/+/, "")}`;
    const url = new URL(normalized);
    const qType = url.searchParams.get("type")?.toLowerCase();
    if (qType === "voice" || qType === "audio") type = "audio";
    const segs = url.pathname.split("/").filter(Boolean);
    const callIdx = segs.findIndex((seg) => seg === "call" || seg === "calls");
    token = callIdx >= 0 && segs[callIdx + 1] ? segs[callIdx + 1] : segs[segs.length - 1] || trimmed;
  } catch {
    token = trimmed.split("/").filter(Boolean).pop() || trimmed;
  }

  const clean = token.replace(/[^A-Za-z0-9_-]/g, "");
  return clean.length >= 3 ? { token: clean, type } : null;
}

/**
 * Calls tab: "Create call link", "Join with link", "Recent" history, header
 * phone button, and corner Phone FAB to call any IndooChat contact.
 */
export function CallsPanel() {
  const t = useT();
  const setMissedCallBadgeCount = useChatStore((s) => s.setMissedCallBadgeCount);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const setActiveNavTab = useChatStore((s) => s.setActiveNavTab);
  const setActiveCall = useChatStore((s) => s.setActiveCall);
  const setCallMinimized = useChatStore((s) => s.setCallMinimized);
  const showToast = useChatStore((s) => s.showToast);
  const activeCall = useChatStore((s) => s.activeCall);

  const [history, setHistory] = useState<CallInfo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [createLinkOpen, setCreateLinkOpen] = useState(false);
  const [joinLinkOpen, setJoinLinkOpen] = useState(false);
  const [linkToken, setLinkToken] = useState(() => randomCallCode());
  const [linkType, setLinkType] = useState<CallMediaType>("video");
  const [copiedLink, setCopiedLink] = useState(false);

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
    const onUpdated = () => void load();
    window.addEventListener("indoo:calls-updated", onUpdated);
    return () => window.removeEventListener("indoo:calls-updated", onUpdated);
  }, [load]);

  // A call that just finished shows up in the list (phone invalidates callHistoryProvider).
  const callId = activeCall?.callId;
  useEffect(() => {
    if (callId) return;
    const id = window.setTimeout(() => void load(), 1500);
    return () => window.clearTimeout(id);
  }, [callId, load]);

  const callShareUrl = `https://www.indoochat.com/call/${linkToken}?type=${linkType === "audio" ? "voice" : "video"}`;

  const openCreateCallLink = () => {
    setLinkToken(randomCallCode());
    setLinkType("video");
    setCopiedLink(false);
    setCreateLinkOpen(true);
  };

  const copyCallLink = async () => {
    try {
      await navigator.clipboard.writeText(callShareUrl);
      setCopiedLink(true);
      showToast("Call link copied");
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showToast("Could not copy link");
    }
  };

  const joinCallByToken = async (token: string, type: CallMediaType) => {
    if (useChatStore.getState().activeCall) {
      showToast("You are already in a call");
      return;
    }
    setCallMinimized(false);
    const callType = type === "video" ? "VIDEO" : "VOICE";

    if (isDevLocalSession()) {
      setActiveCall({
        callId: `call-link-${token}`,
        peerId: `link-${token}`,
        peerName: `IndooChat Call · ${token.slice(0, 8)}`,
        callType,
        direction: "outgoing",
        status: "active",
        transport: "mesh",
      });
      return;
    }

    try {
      const res = await apiRequest<{
        call?: { id?: string };
        join?: { provider?: string; token?: string; livekitUrl?: string };
      }>(`/calls/join/${encodeURIComponent(token)}`, {
        method: "POST",
        body: { callType: type },
      });
      const id = res?.call?.id || `call-link-${token}`;
      const mesh = isMeshJoin(res?.join);
      setActiveCall({
        callId: id,
        peerId: `link-${token}`,
        peerName: `IndooChat Call · ${token.slice(0, 8)}`,
        callType,
        direction: "outgoing",
        status: "connecting",
        authToken: res?.join?.token || undefined,
        transport: mesh ? "mesh" : "livekit",
        livekitUrl: mesh ? undefined : livekitUrlOf(res?.join),
      });
    } catch {
      showToast("Could not join call link");
    }
  };

  const handleJoinSubmit = (raw: string) => {
    const parsed = parseCallLinkInput(raw);
    if (!parsed) {
      showToast("Enter a valid call link or code");
      return;
    }
    setJoinLinkOpen(false);
    void joinCallByToken(parsed.token, parsed.type);
  };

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
    if (c.otherParty?.userId?.startsWith("link-")) {
      void joinCallByToken(c.otherParty.userId.slice("link-".length), c.type);
      return;
    }
    if (!c.otherParty) return;
    void startOneToOneCall(c.otherParty, c.type);
  };

  const actionRow =
    "indoo-pressable flex w-full items-center gap-3.5 px-4 py-2.5 text-left transition hover:bg-[var(--chatlist-active)]";

  return (
    <aside className="relative flex h-full w-full flex-col border-r border-[var(--appbar-border)] bg-[var(--chatlist-bg)]">
      <header className="flex h-[64px] shrink-0 items-center justify-between border-b border-[var(--appbar-border)] bg-[var(--appbar-bg)] px-4">
        <span className="text-[22px] font-bold text-[var(--appbar-text)]">{t("calls_screen_title")}</span>
        <button
          type="button"
          aria-label="Start new call"
          title={t("calls_new_call")}
          onClick={() => setPickerOpen(true)}
          className="indoo-pressable flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)] shadow-xs transition hover:opacity-95"
        >
          <PhoneCall className="h-[18px] w-[18px]" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        {/* Call link options: Create call link & Join with link */}
        <div className="border-b border-[var(--appbar-border)]/60 pb-2">
          <button type="button" onClick={openCreateCallLink} className={actionRow}>
            <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-white">
              <Link2 className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-[var(--text-primary)]">{t("call_link_create")}</span>
              <span className="block truncate text-[12px] text-[var(--text-secondary)]">
                {t("call_link_create_desc")}
              </span>
            </span>
          </button>

          <button type="button" onClick={() => setJoinLinkOpen(true)} className={actionRow}>
            <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full bg-[var(--badge-primary-bg)] text-[var(--primary)]">
              <VideoIcon className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-[var(--text-primary)]">{t("call_link_join")}</span>
              <span className="block truncate text-[12px] text-[var(--text-secondary)]">
                {t("call_link_hint")}
              </span>
            </span>
          </button>
        </div>

        <div className="px-4 py-3 text-[14px] font-semibold text-[var(--text-secondary)]">{t("calls_recent_title")}</div>

        {loaded && history.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center text-[15px] text-[var(--text-secondary)]">
            {t("calls_empty_history")}
          </div>
        ) : (
          history.map((c, idx) => <CallRow key={c.id || idx} call={c} onOpen={() => void openChat(c)} onCall={() => callBack(c)} />)
        )}
      </div>

      {/* Create Call Link Modal */}
      <Dialog.Root open={createLinkOpen} onOpenChange={setCreateLinkOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/50" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed left-1/2 top-1/2 z-[71] w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[20px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] p-5 text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none"
          >
            <div className="flex items-center justify-between gap-2">
              <Dialog.Title className="text-[18px] font-bold">{t("call_link_create")}</Dialog.Title>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setCreateLinkOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-1.5 text-[13px] text-[var(--text-secondary)]">
              {t("call_link_waiting")}
            </p>

            {/* Call type toggle */}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setLinkType("video")}
                className={`flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-semibold transition ${
                  linkType === "video"
                    ? "border-[var(--primary)] bg-[var(--badge-primary-bg)] text-[var(--primary)]"
                    : "border-[var(--appbar-border)] text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)]"
                }`}
              >
                <VideoIcon className="h-4 w-4" />
                {t("calls_action_video_call")}
              </button>
              <button
                type="button"
                onClick={() => setLinkType("audio")}
                className={`flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-semibold transition ${
                  linkType === "audio"
                    ? "border-[var(--primary)] bg-[var(--badge-primary-bg)] text-[var(--primary)]"
                    : "border-[var(--appbar-border)] text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)]"
                }`}
              >
                <Phone className="h-4 w-4" />
                {t("calls_action_voice_call")}
              </button>
            </div>

            {/* Generated link box */}
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-[var(--appbar-border)] bg-[var(--bg-secondary)] px-3 py-2.5">
              <Link2 className="h-4 w-4 shrink-0 text-[var(--primary)]" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium select-all">{callShareUrl}</span>
            </div>

            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setLinkToken(randomCallCode());
                  setCopiedLink(false);
                  showToast(t("web_calls_new_link_created", undefined, "New call link created"));
                }}
                className="flex flex-1 items-center justify-center gap-2 rounded-full border border-[var(--appbar-border)] py-2.5 text-[14px] font-semibold hover:bg-[var(--chatlist-active)]"
              >
                <RefreshCw className="h-4 w-4" />
                {t("web_calls_new_link", undefined, "New link")}
              </button>
              <button
                type="button"
                onClick={() => void copyCallLink()}
                className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[var(--primary)] py-2.5 text-[14px] font-semibold text-white hover:opacity-95"
              >
                {copiedLink ? <Check className="h-4 w-4 text-white" /> : <Copy className="h-4 w-4" />}
                {copiedLink ? t("web_calls_copied", undefined, "Copied") : t("web_calls_copy_link", undefined, "Copy link")}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Join with Call Link Dialog */}
      <PromptDialog
        open={joinLinkOpen}
        title={t("call_link_join")}
        placeholder={t("call_link_hint")}
        okLabel={t("calls_join")}
        onSubmit={handleJoinSubmit}
        onCancel={() => setJoinLinkOpen(false)}
      />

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
