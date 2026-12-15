"use client";

/**
 * Call history + "start a call" helpers for the Calls tab, following the
 * phone's features/calls/data/call_api.dart. Media/signalling stays on the
 * web's existing callService + CallModal plumbing.
 */
import { ApiError, apiRequest } from "@/services/apiClient";
import { callService } from "@/services/callService";
import { useChatStore } from "@/store/useChatStore";
import { useAuthStore } from "@/store/useAuthStore";
import { translate } from "@/lib/i18n";

export type CallMediaType = "audio" | "video";

export interface CallPeer {
  userId: string;
  name: string;
  avatarUrl?: string | null;
}

/** Server view of a call (phone: CallInfo). */
export interface CallInfo {
  id: string;
  callerId: string;
  calleeId: string;
  type: CallMediaType;
  status: string;
  direction: "incoming" | "outgoing";
  otherParty: CallPeer | null;
  createdAt: number;
  durationSeconds: number | null;
  isGroup: boolean;
  conversationId: string | null;
  participantCount: number | null;
}

type Raw = Record<string, unknown>;
const s = (v: unknown) => (v === null || v === undefined ? null : String(v));

function parseCallInfo(j: Raw): CallInfo {
  const other = j.otherParty as Raw | null | undefined;
  const created = Date.parse(String(j.createdAt ?? ""));
  return {
    id: s(j.id) ?? "",
    callerId: s(j.callerId) ?? "",
    calleeId: s(j.calleeId) ?? "",
    type: String(j.callType ?? "").toLowerCase() === "video" ? "video" : "audio",
    status: (s(j.status) ?? "").toUpperCase(),
    direction: String(j.direction ?? "outgoing").toLowerCase() === "incoming" ? "incoming" : "outgoing",
    otherParty: other
      ? { userId: s(other.userId) ?? "", name: s(other.displayName) ?? "", avatarUrl: s(other.avatarUrl) }
      : null,
    createdAt: Number.isNaN(created) ? Date.now() : created,
    durationSeconds: typeof j.durationSeconds === "number" ? j.durationSeconds : null,
    isGroup: j.isGroup === true,
    conversationId: s(j.conversationId),
    participantCount: typeof j.participantCount === "number" ? j.participantCount : null,
  };
}

/** Legacy `/api/v1/calls/history` row → CallInfo (used only if the phone path fails). */
function parseLegacy(j: Raw, selfId: string | undefined): CallInfo {
  const callerId = s(j.callerId) ?? "";
  const outgoing = String(j.direction ?? "").toUpperCase() === "OUTGOING" || callerId === selfId;
  const otherId = s(j.otherUserId) ?? (outgoing ? s(j.calleeId) : callerId) ?? "";
  const status = (s(j.status) ?? "ENDED").toUpperCase();
  const created = Date.parse(String(j.startedAt ?? j.createdAt ?? ""));
  return {
    id: s(j.callId) ?? s(j.id) ?? "",
    callerId,
    calleeId: s(j.calleeId) ?? "",
    type: String(j.callType ?? "").toUpperCase() === "VIDEO" ? "video" : "audio",
    status: status === "DECLINED" ? "REJECTED" : status === "NO_ANSWER" ? "MISSED" : status,
    direction: outgoing ? "outgoing" : "incoming",
    otherParty: otherId ? { userId: otherId, name: s(j.otherUserName) ?? "", avatarUrl: s(j.otherUserAvatarUrl) } : null,
    createdAt: Number.isNaN(created) ? Date.now() : created,
    durationSeconds:
      typeof j.durationSeconds === "number" ? j.durationSeconds : typeof j.durationSecs === "number" ? j.durationSecs : null,
    isGroup: false,
    conversationId: null,
    participantCount: null,
  };
}

export async function fetchCallHistory(limit = 30): Promise<CallInfo[]> {
  try {
    const res = await apiRequest<{ items?: Raw[] }>(`/calls/history?limit=${limit}`, { method: "GET" });
    return (res?.items ?? []).map(parseCallInfo);
  } catch {
    const selfId = useAuthStore.getState().user?.userId;
    const items = await apiRequest<{ items?: Raw[] }>("/api/v1/calls/history?limit=20", { method: "GET" })
      .then((r) => r?.items ?? [])
      .catch(() => [] as Raw[]);
    return items.map((j) => parseLegacy(j, selfId));
  }
}

/** mm:ss, or h:mm:ss past an hour (phone: formatCallDuration). */
export function formatCallDuration(totalSecs: number): string {
  const secs = Math.max(0, Math.floor(totalSecs));
  const h = Math.floor(secs / 3600);
  const m = String(Math.floor((secs % 3600) / 60)).padStart(2, "0");
  const sec = String(secs % 60).padStart(2, "0");
  return h > 0 ? `${h}:${m}:${sec}` : `${m}:${sec}`;
}

/** "Just now" / "5 minutes ago" … (phone: TimeUtils.formatRelative). */
export function formatRelative(time: number): string {
  const diff = Date.now() - time;
  const mins = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);
  if (diff < 60_000) return translate("common_just_now");
  if (mins < 60) return translate("common_minutes_ago", { count: mins });
  if (hours < 24) return translate("common_hours_ago", { count: hours });
  if (days < 7) return translate("common_days_ago", { count: days });
  if (days < 30) return translate("common_weeks_ago", { count: Math.floor(days / 7) });
  if (days < 365) return translate("common_months_ago", { count: Math.floor(days / 30) });
  return translate("common_years_ago", { count: Math.floor(days / 365) });
}

