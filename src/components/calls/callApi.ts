"use client";

/**
 * Call history + "start a call" helpers for the Calls tab, following the
 * phone's features/calls/data/call_api.dart. Media/signalling stays on the
 * web's existing callService + CallModal plumbing.
 */
import { ApiError, apiRequest, isDevLocalSession } from "@/services/apiClient";
import { pushDevRelayCall } from "@/services/devRelaySync";
import { callService } from "@/services/callService";
import { useChatStore } from "@/store/useChatStore";
import { useAuthStore } from "@/store/useAuthStore";
import { translate } from "@/lib/i18n";
import { generateUuid } from "@/lib/utils";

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

const DEV_CALL_HISTORY_KEY = "indoochat-dev-calls-v1";

function readDevCallHistory(): CallInfo[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(DEV_CALL_HISTORY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as CallInfo[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function recordDevCallHistory(entry: CallInfo) {
  if (typeof window === "undefined") return;
  try {
    const prev = readDevCallHistory().filter((c) => c.id !== entry.id);
    const next = [entry, ...prev].slice(0, 60);
    window.localStorage.setItem(DEV_CALL_HISTORY_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent("indoo:calls-updated"));
  } catch {
    // ignore storage quota errors
  }
}

let callHistoryCache: { limit: number; items: CallInfo[]; at: number } | null = null;
let callHistoryInFlight: Promise<CallInfo[]> | null = null;

export async function fetchCallHistory(limit = 30): Promise<CallInfo[]> {
  if (isDevLocalSession()) return readDevCallHistory().slice(0, limit);
  if (callHistoryCache && callHistoryCache.limit >= limit && Date.now() - callHistoryCache.at < 20_000) {
    return callHistoryCache.items.slice(0, limit);
  }
  if (callHistoryInFlight) return callHistoryInFlight;

  callHistoryInFlight = (async () => {
    try {
      const res = await apiRequest<{ items?: Raw[] }>(`/calls/history?limit=${limit}`, { method: "GET" });
      const items = (res?.items ?? []).map(parseCallInfo);
      callHistoryCache = { limit, items, at: Date.now() };
      return items;
    } catch {
      const selfId = useAuthStore.getState().user?.userId;
      const items = await apiRequest<{ items?: Raw[] }>("/api/v1/calls/history?limit=20", { method: "GET" })
        .then((r) => r?.items ?? [])
        .catch(() => [] as Raw[]);
      const parsed = items.map((j) => parseLegacy(j, selfId));
      callHistoryCache = { limit, items: parsed, at: Date.now() };
      return parsed;
    }
  })().finally(() => {
    callHistoryInFlight = null;
  });

  return callHistoryInFlight;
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
  if (isDevLocalSession()) {
    const callId = `dev-call-${generateUuid()}`;
    const me = useAuthStore.getState().user;
    setActiveCall({
      callId,
      peerId: peer.userId,
      peerName: peer.name,
      peerAvatarUrl: peer.avatarUrl,
      callType,
      direction: "outgoing",
      status: "ringing",
      transport: "mesh",
    });
    if (peer.userId === "peer-dummy" || peer.userId === "dev-mahi" || peer.name === "Dummy User") {
      void pushDevRelayCall({
        id: callId,
        fromUserId: me?.userId || "dev-mahi",
        fromName: me?.displayName || "Mahi",
        toUserId: peer.userId === "dev-mahi" ? "dev-mahi" : "peer-dummy",
        callType,
        status: "ringing",
      });
    }
    return;
  }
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
  accept: async (callId: string) => {
    if (isDevLocalSession() || callId.startsWith("dev-call-")) {
      await pushDevRelayCall({ id: callId, status: "accepted" });
      return {};
    }
    return apiRequest<{ call?: Raw; join?: { provider?: string; token?: string; livekitUrl?: string } }>(
      `/calls/${encodeURIComponent(callId)}/accept`,
      { method: "POST" }
    );
  },
  reject: async (callId: string) => {
    if (isDevLocalSession() || callId.startsWith("dev-call-")) {
      await pushDevRelayCall({ id: callId, status: "rejected" });
      return {};
    }
    return apiRequest(`/calls/${encodeURIComponent(callId)}/reject`, { method: "POST" });
  },
  cancel: async (callId: string) => {
    if (isDevLocalSession() || callId.startsWith("dev-call-")) {
      await pushDevRelayCall({ id: callId, status: "ended" });
      return {};
    }
    return apiRequest(`/calls/${encodeURIComponent(callId)}/cancel`, { method: "POST" });
  },
  token: (callId: string) =>
    apiRequest<{ provider?: string; token?: string; livekitUrl?: string }>(
      `/calls/${encodeURIComponent(callId)}/token`,
      { method: "POST" }
    ),
  end: async (callId: string, failed = false) => {
    if (isDevLocalSession() || callId.startsWith("dev-call-")) {
      await pushDevRelayCall({ id: callId, status: "ended" });
      return {};
    }
    return apiRequest(`/calls/${encodeURIComponent(callId)}/end`, { method: "POST", body: failed ? { reason: "failed" } : {} });
  },
  get: (callId: string) =>
    apiRequest<Raw>(`/calls/${encodeURIComponent(callId)}`, { method: "GET" }),
};

const ACTIVE_CALL_STORAGE_KEY = "indoochat-active-call";
const CALL_PREFS_STORAGE_KEY = "indoochat-call-prefs";
const MAX_RESTORE_AGE_MS = 4 * 60 * 60 * 1000;

export interface CallMediaPrefs {
  callId: string;
  micOn: boolean;
  cameraOn: boolean;
  speakerOn: boolean;
  quality: "auto" | "hd" | "fullHd";
}

export function saveCallMediaPrefs(prefs: CallMediaPrefs) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(CALL_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {}
}

export function loadCallMediaPrefs(callId: string): CallMediaPrefs | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(CALL_PREFS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CallMediaPrefs;
    return parsed && parsed.callId === callId ? parsed : null;
  } catch {
    return null;
  }
}

let restorePromise: Promise<void> | null = null;

/**
 * Restores an ongoing 1:1 call after a browser tab refresh instead of cutting
 * the call. Validates server status and mints a fresh LiveKit token on real sessions.
 */
export async function restoreActiveCallIfAny(): Promise<void> {
  if (typeof window === "undefined") return;
  if (useChatStore.getState().activeCall) return;
  if (restorePromise) return restorePromise;

  restorePromise = (async () => {
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(ACTIVE_CALL_STORAGE_KEY);
    } catch {
      return;
    }
    if (!raw) return;

    let saved: {
      callId?: string;
      peerId?: string;
      peerName?: string;
      peerAvatarUrl?: string | null;
      callType?: "VOICE" | "VIDEO";
      direction?: "outgoing" | "incoming";
      status?: "ringing" | "connecting" | "active" | "ended";
      authToken?: string;
      startedAt?: number;
      transport?: "mesh" | "livekit";
      livekitUrl?: string;
      cameraOn?: boolean;
      minimized?: boolean;
      savedAt?: number;
    };
    try {
      saved = JSON.parse(raw);
    } catch {
      try { sessionStorage.removeItem(ACTIVE_CALL_STORAGE_KEY); } catch {}
      return;
    }

    if (!saved?.callId || !saved.peerId || saved.status === "ended") {
      try { sessionStorage.removeItem(ACTIVE_CALL_STORAGE_KEY); } catch {}
      return;
    }
    if (saved.savedAt && Date.now() - saved.savedAt > MAX_RESTORE_AGE_MS) {
      try { sessionStorage.removeItem(ACTIVE_CALL_STORAGE_KEY); } catch {}
      return;
    }

    const { setActiveCall, setCallMinimized } = useChatStore.getState();

    if (isDevLocalSession() || saved.callId.startsWith("dev-call-")) {
      setCallMinimized(Boolean(saved.minimized));
      setActiveCall({
        callId: saved.callId,
        peerId: saved.peerId,
        peerName: saved.peerName || "IndooChat",
        peerAvatarUrl: saved.peerAvatarUrl,
        callType: saved.callType === "VIDEO" ? "VIDEO" : "VOICE",
        direction: saved.direction === "incoming" ? "incoming" : "outgoing",
        status: saved.status === "active" ? "active" : "ringing",
        authToken: saved.authToken,
        startedAt: saved.startedAt,
        transport: saved.transport || "mesh",
        livekitUrl: saved.livekitUrl,
        cameraOn: saved.cameraOn,
      });
      return;
    }

    let serverStatus: string | null = null;
    try {
      const remote = await phoneCallApi.get(saved.callId);
      serverStatus = typeof remote?.status === "string" ? remote.status.toUpperCase() : null;
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 410)) {
        try { sessionStorage.removeItem(ACTIVE_CALL_STORAGE_KEY); } catch {}
        return;
      }
      // Network/transient failure on startup: restore optimistically so call isn't lost.
    }

    if (serverStatus && ["ENDED", "REJECTED", "DECLINED", "MISSED", "CANCELLED", "FAILED", "BUSY", "NO_ANSWER"].includes(serverStatus)) {
      try {
        sessionStorage.removeItem(ACTIVE_CALL_STORAGE_KEY);
        sessionStorage.removeItem(CALL_PREFS_STORAGE_KEY);
      } catch {}
      return;
    }

    const mappedStatus: "ringing" | "active" =
      serverStatus === "ACCEPTED" || serverStatus === "ACTIVE" || saved.status === "active"
        ? "active"
        : "ringing";

    let freshToken = saved.authToken;
    let freshLkUrl = saved.livekitUrl;
    let resolvedTransport = saved.transport;

    if (mappedStatus === "active" && saved.transport !== "mesh") {
      try {
        const join = await phoneCallApi.token(saved.callId);
        if (isMeshJoin(join)) {
          resolvedTransport = "mesh";
          freshLkUrl = undefined;
        } else {
          if (join?.token) freshToken = join.token;
          const url = livekitUrlOf(join);
          if (url) freshLkUrl = url;
          resolvedTransport = "livekit";
        }
      } catch {
        // Fall back to saved token/url
      }
    }

    setCallMinimized(Boolean(saved.minimized));
    setActiveCall({
      callId: saved.callId,
      peerId: saved.peerId,
      peerName: saved.peerName || "IndooChat",
      peerAvatarUrl: saved.peerAvatarUrl,
      callType: saved.callType === "VIDEO" ? "VIDEO" : "VOICE",
      direction: saved.direction === "incoming" ? "incoming" : "outgoing",
      status: mappedStatus,
      authToken: freshToken,
      startedAt: saved.startedAt ?? (mappedStatus === "active" ? Date.now() : undefined),
      transport: resolvedTransport,
      livekitUrl: freshLkUrl,
      cameraOn: saved.cameraOn,
    });
  })().finally(() => {
    restorePromise = null;
  });

  return restorePromise;
}
