import { indooDb } from "@/db/indooDb";
import { isEmojiReaction, removeUserReaction, setUserReaction } from "@/lib/reactions";
import { generateUuid } from "@/lib/utils";
import { useAuthStore } from "@/store/useAuthStore";

interface OutboxReaction {
  eventId: string;
  conversationId: string;
  messageId: string;
  emoji: string;
  action: "add" | "remove";
  sent?: boolean;
}

type SendFn = (payload: Record<string, unknown>) => void;

const MAX_WAITING = 200;

/**
 * Coordinates reliable WebSocket reaction syncing (REACTION_SYNC / REACTION_STORED /
 * REACTION_SYNC_DONE / REACTION_ACK) matching reaction_sync_service.dart.
 */
class ReactionSyncController {
  private confirms: boolean | null = null;
  private newest = new Map<string, number>();
  private newestAdded = new Map<string, number>();
  private waiting: Array<Record<string, unknown>> = [];
  private sender: SendFn | null = null;

  private userId(): string {
    return useAuthStore.getState().user?.userId || "me";
  }

  private outboxKey(): string {
    return `indoochat_reaction_outbox_${this.userId()}`;
  }

  private readOutbox(): OutboxReaction[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(this.outboxKey());
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as OutboxReaction[]) : [];
    } catch {
      return [];
    }
  }

  private writeOutbox(items: OutboxReaction[]) {
    if (typeof window === "undefined") return;
    try {
      if (items.length === 0) localStorage.removeItem(this.outboxKey());
      else localStorage.setItem(this.outboxKey(), JSON.stringify(items));
    } catch {
      // ignore storage errors
    }
  }

  onConnected(send: SendFn) {
    this.sender = send;
    this.confirms = null;
    send({ type: "REACTION_SYNC" });
  }

  onDisconnected() {
    this.confirms = null;
    this.sender = null;
  }

  queue(conversationId: string, wireId: string, emoji: string, added: boolean, send: SendFn) {
    this.sender = send;
    const all = this.readOutbox();
    const unsentIdx = all.findIndex(
      (e) => !e.sent && e.messageId === wireId && e.emoji === emoji && e.conversationId === conversationId
    );
    if (unsentIdx >= 0) {
      all.splice(unsentIdx, 1);
      this.writeOutbox(all);
      return;
    }
    all.push({
      eventId: generateUuid(),
      conversationId,
      messageId: wireId,
      emoji,
      action: added ? "add" : "remove",
    });
    this.writeOutbox(all);
    if (this.confirms !== null) {
      this.flush(true);
    }
  }

  private flush(onlyNew = false) {
    if (!this.sender) return;
    const all = this.readOutbox();
    if (all.length === 0) return;
    const uid = this.userId();
    let changed = false;
    for (const item of all) {
      if (onlyNew && item.sent) continue;
      item.sent = true;
      changed = true;
      const { sent: _ignore, ...wire } = item;
      void _ignore;
      this.sender({
        type: "MESSAGE_REACTION",
        payload: { ...wire, userId: uid },
      });
    }
    if (this.confirms === false) {
      this.writeOutbox([]);
    } else if (changed) {
      this.writeOutbox(all);
    }
  }

  async onFrame(type: string, parsed: Record<string, unknown>, payload: Record<string, unknown>): Promise<boolean> {
    if (type === "MESSAGE_REACTION" || type === "message_reaction") {
      await this.receive(payload);
      return true;
    }
    if (type === "REACTION_STORED") {
      const eventId = typeof parsed.eventId === "string" ? parsed.eventId : "";
      if (eventId) {
        this.writeOutbox(this.readOutbox().filter((e) => e.eventId !== eventId));
      }
      return true;
    }
    if (type === "REACTION_SYNC_DONE") {
      this.confirms = true;
      this.flush();
      return true;
    }
    if (type === "ERROR" && parsed.code === "UNKNOWN_TYPE" && this.confirms === null) {
      this.confirms = false;
      this.flush();
      return true;
    }
    return false;
  }

  async onMessagesStored() {
    if (this.waiting.length === 0) return;
    const pending = [...this.waiting];
    this.waiting = [];
    for (const p of pending) {
      await this.receive(p);
    }
  }

  private async receive(p: Record<string, unknown>) {
    const wireId = typeof p.messageId === "string" ? p.messageId : "";
    const emoji = typeof p.emoji === "string" ? p.emoji : "";
    const uid = typeof p.userId === "string" ? p.userId : "";
    if (!wireId || !emoji || !uid || emoji.startsWith("poll:")) return;

    const seqNum = p.seq !== undefined && p.seq !== null ? Number(p.seq) : NaN;
    const hasSeq = Number.isFinite(seqNum);
    const added = p.action === "add" ? true : p.action === "remove" ? false : null;

    const key = `${wireId}|${uid}|${emoji}`;
    const person = `${wireId}|${uid}`;
    const replaces = added === true && isEmojiReaction(emoji);

    const alreadyApplied =
      hasSeq &&
      (seqNum <= (this.newest.get(key) ?? -Infinity) ||
        (replaces && seqNum <= (this.newestAdded.get(person) ?? -Infinity)));

    let handled = alreadyApplied;
    if (!alreadyApplied) {
      const msg =
        (await indooDb.messages.get(wireId)) ??
        (await indooDb.messages.where("clientMessageId").equals(wireId).first());
      if (!msg) {
        if (hasSeq && this.waiting.some((w) => w.seq === p.seq && w.emoji === emoji)) return;
        if (this.waiting.length >= MAX_WAITING) this.waiting.shift();
        this.waiting.push(p);
        return;
      }
      const nextReactions =
        added === true
          ? setUserReaction(msg.reactions, uid, emoji)
          : added === false
            ? removeUserReaction(msg.reactions, uid, emoji)
            : (msg.reactions?.[emoji] ?? []).includes(uid)
              ? removeUserReaction(msg.reactions, uid, emoji)
              : setUserReaction(msg.reactions, uid, emoji);

      await indooDb.messages.update(msg.id, { reactions: nextReactions });
      handled = true;
      if (hasSeq && added !== null) {
        this.newest.set(key, seqNum);
        if (replaces) this.newestAdded.set(person, seqNum);
      }
    }

    if (handled && hasSeq && this.sender) {
      this.sender({
        type: "REACTION_ACK",
        payload: {
          messageId: wireId,
          userId: uid,
          emoji,
          seq: String(seqNum),
        },
      });
    }
  }
}

export const reactionSync = new ReactionSyncController();
