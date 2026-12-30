"use client";

/**
 * Old messages for a browser that was just linked. The phone sends a gzipped,
 * encrypted file with the last messages of each chat (history_sync_service.dart);
 * its link and key come in a `device_sync` frame, see signalService.takeDeviceSync.
 */
import { indooDb, type LocalChat, type LocalMessage } from "@/db/indooDb";
import { ensureCacheOwner } from "@/services/authService";
import { chatService, readClearedMark } from "@/services/chatService";
import { decryptMediaBytes, downloadSealedMedia } from "@/services/e2eeMedia";
import { historyToPhonePayload, type PhoneHistoryMessage } from "@/services/signal/phonePayload";
import { contentFromPlaintext, signalService, type WaitingHistory } from "@/services/signal/signalService";

/** The phone puts at most this many chats in the file. */
const MAX_CHATS = 200;
const TRIES = 3;
const RETRY_MS = 10_000;
const GIVE_UP_MS = 7 * 24 * 60 * 60_000;
/** Messages per save: every save makes the open screens read their lists again. */
const BATCH = 2_000;

const NOT_SHOWN = new Set(["undecryptable", "unsupported", "system"]);
/** Phone status → web status. Messages that never left the phone have none. */
const STATUS: Record<string, number> = { sent: 0, delivered: 1, read: 2 };

interface HistoryChat {
  /** Conversation id, or the other person's user id in some 1:1 chats. */
  id: string;
  group?: boolean;
  messages: PhoneHistoryMessage[];
}

interface OldMessage {
  row: LocalMessage;
  plaintext: string;
}

let running: Promise<void> | null = null;

/** Loads the history file my phone sent, if one is waiting. Safe to call often. */
export function loadPhoneHistory(): Promise<void> {
  running ??= load()
    .catch((err) => console.debug("Phone history deferred:", err))
    .finally(() => {
      running = null;
    });
  return running;
}

async function load(): Promise<void> {
  let failures = 0;
  for (;;) {
    const file = await signalService.waitingHistory();
    if (!file) return;
    if (Date.now() - file.receivedAt < GIVE_UP_MS) {
      try {
        const sealed = await downloadSealedMedia(file.url);
        const chats = sealed && (await readFile(file, sealed));
        if (chats) await saveChats(chats);
      } catch (err) {
        // Offline or the server is busy. The next connect tries again too.
        if (++failures >= TRIES) throw err;
        await new Promise((r) => setTimeout(r, RETRY_MS));
        continue;
      }
    }
    await signalService.historyDone(file.id);
  }
}

/** Null when the file is broken: another download would not help. */
async function readFile(file: WaitingHistory, sealed: Uint8Array<ArrayBuffer>): Promise<HistoryChat[] | null> {
  try {
    const plain = new Blob([await decryptMediaBytes(sealed, file.key)]);
    const text = file.gzip ? plain.stream().pipeThrough(new DecompressionStream("gzip")) : plain.stream();
    const { chats } = (await new Response(text).json()) as { chats?: HistoryChat[] };
    return Array.isArray(chats) ? chats : null;
  } catch (err) {
    console.debug("Phone history can't be read:", err);
    return null;
  }
}

async function saveChats(chats: HistoryChat[]): Promise<void> {
  const selfId = signalService.linkedSession()?.userId;
  if (!selfId) return;
  // Another account's cache is wiped now, not after these messages are saved.
  await ensureCacheOwner(selfId);
  // Chats first: they say which ones have a disappearing timer.
  await chatService.syncMoreChats(MAX_CHATS);
  const known = await indooDb.chats.toArray();
  const names = new Map((await indooDb.contacts.toArray()).map((c) => [c.userId, c.displayName]));
  let batch: OldMessage[] = [];
  for (const { id, group, messages } of chats) {
    const chat = known.find((c) => c.kind !== "channel" && (c.id === id || (!group && c.peerUserId === id)));
    if (!chat || !Array.isArray(messages)) continue;
    batch.push(...messagesOf(chat, messages, selfId, names));
    if (batch.length < BATCH) continue;
    await saveMessages(batch);
    batch = [];
  }
  await saveMessages(batch);
}

