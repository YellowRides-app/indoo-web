import Dexie, { type Table } from "dexie";

export type ChatKind = "direct" | "group" | "channel";

export interface LocalChat {
  id: string;
  kind: ChatKind;
  title: string;
  subtitle?: string;
  avatarUrl?: string | null;
  peerUserId?: string | null;
  /** 1:1 chats: the other person deleted their account. */
  isPeerDeleted?: boolean;
  lastMessagePreview: string;
  lastMessageAt: number;
  lastMessageSenderId?: string | null;
  unreadCount: number;
  isPinned: boolean;
  isMuted: boolean;
  isArchived: boolean;
  disappearingTtl?: number | null;
  preferredTranslateLang?: string | null;
  memberCount?: number;
  isAdmin?: boolean;
  isFollowing?: boolean;
  isFavourite?: boolean;
  isOfficial?: boolean;
  listIds?: string[];
  updatedAt: number;
}

export type MessageContentType =
  | "text"
  | "image"
  | "media_album"
  | "video"
  | "document"
  | "audio"
  | "voice_note"
  | "sticker"
  | "gif"
  | "contact"
  | "location"
  | "live_location"
  | "poll"
  | "view_once"
  | "system"
  | "undecryptable"
  /** Changes an earlier message (edit, delete, pin); never stored or shown. */
  | "control"
  | "unsupported"
  | "status_reply";

/** Snapshot of the status a reply answers (phone: meta['statusReply'], StatusReplyRef). */
export interface StatusReplySnapshot {
  owner?: string;
  /** 'text', 'image' or 'video'. */
  type?: string;
  text?: string;
  mediaUrl?: string;
  /** `#RRGGBB` background of a text status. */
  bg?: string | null;
}

export interface RichMessageMeta {
  kind: MessageContentType;
  statusReply?: StatusReplySnapshot;
  text?: string;
  mediaUrl?: string;
  mediaId?: string;
  mediaName?: string;
  mimeType?: string;
  fileSize?: number;
  durationSecs?: number;
  thumbUrl?: string;
  uploading?: boolean;
  waveform?: number[];
  albumItems?: Array<{
    kind?: "image" | "video";
    mediaUrl: string;
    thumbUrl?: string;
    mediaId?: string;
    mimeType?: string;
    mediaName?: string;
    caption?: string;
  }>;
  stickerUrl?: string;
  stickerLabel?: string;
  gifUrl?: string;
  contactName?: string;
  contactPhone?: string;
  contactUserId?: string;
  latitude?: number;
  longitude?: number;
  address?: string;
  isLive?: boolean;
  liveExpiresAt?: number;
  liveStopped?: boolean;
  translatedFrom?: string;
  translatedTo?: string;
  originalText?: string;
  statusReplyThumb?: string;
  statusReplyText?: string;
  statusReplyAuthor?: string;
  scamWarning?: string;
  blockedMedia?: boolean;
  openFailed?: boolean;
  linkPreview?: { title?: string; description?: string; url: string; domain?: string };
  /** Phone media key: {v:1, k (base64 AES-256-GCM key), ext, tk?, p?}. */
  e2ee?: { v?: number; k?: string; ext?: string; tk?: string; p?: string; key?: string; iv?: string };
  replyTo?: {
    id: string;
    senderName: string;
    preview: string;
  };
  forwarded?: boolean;
  forwardCount?: number;
  /** View once: opens on the phone only, so this browser keeps no link, key or caption. */
  viewOnce?: { video: boolean; opened: boolean };
  pollId?: string;
  pollQuestion?: string;
  pollOptions?: string[];
  allowMultipleAnswers?: boolean;
  isAnonymous?: boolean;
  pinnedAt?: number | null;
  /** Set on a "control" message: what it changes (see messageControl.ts). */
  control?: { ctl: string; target: string; text?: string };
  /** Deleted for everyone / edited by its sender. */
  revoked?: boolean;
  edited?: boolean;
}

export interface LocalMessage {
  id: string;
  clientMessageId: string;
  conversationId: string;
  senderId: string;
  senderName?: string;
  ciphertext: string;
  decodedText: string;
  contentType: MessageContentType;
  meta?: RichMessageMeta;
  messageType: number;
  mediaId?: string | null;
  mediaKey?: string | null;
  replyToMessageId?: string | null;
  status: number; // 0 = SENT, 1 = DELIVERED, 2 = READ, -1 = PENDING
  bucket: number;
  createdAt: number;
  disappearingAt?: number | null;
  editedAt?: string | null;
  isEdited?: boolean;
  isDeleted?: boolean;
  isStarred?: boolean;
  reactions?: Record<string, string[]>; // emoji -> userIds[]
}

export interface LocalContact {
  userId: string;
  displayName: string;
  phone?: string | null;
  about?: string | null;
  avatarUrl?: string | null;
  isOnline?: boolean;
  lastSeenAt?: string | null;
  updatedAt: number;
}

export interface SavedSticker {
  id: string;
  label: string;
  emoji?: string;
  url: string;
  packName: string;
  savedAt: number;
}

export interface PendingOutboxItem {
  clientMessageId: string;
  conversationId: string;
  ciphertext: string;
  messageType: number;
  mediaId?: string | null;
  mediaKey?: string | null;
  replyToMessageId?: string | null;
  createdAt: number;
  retries: number;
  /** Signal 1:1 send (linked device): goes out over WS SEND_MESSAGE with these copies. */
  viaWs?: boolean;
  deviceCiphertexts?: Record<string, string>;
}

