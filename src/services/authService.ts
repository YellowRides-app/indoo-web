import { apiRequest, GATEWAY_BASE_URL } from "@/services/apiClient";
import { useAuthStore } from "@/store/useAuthStore";
import {
  AuthTokensSchema,
  OtpSendResponseSchema,
  OtpVerifyResponseSchema,
  QrGenerateResponseSchema,
  QrStatusResponseSchema,
  UserProfileSchema,
  VerificationStartResponseSchema,
  type AuthTokens,
  type OtpSendResponse,
  type OtpVerifyResponse,
  type QrGenerateResponse,
  type QrStatusResponse,
  type UserProfile,
} from "@/types/api";
import { getOrCreateDeviceId } from "@/lib/utils";
import { indooDb } from "@/db/indooDb";
import { clearAllChatDrafts } from "@/services/chatDrafts";
import { clearSavedChatMedia } from "@/services/e2eeMedia";

const CACHE_OWNER_KEY = "indoochat-cache-owner";

/** Clears the local cache when it belongs to another (or an unknown) account; it re-syncs from the server. */
export async function ensureCacheOwner(userId: string): Promise<void> {
  if (typeof window === "undefined" || !userId) return;
  if (window.localStorage.getItem(CACHE_OWNER_KEY) === userId) return;
  await clearLocalChatCache();
  window.localStorage.setItem(CACHE_OWNER_KEY, userId);
}

/** Wipes this browser's cached chats/messages (another account's data must never show). */
async function clearLocalChatCache(): Promise<void> {
  try {
    await Promise.all(indooDb.tables.map((table) => table.clear()));
  } catch {
    // IndexedDB unavailable: nothing cached to leak.
  }
  clearAllChatDrafts();
  await clearSavedChatMedia();
  const { chatService } = await import("@/services/chatService");
  chatService.resetSyncTimes();
}

/** Result of POST /devices/link/start (IndooWeb Spec §3). */
export interface DeviceLinkSession {
  linkId: string;
  /** Exactly what the phone's scanner parses: indoochat://link?v=1&id=…&k=… */
  qrPayload: string;
  /** Seconds until this QR should be replaced (clamped to 20–60s). */
  ttlSeconds: number;
}

export type DeviceLinkEvent =
  | { type: "scanned"; deviceName?: string }
  | { type: "approved" }
  | { type: "rejected" }
  | { type: "expired" };

/** linkId → secret from POST /devices/link/start; kept in memory only. */
const linkSecrets = new Map<string, string>();

