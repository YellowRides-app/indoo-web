import { decodeCiphertext, encodeCiphertext, generateUuid } from "@/lib/utils";
import type { LocalMessage, MessageContentType, RichMessageMeta } from "@/db/indooDb";
import type { RawMessage } from "@/types/api";
import type { WsMessageCreatedPayload } from "@/types/ws";
import { registerPreviewBuilder, signalService, waitingPlaceholder, type ResolvedContent } from "@/services/signal/signalService";
import { useAuthStore } from "@/store/useAuthStore";
import { indooDb } from "@/db/indooDb";

const ENVELOPE_PREFIX = "__INDOO_V1__:";

/**
 * True for base64 that is binary, not text: a Signal ciphertext (or any other
 * encrypted blob) this browser cannot read. It must never be shown raw.
 */
export function isOpaqueCiphertext(ciphertext: string | null | undefined): boolean {
  if (!ciphertext) return false;
  const cleaned = ciphertext.trim();
  if (cleaned.length < 16 || cleaned.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    return false;
  }
  try {
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    // Readable text. Real ciphertext (random bytes) is practically never valid UTF-8.
    return false;
  } catch {
    return true;
  }
}

/** Short text for a message (chat list preview, notifications). */
export function previewForMeta(parsed: RichMessageMeta): string {
  return (
    parsed.text ||
    (parsed.kind === "voice_note"
      ? "Voice message"
      : parsed.kind === "sticker"
        ? parsed.stickerLabel || "Sticker"
        : parsed.kind === "gif"
          ? "GIF"
          : parsed.kind === "image"
            ? "Photo"
            : parsed.kind === "video"
              ? "Video"
              : parsed.kind === "document" || parsed.kind === "audio"
                ? parsed.mediaName || "Document"
                : parsed.kind === "live_location"
                  ? "Live location"
                  : parsed.kind === "location"
                    ? parsed.address || "Location"
                    : parsed.kind === "contact"
                      ? parsed.contactName || "Contact"
                      : parsed.kind === "poll"
                        ? `Poll: ${parsed.pollQuestion || "Vote"}`
                        : parsed.kind === "view_once"
                          ? parsed.viewOnce?.video
                            ? "Video"
                            : "Photo"
                          : "")
  );
}

registerPreviewBuilder(previewForMeta);

export function encodeRichPayload(meta: RichMessageMeta): string {
  if (
    meta.kind === "text" &&
    !meta.replyTo &&
    !meta.translatedTo &&
    !meta.forwarded &&
    !meta.statusReply &&
    !meta.statusReplyText
  ) {
    return encodeCiphertext(meta.text ?? "");
  }
  return encodeCiphertext(`${ENVELOPE_PREFIX}${JSON.stringify(meta)}`);
}

const KNOWN_MESSAGE_TYPES = new Set<MessageContentType>([
  "text",
  "image",
  "media_album",
  "video",
  "document",
  "audio",
  "voice_note",
  "sticker",
  "gif",
  "contact",
  "location",
  "live_location",
  "poll",
  "system",
  "undecryptable",
  "unsupported",
  "status_reply",
  "view_once",
]);

