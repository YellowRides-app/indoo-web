/**
 * Signal multi-device E2EE for IndooWeb as a linked device
 * (MULTIDEVICE_E2EE_CONTRACT.md, web half).
 *
 * Active only when the access token carries a linked `did` claim (set
 * when the phone approved the QR link). Sessions without one (Dev buttons,
 * OTP) keep the old `__INDOO_V1__` behaviour untouched.
 */
import { apiRequest, ApiError } from "@/services/apiClient";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { translate } from "@/lib/i18n";
import { indooDb, type MessageContentType, type RichMessageMeta } from "@/db/indooDb";
import type { DeviceBundleJson, KeyBundleUpload } from "./signalCore";
import type { IndexedDbSignalStore } from "./signalStore";
import { isPrimaryDeviceId, signalDeviceNumber } from "./deviceNumber";
import { phonePayloadToWebMeta, webMetaToPhonePayload, changedPayload } from "./phonePayload";
import {
  advance,
  base64ToBytes,
  bytesToBase64,
  aesGcmDecrypt,
  aesGcmEncrypt,
  distributionPayload,
  encodeWire,
  keyBelongsTo,
  keyForIteration,
  mergeDistribution,
  newRecord,
  parseDistribution,
  parseWire,
  senderKeyName,
  userOfKey,
  type SenderKeyRecord,
} from "./groupSenderKey";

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

/** The locked file with old messages that my phone sent to this browser, until it is loaded. */
export interface WaitingHistory {
  id: string;
  url: string;
  /** base64 AES-256 key of the file */
  key: string;
  gzip: boolean;
  receivedAt: number;
}

const HISTORY_FLAG = "historySync";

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

