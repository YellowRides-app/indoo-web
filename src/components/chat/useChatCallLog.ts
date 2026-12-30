"use client";

import { useEffect, useState } from "react";
import type { LocalMessage } from "@/db/indooDb";
import { fetchCallHistory, formatCallDuration, type CallInfo } from "@/components/calls/callApi";
import { wsClient } from "@/services/wsClient";
import { translate } from "@/lib/i18n";

/**
 * Call lines inside a chat, like the phone's call_log_sync.dart + call_log_text.dart:
 * "📞 Missed voice call", "📞 Voice call · No answer", "🎥 Video call · 01:53".
 * The server's call history is the source, so a call made or answered on the phone
 * shows here too. Lines are not stored; they are rebuilt from history.
 */
export function callLogText(c: CallInfo): string {
  const video = c.type === "video";
  const icon = video ? "🎥" : "📞";
  const kind = c.isGroup
    ? translate(video ? "call_log_group_video" : "call_log_group_voice")
    : translate(video ? "calls_action_video_call" : "calls_action_voice_call");
  const missed = c.isGroup
    ? translate(video ? "call_log_missed_group_video" : "call_log_missed_group_voice")
    : translate(video ? "calls_missed_video" : "calls_missed_voice");
  const incoming = c.direction === "incoming";
  switch (c.status) {
    case "MISSED":
    case "CANCELLED":
    case "BUSY":
      return incoming ? `${icon} ${missed}` : `${icon} ${kind} · ${translate("calls_status_no_answer_short")}`;
    case "REJECTED":
      return `${icon} ${kind} · ${translate("calls_status_declined_short")}`;
    case "FAILED":
      return `${icon} ${kind} · ${translate("call_log_failed")}`;
  }
  const parts = [`${icon} ${kind}`];
  const secs = c.durationSeconds ?? 0;
  if (secs > 0) parts.push(formatCallDuration(secs));
  if (c.isGroup && (c.participantCount ?? 0) > 0) {
    parts.push(translate("call_log_joined", { count: c.participantCount ?? 0 }));
  }
  return parts.join(" · ");
}

const LIVE = new Set(["RINGING", "ACCEPTED", "ACTIVE", "CONNECTING"]);

function belongsTo(c: CallInfo, chatId: string, peerUserId: string | null | undefined, isGroup: boolean): boolean {
  if (LIVE.has(c.status) || c.status.startsWith("GROUP_LIVE")) return false;
  if (isGroup) return c.isGroup && c.conversationId === chatId;
  if (c.isGroup || !peerUserId) return false;
  return c.otherParty?.userId === peerUserId || c.callerId === peerUserId || c.calleeId === peerUserId;
}

export function useChatCallLog(chatId: string, peerUserId: string | null | undefined, isGroup: boolean): LocalMessage[] {
  const [lines, setLines] = useState<LocalMessage[]>([]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = async () => {
      try {
        const calls = await fetchCallHistory(100);
        if (!alive) return;
        setLines(
          calls
            .filter((c) => belongsTo(c, chatId, peerUserId, isGroup))
            .map((c) => ({
              id: `call_${c.id}`,
              clientMessageId: `call_${c.id}`,
              conversationId: chatId,
              senderId: "system",
              ciphertext: "",
              decodedText: callLogText(c),
              contentType: "system" as LocalMessage["contentType"],
              messageType: 0,
              status: 2,
              bucket: 0,
              createdAt: c.createdAt,
            }))
        );
      } catch {
        // History unavailable: no call lines, chat still works.
      }
    };
    void load();
    // A call that just ended (here or on the phone) shows up a moment later.
    const off = wsClient.onFrame((type) => {
      if (type !== "call.state_update" && type !== "call.ringing") return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void load(), 1500);
    });
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    window.addEventListener("indoo:calls-updated", onFocus);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      off();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("indoo:calls-updated", onFocus);
    };
  }, [chatId, peerUserId, isGroup]);

  return lines;
}