/** The messages of one chat that this browser may show, oldest first. */
function messagesOf(
  chat: LocalChat,
  messages: PhoneHistoryMessage[],
  selfId: string,
  names: Map<string, string>
): OldMessage[] {
  const cleared = readClearedMark(chat.id);
  const timerMs = (chat.disappearingTtl ?? 0) * 1000;
  const out: OldMessage[] = [];
  let lastAt = 0;

  for (const m of [...messages].sort((a, b) => a.at - b.at)) {
    const status = STATUS[m.status ?? ""];
    if (!m.id || !(m.at > 0) || status === undefined || NOT_SHOWN.has(m.mt ?? "")) continue;
    // The phone keeps whole seconds: one more millisecond keeps the order inside a second.
    const createdAt = Math.max(m.at, lastAt + 1);
    lastAt = createdAt;
    if (cleared && m.at <= cleared.at && !(cleared.keepStarred && m.st)) continue;
    // The file does not say when a message disappears, so the chat's timer counts from its time.
    const disappearingAt = timerMs > 0 ? createdAt + timerMs : null;
    if (disappearingAt !== null && disappearingAt <= Date.now()) continue;

    const plaintext = historyToPhonePayload(m);
    const { meta, decodedText, contentType } = contentFromPlaintext(plaintext);
    const isDeleted = m.meta?.revoked === true;
    const reactions = Object.entries(m.rx ?? {}).filter(([emoji]) => !/^(poll|rsvp):/.test(emoji));
    const row: LocalMessage = {
      id: m.id,
      clientMessageId: m.id,
      conversationId: chat.id,
      senderId: m.o ? selfId : m.s,
      senderName: m.o ? undefined : names.get(m.s),
      ciphertext: "",
      decodedText: isDeleted ? "This message was deleted" : decodedText,
      contentType,
      meta,
      messageType: 2,
      replyToMessageId: m.r?.id ?? null,
      status,
      bucket: 0,
      createdAt,
      disappearingAt,
      isEdited: m.meta?.edited === true,
      isDeleted,
      isStarred: m.st === true,
      reactions: reactions.length > 0 ? Object.fromEntries(reactions) : undefined,
    };
    out.push({ row, plaintext });
  }
  return out;
}

/** Adds what is not here yet. A message this browser can already read stays as it is. */
async function saveMessages(batch: OldMessage[]): Promise<void> {
  if (batch.length === 0) return;
  const rows = batch.map((m) => m.row);
  await signalService.rememberHistory(
    batch.map(({ row, plaintext }) => ({ id: row.id, conversationId: row.conversationId, plaintext }))
  );

  await indooDb.transaction("rw", indooDb.messages, async () => {
    const ids = rows.map((r) => r.id);
    const here = new Map<string, LocalMessage>();
    for (const m of await indooDb.messages.where("clientMessageId").anyOf(ids).toArray()) here.set(m.clientMessageId, m);
    for (const m of await indooDb.messages.bulkGet(ids)) if (m) here.set(m.id, m);

    const changed: LocalMessage[] = [];
    for (const row of rows) {
      const old = here.get(row.id);
      if (!old) {
        changed.push(row);
      } else if (old.contentType === "undecryptable") {
        // The server's copy, unreadable here: keep its ids and time, add the content.
        changed.push({
          ...row,
          id: old.id,
          clientMessageId: old.clientMessageId,
          ciphertext: old.ciphertext,
          messageType: old.messageType,
          bucket: old.bucket,
          createdAt: old.createdAt,
          disappearingAt: old.disappearingAt ?? row.disappearingAt,
          status: Math.max(old.status, row.status),
          reactions: old.reactions ?? row.reactions,
          isStarred: old.isStarred || row.isStarred,
          isDeleted: old.isDeleted || row.isDeleted,
        });
      } else if (row.isDeleted && !old.isDeleted) {
        changed.push({ ...old, isDeleted: true, decodedText: row.decodedText });
      }
    }
    await indooDb.messages.bulkPut(changed);
  });
}
