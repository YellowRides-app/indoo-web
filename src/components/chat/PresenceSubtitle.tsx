"use client";

import { useEffect, useState } from "react";
import { apiRequest, isDevLocalSession } from "@/services/apiClient";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { mediaTimeLabel } from "@/components/chat/info/InfoUi";

const two = (n: number) => String(n).padStart(2, "0");

/** presence_controller.dart formatLastSeen(). */
export function formatLastSeen(lastSeen: Date, now = new Date()): string {
  const time = `${two(lastSeen.getHours())}:${two(lastSeen.getMinutes())}`;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = new Date(lastSeen.getFullYear(), lastSeen.getMonth(), lastSeen.getDate()).getTime();
  const diff = Math.round((today - day) / 86_400_000);
  if (diff === 0) return `last seen today at ${time}`;
  if (diff === 1) return `last seen yesterday at ${time}`;
  return `last seen ${two(lastSeen.getDate())}/${two(lastSeen.getMonth() + 1)}/${lastSeen.getFullYear()} at ${time}`;
}

/**
 * 1:1 header subtitle: "Online", "last seen …", or nothing when hidden by
 * the peer's privacy settings. Seeds from GET /users/{id}/presence, then the
 * WebSocket "presence" frames keep it live.
 */
export function PresenceSubtitle({ peerUserId }: { peerUserId?: string | null }) {
  const t = useT();
  const online = useChatStore((s) => (peerUserId ? s.onlineUsers[peerUserId] : undefined));
  const lastSeen = useChatStore((s) => (peerUserId ? s.lastSeenAt[peerUserId] : undefined));
  const setUserPresence = useChatStore((s) => s.setUserPresence);

  useEffect(() => {
    if (!peerUserId || isDevLocalSession()) return;
    let cancelled = false;
    apiRequest<{ isOnline?: boolean; lastSeen?: string | null }>(`/users/${peerUserId}/presence`, { method: "GET" })
      .then((p) => {
        if (cancelled || !p) return;
        if (p.isOnline) setUserPresence(peerUserId, true);
        else if (p.lastSeen) setUserPresence(peerUserId, false, p.lastSeen);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [peerUserId, setUserPresence]);

  if (online) {
    return <span className="font-medium text-[var(--online)]">{t("chat_appbar_online", undefined, "Online")}</span>;
  }
  if (lastSeen) {
    const d = new Date(lastSeen);
    if (!Number.isNaN(d.getTime())) return <LastSeenLabel key={lastSeen} lastSeen={d.getTime()} />;
  }
  return null;
}

/**
 * presence_controller.dart LastSeenLabel: "last seen 13 Oct, 15:59" first,
 * then after 3 s it slides to just "13 Oct, 15:59".
 */
function LastSeenLabel({ lastSeen }: { lastSeen: number }) {
  const t = useT();
  const [short, setShort] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShort(true), 3000);
    return () => clearTimeout(id);
  }, []);
  const when = mediaTimeLabel(lastSeen, { today: t("common_today"), yesterday: t("common_yesterday") });
  const text = short ? when : t("chat_last_seen", { when });
  return (
    <span key={text}>
      {text}
    </span>
  );
}
