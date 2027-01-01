import { apiRequest, ApiError, isDevLocalSession } from "@/services/apiClient";
import { pushDevRelayMessage } from "@/services/devRelaySync";
import {
  getDevContactsList,
  getDevGroupInfo,
  getDevPollResults,
  voteDevPoll,
} from "@/services/devLocalData";
import {
  DEFAULT_STICKER_PACKS,
  indooDb,
  type ChatKind,
  type LocalChat,
  type LocalMessage,
  type RichMessageMeta,
} from "@/db/indooDb";
import {
  ChannelSchema,
  ChannelUpdateSchema,
  ConversationDtoSchema,
  ConversationListResponseSchema,
  GroupMemberSchema,
  GroupSchema,
  PollResultsSchema,
  RawMessageSchema,
  type Channel,
  type ConversationDto,
  type Group,
  type GroupMember,
  type PollResults,
} from "@/types/api";
import {
  applySignalToLocal,
  decodeRichPayload,
  encodeRichPayload,
  normalizeRestMessage,
  previewForMeta,
  signalExtraOf,
} from "@/services/messageCodec";
import { signalService } from "@/services/signal/signalService";
import { applyControl, applyControlMessage, isControlMessage, type MessageControl } from "@/services/messageControl";
import { useAuthStore } from "@/store/useAuthStore";
import { setUserReaction } from "@/lib/reactions";
import { generateUuid } from "@/lib/utils";
import { translate } from "@/lib/i18n";
import { z } from "zod";

function mapConversationToLocalChat(conv: ConversationDto, selfUserId: string): LocalChat {
  const isGroup = conv.type?.toUpperCase() === "GROUP";
  const selfMember = conv.members.find((m) => m.userId === selfUserId);
  const peerMember = conv.members.find((m) => m.userId !== selfUserId) ?? conv.members[0];

  const title =
    conv.name ||
    conv.title ||
    (isGroup ? "Group Chat" : peerMember?.displayName || "IndooChat User");

  let preview = conv.lastMessagePreview || "";
  // Key-exchange control payloads ({"senderId":…,"groupId":…}) are not messages.
  if (/^\s*\{.*"senderId"/s.test(preview)) preview = "";
  if (preview) {
    preview = decodeRichPayload(preview).decodedText;
  }

  const lastMessageAt = conv.lastMessageAt
    ? Date.parse(conv.lastMessageAt) || Date.now()
    : conv.createdAt
      ? Date.parse(conv.createdAt) || Date.now()
      : Date.now();

  return {
    id: conv.id,
    kind: isGroup ? "group" : "direct",
    title,
    subtitle: isGroup ? `${conv.members.length} members` : undefined,
    avatarUrl: conv.iconUrl || peerMember?.avatarThumbnailUrl || null,
    peerUserId: isGroup ? null : peerMember?.userId ?? null,
    isPeerDeleted: !isGroup && (peerMember?.isDeleted ?? false),
    lastMessagePreview: preview,
    lastMessageAt,
    lastMessageSenderId: conv.lastMessageSenderId ?? null,
    unreadCount: selfMember?.unreadCount ?? 0,
    isPinned: selfMember?.isPinned ?? false,
    isMuted: selfMember?.isMuted ?? false,
    isArchived: selfMember?.isArchived ?? false,
    disappearingTtl: conv.disappearingMessagesTtl ?? selfMember?.disappearingMessagesTtl ?? 0,
    memberCount: conv.members.length,
    updatedAt: Date.now(),
  };
}

/** Server conversation → chat row, keeping what only this browser knows. Saves the members' names too. */
async function mergeConversation(conv: ConversationDto, selfId: string): Promise<LocalChat> {
  const local = mapConversationToLocalChat(conv, selfId);
  const existing = await indooDb.chats.get(local.id);
  // Upsert peer contacts into Dexie
  for (const m of conv.members) {
    if (m.userId !== selfId) {
      await indooDb.contacts.put({
        userId: m.userId,
        displayName: m.displayName || "IndooChat User",
        avatarUrl: m.avatarThumbnailUrl ?? null,
        updatedAt: Date.now(),
      });
    }
  }
  return {
    ...existing,
    ...local,
    preferredTranslateLang: existing?.preferredTranslateLang ?? null,
  };
}

let flushOutboxPromise: Promise<void> | null = null;
const MAX_OUTBOX_RETRIES = 10;

/** Per-chat "cleared before" mark, so a re-sync does not bring cleared history back. */
const clearedKey = (chatId: string) => `indoochat-cleared-${chatId}`;
export function readClearedMark(chatId: string): { at: number; keepStarred: boolean } | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(clearedKey(chatId));
    return raw ? (JSON.parse(raw) as { at: number; keepStarred: boolean }) : null;
  } catch {
    return null;
  }
}
function writeClearedMark(chatId: string, keepStarred: boolean) {
  try {
    localStorage.setItem(clearedKey(chatId), JSON.stringify({ at: Date.now(), keepStarred }));
  } catch {}
}

/** 4xx the server will keep refusing (not 401 refresh / 408 / 409 / 429). */
function isPermanentSendError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status >= 400 &&
    err.status < 500 &&
    ![401, 408, 409, 429].includes(err.status)
  );
}
let outboxRetryTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleOutboxRetry(delayMs: number) {
  if (typeof window === "undefined" || outboxRetryTimer) return;
  outboxRetryTimer = setTimeout(() => {
    outboxRetryTimer = null;
    void chatService.flushOutbox();
  }, delayMs);
}

/** Live reaction sync via ReactionSyncController (add / remove + outbox). */
function sendReactionChange(conversationId: string, messageId: string, emoji: string, added: boolean) {
  void Promise.all([import("@/services/wsClient"), import("@/services/reactionSync")]).then(
    ([{ wsClient }, { reactionSync }]) => {
      reactionSync.queue(conversationId, messageId, emoji, added, (p) => wsClient.send(p));
    }
  );
}

/** What this browser keeps of a message it sends: a view-once photo or video leaves no link, key or caption. */
function localMeta(meta: RichMessageMeta): RichMessageMeta {
  if (meta.viewOnce) return { kind: "view_once", viewOnce: { video: meta.kind === "video", opened: false } };
  return meta.uploading ? { ...meta, uploading: false } : meta;
}

let syncChatsInFlight: Promise<LocalChat[]> | null = null;
const syncMessagesInFlight = new Map<string, Promise<LocalMessage[]>>();
const lastSyncedMessagesAt = new Map<string, number>();