const WS_BASE_URL = (process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8080/ws").replace(/\/ws\/?$/, "");

function browserDeviceName(): string {
  if (typeof navigator === "undefined") return "Browser";
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /Linux/.test(ua) ? "Linux" : /iPhone|iPad/.test(ua) ? "iOS" : "";
  return os ? `${browser} on ${os}` : browser;
}

/** Ephemeral P-256 public key (base64url) for the QR's `k` parameter. */
async function ephemeralPublicKey(): Promise<string> {
  try {
    const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    let bin = "";
    raw.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  } catch {
    return "";
  }
}

export const authService = {
  async sendOtp(phone: string): Promise<OtpSendResponse> {
    return apiRequest(
      "/auth/send-otp",
      {
        method: "POST",
        auth: false,
        body: { phone, mobile: phone },
      },
      OtpSendResponseSchema
    );
  },

  async resendOtp(phone: string): Promise<OtpSendResponse> {
    return apiRequest(
      "/auth/resend-otp",
      {
        method: "POST",
        auth: false,
        body: { phone, mobile: phone },
      },
      OtpSendResponseSchema
    );
  },

  async verifyOtp(phone: string, otp: string): Promise<OtpVerifyResponse> {
    const deviceId = getOrCreateDeviceId();
    const res = await apiRequest(
      "/auth/verify-otp",
      {
        method: "POST",
        auth: false,
        headers: {
          "X-Device-Id": deviceId,
          "X-Platform": "web",
          "X-Device-Name": browserDeviceName(),
        },
        body: {
          phone,
          mobile: phone,
          otp,
          code: otp,
          deviceId,
          platform: "web",
        },
      },
      OtpVerifyResponseSchema
    );

    if (res.accessToken && res.refreshToken) {
      useAuthStore.getState().setTokens(res.accessToken, res.refreshToken);
      await this.hydrateCurrentUser();
    }
    return res;
  },

  /** Second step when the account has a two-step PIN. */
  async verifyPin(pinToken: string, pin: string): Promise<OtpVerifyResponse> {
    const res = await apiRequest(
      "/auth/verify-pin",
      {
        method: "POST",
        auth: false,
        headers: { "X-Device-Name": browserDeviceName() },
        body: { pinToken, pin },
      },
      OtpVerifyResponseSchema
    );
    if (res.accessToken && res.refreshToken) {
      useAuthStore.getState().setTokens(res.accessToken, res.refreshToken);
      await this.hydrateCurrentUser();
    }
    return res;
  },

  async startRiskVerification(phone: string, countryCode?: string) {
    const deviceId = getOrCreateDeviceId();
    return apiRequest(
      "/auth/verification/start",
      {
        method: "POST",
        auth: false,
        body: {
          phone,
          countryCode,
          deviceId,
          platform: "web",
          preferAutomaticVerification: true,
        },
      },
      VerificationStartResponseSchema
    );
  },

  async completeRiskVerification(sessionId: string, code: string): Promise<AuthTokens> {
    const tokens = await apiRequest(
      "/auth/verification/complete",
      {
        method: "POST",
        auth: false,
        body: { sessionId, code },
      },
      AuthTokensSchema
    );
    useAuthStore.getState().setTokens(tokens.accessToken, tokens.refreshToken);
    await this.hydrateCurrentUser();
    return tokens;
  },

  async devTokenLogin(phone: string): Promise<AuthTokens> {
    const tokens = await apiRequest(
      "/auth/dev-token",
      {
        method: "POST",
        auth: false,
        body: { phone },
      },
      AuthTokensSchema
    );
    useAuthStore.getState().setTokens(tokens.accessToken, tokens.refreshToken);
    await this.hydrateCurrentUser();
    return tokens;
  },

  async generateQrSession(): Promise<{
    supported: boolean;
    data?: QrGenerateResponse;
    endpointUsed?: string;
    fallbackToken?: string;
  }> {
    // Try documented /auth/qr/generate first, then Postman /devices/link/qr-generate
    const candidates = [
      { path: "/auth/qr/generate", auth: false },
      { path: "/devices/link/qr-generate", auth: true },
    ];
    for (const candidate of candidates) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      try {
        const res = await fetch(`${GATEWAY_BASE_URL}${candidate.path}`, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            ...(candidate.auth && useAuthStore.getState().accessToken
              ? { Authorization: `Bearer ${useAuthStore.getState().accessToken}` }
              : {}),
          },
        });
        if (res.ok) {
          const json = await res.json();
          const data = QrGenerateResponseSchema.parse(json?.data ?? json);
          return { supported: true, data, endpointUsed: candidate.path };
        }
      } catch {
        // Try next candidate
      } finally {
        clearTimeout(timer);
      }
    }

    // Generate deterministic client QR pairing payload so the UI remains testable even when QR routes are not mounted on gateway
    const deviceId = getOrCreateDeviceId();
    const ephemeralToken = `indoochat://link?deviceId=${encodeURIComponent(deviceId)}&ts=${Date.now()}`;
    return {
      supported: false,
      fallbackToken: ephemeralToken,
    };
  },

  /**
   * WhatsApp-style link (Spec §3): the browser shows a QR, the phone scans it
   * (You → Linked devices → Link a device) and approves. Returns null when the
   * gateway does not serve /devices/link/start yet.
   */
  async startDeviceLink(): Promise<DeviceLinkSession | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const k = await ephemeralPublicKey();
      const res = await fetch(`${GATEWAY_BASE_URL}/devices/link/start`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "X-Device-Id": getOrCreateDeviceId(),
          "X-Platform": "web",
        },
        body: JSON.stringify({
          deviceName: browserDeviceName(),
          platform: "web",
          ...(k ? { publicKey: k } : {}),
        }),
      });
      if (!res.ok) return null;
      const json = await res.json();
      const d = (json?.data ?? json) as {
        linkId?: string;
        linkSecret?: string;
        qrPayload?: string;
        expiresAt?: string;
        expiresIn?: number;
      };
      if (!d?.linkId) return null;
      // The gateway hands the tokens only to a socket or status poller that proves it started this link.
      if (d.linkSecret) linkSecrets.set(d.linkId, d.linkSecret);
      const baseQr =
        d.qrPayload ||
        `indoochat://link?v=1&id=${encodeURIComponent(d.linkId)}`;
      const qrPayload =
        k && !baseQr.includes("&k=") && !baseQr.includes("?k=")
          ? `${baseQr}&k=${encodeURIComponent(k)}`
          : baseQr;
      const untilExpiry = d.expiresAt
        ? Math.floor((new Date(d.expiresAt).getTime() - Date.now()) / 1000)
        : d.expiresIn ?? 60;
      return { linkId: d.linkId, qrPayload, ttlSeconds: Math.min(60, Math.max(20, untilExpiry || 60)) };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  },

  /**
   * Waits on WS /link/{linkId} for the phone's decision, falling back to
   * GET /devices/link/{linkId}/status polling (with X-Link-Secret) if WS is
   * unavailable (e.g. local dev origin vs production WS origin guard). On
   * {type:"link_approved", accessToken, refreshToken} the tokens are stored
   * and the profile loaded before "approved" is reported. Returns a closer.
   */
  waitForDeviceLink(linkId: string, onEvent: (e: DeviceLinkEvent) => void): () => void {
    let closed = false;
    let finished = false;
    let emittedScanned = false;
    let approving = false;
    let ws: WebSocket | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let wsGraceTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      closed = true;
      if (wsGraceTimer) {
        clearTimeout(wsGraceTimer);
        wsGraceTimer = null;
      }
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      ws?.close();
      ws = null;
    };

    const handleLinkMessage = async (msg: Record<string, unknown>) => {
      if (closed || finished) return;
      const type = String(msg.type ?? "");
      if (type === "link_scanned") {
        if (!emittedScanned) {
          emittedScanned = true;
          onEvent({ type: "scanned", deviceName: msg.deviceName as string | undefined });
        }
      } else if (type === "link_rejected") {
        finished = true;
        cleanup();
        onEvent({ type: "rejected" });
      } else if (type === "link_expired" || type === "link_used") {
        finished = true;
        cleanup();
        onEvent({ type: "expired" });
      } else if (type === "link_approved" && msg.accessToken && msg.refreshToken) {
        if (approving) return;
        approving = true;
        if (typeof msg.deviceId === "string" && typeof localStorage !== "undefined") {
          localStorage.setItem("indoochat-linked-device-id", msg.deviceId);
        }
        useAuthStore.getState().setTokens(String(msg.accessToken), String(msg.refreshToken));
        await this.hydrateCurrentUser();
        finished = true;
        if (!closed) {
          cleanup();
          onEvent({ type: "approved" });
        }
      } else if (type === "ping") {
        try {
          ws?.send(JSON.stringify({ type: "pong" }));
        } catch {
          // ignore send errors while closing
        }
      }
    };

    const secret = linkSecrets.get(linkId);

    const pollOnce = async () => {
      if (closed || finished || !secret) return;
      try {
        const res = await fetch(
          `${GATEWAY_BASE_URL}/devices/link/${encodeURIComponent(linkId)}/status`,
          {
            method: "GET",
            headers: { "X-Link-Secret": secret },
          }
        );
        if (res.status === 404 || res.status === 410) {
          finished = true;
          cleanup();
          onEvent({ type: "expired" });
          return;
        }
        if (!res.ok) return;
        const json = await res.json();
        const payload = (json?.data ?? json) as Record<string, unknown> | null;
        if (payload && typeof payload === "object") {
          await handleLinkMessage(payload);
        }
      } catch {
        // transient network error; retry on next poll interval
      }
    };

    const startPollingFallback = () => {
      if (closed || finished || !secret || pollTimer) return;
      void pollOnce();
      pollTimer = setInterval(() => {
        void pollOnce();
      }, 1800);
    };

    try {
      ws = new WebSocket(
        `${WS_BASE_URL}/link/${encodeURIComponent(linkId)}${secret ? `?secret=${encodeURIComponent(secret)}` : ""}`
      );
      let wsConnected = false;
      ws.onopen = () => {
        wsConnected = true;
      };
      ws.onmessage = async (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        await handleLinkMessage(msg);
      };
      ws.onerror = () => {
        startPollingFallback();
      };
      ws.onclose = () => {
        if (!closed && !finished) startPollingFallback();
      };
      wsGraceTimer = setTimeout(() => {
        if (!wsConnected && !closed && !finished) {
          startPollingFallback();
        }
      }, 1800);
    } catch {
      startPollingFallback();
    }

    return cleanup;
  },

  async pollQrStatus(qrToken: string): Promise<QrStatusResponse | null> {
    try {
      const res = await fetch(`${GATEWAY_BASE_URL}/auth/qr/status/${encodeURIComponent(qrToken)}`);
      if (!res.ok) return null;
      const json = await res.json();
      const parsed = QrStatusResponseSchema.safeParse(json?.data ?? json);
      if (!parsed.success) return null;
      if (parsed.data.status === "approved" && parsed.data.accessToken && parsed.data.refreshToken) {
        useAuthStore.getState().setTokens(parsed.data.accessToken, parsed.data.refreshToken);
        await this.hydrateCurrentUser();
      }
      return parsed.data;
    } catch {
      return null;
    }
  },

  async linkQrGenerate(): Promise<QrGenerateResponse> {
    return apiRequest(
      "/devices/link/qr-generate",
      { method: "POST" },
      QrGenerateResponseSchema
    );
  },

  async verifyQrToken(qrToken: string, deviceName = "IndooChat Web"): Promise<boolean> {
    const res = await apiRequest<{ accessToken?: string; refreshToken?: string }>(
      "/devices/link/qr-verify",
      {
        method: "POST",
        auth: false,
        body: {
          qrToken,
          deviceName,
          platform: "web",
          deviceToken: null,
        },
      }
    );
    if (res.accessToken && res.refreshToken) {
      useAuthStore.getState().setTokens(res.accessToken, res.refreshToken);
      await this.hydrateCurrentUser();
      return true;
    }
    return false;
  },

  async hydrateCurrentUser(): Promise<UserProfile | null> {
    try {
      const profile = await apiRequest("/users/me", { method: "GET" }, UserProfileSchema);
      await ensureCacheOwner(profile.userId);
      useAuthStore.getState().setUser(profile);
      return profile;
    } catch {
      return null;
    }
  },

  async setupProfile(displayName: string, preferredLang = "en", avatarUrl?: string | null) {
    await apiRequest("/users/profile/setup", {
      method: "POST",
      body: { displayName, preferredLang, avatarUrl: avatarUrl ?? null },
    });
    return this.hydrateCurrentUser();
  },

  async logout(): Promise<void> {
    const refreshToken = useAuthStore.getState().refreshToken;
    try {
      if (refreshToken) {
        await apiRequest("/auth/logout", {
          method: "POST",
          auth: false,
          body: { refreshToken },
        });
      }
    } catch {
      // Proceed with local cleanup even if backend logout fails
    } finally {
      useAuthStore.getState().clearAuth();
      await clearLocalChatCache();
      if (typeof window !== "undefined") window.localStorage.removeItem(CACHE_OWNER_KEY);
    }
  },
};

