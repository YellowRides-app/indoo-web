import { officialService } from "@/services/officialService";
import { indooDb, purgeDisappearingMessages } from "@/db/indooDb";
import { attemptTokenRefresh } from "@/services/apiClient";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { markCallHandedOff } from "@/store/useGroupCallStore";
import { chatService } from "@/services/chatService";
import { reactionSync } from "@/services/reactionSync";
import { setUserReaction } from "@/lib/reactions";
import { applySignalToLocal, normalizeWsMessage, signalExtraOf } from "@/services/messageCodec";
import { signalService } from "@/services/signal/signalService";
import { applyControlMessage, isControlMessage } from "@/services/messageControl";
import { loadPhoneHistory } from "@/services/historySync";
import { soundService } from "@/services/soundService";
import { notifyIncomingCall, notifyMessage } from "@/components/settings/notifications";
import {
  WsBackupProgressSchema,
  WsCallAnsweredSchema,
  WsCallEndedSchema,
  WsCallIceCandidateSchema,
  WsCallIncomingSchema,
  WsCallRingingSchema,
  WsCallStateUpdateSchema,
  WsChannelUpdatePostedSchema,
  WsChatClearedSchema,
  WsConversationArchivedSchema,
  WsConversationMutedSchema,
  WsConversationPinnedSchema,
  WsDeviceUnlinkedSchema,
  WsDisappearingChangedSchema,
  WsLocationStoppedSchema,
  WsLocationUpdatedSchema,
  WsMessageCreatedPayloadSchema,
  WsMessageDeletedSchema,
  WsMessageEditedSchema,
  WsMessageReactionAddedSchema,
  WsMessageReactionRemovedSchema,
  WsMessageStatusFrameSchema,
  WsOutgoingEnvelopeSchema,
  WsPollVoteUpdatedSchema,
  WsPresenceUpdateSchema,
  WsTypingEventSchema,
} from "@/types/ws";

const WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_URL?.replace(/\/$/, "") || "ws://localhost:8080/ws";

type IceListener = (callId: string, candidateJson: string) => void;
type AnswerListener = (callId: string, sdp: string) => void;
type CallSignalListener = (callId: string, fromUserId: string, signal: unknown) => void;
type FrameListener = (type: string, frame: Record<string, unknown>) => void;
type BackupListener = (progress: { backupId: string; progressPercent: number; processedMessages: number; totalMessages: number }) => void;

class IndooWebSocketClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private expiryTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempts = 0;
  private connecting = false;
  private intentionallyClosed = false;
  private iceListeners = new Set<IceListener>();
  private answerListeners = new Set<AnswerListener>();
  private backupListeners = new Set<BackupListener>();
  private callSignalListeners = new Set<CallSignalListener>();
  private frameListeners = new Set<FrameListener>();

  /** Peer-to-peer call signalling relayed by the gateway (`call.signal`, see rtcMesh). */
  onCallSignal(cb: CallSignalListener) {
    this.callSignalListeners.add(cb);
    return () => this.callSignalListeners.delete(cb);
  }

  /** Every parsed frame by type (group calls listen for `group_call.*` here). */
  onFrame(cb: FrameListener) {
    this.frameListeners.add(cb);
    return () => this.frameListeners.delete(cb);
  }

  onIceCandidate(cb: IceListener) {
    this.iceListeners.add(cb);
    return () => this.iceListeners.delete(cb);
  }

  onCallAnswer(cb: AnswerListener) {
    this.answerListeners.add(cb);
    return () => this.answerListeners.delete(cb);
  }

  onBackupProgress(cb: BackupListener) {
    this.backupListeners.add(cb);
    return () => this.backupListeners.delete(cb);
  }

  private isJwtExpiringSoon(token: string): boolean {
    try {
      const parts = token.split(".");
      if (parts.length < 2) return false;
      const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
      if (typeof payload?.exp !== "number") return false;
      return payload.exp * 1000 - 30_000 < Date.now();
    } catch {
      return false;
    }
  }

  async connect() {
    if (typeof window === "undefined") return;
    if (!this.expiryTimer) {
      const purge = () => void purgeDisappearingMessages().catch(() => undefined);
      purge();
      this.expiryTimer = setInterval(purge, 15_000);
    }
    if (this.connecting) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const { refreshToken } = useAuthStore.getState();
    let { accessToken, deviceId } = useAuthStore.getState();
    if (!accessToken) return;

    this.connecting = true;
    try {
      if ((this.isJwtExpiringSoon(accessToken) || this.reconnectAttempts > 0) && refreshToken) {
        const refreshed = await attemptTokenRefresh();
        if (refreshed) {
          accessToken = refreshed;
        }
      }

      const freshState = useAuthStore.getState();
      accessToken = freshState.accessToken;
      deviceId = freshState.deviceId;
      if (!accessToken) {
        useChatStore.getState().setWsStatus("disconnected");
        return;
      }

      this.intentionallyClosed = false;
      useChatStore.getState().setWsStatus(this.reconnectAttempts > 0 ? "reconnecting" : "connecting");

      const wsUrl = `${WS_BASE_URL}?token=${encodeURIComponent(accessToken)}&deviceId=${encodeURIComponent(deviceId)}`;
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = async () => {
        this.reconnectAttempts = 0;
        useChatStore.getState().setWsStatus("connected");
        this.startHeartbeat();
        reactionSync.onConnected((p) => this.send(p));

        // Subscribe to online presence for known contacts
        const contacts = await indooDb.contacts.toArray();
        const userIds = contacts.map((c) => c.userId).filter(Boolean).slice(0, 50);
        if (userIds.length > 0) {
          this.send({ type: "presence_subscribe", userIds });
        }

        // Replay any offline queued messages and catch up missed frames/status ticks
        chatService.flushOutbox().catch(() => undefined);
        chatService.syncChats().catch(() => undefined);
        void loadPhoneHistory();
        const activeId = useChatStore.getState().activeChatId;
        if (activeId) {
          chatService.syncMessages(activeId).catch(() => undefined);
        }
      };

      socket.onmessage = (event) => {
        if (typeof event.data === "string") {
          this.handleRawFrame(event.data).catch((err) =>
            console.debug("WS frame parse ignored:", err)
          );
        }
      };

      socket.onclose = (ev) => {
        this.stopHeartbeat();
        this.ws = null;
        reactionSync.onDisconnected();
        if (ev.code === 4001) {
          useChatStore.getState().setSessionReplacedNotice("Session replaced on another device.");
          useAuthStore.getState().clearAuth();
          useChatStore.getState().setWsStatus("disconnected");
          return;
        }
        if (this.intentionallyClosed || !useAuthStore.getState().accessToken) {
          useChatStore.getState().setWsStatus("disconnected");
          return;
        }
        useChatStore.getState().setWsStatus("reconnecting");
        const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 15000);
        this.reconnectAttempts += 1;
        this.reconnectTimer = setTimeout(() => void this.connect(), delay);
      };

      socket.onerror = () => {
        socket.close();
      };
    } finally {
      this.connecting = false;
    }
  }

  disconnect() {
    this.intentionallyClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopHeartbeat();
    if (this.expiryTimer) clearInterval(this.expiryTimer);
    this.expiryTimer = null;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    useChatStore.getState().setWsStatus("disconnected");
  }

  send(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  sendTyping(conversationId: string, isTyping: boolean) {
    this.send({
      type: "typing",
      conversationId,
      isTyping,
    });
  }

  sendDeliveryAck(messageId: string, conversationId: string, bucket: number, senderId?: string) {
    this.send({
      type: "delivery_ack",
      messageId,
      conversationId,
      bucket,
      senderId,
      status: 1,
    });
  }

  sendReadAck(conversationId: string, bucket: number, messageIds: string[]) {
    if (messageIds.length === 0) return;
    this.send({
      type: "read_ack",
      conversationId,
      bucket,
      messageIds,
    });
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.send({ type: "ping" });
      const userId = useAuthStore.getState().user?.userId;
      if (userId) {
        this.send({ type: "presence", userId, isOnline: true });
      }
    }, 25000);
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private async handleRawFrame(raw: string) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    const type =
      (parsed.type as string | undefined) ||
      ((parsed.message_id || parsed.messageId) && typeof parsed.status === "number"
        ? "MESSAGE_STATUS"
        : undefined);
    const store = useChatStore.getState();
    const selfId = useAuthStore.getState().user?.userId;
    if (type) this.frameListeners.forEach((cb) => cb(type, parsed));

    if (type === "call.signal") {
      const callId = typeof parsed.callId === "string" ? parsed.callId : "";
      const from = typeof parsed.fromUserId === "string" ? parsed.fromUserId : "";
      if (callId && from) this.callSignalListeners.forEach((cb) => cb(callId, from, parsed.signal));
      return;
    }
    if (type?.startsWith("group_call.")) return;

    if (type === "OFFICIAL_MESSAGE") {
      const raw = (parsed.message ?? parsed.payload) as Record<string, unknown> | string | undefined;
      const msg = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (msg && typeof msg === "object") officialService.addLive(msg as Record<string, unknown>);
      return;
    }

    if (type === "message") {
      // Unwrap OutgoingMessage { type: "message", payload: JSON string }
      const envelope = WsOutgoingEnvelopeSchema.safeParse(parsed);
      const inner = envelope.success ? JSON.parse(envelope.data.payload) : parsed;
      const msgCheck = WsMessageCreatedPayloadSchema.safeParse(inner);
      if (msgCheck.success) {
        const localMsg = await applySignalToLocal(normalizeWsMessage(msgCheck.data), signalExtraOf(inner));

        if (isControlMessage(localMsg)) {
          await applyControlMessage(localMsg);
          if (localMsg.senderId !== selfId) {
            this.sendDeliveryAck(localMsg.id, localMsg.conversationId, localMsg.bucket, localMsg.senderId);
          }
          return;
        }

        // Deduplicate any optimistic clientMessageId row
        if (localMsg.clientMessageId && localMsg.clientMessageId !== localMsg.id) {
          await indooDb.messages.delete(localMsg.clientMessageId);
          await indooDb.pendingOutbox.delete(localMsg.clientMessageId);
        }

        const existing = await indooDb.messages.get(localMsg.id);
        const isCurrentOpen =
          store.activeNavTab === "chats" &&
          !store.activeCommunityId &&
          store.activeChatId === localMsg.conversationId;
        const isTabVisible = typeof document === "undefined" || !document.hidden;
        const isActivelyViewing = isCurrentOpen && isTabVisible;
        const isIncoming = localMsg.senderId !== selfId;
        if (isIncoming) {
          store.setTyping(localMsg.conversationId, localMsg.senderId, false);
        }
        const targetStatus =
          isIncoming && isActivelyViewing
            ? 2
            : existing
              ? Math.max(existing.status, localMsg.status)
              : localMsg.status;

        await indooDb.messages.put({
          ...localMsg,
          createdAt: existing?.createdAt ?? localMsg.createdAt,
          status: targetStatus,
        });

        const chat = await indooDb.chats.get(localMsg.conversationId);
        if (chat) {
          await indooDb.chats.update(chat.id, {
            lastMessagePreview: localMsg.decodedText,
            lastMessageAt: existing?.createdAt ?? localMsg.createdAt,
            lastMessageSenderId: localMsg.senderId,
            unreadCount: isActivelyViewing || !isIncoming ? 0 : existing ? chat.unreadCount : (chat.unreadCount ?? 0) + 1,
            updatedAt: Date.now(),
          });
        } else {
          chatService.syncChats().catch(() => undefined);
        }

        if (isIncoming && !existing) {
          soundService.play(isCurrentOpen && isTabVisible ? "message_received" : "notification");
          // Spec §18: desktop notification while the tab is in the background, following
          // Alerts & Pulse (push on/off, preview, tone) and the chat's mute.
          // The text was decrypted locally, so the preview never leaves this browser.
          notifyMessage({
            conversationId: localMsg.conversationId,
            title: chat?.title,
            text: localMsg.decodedText,
            avatarUrl: chat?.avatarUrl,
            chat,
            onClick: () => useChatStore.getState().setActiveChatId(localMsg.conversationId),
          });
          this.sendDeliveryAck(localMsg.id, localMsg.conversationId, localMsg.bucket, localMsg.senderId);
          if (isCurrentOpen && isTabVisible) {
            this.sendReadAck(localMsg.conversationId, localMsg.bucket, [localMsg.id]);
          }
        }
        await reactionSync.onMessagesStored().catch(() => undefined);
      }
      return;
    }

    if (type === "typing") {
      const ev = WsTypingEventSchema.safeParse(parsed);
      if (ev.success) {
        const sender = ev.data.userId || "peer";
        store.setTyping(ev.data.conversationId, sender, ev.data.isTyping);
        if (ev.data.isTyping) {
          setTimeout(() => {
            useChatStore.getState().setTyping(ev.data.conversationId, sender, false);
          }, 5000);
        }
      }
      return;
    }

    if (type === "MESSAGE_STATUS") {
      const normalizedStatus = parsed.type ? parsed : { ...parsed, type: "MESSAGE_STATUS" };
      const st = WsMessageStatusFrameSchema.safeParse(normalizedStatus);
      if (st.success) {
        const msgId = st.data.messageId || st.data.message_id;
        if (msgId) {
          const applyStatus = async () => {
            const existing = (await indooDb.messages.get(msgId)) ??
              (st.data.client_message_id ? await indooDb.messages.get(st.data.client_message_id) : undefined);
            if (!existing) return false;
            if (st.data.status === 0 && st.data.disappearingAt !== undefined) {
              await indooDb.messages.update(existing.id, { disappearingAt: st.data.disappearingAt });
            }
            if (st.data.status > existing.status) {
              await indooDb.messages.update(existing.id, { status: st.data.status });
            }
            return true;
          };
          const applied = await applyStatus();
          if (!applied) {
            setTimeout(() => {
              void applyStatus().then((ok) => {
                if (!ok) {
                  setTimeout(() => void applyStatus(), 500);
                }
              });
            }, 150);
          }
        }
      }
      return;
    }

    if (type === "presence") {
      // Phone parses `payload` (sometimes a JSON string); older frames are flat.
      const rawPayload = (parsed as { payload?: unknown }).payload;
      const presenceFrame =
        typeof rawPayload === "string"
          ? { type: "presence", ...JSON.parse(rawPayload) }
          : rawPayload && typeof rawPayload === "object"
            ? { type: "presence", ...(rawPayload as object) }
            : parsed;
      const pr = WsPresenceUpdateSchema.safeParse(presenceFrame);
      if (pr.success) {
        store.setUserPresence(pr.data.userId, pr.data.isOnline, pr.data.lastSeen);
        await indooDb.contacts.update(pr.data.userId, { isOnline: pr.data.isOnline });
      }
      return;
    }

    // Reliable reaction sync frames (REACTION_STORED / REACTION_SYNC_DONE / REACTION_ACK / MESSAGE_REACTION).
    if (
      type === "MESSAGE_REACTION" ||
      type === "message_reaction" ||
      type === "REACTION_STORED" ||
      type === "REACTION_SYNC_DONE" ||
      (type === "ERROR" && parsed.code === "UNKNOWN_TYPE")
    ) {
      const rawP = parsed.payload;
      let p: Record<string, unknown> = parsed;
      if (typeof rawP === "string") {
        try {
          p = JSON.parse(rawP) as Record<string, unknown>;
        } catch {
          p = parsed;
        }
      } else if (rawP && typeof rawP === "object") {
        p = rawP as Record<string, unknown>;
      }
      const handled = await reactionSync.onFrame(type, parsed, p);
      if (handled) return;
    }

    if (type === "message.reaction.added") {
      const r = WsMessageReactionAddedSchema.safeParse(parsed);
      if (r.success) {
        const msg = await indooDb.messages.get(r.data.messageId);
        if (msg) {
          await indooDb.messages.update(msg.id, {
            reactions: setUserReaction(msg.reactions, r.data.userId, r.data.emoji),
          });
        }
      }
      return;
    }

    if (type === "message.reaction.removed") {
      const r = WsMessageReactionRemovedSchema.safeParse(parsed);
      if (r.success) {
        const msg = await indooDb.messages.get(r.data.messageId);
        if (msg?.reactions) {
          const next: Record<string, string[]> = {};
          for (const [emoji, users] of Object.entries(msg.reactions)) {
            const filtered = users.filter((u) => u !== r.data.userId);
            if (filtered.length > 0) next[emoji] = filtered;
          }
          await indooDb.messages.update(msg.id, { reactions: next });
        }
      }
      return;
    }

    if (type === "message.deleted") {
      const d = WsMessageDeletedSchema.safeParse(parsed);
      if (d.success) {
        if (d.data.deletedForEveryone) {
          await indooDb.messages.update(d.data.messageId, {
            isDeleted: true,
            decodedText: "This message was deleted",
          });
        } else {
          await indooDb.messages.delete(d.data.messageId);
        }
      }
      return;
    }

    if (type === "message.edited") {
      const e = WsMessageEditedSchema.safeParse(parsed);
      if (e.success) {
        await indooDb.messages.update(e.data.messageId, {
          editedAt: e.data.editedAt,
          isEdited: true,
        });
        chatService.syncMessages(e.data.conversationId).catch(() => undefined);
      }
      return;
    }

    if (type === "location.updated") {
      const loc = WsLocationUpdatedSchema.safeParse(parsed);
      if (loc.success) {
        const msg = await indooDb.messages.get(loc.data.messageId);
        if (msg?.meta) {
          await indooDb.messages.update(msg.id, {
            meta: {
              ...msg.meta,
              latitude: loc.data.latitude,
              longitude: loc.data.longitude,
            },
          });
        }
      }
      return;
    }

    if (type === "location.sharing.stopped") {
      const loc = WsLocationStoppedSchema.safeParse(parsed);
      if (loc.success) {
        const msg = await indooDb.messages.get(loc.data.messageId);
        if (msg?.meta) {
          await indooDb.messages.update(msg.id, {
            meta: { ...msg.meta, isLive: false, liveStopped: true },
          });
        }
      }
      return;
    }

    if (type === "conversation.pinned") {
      const c = WsConversationPinnedSchema.safeParse(parsed);
      if (c.success) await indooDb.chats.update(c.data.conversationId, { isPinned: c.data.pinned });
      return;
    }

    if (type === "conversation.archived") {
      const c = WsConversationArchivedSchema.safeParse(parsed);
      if (c.success) await indooDb.chats.update(c.data.conversationId, { isArchived: c.data.archived });
      return;
    }

    if (type === "conversation.muted") {
      const c = WsConversationMutedSchema.safeParse(parsed);
      if (c.success) await indooDb.chats.update(c.data.conversationId, { isMuted: c.data.muted });
      return;
    }

    if (type === "chat.cleared") {
      const c = WsChatClearedSchema.safeParse(parsed);
      if (c.success) {
        await indooDb.messages.where("conversationId").equals(c.data.conversationId).delete();
      }
      return;
    }

    if (type === "backup.progress") {
      const b = WsBackupProgressSchema.safeParse(parsed);
      if (b.success) {
        this.backupListeners.forEach((cb) => cb(b.data));
      }
      return;
    }

    if (type === "device.unlinked") {
      const d = WsDeviceUnlinkedSchema.safeParse(parsed);
      if (d.success && d.data.deviceId === useAuthStore.getState().deviceId) {
        useAuthStore.getState().clearAuth();
      }
      return;
    }

    if (type === "call.ringing") {
      const c = WsCallRingingSchema.safeParse(parsed);
      // Already in another call here: don't replace it (the backend answers the caller with busy).
      if (c.success && store.activeCall && store.activeCall.callId !== c.data.callId) return;
      if (c.success) {
        store.setActiveCall({
          callId: c.data.callId,
          peerId: c.data.callerId,
          peerName: c.data.callerName,
          peerAvatarUrl: c.data.callerAvatarUrl,
          callType: c.data.callType.toUpperCase() === "VIDEO" ? "VIDEO" : "VOICE",
          direction: "incoming",
          status: "ringing",
          authToken: c.data.authToken,
          // No SFU behind this call: media goes peer to peer (rtcMesh). Otherwise LiveKit,
          // joined with the URL + token from POST /calls/{id}/accept (like the phone).
          transport: c.data.authToken === "webrtc" ? "mesh" : "livekit",
        });
        notifyIncomingCall({
          callId: c.data.callId,
          name: c.data.callerName,
          video: c.data.callType.toUpperCase() === "VIDEO",
          avatarUrl: c.data.callerAvatarUrl,
        });
      }
      return;
    }

    if (type === "CALL_INCOMING") {
      const c = WsCallIncomingSchema.safeParse(parsed);
      if (c.success) {
        const contact = await indooDb.contacts.get(c.data.callerId);
        store.setActiveCall({
          callId: c.data.callId,
          peerId: c.data.callerId,
          peerName: contact?.displayName || "Incoming Caller",
          peerAvatarUrl: contact?.avatarUrl,
          callType: c.data.callType.toUpperCase() === "VIDEO" ? "VIDEO" : "VOICE",
          direction: "incoming",
          status: "ringing",
          remoteSdp: c.data.sdp,
        });
        notifyIncomingCall({
          callId: c.data.callId,
          name: contact?.displayName,
          video: c.data.callType.toUpperCase() === "VIDEO",
          avatarUrl: contact?.avatarUrl,
        });
      }
      return;
    }

    if (type === "CALL_ANSWERED") {
      const c = WsCallAnsweredSchema.safeParse(parsed);
      if (c.success) {
        store.updateActiveCall({ status: "active", startedAt: Date.now() });
        this.answerListeners.forEach((cb) => cb(c.data.callId, c.data.sdp));
      }
      return;
    }

    if (type === "CALL_ICE_CANDIDATE") {
      const c = WsCallIceCandidateSchema.safeParse(parsed);
      if (c.success) {
        this.iceListeners.forEach((cb) => cb(c.data.callId, c.data.candidate));
      }
      return;
    }

    if (type === "CALL_ENDED" || type === "call.state_update") {
      const c1 = WsCallEndedSchema.safeParse(parsed);
      const c2 = WsCallStateUpdateSchema.safeParse(parsed);
        if (c1.success) {
        store.setActiveCall(null);
      } else if (c2.success) {
        const current = store.activeCall;
        if (current && current.callId !== c2.data.callId) return;
        if (["ENDED", "MISSED", "DECLINED", "BUSY", "FAILED"].includes(c2.data.status.toUpperCase())) {
          // "upgraded": the other side added people — the group call's ring takes over silently.
          if (c2.data.endReason === "upgraded" && current) markCallHandedOff(current.callId, current.cameraOn ?? current.callType === "VIDEO");
          store.setActiveCall(null);
        } else if (["ACTIVE", "ACCEPTED"].includes(c2.data.status.toUpperCase())) {
          store.updateActiveCall({ status: "active", startedAt: Date.now() });
        }
      }
      return;
    }

    if (type === "poll.vote.updated") {
      const pv = WsPollVoteUpdatedSchema.safeParse(parsed);
      if (pv.success) {
        store.bumpPollVersion(pv.data.pollId);
      }
      return;
    }

    if (type === "conversation.disappearing.changed") {
      const dm = WsDisappearingChangedSchema.safeParse(parsed);
      if (dm.success) {
        await indooDb.chats.update(dm.data.conversationId, {
          disappearingTtl: dm.data.ttlSeconds ?? 0,
        });
      }
      return;
    }

    if (type === "channel.update.posted") {
      const cu = WsChannelUpdatePostedSchema.safeParse(parsed);
      if (cu.success) {
        const chId = cu.data.channelId || cu.data.conversationId;
        if (chId) {
          chatService.syncMessages(chId, "channel").catch(() => undefined);
        }
      }
      return;
    }

    if (type === "pong") {
      return;
    }

    if (type === "session_replaced") {
      store.setSessionReplacedNotice("Session replaced by another device.");
      useAuthStore.getState().clearAuth();
      this.disconnect();
      return;
    }

    if (type === "tos") {
      store.setTosNotice({
        version: typeof parsed.version === "string" ? parsed.version : undefined,
        title: typeof parsed.title === "string" ? parsed.title : "Terms of Service Updated",
        message:
          typeof parsed.message === "string"
            ? parsed.message
            : "We have updated our Terms of Service and Privacy Policy. Review and accept to continue.",
      });
      return;
    }

    if (
      type === "group_added" ||
      type === "group_removed" ||
      type === "group_deleted" ||
      type === "group_event" ||
      type === "group_members_changed"
    ) {
      if (type === "group_members_changed") {
        const ev = (innerPayload(parsed) ?? parsed) as { conversationId?: string };
        if (ev.conversationId) await signalService.rotateGroupKey(ev.conversationId).catch(() => undefined);
      }
      chatService.syncChats().catch(() => undefined);
      const gid = (parsed.groupId || parsed.conversationId) as string | undefined;
      if (gid && store.activeChatId === gid) {
        chatService.syncMessages(gid, "group").catch(() => undefined);
      }
      return;
    }

    // Old messages from my phone, sent once after this browser was linked.
    if (type === "device_sync") {
      const p = innerPayload(parsed);
      if (typeof p?.messageId !== "string" || typeof p.ciphertext !== "string") return;
      if (await signalService.takeDeviceSync(p.messageId, p.ciphertext)) {
        this.sendDeliveryAck(p.messageId, "", 0);
        await loadPhoneHistory();
      }
      return;
    }

    if (type === "sender_key_distribution" || type === "SENDER_KEY_DISTRIBUTION") {
      const frame = (innerPayload(parsed) ?? parsed) as Parameters<typeof signalService.handleSenderKeyDistribution>[0];
      const groupId = await signalService.handleSenderKeyDistribution(frame).catch(() => null);
      if (groupId) await redecryptGroup(groupId);
      return;
    }

    if (type === "sender_key_request") {
      const req = innerPayload(parsed) ?? parsed;
      await signalService
        .handleSenderKeyRequest(req as Parameters<typeof signalService.handleSenderKeyRequest>[0])
        .catch(() => undefined);
      return;
    }

    if (type === "undecryptable") {
      const cid = (parsed.conversationId || parsed.groupId) as string | undefined;
      const mid = (parsed.messageId || parsed.id) as string | undefined;
      if (type === "undecryptable" && mid && cid) {
        await indooDb.messages.put({
          id: mid,
          clientMessageId: mid,
          conversationId: cid,
          senderId: (parsed.senderId as string) || "peer",
          ciphertext: "",
          decodedText: "Waiting for this message... Encryption session needed.",
          contentType: "undecryptable",
          meta: { kind: "undecryptable" },
          messageType: 1,
          status: 1,
          bucket: 0,
          createdAt: Date.now(),
        });
      }
    }
  }
}