export const chatService = {
  async ensureDefaultStickers(): Promise<void> {
    const count = await indooDb.savedStickers.count();
    if (count === 0) {
      await indooDb.savedStickers.bulkPut(DEFAULT_STICKER_PACKS);
    }
  },

  async syncChats(): Promise<LocalChat[]> {
    if (isDevLocalSession()) {
      return indooDb.chats.toArray();
    }
    if (syncChatsInFlight) return syncChatsInFlight;

    syncChatsInFlight = (async () => {
      const selfId = useAuthStore.getState().user?.userId || "";
      const results: LocalChat[] = [];
      const contactsToPut: Array<{ userId: string; displayName: string; avatarUrl: string | null; updatedAt: number }> = [];
      const existingChats = await indooDb.chats.toArray();
      const existingById = new Map(existingChats.map((c) => [c.id, c]));

      const [convResSettled, channelsSettled] = await Promise.allSettled([
        apiRequest("/conversations?limit=50", { method: "GET" }, ConversationListResponseSchema),
        apiRequest("/users/me/channels", { method: "GET" }, z.array(ChannelSchema)),
      ]);

      if (convResSettled.status === "fulfilled") {
        for (const conv of convResSettled.value.conversations) {
          const local = mapConversationToLocalChat(conv, selfId);
          const existing = existingById.get(local.id);
          results.push({
            ...existing,
            ...local,
            preferredTranslateLang: existing?.preferredTranslateLang ?? null,
          });
          for (const m of conv.members) {
            if (m.userId !== selfId) {
              contactsToPut.push({
                userId: m.userId,
                displayName: m.displayName || "IndooChat User",
                avatarUrl: m.avatarThumbnailUrl ?? null,
                updatedAt: Date.now(),
              });
            }
          }
        }
      } else {
        // Fallback to /chats endpoint if /conversations is unavailable
        try {
          const legacyConvs = await apiRequest<Array<{ id: string; participantIds: string[]; createdAt: string }>>(
            "/chats",
            { method: "GET" }
          );
          for (const c of legacyConvs) {
            const peerId = c.participantIds.find((id) => id !== selfId) ?? c.participantIds[0];
            const existing = existingById.get(c.id);
            results.push({
              id: c.id,
              kind: c.participantIds.length > 2 ? "group" : "direct",
              title: existing?.title || (c.participantIds.length > 2 ? "Group Chat" : `Chat ${c.id.slice(0, 6)}`),
              peerUserId: peerId ?? null,
              lastMessagePreview: existing?.lastMessagePreview || "",
              lastMessageAt: Date.parse(c.createdAt) || Date.now(),
              unreadCount: existing?.unreadCount ?? 0,
              isPinned: existing?.isPinned ?? false,
              isMuted: existing?.isMuted ?? false,
              isArchived: existing?.isArchived ?? false,
              updatedAt: Date.now(),
            });
          }
        } catch {
          // Offline — return cached Dexie chats
        }
      }

      if (channelsSettled.status === "fulfilled") {
        for (const ch of channelsSettled.value) {
          const existing = existingById.get(ch.channelId);
          results.push({
            id: ch.channelId,
            kind: "channel",
            title: ch.name,
            subtitle: `${ch.followerCount} followers`,
            avatarUrl: ch.iconUrl ?? null,
            lastMessagePreview: existing?.lastMessagePreview || "Channel updates",
            lastMessageAt: existing?.lastMessageAt || Date.now() - 1000,
            unreadCount: existing?.unreadCount ?? 0,
            isPinned: existing?.isPinned ?? false,
            isMuted: existing?.isMuted ?? false,
            isArchived: existing?.isArchived ?? false,
            memberCount: ch.followerCount,
            isAdmin: ch.isAdmin ?? false,
            isFollowing: true,
            updatedAt: Date.now(),
          });
        }
      }

      await Promise.all([
        contactsToPut.length > 0 ? indooDb.contacts.bulkPut(contactsToPut) : Promise.resolve(),
        results.length > 0 ? indooDb.chats.bulkPut(results) : Promise.resolve(),
      ]);

      return indooDb.chats.toArray();
    })().finally(() => {
      syncChatsInFlight = null;
    });

    return syncChatsInFlight;
  },

  /** The newest [max] chats, page by page (syncChats reads the first 50). Throws when offline. */
  async syncMoreChats(max: number): Promise<void> {
    const selfId = useAuthStore.getState().user?.userId || "";
    let cursor: string | null = null;
    for (let read = 0; read < max; read += 50) {
      const page: z.infer<typeof ConversationListResponseSchema> = await apiRequest(
        `/conversations?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
        { method: "GET" },
        ConversationListResponseSchema
      );
      const rows: LocalChat[] = [];
      for (const conv of page.conversations) rows.push(await mergeConversation(conv, selfId));
      await indooDb.chats.bulkPut(rows);
      cursor = page.hasMore ? page.nextCursor ?? null : null;
      if (!cursor) return;
    }
  },

  /** Forgets when each chat was read, so the next account (or sign-in) reads them again. */
  resetSyncTimes() {
    lastSyncedMessagesAt.clear();
  },

  /** [recentIsFine]: reopening a chat read a moment ago uses the saved copy. */
  async syncMessages(chatId: string, kind: ChatKind = "direct", recentIsFine = false): Promise<LocalMessage[]> {
    if (isDevLocalSession()) {
      return indooDb.messages.where("conversationId").equals(chatId).sortBy("createdAt");
    }
    const existingSync = syncMessagesInFlight.get(chatId);
    if (existingSync) return existingSync;
    const lastAt = lastSyncedMessagesAt.get(chatId) ?? 0;
    if (recentIsFine && Date.now() - lastAt < 8_000) {
      return indooDb.messages.where("conversationId").equals(chatId).sortBy("createdAt");
    }

    const job = (async () => {
      if (kind === "channel") {
      try {
        const updates = await apiRequest(
          `/channels/${encodeURIComponent(chatId)}/updates`,
          { method: "GET" },
          z.array(ChannelUpdateSchema)
        );
        const mapped: LocalMessage[] = updates.map((u) => ({
          id: u.id,
          clientMessageId: u.id,
          conversationId: chatId,
          senderId: chatId,
          ciphertext: u.text || "",
          decodedText: u.text || (u.mediaUrl ? "Media update" : ""),
          contentType: u.mediaUrl ? "image" : "text",
          meta: u.mediaUrl
            ? { kind: "image", text: u.text ?? undefined, mediaUrl: u.mediaUrl }
            : { kind: "text", text: u.text ?? "" },
          messageType: 2,
          status: 2,
          bucket: 0,
          createdAt: Date.parse(u.postedAt) || Date.now(),
        }));
        if (mapped.length > 0) {
          await indooDb.messages.bulkPut(mapped);
        }
        return mapped;
      } catch {
        return indooDb.messages.where("conversationId").equals(chatId).sortBy("createdAt");
      }
    }

    try {
      const res = await apiRequest<{ items?: unknown[]; nextCursor?: string | null }>(
        `/chats/${encodeURIComponent(chatId)}/messages?limit=50`,
        { method: "GET" }
      );
      const rawItems = Array.isArray(res) ? res : res.items ?? [];
      const normalized: LocalMessage[] = [];
      const controls: LocalMessage[] = [];
      for (const item of rawItems) {
        const parsed = RawMessageSchema.safeParse(item);
        if (parsed.success) {
          const msg = await applySignalToLocal(normalizeRestMessage(parsed.data), signalExtraOf(item));
          (isControlMessage(msg) ? controls : normalized).push(msg);
        }
      }
      if (normalized.length > 0) {
        const existingMsgs = await indooDb.messages
          .where("conversationId")
          .equals(chatId)
          .toArray();
        const existingById = new Map(existingMsgs.map((m) => [m.id, m]));
        // A message from the phone's history is saved under the sender's client id.
        const prevOf = (m: LocalMessage) => existingById.get(m.id) ?? existingById.get(m.clientMessageId);

        // Clean up confirmed optimistic IDs, outbox items, and stale duplicate pending rows
        for (const msg of normalized) {
          if (msg.clientMessageId && msg.clientMessageId !== msg.id) {
            await indooDb.messages.delete(msg.clientMessageId);
            await indooDb.pendingOutbox.delete(msg.clientMessageId);
          }
          for (const stale of existingMsgs) {
            if (
              stale.status < 0 &&
              stale.id !== msg.id &&
              stale.senderId === msg.senderId &&
              stale.decodedText === msg.decodedText &&
              Math.abs(stale.createdAt - msg.createdAt) < 300_000
            ) {
              await indooDb.messages.delete(stale.id);
              await indooDb.pendingOutbox.delete(stale.clientMessageId || stale.id);
            }
          }
        }

        // Clear chat is local (the server keeps history): skip what was cleared.
        const cleared = readClearedMark(chatId);
        const merged = normalized
          .filter(
            (msg) =>
              !cleared ||
              msg.createdAt > cleared.at ||
              (cleared.keepStarred && (msg.isStarred || prevOf(msg)?.isStarred))
          )
          .map((msg) => {
            const prev = prevOf(msg);
            if (!prev) return msg;
            // History has no reactions/stars: keep what this browser already knows.
            return {
              ...msg,
              status: Math.max(prev.status, msg.status),
              reactions: msg.reactions ?? prev.reactions,
              isStarred: msg.isStarred ?? prev.isStarred,
              isDeleted: msg.isDeleted || prev.isDeleted,
              isEdited: msg.isEdited || prev.isEdited,
              senderName: msg.senderName ?? prev.senderName,
              editedAt: msg.editedAt ?? prev.editedAt,
              disappearingAt: msg.disappearingAt ?? prev.disappearingAt,
              ...(msg.meta && prev.meta?.pinnedAt ? { meta: { ...msg.meta, pinnedAt: prev.meta.pinnedAt } } : {}),
            };
          });
        if (merged.length > 0) await indooDb.messages.bulkPut(merged);
      }
      // Oldest first: an edit after an edit must win.
      for (const c of controls.sort((a, b) => a.createdAt - b.createdAt)) {
        await indooDb.messages.delete(c.id);
        await applyControlMessage(c);
      }
      lastSyncedMessagesAt.set(chatId, Date.now());
    } catch {
      // Offline — serve directly from Dexie cache
    }

    return indooDb.messages.where("conversationId").equals(chatId).sortBy("createdAt");
    })().finally(() => {
      syncMessagesInFlight.delete(chatId);
    });

    syncMessagesInFlight.set(chatId, job);
    return job;
  },

  async createOptimisticMessage(chatId: string, meta: RichMessageMeta): Promise<string> {
    const selfId = useAuthStore.getState().user?.userId || "me";
    const clientMessageId = generateUuid();
    const now = Date.now();
    const ciphertext = encodeRichPayload(meta);
    const decodedText = previewForMeta(meta);
    const optimistic: LocalMessage = {
      id: clientMessageId,
      clientMessageId,
      conversationId: chatId,
      senderId: selfId,
      ciphertext,
      decodedText,
      contentType: meta.kind,
      meta,
      messageType: 2,
      mediaId: meta.mediaId ?? null,
      mediaKey: null,
      replyToMessageId: meta.replyTo?.id ?? null,
      status: -1,
      bucket: 0,
      createdAt: now,
    };
    await indooDb.messages.put(optimistic);
    await indooDb.chats.update(chatId, {
      lastMessagePreview: decodedText,
      lastMessageAt: now,
      lastMessageSenderId: selfId,
      updatedAt: now,
    });
    return clientMessageId;
  },

  async failOptimisticMessage(messageId: string): Promise<void> {
    const existing = await indooDb.messages.get(messageId);
    if (!existing) return;
    await indooDb.messages.update(messageId, {
      status: -2,
      meta: existing.meta ? { ...existing.meta, uploading: false } : undefined,
    });
  },

  async sendMessage(
    chatId: string,
    meta: RichMessageMeta,
    options?: {
      kind?: ChatKind;
      mediaId?: string | null;
      mediaKey?: string | null;
      replyToMessageId?: string | null;
      optimisticId?: string;
    }
  ): Promise<LocalMessage> {
    const devLocal = isDevLocalSession();
    const isOneToOne = options?.kind !== "group" && options?.kind !== "channel";
    // Phones only read Signal-encrypted 1:1 messages. A browser that was not linked by QR
    // has no Signal identity, and its plain envelope shows as "Waiting for this message"
    // on the phone, so it must not send 1:1 messages at all.
    const isGroupChat = options?.kind === "group";
    if (!devLocal && (isOneToOne || isGroupChat) && !signalService.isActive()) {
      throw new Error(
        translate(
          "web_link_required_to_send",
          undefined,
          "Link this browser from your phone (You → Linked devices) to send messages."
        )
      );
    }
    const selfId = useAuthStore.getState().user?.userId || "me";
    const existingOpt = options?.optimisticId ? await indooDb.messages.get(options.optimisticId) : undefined;
    const clientMessageId = existingOpt?.clientMessageId || generateUuid();
    // 1:1 chats from a linked web device are Signal-encrypted like the phone's
    // (copies for the peer's and my other devices). Otherwise the old envelope.
    let signalOut: { ciphertext: string; deviceCiphertexts: Record<string, string> } | null = null;
    if (!devLocal && isOneToOne) {
      const peerId = (await indooDb.chats.get(chatId))?.peerUserId ?? null;
      if (peerId) {
        signalOut = await signalService
          .encryptOutgoing({ peerId, conversationId: chatId, clientMessageId, meta })
          .catch(() => null);
      }
      // Never fall back to a plain envelope for a 1:1 chat: the phone can't read it.
      if (!signalOut) {
        throw new Error(
          translate(
            "web_encrypt_failed",
            undefined,
            "Couldn't encrypt this message. The other person's phone may need to open IndooChat. Try again."
          )
        );
      }
    }
    // Groups use this device's Sender Key, readable by every member's phone.
    if (!devLocal && isGroupChat) {
      signalOut = await signalService
        .encryptGroupOutgoing({ conversationId: chatId, clientMessageId, meta })
        .catch((err) => {
          console.debug("Group encrypt failed:", err);
          return null;
        });
      if (!signalOut) {
        throw new Error(
          translate("web_encrypt_failed", undefined, "Couldn't encrypt this message. Try again.")
        );
      }
    }
    const cleanMeta: RichMessageMeta = localMeta(meta);
    const ciphertext = signalOut ? signalOut.ciphertext : encodeRichPayload(cleanMeta);
    const decodedText = signalOut ? previewForMeta(cleanMeta) : decodeRichPayload(ciphertext).decodedText;
    const now = existingOpt?.createdAt ?? Date.now();
    const timer = options?.kind === "channel" ? 0 :
      (await indooDb.chats.get(chatId))?.disappearingTtl ?? 0;

    const optimistic: LocalMessage = {
      id: clientMessageId,
      clientMessageId,
      conversationId: chatId,
      senderId: selfId,
      ciphertext,
      decodedText,
      contentType: cleanMeta.kind,
      meta: cleanMeta,
      messageType: 2,
      mediaId: options?.mediaId ?? cleanMeta.mediaId ?? null,
      mediaKey: options?.mediaKey ?? null,
      replyToMessageId: options?.replyToMessageId ?? cleanMeta.replyTo?.id ?? null,
      status: devLocal ? 1 : -1, // delivered in local dev, pending otherwise
      bucket: 0,
      createdAt: now,
      disappearingAt: timer > 0 ? now + timer * 1000 : null,
    };

    await indooDb.messages.put(optimistic);
    await indooDb.chats.update(chatId, {
      lastMessagePreview: decodedText,
      lastMessageAt: now,
      lastMessageSenderId: selfId,
      updatedAt: now,
    });

    if (devLocal) {
      const targetChat = await indooDb.chats.get(chatId);
      const targetPeer =
        targetChat?.peerUserId === "dev-mahi" || targetChat?.title === "Mahi"
          ? "dev-mahi"
          : targetChat?.peerUserId === "peer-dummy" || targetChat?.title === "Dummy User"
            ? "peer-dummy"
            : null;
      if (targetChat?.kind === "direct" && targetPeer) {
        const sender = useAuthStore.getState().user;
        const relayMeta: RichMessageMeta = meta.viewOnce
          ? {
              ...meta,
              kind: "view_once",
              viewOnce: { video: meta.kind === "video", opened: false },
              uploading: false,
            }
          : cleanMeta;
        void pushDevRelayMessage({
          id: clientMessageId,
          clientMessageId,
          fromUserId: selfId,
          fromName: sender?.displayName || (selfId === "dev-mahi" ? "Mahi" : "Dummy User"),
          toUserId: targetPeer,
          contentType: relayMeta.kind,
          decodedText,
          meta: relayMeta as unknown as Record<string, unknown>,
          createdAt: now,
        });
      }
      return optimistic;
    }

    if (options?.kind === "channel") {
      try {
        const posted = await apiRequest<{ updateId: string }>(
          `/channels/${encodeURIComponent(chatId)}/updates`,
          {
            method: "POST",
            body: {
              text: meta.text ?? decodedText,
              mediaKey: options?.mediaKey ?? null,
              mediaType: meta.mimeType ?? null,
            },
          }
        );
        const confirmed: LocalMessage = {
          ...optimistic,
          id: posted.updateId || clientMessageId,
          status: 1,
        };
        await indooDb.messages.delete(clientMessageId);
        await indooDb.messages.put(confirmed);
        return confirmed;
      } catch (err) {
        throw err;
      }
    }

    // Groups go through the same route as the phone's sends (conversation id,
    // device sync copies, admin-only checks).
    const endpoint = `/chats/${encodeURIComponent(chatId)}/messages`;

    const cleanMediaKey =
      options?.mediaKey && /^[A-Za-z0-9+/=]+$/.test(options.mediaKey) && options.mediaKey.length % 4 === 0
        ? options.mediaKey
        : null;

    try {
      let rawResponse: unknown;
      if (options?.replyToMessageId && !signalOut) {
        rawResponse = await apiRequest(
          `/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(options.replyToMessageId)}/quote`,
          {
            method: "POST",
            body: { ciphertext, clientMessageId },
          }
        ).catch(() =>
          apiRequest(endpoint, {
            method: "POST",
            body: {
              ciphertext,
              message_type: 2,
              media_key: cleanMediaKey,
              media_id: options?.mediaId ?? meta.mediaId ?? null,
              client_message_id: clientMessageId,
              reply_to_message_id: options.replyToMessageId,
            },
          })
        );
      } else {
        rawResponse = await apiRequest(endpoint, {
          method: "POST",
          body: {
            ciphertext,
            message_type: 2,
            media_key: cleanMediaKey,
            media_id: options?.mediaId ?? meta.mediaId ?? null,
            client_message_id: clientMessageId,
            ...(signalOut
              ? {
                  deviceCiphertexts: signalOut.deviceCiphertexts,
                  reply_to_message_id: options?.replyToMessageId ?? null,
                }
              : {}),
          },
        });
      }

      const parsed = RawMessageSchema.safeParse(rawResponse);
      const serverId =
        parsed.success && (parsed.data.id || parsed.data.messageId)
          ? (parsed.data.id ?? parsed.data.messageId)!
          : clientMessageId;

      const existingConfirmed = await indooDb.messages.get(serverId);
      const confirmed: LocalMessage = {
        ...optimistic,
        id: serverId,
        bucket: parsed.success ? parsed.data.bucket : 0,
        disappearingAt: (parsed.success ? parsed.data.disappearing_at : null) ?? optimistic.disappearingAt,
        status: Math.max(existingConfirmed?.status ?? 0, parsed.success ? parsed.data.status : 0),
      };

      if (signalOut) await signalService.rememberServerId(clientMessageId, serverId, chatId);
      if (serverId !== clientMessageId) {
        await indooDb.messages.delete(clientMessageId);
      }
      await indooDb.messages.put(confirmed);
      return confirmed;
    } catch (err) {
      // A 4xx the server will keep refusing (blocked, not a member, rejected):
      // show the red "!" at once; it stays in the outbox for a manual retry.
      const refused = isPermanentSendError(err);
      if (refused) await indooDb.messages.update(clientMessageId, { status: -2 });
      // Save to Dexie offline outbox for automatic retry when reconnected
      await indooDb.pendingOutbox.put({
        clientMessageId,
        conversationId: chatId,
        ciphertext,
        messageType: 2,
        mediaId: options?.mediaId ?? meta.mediaId ?? null,
        mediaKey: options?.mediaKey ?? null,
        replyToMessageId: options?.replyToMessageId ?? null,
        ...(signalOut ? { deviceCiphertexts: signalOut.deviceCiphertexts } : {}),
        createdAt: now,
        retries: refused ? MAX_OUTBOX_RETRIES : 0,
      });
      if (!refused) scheduleOutboxRetry(2500);
      return refused ? { ...optimistic, status: -2 } : optimistic;
    }
  },

  async flushOutbox(): Promise<void> {
    if (flushOutboxPromise) return flushOutboxPromise;
    flushOutboxPromise = (async () => {
      if (!useAuthStore.getState().accessToken) return;
      const pending = await indooDb.pendingOutbox.orderBy("createdAt").toArray();
      let hasRemaining = false;
      for (const item of pending) {
        if (!useAuthStore.getState().accessToken) break;
        const decodedItem = decodeRichPayload(item.ciphertext);
        if (decodedItem.meta?.mediaUrl?.startsWith("blob:")) {
          await indooDb.pendingOutbox.delete(item.clientMessageId);
          continue;
        }
        if (item.retries >= MAX_OUTBOX_RETRIES) continue;
        try {
          // Avoid duplicate re-send if message already synced/confirmed via WS or REST
          const existingInChat = await indooDb.messages
            .where("conversationId")
            .equals(item.conversationId)
            .toArray();
          const alreadyConfirmed = existingInChat.find(
            (m) => m.clientMessageId === item.clientMessageId && m.id !== item.clientMessageId && m.status >= 0
          );
          if (alreadyConfirmed) {
            await indooDb.messages.delete(item.clientMessageId);
            await indooDb.pendingOutbox.delete(item.clientMessageId);
            continue;
          }

          const sanitizedMediaKey =
            item.mediaKey && /^[A-Za-z0-9+/=]+$/.test(item.mediaKey) && item.mediaKey.length % 4 === 0
              ? item.mediaKey
              : null;

          const outboxChat = await indooDb.chats.get(item.conversationId);
          const outboxIsGroup = outboxChat?.kind === "group" || outboxChat?.kind === "channel";
          if (
            (!outboxIsGroup && !item.deviceCiphertexts) ||
            (outboxChat?.kind === "group" && !signalService.isGroupCiphertext(item.ciphertext))
          ) {
            // A queued 1:1 message without Signal copies is a plain envelope the phone
            // can't read ("Waiting for this message"): never send it, show the red "!".
            await indooDb.pendingOutbox.delete(item.clientMessageId);
            await indooDb.messages.update(item.clientMessageId, { status: -2 });
            continue;
          }
          const outboxEndpoint = `/chats/${encodeURIComponent(item.conversationId)}/messages`;
          const raw = await apiRequest(outboxEndpoint, {
            method: "POST",
            body: {
              ciphertext: item.ciphertext,
              message_type: item.messageType,
              media_key: sanitizedMediaKey,
              media_id: item.mediaId ?? null,
              client_message_id: item.clientMessageId,
              reply_to_message_id: item.replyToMessageId ?? null,
              ...(item.deviceCiphertexts ? { deviceCiphertexts: item.deviceCiphertexts } : {}),
            },
          });
          const parsed = RawMessageSchema.safeParse(raw);
          const serverId =
            parsed.success && (parsed.data.id || parsed.data.messageId)
              ? (parsed.data.id ?? parsed.data.messageId)!
              : item.clientMessageId;
          const existing = await indooDb.messages.get(item.clientMessageId);
          const existingConfirmed = await indooDb.messages.get(serverId);
          if (existing) {
            if (serverId !== item.clientMessageId) {
              await indooDb.messages.delete(item.clientMessageId);
            }
            await indooDb.messages.put({
              ...existing,
              id: serverId,
              status: Math.max(existingConfirmed?.status ?? 0, parsed.success ? parsed.data.status : 0),
              bucket: parsed.success ? parsed.data.bucket : existing.bucket,
            });
          }
          await indooDb.pendingOutbox.delete(item.clientMessageId);
        } catch (err) {
          hasRemaining = true;
          if (err instanceof ApiError && err.status === 409) {
            // Rotate poisoned clientMessageId so retries don't keep hitting 409 Conflict
            const freshId = generateUuid();
            const existing = await indooDb.messages.get(item.clientMessageId);
            await indooDb.pendingOutbox.delete(item.clientMessageId);
            if (existing) {
              await indooDb.messages.delete(item.clientMessageId);
              await indooDb.messages.put({
                ...existing,
                id: freshId,
                clientMessageId: freshId,
              });
            }
            await indooDb.pendingOutbox.put({
              ...item,
              clientMessageId: freshId,
              retries: item.retries + 1,
            });
          } else {
            // Out of retries (or refused): the bubble shows the red "!" (tap to retry).
            const giveUp = isPermanentSendError(err) || item.retries + 1 >= MAX_OUTBOX_RETRIES;
            await indooDb.pendingOutbox.update(item.clientMessageId, {
              retries: giveUp ? MAX_OUTBOX_RETRIES : item.retries + 1,
            });
            if (giveUp) await indooDb.messages.update(item.clientMessageId, { status: -2 });
          }
        }
      }
      if (hasRemaining && useAuthStore.getState().accessToken) {
        scheduleOutboxRetry(5000);
      }
    })().finally(() => {
      flushOutboxPromise = null;
    });
    return flushOutboxPromise;
  },

  /** Red "!" tapped: send a failed message again (message_bubble.dart onRetry). */
  async retryFailedMessage(message: LocalMessage): Promise<boolean> {
    const pending = await indooDb.pendingOutbox.get(message.clientMessageId || message.id);
    if (!pending) return false;
    await indooDb.messages.update(message.id, { status: -1 });
    await indooDb.pendingOutbox.update(pending.clientMessageId, { retries: 0 });
    await this.flushOutbox();
    const after = await indooDb.messages.get(message.id);
    return !after || after.status !== -2;
  },

  /** Sends an edit / delete encrypted like any message, then applies it here: never on one side only. */
  async sendControl(conversationId: string, control: MessageControl): Promise<void> {
    const selfId = useAuthStore.getState().user?.userId || "me";
    if (!isDevLocalSession()) {
      const chat = await indooDb.chats.get(conversationId);
      // "ctl-" tells the server not to push a notification for it.
      const clientMessageId = `ctl-${generateUuid()}`;
      const meta: RichMessageMeta = { kind: "control", control };
      const out =
        chat?.kind === "group"
          ? await signalService.encryptGroupOutgoing({ conversationId, clientMessageId, meta })
          : chat?.peerUserId
            ? await signalService.encryptOutgoing({ peerId: chat.peerUserId, conversationId, clientMessageId, meta })
            : null;
      if (!out) throw new Error("Control message could not be encrypted");
      await apiRequest(`/chats/${encodeURIComponent(conversationId)}/messages`, {
        method: "POST",
        body: {
          ciphertext: out.ciphertext,
          message_type: 2,
          client_message_id: clientMessageId,
          deviceCiphertexts: out.deviceCiphertexts,
        },
      });
      await signalService.markControlDone(clientMessageId);
    }
    await applyControl(conversationId, selfId, control);
  },

  async editMessage(conversationId: string, message: LocalMessage, newText: string): Promise<void> {
    const text = newText.trim();
    if (!text || text === message.decodedText) return;
    await this.sendControl(conversationId, { ctl: "edit", target: message.clientMessageId || message.id, text });
  },

  async deleteMessage(conversationId: string, messageId: string, deleteFor: "me" | "everyone") {
    if (deleteFor === "everyone") {
      const message = await indooDb.messages.get(messageId);
      if (message) await this.sendControl(conversationId, { ctl: "revoke", target: message.clientMessageId || message.id });
      return;
    }
    await indooDb.messages.delete(messageId);
    if (isDevLocalSession()) return;
    await apiRequest(
      `/chats/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}?deleteFor=me`,
      { method: "DELETE" }
    ).catch(() => undefined);
  },

  async forwardMessage(sourceConversationId: string, message: LocalMessage, targetConversationIds: string[]) {
    if (message.contentType === "view_once" || message.meta?.viewOnce) {
      throw new Error("View once messages cannot be forwarded");
    }
    const maxTargets = (message.meta?.forwardCount ?? 0) >= 5 ? 1 : 5;
    const targets = targetConversationIds.slice(0, maxTargets);
    const localForward = async () => {
      for (const targetId of targets) {
        await this.sendMessage(targetId, {
          ...(message.meta ?? { kind: message.contentType, text: message.decodedText }),
          forwarded: true,
          forwardCount: (message.meta?.forwardCount ?? 0) + 1,
        });
      }
    };
    if (isDevLocalSession()) {
      await localForward();
      return;
    }
    await apiRequest(
      `/chats/${encodeURIComponent(sourceConversationId)}/messages/${encodeURIComponent(message.id)}/forward`,
      {
        method: "POST",
        body: { targetConversationIds: targets },
      }
    ).catch(localForward);
  },

  async reactToMessage(conversationId: string, messageId: string, emoji: string) {
    const selfId = useAuthStore.getState().user?.userId || "me";
    const msg = await indooDb.messages.get(messageId);
    if (msg) {
      const wireId = msg.clientMessageId || messageId;
      const old = Object.entries(msg.reactions ?? {}).find(([, u]) => u.includes(selfId))?.[0];
      if (old && old !== emoji) sendReactionChange(conversationId, wireId, old, false);
      if (old !== emoji) sendReactionChange(conversationId, wireId, emoji, true);
      await indooDb.messages.update(messageId, {
        reactions: setUserReaction(msg.reactions, selfId, emoji),
      });
    }
    if (isDevLocalSession()) return;
    await apiRequest(
      `/chats/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/react`,
      { method: "POST", body: { emoji } }
    ).catch(() => undefined);
  },

  async removeReaction(conversationId: string, messageId: string) {
    const selfId = useAuthStore.getState().user?.userId || "me";
    const msg = await indooDb.messages.get(messageId);
    const mine = Object.entries(msg?.reactions ?? {}).find(([, u]) => u.includes(selfId))?.[0];
    if (msg && mine) sendReactionChange(conversationId, msg.clientMessageId || messageId, mine, false);
    if (msg?.reactions) {
      const next: Record<string, string[]> = {};
      for (const [emoji, users] of Object.entries(msg.reactions)) {
        const filtered = users.filter((u) => u !== selfId);
        if (filtered.length > 0) next[emoji] = filtered;
      }
      await indooDb.messages.update(messageId, { reactions: next });
    }
    if (isDevLocalSession()) return;
    await apiRequest(
      `/chats/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/react`,
      { method: "DELETE" }
    ).catch(() => undefined);
  },

  async starMessage(conversationId: string, messageId: string, star: boolean) {
    await indooDb.messages.update(messageId, { isStarred: star });
    if (isDevLocalSession()) return;
    await apiRequest(
      `/chats/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/star`,
      { method: star ? "POST" : "DELETE" }
    ).catch(() => undefined);
  },

  async shareLocation(
    conversationId: string,
    latitude: number,
    longitude: number,
    isLive: boolean,
    liveDurationSeconds?: number,
    address?: string
  ): Promise<LocalMessage> {
    const meta: RichMessageMeta = {
      kind: isLive ? "live_location" : "location",
      latitude,
      longitude,
      address,
      isLive,
      liveExpiresAt: isLive && liveDurationSeconds ? Date.now() + liveDurationSeconds * 1000 : undefined,
      liveStopped: false,
      text: address || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
    };

    if (!isDevLocalSession()) {
      // Also notify backend location endpoint
      apiRequest(`/chats/${encodeURIComponent(conversationId)}/messages/location`, {
        method: "POST",
        body: {
          latitude,
          longitude,
          isLive,
          liveDurationSeconds: liveDurationSeconds ?? null,
        },
      }).catch(() => undefined);
    }

    return this.sendMessage(conversationId, meta);
  },

  async updateLiveLocation(conversationId: string, messageId: string, latitude: number, longitude: number) {
    const existing = await indooDb.messages.get(messageId);
    if (existing?.meta) {
      await indooDb.messages.update(messageId, {
        meta: { ...existing.meta, latitude, longitude },
      });
    }
    await apiRequest(
      `/chats/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/location`,
      { method: "PUT", body: { latitude, longitude } }
    ).catch(() => undefined);
  },

  async stopLiveLocation(conversationId: string, messageId: string) {
    const existing = await indooDb.messages.get(messageId);
    if (existing?.meta) {
      await indooDb.messages.update(messageId, {
        meta: { ...existing.meta, liveStopped: true, isLive: false },
      });
    }
    await apiRequest(
      `/chats/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/location/live`,
      { method: "DELETE" }
    ).catch(() => undefined);
  },

  async markConversationRead(conversationId: string, lastReadMessageId?: string, messagesToMark: LocalMessage[] = []) {
    await indooDb.chats.update(conversationId, { unreadCount: 0 });
    if (isDevLocalSession()) {
      for (const m of messagesToMark) {
        if (m.status < 2) await indooDb.messages.update(m.id, { status: 2 });
      }
      return;
    }
    if (lastReadMessageId) {
      apiRequest(`/conversations/${encodeURIComponent(conversationId)}/read`, {
        method: "POST",
        body: { lastReadMessageId },
      }).catch(() => undefined);
    }
    if (messagesToMark.length > 0) {
      for (const m of messagesToMark) {
        if (m.status < 2) {
          await indooDb.messages.update(m.id, { status: 2 });
        }
      }
      const byBucket = new Map<number, LocalMessage[]>();
      for (const m of messagesToMark) {
        const b = m.bucket ?? 0;
        const list = byBucket.get(b) ?? [];
        list.push(m);
        byBucket.set(b, list);
      }
      for (const [bucket, bucketMsgs] of byBucket.entries()) {
        apiRequest("/messages/read", {
          method: "POST",
          body: {
            conversationId,
            bucket,
            messages: bucketMsgs.map((m) => ({ messageId: m.id, senderId: m.senderId })),
          },
        }).catch(() => undefined);
      }
    }
  },

  async updateChatSettings(
    conversationId: string,
    patch: { pin?: boolean; mute?: boolean; muteDurationSeconds?: number; archive?: boolean; disappearingMessagesTtl?: number }
  ) {
    await indooDb.chats.update(conversationId, {
      ...(patch.pin !== undefined ? { isPinned: patch.pin } : {}),
      ...(patch.mute !== undefined ? { isMuted: patch.mute } : {}),
      ...(patch.archive !== undefined ? { isArchived: patch.archive } : {}),
      ...(patch.disappearingMessagesTtl !== undefined ? { disappearingTtl: patch.disappearingMessagesTtl } : {}),
    });

    if (isDevLocalSession()) return;

    // Mute goes through the phone's route (group_info_actions.dart / chat_list_screen.dart):
    // PUT /chats/{id}/mute {muted, muteUntil?}; muteUntil only for a timed mute.
    if (patch.mute !== undefined) {
      const muteUntil =
        patch.mute && patch.muteDurationSeconds
          ? new Date(Date.now() + patch.muteDurationSeconds * 1000).toISOString()
          : undefined;
      await apiRequest(`/chats/${encodeURIComponent(conversationId)}/mute`, {
        method: "PUT",
        body: { muted: patch.mute, ...(muteUntil ? { muteUntil } : {}) },
      }).catch(() => undefined);
    }

    const { mute: _mute, muteDurationSeconds: _dur, ...rest } = patch;
    void _mute;
    void _dur;
    if (Object.keys(rest).length > 0) {
      await apiRequest(`/conversations/${encodeURIComponent(conversationId)}/settings`, {
        method: "PUT",
        body: rest,
      }).catch(() => undefined);
    }
  },

  async deleteChat(conversationId: string) {
    writeClearedMark(conversationId, false);
    if (!isDevLocalSession()) {
      await apiRequest(`/chats/${encodeURIComponent(conversationId)}`, {
        method: "DELETE",
      }).catch(() => undefined);
    }
    await indooDb.messages.where("conversationId").equals(conversationId).delete();
    await indooDb.chats.delete(conversationId);
  },

  async clearChat(conversationId: string, keepStarred = false) {
    writeClearedMark(conversationId, keepStarred);
    if (!isDevLocalSession()) {
      await apiRequest(`/chats/${encodeURIComponent(conversationId)}/messages`, {
        method: "DELETE",
      }).catch(() => undefined);
    }
    if (keepStarred) {
      const toDelete = await indooDb.messages
        .where("conversationId")
        .equals(conversationId)
        .filter((m) => !m.isStarred)
        .primaryKeys();
      await indooDb.messages.bulkDelete(toDelete);
    } else {
      await indooDb.messages.where("conversationId").equals(conversationId).delete();
    }
    await indooDb.chats.update(conversationId, { lastMessagePreview: "", unreadCount: 0 });
  },

  async createDirectConversation(otherUserId: string): Promise<LocalChat> {
    if (isDevLocalSession()) {
      const existing = (await indooDb.chats.toArray()).find(
        (c) => c.kind === "direct" && c.peerUserId === otherUserId
      );
      if (existing) return existing;
      const contacts = await getDevContactsList();
      const contact = contacts.find((c) => c.userId === otherUserId);
      const local: LocalChat = {
        id: `dev-chat-${otherUserId}`,
        kind: "direct",
        title: contact?.displayName || "IndooChat User",
        peerUserId: otherUserId,
        avatarUrl: contact?.avatarUrl ?? null,
        lastMessagePreview: "",
        lastMessageAt: Date.now(),
        unreadCount: 0,
        isPinned: false,
        isMuted: false,
        isArchived: false,
        updatedAt: Date.now(),
      };
      await indooDb.chats.put(local);
      return local;
    }
    const conv = await apiRequest(
      "/conversations/direct",
      {
        method: "POST",
        body: { otherUserId },
      },
      ConversationDtoSchema
    );
    const selfId = useAuthStore.getState().user?.userId || "";
    const local = mapConversationToLocalChat(conv, selfId);
    await indooDb.chats.put(local);
    return local;
  },

  async createGroup(name: string, description: string, memberIds: string[]): Promise<LocalChat> {
    if (isDevLocalSession()) {
      const id = `dev-group-${Date.now()}`;
      const local: LocalChat = {
        id,
        kind: "group",
        title: name,
        subtitle: description || `${memberIds.length + 1} members`,
        avatarUrl: null,
        lastMessagePreview: "Group created",
        lastMessageAt: Date.now(),
        unreadCount: 0,
        isPinned: false,
        isMuted: false,
        isArchived: false,
        memberCount: memberIds.length + 1,
        isAdmin: true,
        updatedAt: Date.now(),
      };
      await indooDb.chats.put(local);
      return local;
    }
    const grp = await apiRequest(
      "/groups",
      {
        method: "POST",
        body: { name, description: description || null, memberIds },
      },
      GroupSchema
    );
    const local: LocalChat = {
      // Messages, members and the chat list all key groups by conversationId
      // (like the phone); the group row id is a different UUID.
      id: grp.conversationId || grp.id,
      kind: "group",
      title: grp.name,
      subtitle: `${memberIds.length + 1} members`,
      avatarUrl: grp.iconUrl ?? null,
      lastMessagePreview: "Group created",
      lastMessageAt: Date.now(),
      unreadCount: 0,
      isPinned: false,
      isMuted: false,
      isArchived: false,
      memberCount: memberIds.length + 1,
      isAdmin: true,
      updatedAt: Date.now(),
    };
    await indooDb.chats.put(local);
    return local;
  },

  async createChannel(name: string, description: string): Promise<LocalChat> {
    const ch = await apiRequest(
      "/channels",
      {
        method: "POST",
        body: { name, description: description || null, isPrivate: false },
      },
      ChannelSchema
    );
    const local: LocalChat = {
      id: ch.channelId,
      kind: "channel",
      title: ch.name,
      subtitle: "0 followers",
      avatarUrl: ch.iconUrl ?? null,
      lastMessagePreview: "Channel created",
      lastMessageAt: Date.now(),
      unreadCount: 0,
      isPinned: false,
      isMuted: false,
      isArchived: false,
      memberCount: 0,
      isAdmin: true,
      isFollowing: true,
      updatedAt: Date.now(),
    };
    await indooDb.chats.put(local);
    return local;
  },

  async discoverChannels(): Promise<Channel[]> {
    return apiRequest("/channels/discover?limit=20", { method: "GET" }, z.array(ChannelSchema));
  },

  async followChannel(channel: Channel) {
    await apiRequest(`/channels/${encodeURIComponent(channel.channelId)}/follow`, {
      method: "POST",
    });
    await indooDb.chats.put({
      id: channel.channelId,
      kind: "channel",
      title: channel.name,
      subtitle: `${channel.followerCount + 1} followers`,
      avatarUrl: channel.iconUrl ?? null,
      lastMessagePreview: "Following channel",
      lastMessageAt: Date.now(),
      unreadCount: 0,
      isPinned: false,
      isMuted: false,
      isArchived: false,
      memberCount: channel.followerCount + 1,
      isFollowing: true,
      updatedAt: Date.now(),
    });
  },

  async searchUsers(query: string) {
    const res = await apiRequest<{ items?: Array<{ userId?: string; id?: string; displayName?: string; phone?: string; avatarUrl?: string }> }>(
      `/search/users?query=${encodeURIComponent(query)}&limit=15`,
      { method: "GET" }
    );
    return (res.items ?? []).map((u) => ({
      userId: u.userId || u.id || "",
      displayName: u.displayName || u.phone || "IndooChat User",
      phone: u.phone ?? null,
      avatarUrl: u.avatarUrl ?? null,
    }));
  },

  async getContacts() {
    if (isDevLocalSession()) {
      return getDevContactsList();
    }
    const res = await apiRequest<{ contacts?: Array<{ userId: string; displayName?: string; localName?: string; phone?: string; avatarUrl?: string; about?: string | null }> }>(
      "/contacts",
      { method: "GET" }
    );
    return res.contacts ?? [];
  },

  async syncContacts(phoneNumbers: string[], localNames?: Record<string, string>) {
    if (isDevLocalSession()) {
      const phone = phoneNumbers.find((p) => p.trim()) || "+91 90000 00000";
      const userId = `peer-custom-${phone.replace(/\D/g, "").slice(-8) || Date.now()}`;
      return { registered: [{ userId, avatarUrl: null }] };
    }
    return apiRequest("/contacts/sync", {
      method: "POST",
      body: { phoneNumbers, localNames: localNames ?? {} },
    });
  },

  async inviteContact(phone: string) {
    if (isDevLocalSession()) return { sent: true, method: "dev" };
    return apiRequest<{ sent: boolean; method: string }>("/contacts/invite", {
      method: "POST",
      body: { phone },
    });
  },

  async createPoll(
    conversationId: string,
    question: string,
    options: string[],
    allowMultipleAnswers = false,
    isAnonymous = false,
    kind: ChatKind = "direct"
  ): Promise<LocalMessage> {
    // Votes go to /poll-votes by client id (like the phone); the server poll
    // row is optional, so a failure here must not block sending.
    const res = isDevLocalSession()
      ? { pollId: `dev-poll-${Date.now()}` }
      : await apiRequest<{ pollId?: string }>(
          `/chats/${encodeURIComponent(conversationId)}/messages/poll`,
          { method: "POST", body: { question, options, allowMultipleAnswers, isAnonymous } }
        ).catch(() => ({ pollId: undefined }));
    return this.sendMessage(
      conversationId,
      {
        kind: "poll",
        text: `Poll: ${question}`,
        pollId: res.pollId,
        pollQuestion: question,
        pollOptions: options,
        allowMultipleAnswers,
        isAnonymous,
      },
      { kind }
    );
  },

  async votePoll(conversationId: string, pollId: string, optionIds: string[]) {
    return apiRequest(`/chats/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(pollId)}/vote`, {
      method: "POST",
      body: { optionIds },
    });
  },

  /**
   * Phone-compatible polls (live_poll_message.dart): ballots live at
   * /messages/{cid}/poll-votes as {ballots:{userId:"0,2"}, names}, keyed by
   * option index. Works for polls made on the phone or on the web.
   */
  async getPollBallots(
    conversationId: string,
    cid: string,
    optionTexts: string[],
    selfId?: string
  ): Promise<PollResults> {
    if (isDevLocalSession()) {
      return getDevPollResults(conversationId, cid, optionTexts, selfId || useAuthStore.getState().user?.userId || "dev-mahi");
    }
    const raw = await apiRequest<{ ballots?: Record<string, string>; names?: Record<string, string> }>(
      `/chats/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(cid)}/poll-votes`,
      { method: "GET" }
    );
    const ballots = raw?.ballots ?? {};
    const names = raw?.names ?? {};
    const options = optionTexts.map((text, i) => {
      const voters = Object.entries(ballots)
        .filter(([, v]) => String(v).split(",").includes(String(i)))
        .map(([userId]) => ({ userId, displayName: names[userId] ?? null, avatarUrl: null }));
      return { id: String(i), text, voteCount: voters.length, percentage: 0, voters };
    });
    const totalVotes = Object.values(ballots).filter((v) => String(v).length > 0).length;
    const mine = selfId ? String(ballots[selfId] ?? "") : "";
    return { question: "", totalVotes, options, myVote: mine ? mine.split(",") : [], isClosed: false };
  },

  async votePollBallot(conversationId: string, cid: string, optionIds: string[]) {
    if (isDevLocalSession()) {
      const u = useAuthStore.getState().user;
      voteDevPoll(conversationId, cid, optionIds, u?.userId || "dev-mahi", u?.displayName || "Mahi");
      return { ok: true };
    }
    return apiRequest(
      `/chats/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(cid)}/poll-votes`,
      { method: "POST", body: optionIds.map(Number).filter((n) => Number.isInteger(n)) }
    );
  },

  async getPollResults(conversationId: string, pollId: string): Promise<PollResults> {
    return apiRequest(
      `/chats/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(pollId)}/results`,
      { method: "GET" },
      PollResultsSchema
    );
  },

  async getDisappearingMessages(conversationId: string): Promise<{ enabled: boolean; ttlSeconds: number }> {
    if (isDevLocalSession()) {
      const chat = await indooDb.chats.get(conversationId).catch(() => undefined);
      const ttl = chat?.disappearingTtl ?? 0;
      return { enabled: ttl > 0, ttlSeconds: ttl };
    }
    try {
      return await apiRequest<{ enabled: boolean; ttlSeconds: number }>(
        `/chats/${encodeURIComponent(conversationId)}/disappearing-messages`,
        { method: "GET" }
      );
    } catch {
      return { enabled: false, ttlSeconds: 0 };
    }
  },

  async setDisappearingMessages(conversationId: string, ttlSeconds: number) {
    if (isDevLocalSession()) {
      await indooDb.chats.update(conversationId, { disappearingTtl: ttlSeconds });
      return { ttlSeconds };
    }
    const result = await apiRequest(`/chats/${encodeURIComponent(conversationId)}/disappearing-messages`, {
      method: "PUT",
      body: { ttlSeconds },
    });
    await indooDb.chats.update(conversationId, { disappearingTtl: ttlSeconds });
    return result;
  },

  async setChatLanguage(conversationId: string, targetLang: string | null) {
    await indooDb.chats.update(conversationId, { preferredTranslateLang: targetLang });
    if (isDevLocalSession()) return { targetLang };
    return apiRequest(`/chats/${encodeURIComponent(conversationId)}/language`, {
      method: "PUT",
      body: { targetLang },
    }).catch(() => undefined);
  },

  async toggleFavourite(conversationId: string, isFavourite: boolean) {
    await indooDb.chats.update(conversationId, { isFavourite });
  },

  async getMessageStatus(conversationId: string, messageId: string, bucket = 0) {
    return apiRequest<{ messageId: string; status: number; statusLabel: string; tick: string }>(
      `/messages/${encodeURIComponent(messageId)}/status?conversationId=${encodeURIComponent(conversationId)}&bucket=${bucket}`,
      { method: "GET" }
    );
  },

  async getStarredMessages(): Promise<LocalMessage[]> {
    if (isDevLocalSession()) {
      return indooDb.messages.filter((m) => Boolean(m.isStarred && !m.isDeleted)).toArray();
    }
    try {
      const res = await apiRequest<{ items?: unknown[] }>("/users/me/starred-messages?limit=50", {
        method: "GET",
      });
      const list = Array.isArray(res) ? res : res.items ?? [];
      const normalized: LocalMessage[] = [];
      for (const item of list) {
        const parsed = RawMessageSchema.safeParse(item);
        if (parsed.success) {
          normalized.push({ ...normalizeRestMessage(parsed.data), isStarred: true });
        }
      }
      return normalized;
    } catch {
      return [];
    }
  },

  async getChatMedia(conversationId: string) {
    return apiRequest<unknown[]>(`/chats/${encodeURIComponent(conversationId)}/media`, {
      method: "GET",
    }).catch(() => []);
  },

  async getChatLinks(conversationId: string) {
    return apiRequest<unknown[]>(`/chats/${encodeURIComponent(conversationId)}/links`, {
      method: "GET",
    }).catch(() => []);
  },

  async getChatDocuments(conversationId: string) {
    return apiRequest<unknown[]>(`/chats/${encodeURIComponent(conversationId)}/documents`, {
      method: "GET",
    }).catch(() => []);
  },

  async getGroupDetails(groupId: string): Promise<Group | null> {
    if (isDevLocalSession()) {
      const u = useAuthStore.getState().user;
      return (await getDevGroupInfo(groupId, u?.userId || "dev-mahi", u?.displayName || "Mahi")).group;
    }
    try {
      return await apiRequest(`/groups/${encodeURIComponent(groupId)}`, { method: "GET" }, GroupSchema);
    } catch {
      return null;
    }
  },

  /** group_chat_service.dart groupSendLockedProvider: none / adminsOnly / notParticipant. */
  async getGroupSendLock(groupId: string): Promise<"none" | "adminsOnly" | "notParticipant"> {
    if (isDevLocalSession()) return "none";
    try {
      const selfId = useAuthStore.getState().user?.userId;
      if (!selfId) return "none";
      if ((await indooDb.chats.get(groupId))?.kind === "direct") return "none";
      const raw = await apiRequest<unknown[]>(`/groups/${encodeURIComponent(groupId)}/members`, { method: "GET" });
      const members = z.array(GroupMemberSchema).parse(raw);
      const me = members.find((m) => m.userId === selfId);
      if (!me) return "notParticipant";
      const group = GroupSchema.safeParse(await apiRequest(`/groups/${encodeURIComponent(groupId)}`, { method: "GET" }));
      if (group.success && group.data.onlyAdminsCanSend && me.role.toUpperCase() === "MEMBER") return "adminsOnly";
      return "none";
    } catch {
      // Unknown (offline): show the box and let the server decide on send.
      return "none";
    }
  },

  async getGroupMembers(groupId: string): Promise<GroupMember[]> {
    // 1:1 chats have no group members (the server answers 404).
    if ((await indooDb.chats.get(groupId))?.kind === "direct") return [];
    if (isDevLocalSession()) {
      const u = useAuthStore.getState().user;
      return (await getDevGroupInfo(groupId, u?.userId || "dev-mahi", u?.displayName || "Mahi")).members;
    }
    try {
      const res = await apiRequest<unknown[]>(`/groups/${encodeURIComponent(groupId)}/members`, {
        method: "GET",
      });
      return z.array(GroupMemberSchema).parse(res);
    } catch {
      return [];
    }
  },

  async updateGroup(
    groupId: string,
    patch: {
      name?: string;
      description?: string;
      onlyAdminsCanSend?: boolean;
      onlyAdminsCanEditInfo?: boolean;
      disappearingMessagesTtl?: number;
      iconUrl?: string;
      avatarThumbnailUrl?: string;
    }
  ) {
    const res = await apiRequest(`/groups/${encodeURIComponent(groupId)}`, {
      method: "PUT",
      body: patch,
    });
    if (patch.name) {
      await indooDb.chats.update(groupId, { title: patch.name });
    }
    return res;
  },

  async addGroupMembers(groupId: string, memberIds: string[]) {
    const res = await apiRequest(`/groups/${encodeURIComponent(groupId)}/members`, {
      method: "POST",
      body: { memberIds },
    });
    // New members get this device's Sender Key on the next send.
    await signalService.resetGroupDistribution(groupId).catch(() => undefined);
    return res;
  },

  async removeGroupMember(groupId: string, userId: string) {
    const res = await apiRequest(`/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`, {
      method: "DELETE",
    });
    // The removed member holds the old key: rotate it.
    await signalService.rotateGroupKey(groupId).catch(() => undefined);
    return res;
  },

  async promoteGroupMember(groupId: string, userId: string) {
    return apiRequest(`/groups/${encodeURIComponent(groupId)}/promote/${encodeURIComponent(userId)}`, {
      method: "POST",
    });
  },

  async demoteGroupMember(groupId: string, userId: string) {
    return apiRequest(`/groups/${encodeURIComponent(groupId)}/demote/${encodeURIComponent(userId)}`, {
      method: "POST",
    });
  },

  async leaveGroup(groupId: string) {
    await apiRequest(`/groups/${encodeURIComponent(groupId)}/leave`, { method: "POST" });
    await indooDb.chats.delete(groupId);
  },

  async createGroupInviteLink(groupId: string): Promise<{ inviteLink?: string; token?: string }> {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://indoochat.app";
    return apiRequest(`/groups/${encodeURIComponent(groupId)}/invite-link`, {
      method: "POST",
      body: { baseUrl: origin },
    });
  },

  async revokeGroupInviteLink(groupId: string) {
    return apiRequest(`/groups/${encodeURIComponent(groupId)}/invite-link`, {
      method: "DELETE",
    });
  },

  /**
   * group_admin_sheets.dart joinGroupWithLink: POST /groups/join/{token}, then
   * open the group's chat by its conversationId (chats are keyed by the
   * conversation id, not the group id).
   */
  async joinGroupViaToken(token: string): Promise<LocalChat> {
    const raw = token.trim();
    const match = /\/(?:invite|join)\/([A-Za-z0-9_-]+)/.exec(raw);
    const cleanToken = match ? match[1] : raw;
    const grp = await apiRequest(
      `/groups/join/${encodeURIComponent(cleanToken)}`,
      { method: "POST" },
      GroupSchema
    );
    const chatId = grp.conversationId || grp.id;
    await this.syncChats().catch(() => undefined);
    const synced = await indooDb.chats.get(chatId);
    if (synced) return synced;
    const local: LocalChat = {
      id: chatId,
      kind: "group",
      title: grp.name,
      subtitle: grp.description || "Group",
      avatarUrl: grp.avatarThumbnailUrl ?? grp.iconUrl ?? null,
      lastMessagePreview: "Joined via invite link",
      lastMessageAt: Date.now(),
      unreadCount: 0,
      isPinned: false,
      isMuted: false,
      isArchived: false,
      updatedAt: Date.now(),
    };
    await indooDb.chats.put(local);
    return local;
  },

  async reportTarget(
    target:
      | { scope: "user"; userId: string }
      | { scope: "message"; conversationId: string; messageId: string }
      | { scope: "group"; groupId: string },
    reason: string,
    description?: string,
    evidence?: {
      evidenceText?: string;
      evidenceConsent: true;
      evidenceMediaId?: string;
      evidenceImage?: string;
    }
  ) {
    if (target.scope === "user") {
      return apiRequest(`/users/${encodeURIComponent(target.userId)}/report`, {
        method: "POST",
        body: { reason, description: description || null },
      });
    }
    if (target.scope === "group") {
      return apiRequest(`/groups/${encodeURIComponent(target.groupId)}/report`, {
        method: "POST",
        body: { reason, description: description || null },
      });
    }
    return apiRequest(
      `/chats/${encodeURIComponent(target.conversationId)}/messages/${encodeURIComponent(target.messageId)}/report`,
      {
        method: "POST",
        body: { reason, description: description || null, ...(evidence ?? {}) },
      }
    );
  },

  async globalSearch(query: string, conversationId?: string) {
    if (isDevLocalSession()) {
      const q = query.trim().toLowerCase();
      const contacts = await getDevContactsList();
      return {
        users: contacts
          .filter((c) => c.displayName.toLowerCase().includes(q) || c.phone.includes(q))
          .map((c) => ({ userId: c.userId, displayName: c.displayName, phone: c.phone, avatarUrl: c.avatarUrl ?? undefined })),
        groups: [],
        messages: [],
      };
    }
    const qs = new URLSearchParams({ q: query, limit: "15" });
    if (conversationId) qs.set("conversationId", conversationId);
    return apiRequest<{
      users?: Array<{ userId?: string; id?: string; displayName?: string; phone?: string; avatarUrl?: string }>;
      groups?: Array<{ id: string; name: string; description?: string }>;
      messages?: Array<{ id?: string; messageId?: string; conversationId?: string; ciphertext?: string }>;
    }>(`/search?${qs.toString()}`, { method: "GET" });
  },
};