export function decodeRichPayload(ciphertext: string): {
  decodedText: string;
  contentType: MessageContentType;
  meta?: RichMessageMeta;
} {
  if (isOpaqueCiphertext(ciphertext)) {
    return {
      decodedText: waitingPlaceholder(),
      contentType: "undecryptable",
      meta: { kind: "undecryptable" },
    };
  }
  const plain = decodeCiphertext(ciphertext);
  if (plain.startsWith(ENVELOPE_PREFIX)) {
    try {
      const parsed = JSON.parse(plain.slice(ENVELOPE_PREFIX.length)) as RichMessageMeta;
      const resolvedType: MessageContentType = KNOWN_MESSAGE_TYPES.has(parsed.kind) ? parsed.kind : "unsupported";
      const previewText = previewForMeta(parsed);
      return {
        decodedText: previewText,
        contentType: resolvedType,
        meta: parsed,
      };
    } catch {
      const body = plain.slice(ENVELOPE_PREFIX.length);
      const kindMatch = body.match(/"kind"\s*:\s*"([^"]+)"/);
      const textMatch = body.match(/"text"\s*:\s*"([^"]+)"/);
      const nameMatch = body.match(/"mediaName"\s*:\s*"([^"]+)"/);
      const addrMatch = body.match(/"address"\s*:\s*"([^"]+)"/);
      const kind = (kindMatch?.[1] as MessageContentType) || "text";
      const label =
        textMatch?.[1] ||
        addrMatch?.[1] ||
        nameMatch?.[1] ||
        (kind === "voice_note"
          ? "Voice message"
          : kind === "sticker"
            ? "Sticker"
            : kind === "gif"
              ? "GIF"
              : kind === "image"
                ? "Photo"
                : kind === "video"
                  ? "Video"
                  : kind === "document"
                    ? "Document"
                    : kind === "live_location"
                      ? "Live location"
                      : kind === "location"
                        ? "Location"
                        : "Message");
      return { decodedText: label, contentType: kind };
    }
  }
  return { decodedText: plain, contentType: "text" };
}