/** "Missed", "No answer", "Declined", or the talk time (phone: _callDetail). */
export function callDetail(c: CallInfo): string | null {
  const incoming = c.direction === "incoming";
  switch (c.status) {
    case "MISSED":
    case "CANCELLED":
      return incoming ? translate("calls_status_missed") : translate("calls_status_no_answer_short");
    case "REJECTED":
      return translate("calls_status_declined_short");
    case "BUSY":
      return translate("calls_status_no_answer_short");
    case "FAILED":
      return translate("calls_status_failed");
  }
  const secs = c.durationSeconds ?? 0;
  const duration = secs > 0 ? formatCallDuration(secs) : null;
  if (!c.isGroup) return duration;
  const people =
    (c.participantCount ?? 0) > 0 ? translate("calls_participants", { count: c.participantCount ?? 0 }) : null;
  const parts = [duration, people].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** Peer-to-peer call (no SFU on the backend): media over `call.signal`, see services/rtcMesh. */
export const isMeshJoin = (join: { provider?: unknown } | null | undefined) => join?.provider === "webrtc";

/**
 * Starts a 1:1 call the phone's way (`POST /calls`, phone: call_api.dart
 * startCall). Without a realtime provider the backend answers with
 * `join.provider == "webrtc"` and the call runs peer to peer. If the phone
 * path is unavailable, falls back to the web's older call stack.
 */
/** LiveKit URL for a `join` (backend `LIVEKIT_URL`), else NEXT_PUBLIC_LIVEKIT_URL. */
export function livekitUrlOf(join: { livekitUrl?: unknown } | null | undefined): string {
  const fromServer = typeof join?.livekitUrl === "string" ? join.livekitUrl.trim() : "";
  return fromServer || process.env.NEXT_PUBLIC_LIVEKIT_URL || "";
}

/** Error code of a failed `/calls` request (phone: CallApiException.code). */
function apiCode(e: unknown): string {
  if (e instanceof ApiError) {
    const text = `${e.code ?? ""} ${e.message ?? ""}`;
    const m = text.match(/[A-Z][A-Z_]{3,}/g);
    return m?.find((c) => !/^(API_)?ERROR$/.test(c)) ?? "FAILED";
  }
  return "NETWORK_ERROR";
}

/**
 * Starts a 1:1 call the phone's way (`POST /calls`, phone: call_api.dart
 * startCall). The backend answers with `join = { livekitUrl, token, provider }`:
 * LiveKit (what the phone speaks) unless it has no realtime provider, then
 * `join.provider == "webrtc"` and the call runs peer to peer. Only if the
 * phone route is missing (404) does it fall back to the web's older stack.
 */
export async function startOneToOneCall(peer: CallPeer, type: CallMediaType) {
  const { setActiveCall, setCallMinimized, showToast } = useChatStore.getState();
  const callType = type === "video" ? "VIDEO" : "VOICE";
  if (useChatStore.getState().activeCall) return;
  setCallMinimized(false);
  try {
    const res = await apiRequest<{
      call?: Raw;
      join?: { provider?: string; token?: string; livekitUrl?: string };
    }>("/calls", {
      method: "POST",
      body: { calleeId: peer.userId, callType: type },
    });
    const id = s(res?.call?.id);
    if (id) {
      const mesh = isMeshJoin(res?.join);
      setActiveCall({
        callId: id,
        peerId: peer.userId,
        peerName: peer.name,
        peerAvatarUrl: peer.avatarUrl,
        callType,
        direction: "outgoing",
        status: "ringing",
        authToken: res?.join?.token || undefined,
        transport: mesh ? "mesh" : "livekit",
        livekitUrl: mesh ? undefined : livekitUrlOf(res?.join),
      });
      return;
    }
  } catch (e) {
    const code = apiCode(e);
    if (!(e instanceof ApiError && e.status === 404)) {
      // Phone: CALLEE_BUSY / CALLER_BUSY → "User is on another call", BLOCKED → "You can't call this user".
      if (/BUSY/.test(code)) showToast(translate("calls_status_busy"));
      else if (/BLOCK/.test(code)) showToast(translate("calls_status_blocked"));
      else showToast(translate("calls_status_failed"));
      return;
    }
  }
  try {
    const res = await callService.initiateCall(peer.userId, callType);
    setActiveCall({
      callId: res.callId,
      peerId: peer.userId,
      peerName: peer.name,
      peerAvatarUrl: peer.avatarUrl,
      callType,
      direction: "outgoing",
      status: "ringing",
      authToken: res.authToken,
    });
  } catch {
    showToast(translate("calls_status_failed"));
  }
}

/** Phone-path call actions (`/calls/{id}/accept|reject|cancel|end`). */
export const phoneCallApi = {
  accept: (callId: string) =>
    apiRequest<{ call?: Raw; join?: { provider?: string; token?: string; livekitUrl?: string } }>(
      `/calls/${encodeURIComponent(callId)}/accept`,
      { method: "POST" }
    ),
  reject: (callId: string) => apiRequest(`/calls/${encodeURIComponent(callId)}/reject`, { method: "POST" }),
  cancel: (callId: string) => apiRequest(`/calls/${encodeURIComponent(callId)}/cancel`, { method: "POST" }),
  token: (callId: string) =>
    apiRequest<{ provider?: string; token?: string; livekitUrl?: string }>(
      `/calls/${encodeURIComponent(callId)}/token`,
      { method: "POST" }
    ),
  end: (callId: string, failed = false) =>
    apiRequest(`/calls/${encodeURIComponent(callId)}/end`, { method: "POST", body: failed ? { reason: "failed" } : {} }),
};