export function contentFromPlaintext(plaintext: string): ResolvedContent {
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
    // The gateway signs the linked device id as `did` (JwtUtils); older tokens used `device_id`.
    const raw = claims?.did ?? claims?.device_id;
    const deviceId = typeof raw === "string" ? raw.trim() : "";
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
      void this.dropSavedViewOnceMedia(this.store).catch(() => undefined);
    }
    return { core: this.core, store: this.store, session };
  }

  /** Once per linked device: view-once photos saved by an older IndooWeb lose their media too. */
  private async dropSavedViewOnceMedia(store: IndexedDbSignalStore) {
    if (await store.getFlag<boolean>("viewOnceMediaDropped")) return;
    for (const row of await store.viewOnceMediaRows()) {
      const { meta, decodedText, contentType } = contentFromPlaintext(row.plaintext);
      await indooDb.messages.update(row.id, { meta, decodedText, contentType });
      await store.putPlaintext([row.id], row.conversationId, row.plaintext);
    }
    await store.setFlag("viewOnceMediaDropped", true);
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
        "/keys/pre-keys/count",
        { method: "GET" }
      );
      remaining = typeof res?.remaining === "number" ? res.remaining : null;
      serverIdentity = res?.identityKey ?? res?.identity_key ?? null;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        // Not reachable right now: retry later.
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
        await apiRequest("/keys/pre-keys", { method: "POST", body: upload });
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

  /** Rewrites the saved payload of a message that was edited, deleted for everyone or opened. */
  async changeSaved(ids: string[], change: { text?: string; revoked?: boolean; opened?: boolean }): Promise<void> {
    const r = await this.ready();
    if (!r) return;
    for (const id of new Set(ids.filter(Boolean))) {
      const row = await r.store.getPlaintext(id);
      if (row) await r.store.putPlaintext([id], row.conversationId, changedPayload(row.plaintext, change));
    }
  }
  async isControlDone(clientMessageId: string): Promise<boolean> {
    const r = await this.ready();
    return r ? (await r.store.getFlag<boolean>(`ctl:${clientMessageId}`)) === true : false;
  }
  async markControlDone(clientMessageId: string): Promise<void> {
    const r = await this.ready();
    await r?.store.setFlag(`ctl:${clientMessageId}`, true);
  }

  /**
   * The 60-digit number two people compare: a hash of both phones' identity
   * keys (signal_protocol_service.dart getFingerprint), in a fixed order so
   * both sides see the same digits. A key this browser already uses wins over
   * the server's list. Null when a key is not known.
   */
  async safetyNumber(peerId: string): Promise<string | null> {
    const r = await this.ready();
    if (!r || !peerId) return null;
    const keyOf = async (userId: string): Promise<Uint8Array | null> => {
      const known = await r.store.getIdentity(`${userId}.${await signalDeviceNumber(null)}`);
      if (known) return new Uint8Array(known);
      const phone = (await this.devicesOf(userId))?.find((d) => d.primary === true || isPrimaryDeviceId(d.device_id));
      return phone ? base64ToBytes(phone.identity_key) : null;
    };
    const keys = await Promise.all([keyOf(r.session.userId), keyOf(peerId)]);
    if (!keys[0] || !keys[1]) return null;
    const sorted = (keys as Uint8Array[]).map((k) => Array.from(k)).sort((a, b) => {
      const i = a.findIndex((v, at) => v !== b[at]);
      return i < 0 ? 0 : a[i] - b[i];
    });
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(sorted.flat())));
    const decimal = BigInt(Array.from(hash, (b) => String(b).padStart(3, "0")).join("")).toString();
    return (decimal.padStart(60, "0").slice(0, 60).match(/.{5}/g) ?? []).join(" ");
  }

  /** Allows another decrypt attempt of a message that failed (Retry button). */
  forgetFailure(messageId: string) {
    this.failed.delete(messageId);
  }

  // ---------------------------------------------------------------- history from my phone

  /**
   * Reads a `device_sync` frame: a message from my own phone to this device only.
   * It decrypts once, so the file it points to is noted here before anything else.
   * False when this is not a linked session (the frame stays on the server).
   */
  async takeDeviceSync(id: string, ciphertext: string): Promise<boolean> {
    const r = await this.ready();
    if (!r) return false;
    const { core, store, session } = r;
    await this.exclusive(async () => {
      try {
        const plaintext = await core.decryptFromDevice(store, session.userId, await signalDeviceNumber(null), ciphertext);
        const d = (JSON.parse(plaintext) as { d?: Record<string, unknown> }).d;
        if (d?.systemType === "HISTORY_SYNC" && typeof d.url === "string" && typeof d.k === "string") {
          const file: WaitingHistory = { id, url: d.url, key: d.k, gzip: d.gzip === true, receivedAt: Date.now() };
          await store.setFlag(HISTORY_FLAG, file);
        }
        if (base64First2(ciphertext) !== 0x0a) this.topUpSoon();
      } catch (err) {
        console.debug("Device sync could not be read:", err);
      }
    });
    return true;
  }

  async waitingHistory(): Promise<WaitingHistory | null> {
    const r = await this.ready();
    return (await r?.store.getFlag<WaitingHistory>(HISTORY_FLAG)) ?? null;
  }

  async historyDone(id: string) {
    const r = await this.ready();
    if (r && (await this.waitingHistory())?.id === id) await r.store.setFlag(HISTORY_FLAG, undefined);
  }

  /** Lets the server's unreadable copies of old messages open from what the phone sent. */
  async rememberHistory(rows: Array<{ id: string; conversationId: string; plaintext: string }>) {
    const r = await this.ready();
    await r?.store.addPlaintexts(rows);
  }

  // ---------------------------------------------------------------- groups (Sender Keys)

  private ownKeyFlag(groupId: string) {
    return `gsk_own_${groupId}`;
  }
  private memberKeyFlag(groupId: string, keyName: string) {
    return `gsk_${groupId}_${keyName}`;
  }
  private sentFlag(groupId: string) {
    return `gsk_sent_${groupId}`;
  }
  /** Key requests already made this session ("group:distributor"). */
  private requested = new Set<string>();

  /** True when [ciphertext] is a group Sender Key message (phone wire format). */
  isGroupCiphertext(ciphertext: string | null | undefined): boolean {
    return parseWire(ciphertext) !== null;
  }

  private async ownGroupKey(store: IndexedDbSignalStore, session: LinkedSession, groupId: string) {
    const flag = this.ownKeyFlag(groupId);
    let rec = await store.getFlag<SenderKeyRecord>(flag);
    if (!rec) {
      rec = newRecord(senderKeyName(session.userId, session.deviceId), groupId);
      await store.setFlag(flag, rec);
      await store.setFlag(this.sentFlag(groupId), []);
    }
    return rec;
  }

  /**
   * Hands this device's Sender Key for [groupId] (a conversation id) to every
   * member's phone and linked devices that does not have it yet. Own devices
   * are skipped: they get Signal sync copies of what this device sends.
   */
  async distributeGroupKey(groupId: string, onlyTo?: { userId: string; deviceId?: string | null }): Promise<void> {
    const r = await this.ready();
    if (!r) return;
    if (!this.keysReady) await this.init();
    const { core, store, session } = r;
    const me = session.userId;

    let memberIds: string[];
    if (onlyTo) {
      memberIds = [onlyTo.userId];
    } else {
      const raw = await apiRequest<unknown[]>(`/groups/${encodeURIComponent(groupId)}/members`, { method: "GET" });
      memberIds = (Array.isArray(raw) ? raw : [])
        .map((m) => (m as { userId?: unknown })?.userId)
        .filter((id): id is string => typeof id === "string" && id !== me);
    }

    for (const memberId of memberIds) {
      const devices = (await this.devicesOf(memberId, Boolean(onlyTo))) ?? [];
      for (const device of devices) {
        const isPrimary = device.primary === true || isPrimaryDeviceId(device.device_id);
        const deviceKey = isPrimary ? "primary" : device.device_id;
        if (onlyTo && (onlyTo.deviceId || "primary") !== deviceKey) continue;
        const mark = `${memberId}:${deviceKey}`;
        try {
          await this.exclusive(async () => {
            const sent = (await store.getFlag<string[]>(this.sentFlag(groupId))) ?? [];
            if (!onlyTo && sent.includes(mark)) return;
            const rec = await this.ownGroupKey(store, session, groupId);
            const n = await signalDeviceNumber(isPrimary ? null : device.device_id);
            const ct = await core.encryptForDevice(store, memberId, n, device, distributionPayload(rec, me));
            await apiRequest(`/groups/${encodeURIComponent(groupId)}/sender-key`, {
              method: "POST",
              body: {
                recipient_id: memberId,
                ...(isPrimary ? {} : { recipient_device_id: device.device_id }),
                encrypted_sender_key: ct,
              },
            });
            const now = (await store.getFlag<string[]>(this.sentFlag(groupId))) ?? [];
            if (!now.includes(mark)) await store.setFlag(this.sentFlag(groupId), [...now, mark]);
          });
        } catch (err) {
          // One member without keys must not block the rest; retried on the next send.
          console.debug(`Sender Key for ${mark} in ${groupId} deferred:`, err);
        }
      }
    }
  }

  /**
   * Encrypts a group message with this device's Sender Key. `ciphertext` goes
   * to every member (phones and their linked devices); `deviceCiphertexts`
   * holds Signal sync copies for this user's phone and other devices.
   */
  async encryptGroupOutgoing(params: {
    conversationId: string;
    clientMessageId: string;
    meta: RichMessageMeta;
  }): Promise<{ ciphertext: string; deviceCiphertexts: Record<string, string> } | null> {
    const r = await this.ready();
    if (!r) return null;
    const { core, store, session } = r;
    const me = session.userId;
    const groupId = params.conversationId;

    await this.distributeGroupKey(groupId).catch((err) => console.debug("Sender Key distribution failed:", err));
    const myDevices = (await this.devicesOf(me)) ?? [];

    const lang = (useChatStore.getState().appLang || "en").slice(0, 5);
    const base = JSON.parse(webMetaToPhonePayload(params.meta, { lang, clientMessageId: params.clientMessageId })) as {
      v: number;
      t: number;
      d: Record<string, unknown>;
    };
    base.d.id = params.clientMessageId;
    const plaintext = JSON.stringify(base);

    return this.exclusive(async () => {
      const rec = await this.ownGroupKey(store, session, groupId);
      const ct = await aesGcmEncrypt(rec.senderKey, plaintext);
      const ciphertext = encodeWire({
        senderId: rec.senderId,
        groupId,
        iteration: rec.iteration,
        ciphertext: bytesToBase64(ct),
      });
      await store.setFlag(this.ownKeyFlag(groupId), await advance(rec));

      const deviceCiphertexts: Record<string, string> = {};
      for (const device of myDevices) {
        const isPrimary = device.primary === true || isPrimaryDeviceId(device.device_id);
        if (!isPrimary && device.device_id === session.deviceId) continue;
        try {
          const n = await signalDeviceNumber(isPrimary ? null : device.device_id);
          deviceCiphertexts[`${me}:${isPrimary ? "primary" : device.device_id}`] = await core.encryptForDevice(
            store,
            me,
            n,
            device,
            plaintext
          );
        } catch (err) {
          console.debug(`Signal: no sync copy for ${me}:${device.device_id}`, err);
        }
      }
      await store.putPlaintext([params.clientMessageId], groupId, plaintext);
      return { ciphertext, deviceCiphertexts };
    });
  }

  /** Content of a group Sender Key message, or null when [msg] is not one. */
  async resolveGroupIncoming(msg: {
    id: string;
    clientMessageId?: string;
    conversationId: string;
    senderId: string;
    ciphertext: string;
  }): Promise<ResolvedContent | null> {
    const wire = parseWire(msg.ciphertext);
    if (!wire) return null;
    const r = await this.ready();
    if (!r) return undecryptable();
    const { store, session } = r;
    // The key must be this conversation's: a member's key from another group
    // must not place a message here.
    if (wire.groupId && wire.groupId !== msg.conversationId) return undecryptable();
    const groupId = msg.conversationId;

    const result = await this.exclusive(async (): Promise<ResolvedContent | "missing" | null> => {
      for (const id of [msg.id, msg.clientMessageId]) {
        if (!id) continue;
        const row = await store.getPlaintext(id);
        // Ids come from the sender: only reuse plaintext cached for this chat.
        if (row && row.conversationId === msg.conversationId) {
          if (id !== msg.id) await store.putPlaintext([msg.id], msg.conversationId, row.plaintext);
          return contentFromPlaintext(row.plaintext);
        }
      }
      // A member may only use their own key (phone or one of their devices).
      if (!keyBelongsTo(wire.senderId, msg.senderId)) return null;
      // My own message from this device without a cached copy: its key is gone.
      if (wire.senderId === senderKeyName(session.userId, session.deviceId)) return null;
      const flag = this.memberKeyFlag(groupId, wire.senderId);
      const rec = await store.getFlag<SenderKeyRecord>(flag);
      if (!rec) return "missing";
      try {
        const { key, next } = await keyForIteration(rec, wire.iteration);
        const plaintext = await aesGcmDecrypt(key, base64ToBytes(wire.ciphertext));
        await store.setFlag(flag, next);
        await store.putPlaintext([msg.id, msg.clientMessageId ?? ""], msg.conversationId, plaintext);
        return contentFromPlaintext(plaintext);
      } catch (err) {
        console.debug(`Group decrypt failed for ${msg.id}:`, err);
        return "missing";
      }
    });
    if (result === "missing") {
      void this.requestGroupKey(groupId, userOfKey(wire.senderId));
      return undecryptable();
    }
    return result ?? undecryptable();
  }

  /** Retry button on a waiting group message: request its key now. False if not a group message. */
  retryGroupKey(ciphertext: string | null | undefined, conversationId: string): boolean {
    const wire = parseWire(ciphertext);
    if (!wire) return false;
    void this.requestGroupKey(wire.groupId || conversationId, userOfKey(wire.senderId), true);
    return true;
  }

  /** Asks [distributorId] to send their Sender Key again (once per session). */
  async requestGroupKey(groupId: string, distributorId: string, force = false): Promise<void> {
    const session = this.linkedSession();
    if (!session) return;
    const k = `${groupId}:${distributorId}`;
    if (!force && this.requested.has(k)) return;
    this.requested.add(k);
    try {
      await apiRequest(`/groups/${encodeURIComponent(groupId)}/sender-key/request`, {
        method: "POST",
        body: { distributor_id: distributorId },
      });
    } catch (err) {
      console.debug(`Sender Key request to ${distributorId} in ${groupId} failed:`, err);
    }
  }

  /**
   * Stores a Sender Key another member (or my phone) sent to this device, then
   * acks it. Returns the group id when a key was stored.
   */
  async handleSenderKeyDistribution(frame: {
    id?: string;
    groupId?: string;
    distributorId?: string;
    encryptedDistribution?: string;
    distributorDeviceId?: string | null;
  }): Promise<string | null> {
    const r = await this.ready();
    if (!r || !frame.distributorId || !frame.encryptedDistribution) return null;
    const { core, store, session } = r;
    const distributorDeviceId = frame.distributorDeviceId || null;
    // My own device's key: nothing to store.
    if (frame.distributorId === session.userId && distributorDeviceId === session.deviceId) return null;
    const keyName = senderKeyName(frame.distributorId, distributorDeviceId);
    const stored = await this.exclusive(async () => {
      const n = await signalDeviceNumber(distributorDeviceId);
      try {
        const plaintext = await core.decryptFromDevice(store, frame.distributorId!, n, frame.encryptedDistribution!);
        const rec = parseDistribution(plaintext, keyName);
        if (!rec) return null;
        const flag = this.memberKeyFlag(rec.groupId, keyName);
        await store.setFlag(flag, await mergeDistribution(await store.getFlag<SenderKeyRecord>(flag), rec));
        return rec.groupId;
      } catch (err) {
        console.debug(`Sender Key distribution from ${keyName} failed:`, err);
        return null;
      }
    });
    const groupId = stored ?? frame.groupId ?? null;
    if (frame.id && groupId) {
      // Ack either way: a copy this device can't decrypt will never decrypt.
      await apiRequest(`/groups/${encodeURIComponent(groupId)}/sender-key/${encodeURIComponent(frame.id)}/ack`, {
        method: "POST",
      }).catch(() => undefined);
    }
    if (stored) this.requested.delete(`${stored}:${frame.distributorId}`);
    return stored;
  }

  /** A member asked for my key; answer only for this device's own key, to the asking device. */
  async handleSenderKeyRequest(req: { groupId?: string; requesterId?: string; requesterDeviceId?: string | null }) {
    const r = await this.ready();
    if (!r || !req.groupId || !req.requesterId) return;
    if (!(await r.store.getFlag<SenderKeyRecord>(this.ownKeyFlag(req.groupId)))) return;
    if (req.requesterId === r.session.userId) return;
    await this.distributeGroupKey(req.groupId, { userId: req.requesterId, deviceId: req.requesterDeviceId ?? null });
  }

  /** A member left or was removed: new key, redistributed on the next send. */
  async rotateGroupKey(groupId: string) {
    const r = await this.ready();
    if (!r) return;
    await this.exclusive(async () => {
      await r.store.setFlag(this.ownKeyFlag(groupId), undefined);
      await r.store.setFlag(this.sentFlag(groupId), []);
    });
  }

  /** Members were added: they need this device's key on the next send. */
  async resetGroupDistribution(groupId: string) {
    const r = await this.ready();
    if (!r) return;
    await r.store.setFlag(this.sentFlag(groupId), []);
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
