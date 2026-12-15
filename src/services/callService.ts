import { apiRequest } from "@/services/apiClient";
import {
  CallHistoryItemSchema,
  CallInitiateResponseSchema,
  type CallHistoryItem,
} from "@/types/api";
import { z } from "zod";
import { wsClient } from "@/services/wsClient";
import { useChatStore } from "@/store/useChatStore";

/**
 * Why the last 1:1 call ended, as the phone's CallSession.serverStatus
 * (BUSY, REJECTED, MISSED, CANCELLED, FAILED, ACCEPTED_ELSEWHERE, ENDED).
 * CallModal reads it to pick the end-state line ("Call declined", "No answer", …).
 */
export interface CallEndNotice {
  callId: string;
  status: string;
  endReason?: string | null;
  errorCode?: string | null;
}

let lastEnd: CallEndNotice | null = null;
let listening = false;

export function noteCallEnd(n: CallEndNotice) {
  const status = n.status.toUpperCase();
  lastEnd = { ...n, status: status === "DECLINED" ? "REJECTED" : status === "NO_ANSWER" ? "MISSED" : status };
}

/** The end notice for `callId`, if any (consumed once). */
export function takeCallEnd(callId: string): CallEndNotice | null {
  if (!lastEnd || lastEnd.callId !== callId) return null;
  const n = lastEnd;
  lastEnd = null;
  return n;
}

/**
 * Watches `call.state_update` frames before wsClient applies them (frame
 * listeners run first): records the end reason, and turns an ACCEPTED for a
 * call still ringing here into "Answered on another device" (phone:
 * call_controller _applyServerStatus).
 */
export function ensureCallStateListener() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  wsClient.onFrame((type, frame) => {
    if (type !== "call.state_update") return;
    const f = frame as { callId?: unknown; status?: unknown; endReason?: unknown };
    const callId = typeof f.callId === "string" ? f.callId : "";
    const status = typeof f.status === "string" ? f.status.toUpperCase() : "";
    const current = useChatStore.getState().activeCall;
    if (!callId || !current || current.callId !== callId) return;
    if (status === "ACCEPTED" || status === "ACTIVE") {
      if (current.direction === "incoming" && current.status === "ringing") {
        noteCallEnd({ callId, status: "ACCEPTED_ELSEWHERE" });
        useChatStore.getState().setActiveCall(null);
      }
      return;
    }
    if (["ENDED", "MISSED", "DECLINED", "REJECTED", "BUSY", "FAILED", "CANCELLED", "NO_ANSWER"].includes(status)) {
      noteCallEnd({ callId, status, endReason: typeof f.endReason === "string" ? f.endReason : null });
    }
  });
}

export const callService = {
  async initiateCall(calleeId: string, callType: "VOICE" | "VIDEO") {
    return apiRequest(
      "/api/v1/calls/initiate",
      {
        method: "POST",
        body: { calleeId, callType },
      },
      CallInitiateResponseSchema
    );
  },

  async acceptCall(callId: string) {
    return apiRequest<{ status: string; authToken?: string }>(
      `/api/v1/calls/${encodeURIComponent(callId)}/accept`,
      { method: "POST" }
    );
  },

  async rejectCall(callId: string) {
    return apiRequest<{ status: string }>(
      `/api/v1/calls/${encodeURIComponent(callId)}/reject`,
      { method: "POST" }
    );
  },

  async endCall(callId: string) {
    return apiRequest<{ status: string; durationSecs?: number }>(
      `/api/v1/calls/${encodeURIComponent(callId)}/end`,
      { method: "POST" }
    );
  },

  async getHistory(): Promise<CallHistoryItem[]> {
    try {
      const res = await apiRequest<{ items: unknown[] }>("/api/v1/calls/history?limit=20", {
        method: "GET",
      });
      return z.array(CallHistoryItemSchema).parse(res.items ?? []);
    } catch {
      return [];
    }
  },
};

