/**
 * Signal multi-device E2EE for IndooWeb as a linked device
 * (MULTIDEVICE_E2EE_CONTRACT.md, web half).
 *
 * Active only when the access token carries a linked `device_id` claim (set
 * when the phone approved the QR link). Sessions without one (Dev buttons,
 * OTP) keep the old `__INDOO_V1__` behaviour untouched.
 */
import { apiRequest, ApiError } from "@/services/apiClient";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { translate } from "@/lib/i18n";
import type { MessageContentType, RichMessageMeta } from "@/db/indooDb";
import type { DeviceBundleJson, KeyBundleUpload } from "./signalCore";
import type { IndexedDbSignalStore } from "./signalStore";
import { isPrimaryDeviceId, signalDeviceNumber } from "./deviceNumber";
import { phonePayloadToWebMeta, webMetaToPhonePayload } from "./phonePayload";

type Core = typeof import("./signalCore");

const PREKEY_BATCH = 100;
const PREKEY_MIN = 20;
const DEVICE_TTL_MS = 2 * 60_000;
const RETRY_MS = 60_000;
const TOP_UP_INTERVAL_MS = 10 * 60_000;

export interface LinkedSession {
  userId: string;
  deviceId: string;
}

export interface ResolvedContent {
  meta?: RichMessageMeta;
  decodedText: string;
  contentType: MessageContentType;
  /** Raw decrypted payload (undefined when it could not be decrypted). */
  plaintext?: string;
}

export interface IncomingSignalMessage {
  id: string;
  clientMessageId?: string;
  conversationId: string;
  senderId: string;
  senderDeviceId?: string | null;
  fromOwnDevice?: boolean;
  ciphertext: string;
  deviceCopyMissing?: boolean;
}

function decodeJwtPayload(token: string | null): Record<string, unknown> | null {
  if (!token) return null;
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(
      Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)))
        .map((c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))
        .join("")
    );
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Placeholder for a message this device cannot (yet) read. Never raw base64. */
export function waitingPlaceholder(): string {
  return translate(
    "chat_waiting_for_this_message",
    undefined,
    "Waiting for this message. This may take a while."
  );
}

let previewFn: ((meta: RichMessageMeta) => string) | null = null;
/** messageCodec registers its preview builder here (avoids an import cycle). */
export function registerPreviewBuilder(fn: (meta: RichMessageMeta) => string) {
  previewFn = fn;
}

function contentFromPlaintext(plaintext: string): ResolvedContent {
  const meta = phonePayloadToWebMeta(plaintext);
  const decodedText = previewFn ? previewFn(meta) : meta.text ?? "";
  return { meta, decodedText, contentType: meta.kind, plaintext };
}

function undecryptable(): ResolvedContent {
  return {
    decodedText: waitingPlaceholder(),
    contentType: "undecryptable",
    meta: { kind: "undecryptable" },
  };
}

class SignalService {
  private core: Core | null = null;
  private store: IndexedDbSignalStore | null = null;
  private storeScope = "";
  private queue: Promise<unknown> = Promise.resolve();
  private devices = new Map<string, { at: number; list: DeviceBundleJson[] }>();
  /** Endpoint for device lists is missing (404): retry after this time. */
  private devicesUnavailableUntil = 0;
  private keysTimer: ReturnType<typeof setTimeout> | null = null;
  private topUpInterval: ReturnType<typeof setInterval> | null = null;
  private ensuring: Promise<boolean> | null = null;
  private keysReady = false;
  /** Message ids that failed this session (not retried on every sync). */
  private failed = new Set<string>();

  /** The linked-device session, or null for primary / Dev / OTP logins. */
  linkedSession(): LinkedSession | null {
    if (typeof window === "undefined") return null;
    const { accessToken, user } = useAuthStore.getState();
    const claims = decodeJwtPayload(accessToken);
    const deviceId = typeof claims?.device_id === "string" ? claims.device_id.trim() : "";
    if (isPrimaryDeviceId(deviceId)) return null;
    const userId = (typeof claims?.sub === "string" && claims.sub) || user?.userId || "";
    if (!userId) return null;
    return { userId, deviceId };
  }