export const wsClient = new IndooWebSocketClient();

/** The JSON object inside an OutgoingMessage {type, payload: "<json>"} frame. */
function innerPayload(parsed: Record<string, unknown>): Record<string, unknown> | null {
  const p = parsed.payload;
  if (typeof p === "string") {
    try {
      const o = JSON.parse(p);
      return o && typeof o === "object" ? (o as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return p && typeof p === "object" ? (p as Record<string, unknown>) : null;
}

/** A Sender Key arrived: read the group's messages that were waiting for it. */
async function redecryptGroup(groupId: string) {
  const waiting = await indooDb.messages
    .where("conversationId")
    .equals(groupId)
    .filter((m) => m.contentType === "undecryptable" && Boolean(m.ciphertext))
    .toArray();
  for (const m of waiting) {
    const next = await applySignalToLocal(m, {});
    if (isControlMessage(next)) {
      await indooDb.messages.delete(m.id);
      await applyControlMessage(next);
    } else if (next.contentType !== "undecryptable") await indooDb.messages.put(next);
  }
  const chat = await indooDb.chats.get(groupId);
  const last = (await indooDb.messages.where("conversationId").equals(groupId).sortBy("createdAt")).pop();
  if (chat && last && last.contentType !== "undecryptable") {
    await indooDb.chats.update(groupId, { lastMessagePreview: last.decodedText });
  }
}
