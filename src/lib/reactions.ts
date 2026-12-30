/**
 * One reaction per user per message: a new emoji replaces the user's previous one
 * (same as the phone). Poll/event keys (`poll:`, `rsvp:`) are preserved untouched.
 */
export function isEmojiReaction(key: string): boolean {
  return !key.startsWith("poll:") && !key.startsWith("rsvp:");
}

export function setUserReaction(
  reactions: Record<string, string[]> | undefined,
  userId: string,
  emoji: string
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [e, users] of Object.entries(reactions ?? {})) {
    if (!isEmojiReaction(e)) {
      next[e] = users;
      continue;
    }
    const kept = users.filter((u) => u !== userId);
    if (kept.length > 0) next[e] = kept;
  }
  next[emoji] = [...(next[emoji] ?? []), userId];
  return next;
}

export function removeUserReaction(
  reactions: Record<string, string[]> | undefined,
  userId: string,
  emoji?: string
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [e, users] of Object.entries(reactions ?? {})) {
    if (!isEmojiReaction(e) || (emoji && e !== emoji)) {
      next[e] = users;
      continue;
    }
    const kept = users.filter((u) => u !== userId);
    if (kept.length > 0) next[e] = kept;
  }
  return next;
}
