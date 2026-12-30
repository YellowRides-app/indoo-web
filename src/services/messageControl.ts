import { indooDb, type LocalMessage } from "@/db/indooDb";
import { signalService } from "@/services/signal/signalService";

/**
 * Edit, delete for everyone, pin and "view once opened": like the phone
 * (message_repository.dart applyControl), these travel as an encrypted message
 * that changes an earlier one and is never shown itself.
 */
export interface MessageControl {
  ctl: string;
  /** The changed message's id as its sender made it (phone: meta 'cid'). */
  target: string;
  text?: string;
}

/** Same limits as the phone (chat_controller.dart). */
export const EDIT_WINDOW_MS = 15 * 60_000;
export const REVOKE_WINDOW_MS = 2 * 24 * 60 * 60_000;

export function isControlMessage(m: LocalMessage): boolean {
  return m.contentType === "control";
}

async function findTarget(conversationId: string, target: string): Promise<LocalMessage | undefined> {
  const row =
    (await indooDb.messages.where("clientMessageId").equals(target).first()) ?? (await indooDb.messages.get(target));
  return row?.conversationId === conversationId ? row : undefined;
}

/** Applies a control from [senderId]; false when its message is not here or not theirs to change. */
export async function applyControl(
  conversationId: string,
  senderId: string,
  control: MessageControl,
  at = Date.now()
): Promise<boolean> {
  const row = await findTarget(conversationId, control.target);
  if (!row) return false;
  const ids = [row.id, row.clientMessageId];
  const isAuthor = row.senderId === senderId;
  const meta = row.meta ?? { kind: row.contentType };

  switch (control.ctl) {
    case "edit": {
      if (!isAuthor || row.isDeleted) return false;
      const text = control.text ?? "";
      await signalService.changeSaved(ids, { text });
      await indooDb.messages.update(row.id, {
        decodedText: text,
        // The old translation no longer matches the text.
        meta: { ...meta, text, translatedFrom: undefined, translatedTo: undefined, originalText: undefined },
        editedAt: new Date(at).toISOString(),
        isEdited: true,
      });
      break;
    }
    case "revoke":
      if (!isAuthor) return false;
      await signalService.changeSaved(ids, { revoked: true });
      await indooDb.messages.update(row.id, {
        ciphertext: "",
        decodedText: "This message was deleted",
        contentType: "text",
        meta: { kind: "text", revoked: true },
        mediaId: null,
        mediaKey: null,
        replyToMessageId: null,
        reactions: undefined,
        isDeleted: true,
      });
      break;
    case "viewed":
      if (!meta.viewOnce) return false;
      await signalService.changeSaved(ids, { opened: true });
      await indooDb.messages.update(row.id, { meta: { ...meta, viewOnce: { ...meta.viewOnce, opened: true } } });
      break;
    case "pin":
    case "unpin":
      await indooDb.messages.update(row.id, { meta: { ...meta, pinnedAt: control.ctl === "pin" ? at : null } });
      break;
    default:
      return false;
  }

  if (control.ctl === "edit" || control.ctl === "revoke") {
    const last = (await indooDb.messages.where("conversationId").equals(conversationId).sortBy("createdAt")).pop();
    if (last?.id === row.id) await indooDb.chats.update(conversationId, { lastMessagePreview: last.decodedText });
  }
  return true;
}

/** Applies a received control once; history brings the same one again on every sync. */
export async function applyControlMessage(msg: LocalMessage): Promise<void> {
  const control = msg.meta?.control;
  if (!control || (await signalService.isControlDone(msg.clientMessageId))) return;
  if (await applyControl(msg.conversationId, msg.senderId, control, msg.createdAt)) {
    await signalService.markControlDone(msg.clientMessageId);
  }
}
