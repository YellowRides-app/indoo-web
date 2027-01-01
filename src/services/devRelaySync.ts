"use client";

import { useEffect } from "react";
import { indooDb, type LocalChat, type MessageContentType } from "@/db/indooDb";
import { isDevLocalSession } from "@/services/apiClient";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import type { DevRelayCall, DevRelayMsg } from "@/app/api/dev-relay/route";

export async function pushDevRelayMessage(msg: DevRelayMsg): Promise<void> {
  if (typeof window === "undefined") return;
  await fetch("/api/dev-relay", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "message", msg }),
  }).catch(() => undefined);
}

export async function pushDevRelayCall(call: Partial<DevRelayCall> & { id: string }): Promise<void> {
  if (typeof window === "undefined") return;
  await fetch("/api/dev-relay", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "call", call }),
  }).catch(() => undefined);
}

/**
 * Dev-only two-way sync between localhost (Mahi) and 127.0.0.1 (Dummy User)
 * so messages and calls work live across both browser tabs/windows.
 */
export function useDevRelaySync(enabled: boolean) {
  const userId = useAuthStore((s) => s.user?.userId);

  useEffect(() => {
    if (!enabled || !userId || !isDevLocalSession()) return;
    if (userId !== "dev-mahi" && userId !== "peer-dummy") return;

    let cancelled = false;
    let since = Date.now() - 30_000;
    const seenMsgs = new Set<string>();
    const handledCallEvents = new Map<string, string>();

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await fetch(
          `/api/dev-relay?userId=${encodeURIComponent(userId)}&since=${since}`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          messages?: DevRelayMsg[];
          calls?: DevRelayCall[];
          now?: number;
        };

        const msgs = data.messages ?? [];
        for (const m of msgs) {
          if (seenMsgs.has(m.id)) continue;
          seenMsgs.add(m.id);
          const existing = await indooDb.messages.get(m.id);
          if (existing) continue;

          // Find or create direct chat with sender
          const allChats = await indooDb.chats.toArray();
          const existingChat = allChats.find(
            (c) =>
              c.kind === "direct" &&
              (c.peerUserId === m.fromUserId ||
                (m.fromUserId === "peer-dummy" && c.title === "Dummy User") ||
                (m.fromUserId === "dev-mahi" && c.title === "Mahi"))
          );
          const targetChat: LocalChat = existingChat ?? {
            id: m.fromUserId === "dev-mahi" ? "dev-chat-mahi" : `dev-chat-${m.fromUserId}`,
            kind: "direct",
            title: m.fromName || (m.fromUserId === "dev-mahi" ? "Mahi" : "Dummy User"),
            peerUserId: m.fromUserId,
            lastMessagePreview: m.decodedText,
            lastMessageAt: m.createdAt,
            unreadCount: 0,
            isPinned: false,
            isMuted: false,
            isArchived: false,
            updatedAt: m.createdAt,
          };

          const st = useChatStore.getState();
          const isTabVisible = typeof document === "undefined" || !document.hidden;
          const isActivelyViewing =
            isTabVisible &&
            st.activeNavTab === "chats" &&
            !st.activeCommunityId &&
            st.activeChatId === targetChat.id;

          await indooDb.messages.put({
            id: m.id,
            clientMessageId: m.clientMessageId || m.id,
            conversationId: targetChat.id,
            senderId: m.fromUserId,
            senderName: m.fromName,
            ciphertext: "",
            decodedText: m.decodedText,
            contentType: (m.contentType || "text") as MessageContentType,
            meta: { ...(m.meta || {}), kind: (m.meta?.kind as string) || m.contentType || "text" } as never,
            messageType: 2,
            status: isActivelyViewing ? 2 : 1,
            bucket: 0,
            createdAt: m.createdAt,
          });

          await indooDb.chats.put({
            ...targetChat,
            lastMessagePreview: m.decodedText,
            lastMessageAt: m.createdAt,
            lastMessageSenderId: m.fromUserId,
            unreadCount: isActivelyViewing ? 0 : (targetChat.unreadCount ?? 0) + 1,
            updatedAt: m.createdAt,
          });
        }

        const calls = data.calls ?? [];
        for (const c of calls) {
          const sig = `${c.status}:${c.updatedAt}`;
          if (handledCallEvents.get(c.id) === sig) continue;
          handledCallEvents.set(c.id, sig);

          const st = useChatStore.getState();
          const cur = st.activeCall;

          if (c.toUserId === userId && c.status === "ringing") {
            if (!cur) {
              st.setCallMinimized(false);
              st.setActiveCall({
                callId: c.id,
                peerId: c.fromUserId,
                peerName: c.fromName,
                callType: c.callType,
                direction: "incoming",
                status: "ringing",
                transport: "mesh",
              });
            }
          } else if (cur && cur.callId === c.id) {
            if (c.status === "accepted" && cur.status !== "active") {
              st.updateActiveCall({ status: "active", startedAt: Date.now() });
            } else if (c.status === "rejected" || c.status === "ended") {
              st.setActiveCall(null);
              st.showToast(c.status === "rejected" ? "Call declined" : "Call ended");
            }
          }
        }

        if (typeof data.now === "number" && data.now > since) {
          since = data.now - 1000;
        }
      } catch {
        // ignore transient poll failures
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 800);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled, userId]);
}
