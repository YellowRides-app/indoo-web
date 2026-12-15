/**
 * One reaction per user per message: a new emoji replaces the user's previous one
 * (same as the phone). Returns a new map.
 */
export function setUserReaction(
  reactions: Record<string, string[]> | undefined,
  userId: string,
  emoji: string
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [e, users] of Object.entries(reactions ?? {})) {
    const kept = users.filter((u) => u !== userId);
    if (kept.length > 0) next[e] = kept;
  }
  next[emoji] = [...(next[emoji] ?? []), userId];
  return next;
}