  isActive(): boolean {
    return this.linkedSession() !== null;
  }

  /** Runs Signal work one job at a time (ratchet state + plaintext cache checks). */
  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async ready(): Promise<{ core: Core; store: IndexedDbSignalStore; session: LinkedSession } | null> {
    const session = this.linkedSession();
    if (!session) return null;
    if (!this.core) this.core = await import("./signalCore");
    const scope = `${session.userId}:${session.deviceId}`;
    if (!this.store || this.storeScope !== scope) {
      const { IndexedDbSignalStore } = await import("./signalStore");
      this.store = new IndexedDbSignalStore(session.userId, session.deviceId);
      this.storeScope = scope;
      this.devices.clear();
      this.failed.clear();
      this.keysReady = false;
    }
    return { core: this.core, store: this.store, session };
  }

  // ---------------------------------------------------------------- keys

  /** Generates and uploads this device's keys; tops up one-time prekeys. Safe to call often. */
  init(): Promise<boolean> {
    if (!this.isActive()) {
      this.stopTimers();
      return Promise.resolve(false);
    }
    if (!this.topUpInterval && typeof window !== "undefined") {
      this.topUpInterval = setInterval(() => void this.init(), TOP_UP_INTERVAL_MS);
    }
    if (!this.ensuring) {
      // One tab at a time: two tabs of the same browser share this IndexedDB store, and both
      // creating keys at once leaves the server with one key set and the browser with the
      // other, so every message to this device would fail to decrypt.
      const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
      const run: Promise<boolean> = locks
        ? (locks.request("indoochat-signal-keys", () => this.ensureKeys()) as unknown as Promise<boolean>)
        : this.ensureKeys();
      this.ensuring = run
        .catch((err) => {
          console.debug("Signal key setup deferred:", err);
          this.scheduleRetry();
          return false;
        })
        .finally(() => {
          this.ensuring = null;
        });
    }
    return this.ensuring;
  }

  private stopTimers() {
    if (this.keysTimer) clearTimeout(this.keysTimer);
    if (this.topUpInterval) clearInterval(this.topUpInterval);
    this.keysTimer = null;
    this.topUpInterval = null;
  }

  private scheduleRetry() {
    if (this.keysTimer || typeof window === "undefined") return;
    this.keysTimer = setTimeout(() => {
      this.keysTimer = null;
      void this.init();
    }, RETRY_MS);
  }

  private async ensureKeys(): Promise<boolean> {
    const r = await this.ready();
    if (!r) return false;
    const { core, store } = r;

    let upload: KeyBundleUpload | null = null;
    const hasIdentity = Boolean(await store.getIdentityKeyPair());
    if (!hasIdentity) {
      upload = await this.exclusive(() => core.createAccountKeys(store, PREKEY_BATCH));
      await store.setFlag("uploaded", false);
    }

    let remaining: number | null = null;
    let serverIdentity: string | null = null;
    try {
      const res = await apiRequest<{ remaining?: number; identityKey?: string; identity_key?: string }>(
        "/keys/devices/pre-keys/count",
        { method: "GET" }
      );
      remaining = typeof res?.remaining === "number" ? res.remaining : null;
      serverIdentity = res?.identityKey ?? res?.identity_key ?? null;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        // Server without multi-device keys yet: keep old behaviour, retry later.
        this.scheduleRetry();
        return false;
      }
      throw err;
    }

    const uploaded = (await store.getFlag<boolean>("uploaded")) === true;
    const ownIdentity = (await core.buildUpload(store, []))?.identity_key ?? null;
    const identityMismatch = Boolean(serverIdentity && ownIdentity && norm(serverIdentity) !== norm(ownIdentity));