export interface LocalE2eeKeyRecord {
  userId: string;
  identityPublicKey: string;
  identityPrivateKey: string;
  signedPreKeyPublic: string;
  signedPreKeyPrivate: string;
  signedPreKeyId: number;
  uploadedAt: number;
}

export interface CachedTranslationRecord {
  key: string; // `${messageId}:${targetLang}`
  messageId: string;
  targetLang: string;
  translatedText: string;
  sourceLang?: string;
  cachedAt: number;
}

class IndooChatDatabase extends Dexie {
  chats!: Table<LocalChat, string>;
  messages!: Table<LocalMessage, string>;
  contacts!: Table<LocalContact, string>;
  savedStickers!: Table<SavedSticker, string>;
  pendingOutbox!: Table<PendingOutboxItem, string>;
  e2eeKeys!: Table<LocalE2eeKeyRecord, string>;
  translations!: Table<CachedTranslationRecord, string>;

  constructor() {
    super("indoochat-web-db");
    this.version(1).stores({
      chats: "id, kind, lastMessageAt, isPinned, isArchived, unreadCount",
      messages: "id, clientMessageId, conversationId, [conversationId+createdAt], createdAt, senderId, status",
      contacts: "userId, phone, displayName",
      savedStickers: "id, packName, savedAt",
      pendingOutbox: "clientMessageId, conversationId, createdAt",
      e2eeKeys: "userId",
    });
    this.version(2).stores({
      chats: "id, kind, lastMessageAt, isPinned, isArchived, unreadCount",
      messages: "id, clientMessageId, conversationId, [conversationId+createdAt], createdAt, senderId, status",
      contacts: "userId, phone, displayName",
      savedStickers: "id, packName, savedAt",
      pendingOutbox: "clientMessageId, conversationId, createdAt",
      e2eeKeys: "userId",
      translations: "key, messageId, targetLang, cachedAt",
    });
    this.version(3).stores({
      chats: "id, kind, lastMessageAt, isPinned, isArchived, unreadCount",
      messages: "id, clientMessageId, conversationId, [conversationId+createdAt], createdAt, senderId, status, disappearingAt",
      contacts: "userId, phone, displayName",
      savedStickers: "id, packName, savedAt",
      pendingOutbox: "clientMessageId, conversationId, createdAt",
      e2eeKeys: "userId",
      translations: "key, messageId, targetLang, cachedAt",
    });
  }
}

export const indooDb = new IndooChatDatabase();

export async function purgeDisappearingMessages(): Promise<void> {
  await indooDb.transaction("rw", indooDb.messages, indooDb.chats, indooDb.translations,
    indooDb.pendingOutbox, async () => {
      const expired = await indooDb.messages.where("disappearingAt").belowOrEqual(Date.now()).toArray();
      if (!expired.length) return;
      const ids = expired.map((m) => m.id);
      await indooDb.translations.where("messageId").anyOf(ids).delete();
      await indooDb.pendingOutbox.bulkDelete(expired.map((m) => m.clientMessageId));
      await indooDb.messages.bulkDelete(ids);
      for (const chatId of new Set(expired.map((m) => m.conversationId))) {
        const last = (await indooDb.messages.where("conversationId").equals(chatId).sortBy("createdAt")).pop();
        await indooDb.chats.update(chatId, {
          lastMessagePreview: last?.decodedText ?? "",
          lastMessageAt: last?.createdAt ?? 0,
          lastMessageSenderId: last?.senderId ?? null,
        });
      }
    });
}

export const DEFAULT_STICKER_PACKS: SavedSticker[] = [
  { id: "stk-wave", label: "Hey!", emoji: "👋", url: "sticker://wave", packName: "Indoo Vibes", savedAt: 1 },
  { id: "stk-fire", label: "Lit!", emoji: "🔥", url: "sticker://fire", packName: "Indoo Vibes", savedAt: 2 },
  { id: "stk-heart", label: "Love", emoji: "💚", url: "sticker://heart", packName: "Indoo Vibes", savedAt: 3 },
  { id: "stk-laugh", label: "Haha!", emoji: "😂", url: "sticker://laugh", packName: "Indoo Vibes", savedAt: 4 },
  { id: "stk-cool", label: "Chill", emoji: "😎", url: "sticker://cool", packName: "Indoo Vibes", savedAt: 5 },
  { id: "stk-rocket", label: "Ship It", emoji: "🚀", url: "sticker://rocket", packName: "Indoo Vibes", savedAt: 6 },
  { id: "stk-party", label: "Party", emoji: "🥳", url: "sticker://party", packName: "Indoo Vibes", savedAt: 7 },
  { id: "stk-namaste", label: "Namaste", emoji: "🙏", url: "sticker://namaste", packName: "Indoo Vibes", savedAt: 8 },
  { id: "stk-clap", label: "Bravo", emoji: "👏", url: "sticker://clap", packName: "Indoo Vibes", savedAt: 9 },
  { id: "stk-100", label: "100%", emoji: "💯", url: "sticker://100", packName: "Indoo Vibes", savedAt: 10 },
  { id: "stk-mindblown", label: "Whoa", emoji: "🤯", url: "sticker://mindblown", packName: "Indoo Vibes", savedAt: 11 },
  { id: "stk-chai", label: "Chai Time", emoji: "☕", url: "sticker://chai", packName: "Indoo Vibes", savedAt: 12 },
];

