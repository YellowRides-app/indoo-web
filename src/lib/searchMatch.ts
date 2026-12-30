import type { LocalMessage } from "@/db/indooDb";

/** Matches a local message against a lowercase search query across text, captions, media names, and content kinds. */
export function messageMatchesQuery(m: LocalMessage, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q || m.isDeleted) return false;

  const meta = m.meta;
  const haystacks = [
    m.decodedText,
    meta?.text,
    meta?.originalText,
    meta?.mediaName,
    meta?.pollQuestion,
    ...(meta?.pollOptions ?? []),
    meta?.contactName,
    meta?.contactPhone,
    meta?.address,
  ];
  for (const h of haystacks) {
    if (h && h.toLowerCase().includes(q)) return true;
  }

  if (q.length >= 3) {
    const kind = m.contentType;
    if (("photo".includes(q) || "image".includes(q)) && (kind === "image" || (kind === "media_album" && meta?.albumItems?.some((i) => i.kind === "image")))) {
      return true;
    }
    if ("video".includes(q) && (kind === "video" || (kind === "media_album" && meta?.albumItems?.some((i) => i.kind === "video")))) {
      return true;
    }
    if (("voice".includes(q) || "audio".includes(q)) && (kind === "voice_note" || kind === "audio")) return true;
    if (("document".includes(q) || "file".includes(q) || "pdf".includes(q)) && kind === "document") return true;
    if ("poll".includes(q) && kind === "poll") return true;
    if ("gif".includes(q) && kind === "gif") return true;
    if ("location".includes(q) && (kind === "location" || kind === "live_location")) return true;
    if ("contact".includes(q) && kind === "contact") return true;
    if ("link".includes(q) && /(?:https?:\/\/|www\.)/i.test(m.decodedText)) return true;
  }

  return false;
}