    if (!upload && (!uploaded || identityMismatch || remaining === null || remaining < PREKEY_MIN)) {
      upload = await this.exclusive(async () =>
        core.buildUpload(store, await core.generatePreKeys(store, PREKEY_BATCH))
      );
    }
    if (upload) {
      try {
        await apiRequest("/keys/devices/pre-keys", { method: "POST", body: upload });
        await store.setFlag("uploaded", true);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          this.scheduleRetry();
          return false;
        }
        throw err;
      }
    }
    this.keysReady = true;
    return true;
  }

  private topUpSoon = (() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    return () => {
      if (t || typeof window === "undefined") return;
      t = setTimeout(() => {
        t = null;
        void this.init();
      }, 5_000);
    };
  })();

  // ---------------------------------------------------------------- devices

  /** GET /keys/{userId}/devices. null = endpoint unavailable (older server / offline). */
  async devicesOf(userId: string, fresh = false): Promise<DeviceBundleJson[] | null> {
    const hit = this.devices.get(userId);
    if (!fresh && hit && Date.now() - hit.at < DEVICE_TTL_MS) return hit.list;
    if (Date.now() < this.devicesUnavailableUntil) return hit?.list ?? null;
    try {
      const res = await apiRequest<{ devices?: unknown[] } | unknown[]>(
        `/keys/${encodeURIComponent(userId)}/devices`,
        { method: "GET" }
      );
      const raw = Array.isArray(res) ? res : Array.isArray(res?.devices) ? res.devices : [];
      const list: DeviceBundleJson[] = [];
      for (const d of raw) {
        const b = d as Partial<DeviceBundleJson>;
        if (
          b &&
          typeof b.device_id === "string" &&
          typeof b.identity_key === "string" &&
          typeof b.registration_id === "number" &&
          b.signed_pre_key &&
          typeof b.signed_pre_key.public_key === "string"
        ) {
          list.push(b as DeviceBundleJson);
        }
      }
      this.devices.set(userId, { at: Date.now(), list });
      return list;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        this.devicesUnavailableUntil = Date.now() + RETRY_MS;
      }
      return hit?.list ?? null;
    }
  }

  invalidateDevices(userId?: string) {
    if (userId) this.devices.delete(userId);
    else this.devices.clear();
  }

  // ---------------------------------------------------------------- send

  /**
   * Encrypts a 1:1 message for the peer's phone (`ciphertext`), the peer's
   * linked devices and this user's other devices (`deviceCiphertexts`).
   * Returns null when the old envelope path must be used (not a linked
   * session, endpoint missing, or the peer has no keys at all).
   */
  async encryptOutgoing(params: {
    peerId: string;
    conversationId: string;
    clientMessageId: string;
    meta: RichMessageMeta;
  }): Promise<{ ciphertext: string; deviceCiphertexts: Record<string, string> } | null> {
    const r = await this.ready();
    if (!r || !params.peerId) return null;
    if (!this.keysReady) await this.init();
    const { core, store, session } = r;
    const me = session.userId;

    const peerDevices = await this.devicesOf(params.peerId);
    if (!peerDevices || peerDevices.length === 0) return null;
    const myDevices = params.peerId === me ? [] : (await this.devicesOf(me)) ?? [];

    const lang = (useChatStore.getState().appLang || "en").slice(0, 5);
    const plaintext = webMetaToPhonePayload(params.meta, { lang, clientMessageId: params.clientMessageId });

    return this.exclusive(async () => {
      let ciphertext = "";
      const deviceCiphertexts: Record<string, string> = {};
      const targets: Array<{ owner: string; device: DeviceBundleJson }> = [
        ...peerDevices.map((device) => ({ owner: params.peerId, device })),
        ...myDevices.map((device) => ({ owner: me, device })),
      ];
      for (const { owner, device } of targets) {
        const isPrimary = device.primary === true || isPrimaryDeviceId(device.device_id);
        if (owner === me && device.device_id === session.deviceId) continue; // never myself
        try {
          const n = await signalDeviceNumber(isPrimary ? null : device.device_id);
          const ct = await core.encryptForDevice(store, owner, n, device, plaintext);
          if (owner === params.peerId && isPrimary) ciphertext = ct;
          else deviceCiphertexts[`${owner}:${isPrimary ? "primary" : device.device_id}`] = ct;
        } catch (err) {
          console.debug(`Signal: no copy for ${owner}:${device.device_id}`, err);
        }
      }
      if (!ciphertext) {
        // Peer phone has no usable bundle: the server still needs a main
        // ciphertext; use one of the peer's linked copies (no plaintext leak).
        const peerKey = Object.keys(deviceCiphertexts).find((k) => k.startsWith(`${params.peerId}:`));
        if (!peerKey) return null;
        ciphertext = deviceCiphertexts[peerKey];
      }
      // My own outgoing message: this device keeps the plaintext (there is no
      // copy for it on the server), under the client id until the server id is known.
      await store.putPlaintext([params.clientMessageId], params.conversationId, plaintext);
      return { ciphertext, deviceCiphertexts };
    });
  }

  /** Records the server id of a message this device sent. */
  async rememberServerId(clientMessageId: string, serverId: string, conversationId: string) {
    const r = await this.ready();
    if (!r || !serverId || serverId === clientMessageId) return;
    const row = await r.store.getPlaintext(clientMessageId);
    if (row) await r.store.putPlaintext([serverId], conversationId, row.plaintext);
  }

  // ---------------------------------------------------------------- receive

  /** Looks up already-decrypted content (no decryption). */
  async cached(ids: Array<string | undefined>): Promise<ResolvedContent | null> {
    const r = await this.ready();
    if (!r) return null;
    for (const id of ids) {
      if (!id) continue;
      const row = await r.store.getPlaintext(id);
      if (row) return contentFromPlaintext(row.plaintext);
    }
    return null;
  }

  /**
   * Content of a 1:1 message for this linked device: from the plaintext cache
   * when it was seen before, otherwise decrypted once and cached. Returns
   * null when Signal is not active here (caller keeps the old path).
   */
  async resolveIncoming(msg: IncomingSignalMessage): Promise<ResolvedContent | null> {
    const r = await this.ready();
    if (!r) return null;
    const { core, store, session } = r;

    return this.exclusive(async () => {
      for (const id of [msg.id, msg.clientMessageId]) {
        if (!id) continue;
        const row = await store.getPlaintext(id);
        if (row) {
          if (id !== msg.id) await store.putPlaintext([msg.id], msg.conversationId, row.plaintext);
          return contentFromPlaintext(row.plaintext);
        }
      }
      if (msg.deviceCopyMissing || !msg.ciphertext || this.failed.has(msg.id)) return undecryptable();

      const sender = msg.fromOwnDevice ? session.userId : msg.senderId;
      const hasDevice = !isPrimaryDeviceId(msg.senderDeviceId);
      const n = await signalDeviceNumber(hasDevice ? msg.senderDeviceId : null);
      let plaintext: string | null = null;
      try {
        plaintext = await core.decryptFromDevice(store, sender, n, msg.ciphertext);
      } catch (err) {
        if (!hasDevice) {
          // Copies without a device id (offline queue): try this user's other sessions.
          for (const other of await store.sessionDevicesOf(sender)) {
            if (other === n) continue;
            try {
              plaintext = await core.decryptFromDevice(store, sender, other, msg.ciphertext);
              break;
            } catch {
              // next
            }
          }
        }
        if (plaintext === null) console.debug(`Signal decrypt failed for ${msg.id}:`, err);
      }
      if (plaintext === null) {
        this.failed.add(msg.id);
        return undecryptable();
      }
      await store.putPlaintext([msg.id, msg.clientMessageId ?? ""], msg.conversationId, plaintext);
      // A PreKey message used one of our one-time prekeys.
      if (base64First2(msg.ciphertext) !== 0x0a) this.topUpSoon();
      return contentFromPlaintext(plaintext);
    });
  }

  /** Allows another decrypt attempt of a message that failed (Retry button). */
  forgetFailure(messageId: string) {
    this.failed.delete(messageId);
  }
}

function norm(k: string): string {
  return k.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "").trim();
}

/** Second byte of a base64 blob (0x0a = SignalMessage, else PreKey message). */
function base64First2(b64: string): number {
  try {
    const bin = atob(b64.slice(0, 4));
    return bin.length > 1 ? bin.charCodeAt(1) : -1;
  } catch {
    return -1;
  }
}

export const signalService = new SignalService();
