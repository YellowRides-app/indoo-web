/**
 * The application payload inside a Signal message, same as the phone
 * (message_encryption_layer.dart EncryptedMessagePayload + message_repository):
 *
 *   {"v":1,"t":<type>,"d":{"text","lang","mt","mediaUrl"?,"meta"?,"rId"?,"rTxt"?,"rName"?,"pollOptions"?}}
 *
 * `mt` is the phone's MessageType name (text, image, video, gif, poll,
 * document, contact, location, system); attachment details live in `d.meta`
 * with the phone's keys (fileName, fileSize, durationMs, lat/lng, …).
 */
import type { MessageContentType, RichMessageMeta, StatusReplySnapshot } from "@/db/indooDb";

/** EncryptedPayloadType ints, as EncryptedPayloadType.fromMessageType maps them. */
const PAYLOAD_TYPE = { text: 1, image: 2, file: 4 } as const;

type PhoneMeta = Record<string, unknown>;

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v && !Number.isNaN(Number(v)) ? Number(v) : undefined;
}
function str(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

function extOf(name?: string): string | undefined {
  const m = name?.match(/\.([A-Za-z0-9]{1,8})$/);
  return m ? m[1].toLowerCase() : undefined;
}

/** Web message → phone payload JSON string. */
export function webMetaToPhonePayload(
  meta: RichMessageMeta,
  opts: { lang?: string; clientMessageId?: string } = {}
): string {
  const kind = meta.kind;
  const phoneMeta: PhoneMeta = {};
  if (opts.clientMessageId) phoneMeta.cid = opts.clientMessageId;
  let mt = "text";
  let text = meta.text ?? "";
  let mediaUrl: string | undefined;
  let pollOptions: string[] | undefined;

  switch (kind) {
    case "image":
      mt = "image";
      mediaUrl = meta.mediaUrl;
      break;
    case "video":
      mt = "video";
      mediaUrl = meta.mediaUrl;
      if (meta.durationSecs) phoneMeta.durationMs = Math.round(meta.durationSecs * 1000);
      break;
    case "gif":
      mt = "gif";
      mediaUrl = meta.gifUrl || meta.mediaUrl;
      break;
    case "document":
    case "audio":
    case "voice_note": {
      mt = "document";
      mediaUrl = meta.mediaUrl;
      const name = meta.mediaName || (kind === "voice_note" ? "Voice message" : "Document");
      phoneMeta.fileName = name;
      if (meta.fileSize) phoneMeta.fileSize = meta.fileSize;
      const ext = extOf(name) || (kind === "voice_note" ? "webm" : undefined);
      if (ext) phoneMeta.ext = ext;
      if (kind !== "document") phoneMeta.kind = "audio";
      if (kind === "voice_note") {
        phoneMeta.voiceNote = true;
        if (meta.waveform) phoneMeta.waveform = meta.waveform;
      }
      if (meta.durationSecs) phoneMeta.durationMs = Math.round(meta.durationSecs * 1000);
      if (!text) text = name;
      break;
    }
    case "contact":
      mt = "contact";
      text = meta.contactName || text || "Contact";
      phoneMeta.contactName = meta.contactName || text;
      if (meta.contactPhone) phoneMeta.contactPhone = meta.contactPhone;
      if (meta.contactUserId) phoneMeta.contactUserId = meta.contactUserId;
      break;
    case "location":
    case "live_location":
      mt = "location";
      phoneMeta.lat = meta.latitude;
      phoneMeta.lng = meta.longitude;
      if (meta.address) phoneMeta.address = meta.address;
      phoneMeta.live = kind === "live_location" || Boolean(meta.isLive);
      if (meta.liveExpiresAt) phoneMeta.expiresAt = meta.liveExpiresAt;
      text = phoneMeta.live ? "Live location" : meta.address || text || "Location";
      break;
    case "poll":
      mt = "poll";
      text = meta.pollQuestion || text;
      pollOptions = meta.pollOptions;
      break;
    case "system":
      mt = "system";
      break;
    case "sticker":
      // The phone has no sticker type; it reads as text, the web restores it.
      text = meta.stickerLabel || text || "Sticker";
      phoneMeta.web = meta;
      break;
    case "media_album":
      mt = "image";
      mediaUrl = meta.albumItems?.[0]?.mediaUrl ?? meta.mediaUrl;
      phoneMeta.web = meta;
      break;
    default:
      break;
  }

  if (meta.control) Object.assign(phoneMeta, meta.control);
  if (meta.statusReply) phoneMeta.statusReply = meta.statusReply;
  if (meta.forwarded) phoneMeta.forwarded = true;
  if (meta.viewOnce && mediaUrl) phoneMeta.viewOnce = true;
  if (meta.e2ee?.k && mediaUrl) {
    phoneMeta.e2ee = { v: 1, k: meta.e2ee.k, ext: meta.e2ee.ext ?? "", ...(meta.e2ee.tk ? { tk: meta.e2ee.tk } : {}), ...(meta.e2ee.p && !meta.viewOnce ? { p: meta.e2ee.p } : {}) };
  }

  const d: Record<string, unknown> = { text, lang: opts.lang || "en", mt };
  if (mediaUrl) d.mediaUrl = mediaUrl;
  if (Object.keys(phoneMeta).length) d.meta = phoneMeta;
  if (pollOptions?.length) d.pollOptions = pollOptions;
  if (meta.replyTo) {
    d.rId = meta.replyTo.id;
    d.rTxt = meta.replyTo.preview;
    d.rName = meta.replyTo.senderName;
  }
  const t = mt === "image" ? PAYLOAD_TYPE.image : mt === "document" ? PAYLOAD_TYPE.file : PAYLOAD_TYPE.text;
  return JSON.stringify({ v: 1, t, d });
}

function isViewOnce(meta: unknown): boolean {
  const m = (meta && typeof meta === "object" ? meta : {}) as PhoneMeta;
  return m.viewOnce === true || m.isViewOnce === true;
}

/**
 * What this browser may keep of a payload. A view-once photo or video opens one
 * time, on the phone: its link, file key, blurred preview and caption are dropped
 * here, so nothing on the web can show it. Other payloads are returned unchanged.
 */
export function withoutViewOnceMedia(plaintext: string): string {
  if (!plaintext.includes("iewOnce")) return plaintext;
  try {
    const p = JSON.parse(plaintext) as { v?: unknown; t?: unknown; d?: Record<string, unknown> };
    if (!p?.d || !isViewOnce(p.d.meta)) return plaintext;
    const m = p.d.meta as PhoneMeta;
    const meta = { viewOnce: true, opened: m.opened === true, cid: m.cid };
    return JSON.stringify({ v: p.v, t: p.t, d: { mt: p.d.mt, meta } });
  } catch {
    return plaintext;
  }
}

/** A saved payload after its message was edited, deleted for everyone or (view once) opened. */
export function changedPayload(plaintext: string, change: { text?: string; revoked?: boolean; opened?: boolean }): string {
  if (change.revoked) return JSON.stringify({ v: 1, t: PAYLOAD_TYPE.text, d: { text: "", mt: "text", meta: { revoked: true } } });
  let p: { v?: unknown; t?: unknown; d?: Record<string, unknown> } | null = null;
  try {
    p = JSON.parse(plaintext);
  } catch {
    // Legacy raw text: rebuilt below.
  }
  const d: Record<string, unknown> = p?.d && typeof p.d === "object" ? p.d : { mt: "text" };
  const meta = { ...(d.meta && typeof d.meta === "object" ? d.meta : {}), ...(change.opened ? { opened: true } : { edited: true }) };
  return JSON.stringify({ v: p?.v ?? 1, t: p?.t ?? PAYLOAD_TYPE.text, d: { ...d, ...(change.text !== undefined ? { text: change.text } : {}), meta } });
}

/** One message of the history file a phone sends to a new browser (history_sync_service.dart). */
export interface PhoneHistoryMessage {
  /** The sender's client id. */
  id: string;
  /** Sender; "me" for the phone's own messages. */
  s: string;
  /** Sent by me. */
  o: boolean;
  t?: string;
  mt?: string;
  at: number;
  u?: string;
  meta?: Record<string, unknown>;
  lang?: string;
  r?: { id?: string; t?: string; n?: string };
  rx?: Record<string, string[]>;
  st?: boolean;
  status?: string;
}

/** History message → the payload JSON its live copy carries, without view-once media. */
export function historyToPhonePayload(m: PhoneHistoryMessage): string {
  const t = m.mt === "image" ? PAYLOAD_TYPE.image : m.mt === "document" ? PAYLOAD_TYPE.file : PAYLOAD_TYPE.text;
  const d = {
    text: m.t ?? "",
    lang: m.lang,
    mt: m.mt,
    mediaUrl: m.u,
    meta: m.meta,
    rId: m.r?.id,
    rTxt: m.r?.t,
    rName: m.r?.n,
  };
  return withoutViewOnceMedia(JSON.stringify({ v: 1, t, d }));
}

/** Phone payload JSON string (or legacy raw text) → web meta. */
export function phonePayloadToWebMeta(plaintext: string): RichMessageMeta {
  let d: Record<string, unknown>;
  try {
    const parsed = JSON.parse(plaintext) as { d?: unknown };
    if (!parsed || typeof parsed !== "object" || typeof parsed.d !== "object" || !parsed.d) {
      return { kind: "text", text: plaintext };
    }
    d = parsed.d as Record<string, unknown>;
  } catch {
    return { kind: "text", text: plaintext };
  }

  const m = (typeof d.meta === "object" && d.meta ? d.meta : {}) as PhoneMeta;
  if (str(m.ctl)) {
    return { kind: "control", control: { ctl: String(m.ctl), target: String(m.target ?? ""), text: typeof m.text === "string" ? m.text : undefined } };
  }
  if (m.revoked === true) return { kind: "text", revoked: true };
  if (isViewOnce(m)) {
    return { kind: "view_once", viewOnce: { video: d.mt === "video", opened: m.opened === true } };
  }
  if (m.web && typeof m.web === "object" && typeof (m.web as RichMessageMeta).kind === "string") {
    return m.web as RichMessageMeta;
  }
  const text = typeof d.text === "string" ? d.text : "";
  const mediaUrl = str(d.mediaUrl);
  const mt = str(d.mt) ?? "text";
  const durationMs = num(m.durationMs);
  let meta: RichMessageMeta;

  switch (mt) {
    case "image":
      meta = { kind: "image", text: text || undefined, mediaUrl };
      break;
    case "video":
      meta = { kind: "video", text: text || undefined, mediaUrl, durationSecs: durationMs ? durationMs / 1000 : undefined };
      break;
    case "gif":
      meta = { kind: "gif", text: text || undefined, gifUrl: mediaUrl, mediaUrl };
      break;
    case "document": {
      const isAudio = m.kind === "audio";
      const kind: MessageContentType = isAudio ? (m.voiceNote ? "voice_note" : "audio") : "document";
      meta = {
        kind,
        mediaUrl,
        mediaName: str(m.fileName) ?? text,
        fileSize: num(m.fileSize),
        durationSecs: durationMs ? durationMs / 1000 : undefined,
        waveform: Array.isArray(m.waveform) ? (m.waveform as number[]) : undefined,
      };
      break;
    }
    case "contact":
      meta = {
        kind: "contact",
        text,
        contactName: str(m.contactName) ?? text,
        contactPhone: str(m.contactPhone),
        contactUserId: str(m.contactUserId),
      };
      break;
    case "location": {
      const live = m.live === true;
      meta = {
        kind: live ? "live_location" : "location",
        text,
        latitude: num(m.lat),
        longitude: num(m.lng),
        address: str(m.address),
        isLive: live,
        liveExpiresAt: num(m.expiresAt),
      };
      break;
    }
    case "poll":
      meta = {
        kind: "poll",
        text,
        pollQuestion: text,
        pollOptions: Array.isArray(d.pollOptions) ? (d.pollOptions as unknown[]).map(String) : undefined,
      };
      break;
    case "system":
      meta = { kind: "system", text };
      break;
    default:
      meta = { kind: "text", text };
  }

  const sr = m.statusReply;
  if (sr && typeof sr === "object") meta.statusReply = sr as StatusReplySnapshot;
  if (m.forwarded === true) meta.forwarded = true;
  if (m.edited === true) meta.edited = true;
  const e2ee = m.e2ee as Record<string, unknown> | undefined;
  if (e2ee && typeof e2ee === "object" && str(e2ee.k)) {
    meta.e2ee = { v: num(e2ee.v) ?? 1, k: str(e2ee.k), ext: str(e2ee.ext), tk: str(e2ee.tk), p: str(e2ee.p) };
  }
  const rId = str(d.rId);
  if (rId) {
    meta.replyTo = { id: rId, senderName: str(d.rName) ?? "", preview: str(d.rTxt) ?? "" };
  }
  return meta;
}