function parseTimestampMs(raw?: number | string): number {
  if (typeof raw === "number") {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === "string") {
    const asNum = Number(raw);
    if (!Number.isNaN(asNum)) return asNum > 1e12 ? asNum : asNum * 1000;
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
}

export function normalizeRestMessage(raw: RawMessage): LocalMessage {
  const id = raw.id ?? raw.messageId ?? generateUuid();
  const conversationId = raw.conversationId ?? raw.conversation_id ?? "";
  const senderId = raw.senderId ?? raw.sender_id ?? "";
  const messageType = raw.messageType ?? raw.message_type ?? 2;
  const mediaKey = raw.mediaKey ?? raw.media_key ?? null;
  const mediaId = raw.mediaId ?? raw.media_id ?? null;
  const clientMessageId = raw.clientMessageId ?? raw.client_message_id ?? id;
  const replyToMessageId = raw.replyToMessageId ?? raw.reply_to_message_id ?? null;
  const createdAt = parseTimestampMs(raw.createdAt ?? raw.created_at);
  const { decodedText, contentType, meta } = decodeRichPayload(raw.ciphertext);

  return {
    id,
    clientMessageId,
    conversationId,
    senderId,
    ciphertext: raw.ciphertext,
    decodedText,
    contentType,
    meta,
    messageType,
    mediaId,
    mediaKey,
    replyToMessageId,
    status: raw.status ?? 0,
    bucket: raw.bucket ?? 0,
    createdAt,
    disappearingAt: raw.disappearing_at ?? null,
    editedAt: raw.editedAt ?? null,
    isEdited: Boolean(raw.editedAt),
    isDeleted: Boolean(raw.isDeleted),
  };
}

/** Device fields a Signal-aware server sends alongside a message (MULTIDEVICE_E2EE_CONTRACT.md). */
export interface SignalExtra {
  senderDeviceId?: string | null;
  fromOwnDevice?: boolean;
  deviceCopyMissing?: boolean;
}

export function signalExtraOf(raw: unknown): SignalExtra {
  const r = (raw ?? {}) as Record<string, unknown>;
  const sd = r.senderDeviceId ?? r.sender_device_id;
  return {
    senderDeviceId: typeof sd === "string" && sd.length > 0 ? sd : null,
    fromOwnDevice: r.fromOwnDevice === true,
    deviceCopyMissing: r.deviceCopyMissing === true || r.device_copy_missing === true,
  };
}

function withContent(msg: LocalMessage, content: ResolvedContent): LocalMessage {
  const revoked = content.meta?.revoked === true;
  return {
    ...msg,
    decodedText: revoked ? "This message was deleted" : content.decodedText,
    contentType: content.contentType,
    meta: content.meta,
    isDeleted: msg.isDeleted || revoked,
    isEdited: msg.isEdited || content.meta?.edited === true,
  };
}

/**
 * On a linked web session, reads a Signal message (decrypting once, or from the
 * local plaintext cache). Plain messages and sessions without a linked device
 * are returned unchanged, so the old envelope path keeps working.
 */
export async function applySignalToLocal(msg: LocalMessage, extra: SignalExtra): Promise<LocalMessage> {
  // My own message: the server has no copy for this web device. Keep the text this
  // browser already has (it wrote it), instead of showing "Waiting" for my own bubble.
  const selfId = useAuthStore.getState().user?.userId;
  if (extra.deviceCopyMissing && selfId && msg.senderId === selfId) {
    const local = (await indooDb.messages.get(msg.id)) ?? (await indooDb.messages.get(msg.clientMessageId));
    if (local && local.contentType !== "undecryptable" && local.decodedText) {
      return { ...msg, decodedText: local.decodedText, contentType: local.contentType, meta: local.meta };
    }
  }
  // No ciphertext for this device (e.g. my own sent message, which the server
  // returns without a copy or device flags): use the plaintext this browser
  // cached when it sent it, or keep the local copy, never overwrite it with "".
  if (!msg.ciphertext) {
    const cached = await signalService.cached([msg.id, msg.clientMessageId]);
    if (cached) return withContent(msg, cached);
    const local = (await indooDb.messages.get(msg.id)) ?? (await indooDb.messages.get(msg.clientMessageId));
    if (local && local.decodedText) {
      return { ...msg, ciphertext: local.ciphertext, decodedText: local.decodedText, contentType: local.contentType, meta: local.meta };
    }
    // Nothing to decrypt and nothing cached (e.g. a group message whose Sender
    // Key this browser never received): show "Waiting", not an empty bubble.
    if (msg.contentType === "text" && !msg.decodedText && !msg.meta) {
      return { ...msg, decodedText: waitingPlaceholder(), contentType: "undecryptable", meta: { kind: "undecryptable" } };
    }
  }
  // Group Sender Key message (phone wire format): decrypt with the sender's key.
  if (msg.ciphertext && signalService.isGroupCiphertext(msg.ciphertext)) {
    const group = await signalService.resolveGroupIncoming({
      id: msg.id,
      clientMessageId: msg.clientMessageId,
      conversationId: msg.conversationId,
      senderId: msg.senderId,
      ciphertext: msg.ciphertext,
    });
    if (group) return withContent(msg, group);
  }
  const signalLike =
    Boolean(extra.deviceCopyMissing) ||
    Boolean(extra.fromOwnDevice) ||
    Boolean(extra.senderDeviceId) ||
    isOpaqueCiphertext(msg.ciphertext);
  if (!signalLike) return msg;
  const content = await signalService.resolveIncoming({
    id: msg.id,
    clientMessageId: msg.clientMessageId,
    conversationId: msg.conversationId,
    senderId: msg.senderId,
    senderDeviceId: extra.senderDeviceId ?? null,
    fromOwnDevice: extra.fromOwnDevice,
    ciphertext: msg.ciphertext,
    deviceCopyMissing: extra.deviceCopyMissing,
  });
  if (!content) return msg;
  return withContent(msg, content);
}

export function normalizeWsMessage(payload: WsMessageCreatedPayload): LocalMessage {
  const { decodedText, contentType, meta } = decodeRichPayload(payload.ciphertext);
  return {
    id: payload.messageId,
    clientMessageId: payload.clientMessageId || payload.messageId,
    conversationId: payload.conversationId,
    senderId: payload.senderId,
    ciphertext: payload.ciphertext,
    decodedText,
    contentType,
    meta,
    messageType: payload.messageType ?? 2,
    mediaId: payload.mediaId ?? null,
    mediaKey: payload.mediaKey ?? null,
    status: 1,
    bucket: payload.bucket ?? 0,
    createdAt: payload.timestamp ?? Date.now(),
    disappearingAt: payload.disappearingAt ?? null,
  };
}

