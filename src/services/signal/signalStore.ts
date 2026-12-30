/**
 * Persistent Signal protocol store in IndexedDB, one database per
 * (userId, linked deviceId): `indoochat-signal-<userId>-<deviceId>`.
 *
 * Kept apart from `indoochat-web-db` on purpose: that cache is wiped on
 * account switch and can be rebuilt from the server, while Signal state and
 * the plaintext cache cannot (a ratchet message decrypts only once).
 */
import Dexie, { type Table } from "dexie";
import type { KeyPairType } from "@privacyresearch/libsignal-protocol-typescript";
import type { SignalKeyStore } from "./signalCore";
import { withoutViewOnceMedia } from "./phonePayload";

interface KvRow {
  key: string;
  value: unknown;
}
interface KeyPairRow {
  keyId: number;
  pubKey: ArrayBuffer;
  privKey: ArrayBuffer;
}
interface SessionRow {
  address: string;
  name: string;
  device: number;
  record: string;
}
interface IdentityRow {
  address: string;
  pubKey: ArrayBuffer;
}
export interface PlaintextRow {
  /** Server message id or client message id. */
  id: string;
  conversationId: string;
  /** Decrypted payload as received / sent (phone JSON payload), without view-once media. */
  plaintext: string;
  cachedAt: number;
}

class SignalDb extends Dexie {
  kv!: Table<KvRow, string>;
  preKeys!: Table<KeyPairRow, number>;
  signedPreKeys!: Table<KeyPairRow, number>;
  sessions!: Table<SessionRow, string>;
  identities!: Table<IdentityRow, string>;
  plaintexts!: Table<PlaintextRow, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      kv: "key",
      preKeys: "keyId",
      signedPreKeys: "keyId",
      sessions: "address, name",
      identities: "address",
      plaintexts: "id, conversationId",
    });
  }
}

function splitAddress(encoded: string): { name: string; device: number } {
  const dot = encoded.lastIndexOf(".");
  return dot < 0
    ? { name: encoded, device: 1 }
    : { name: encoded.slice(0, dot), device: Number(encoded.slice(dot + 1)) || 1 };
}

export class IndexedDbSignalStore implements SignalKeyStore {
  readonly db: SignalDb;

  constructor(userId: string, deviceId: string) {
    this.db = new SignalDb(`indoochat-signal-${userId}-${deviceId}`);
  }

  private async kvGet<T>(key: string): Promise<T | undefined> {
    return (await this.db.kv.get(key))?.value as T | undefined;
  }
  private async kvSet(key: string, value: unknown): Promise<void> {
    await this.db.kv.put({ key, value });
  }

  // --- libsignal StorageType ---
  async getIdentityKeyPair(): Promise<KeyPairType | undefined> {
    return this.kvGet<KeyPairType>("identityKeyPair");
  }
  async getLocalRegistrationId(): Promise<number | undefined> {
    return this.kvGet<number>("registrationId");
  }
  async isTrustedIdentity(): Promise<boolean> {
    // Same as the phone: a changed identity (reinstall) is accepted and the
    // session rebuilt. isTrustedIdentity gets only the user id, not the
    // device, and every device of a user has its own identity key, so
    // pinning per name would reject a user's second device.
    return true;
  }
  async saveIdentity(encodedAddress: string, publicKey: ArrayBuffer): Promise<boolean> {
    const prev = await this.db.identities.get(encodedAddress);
    await this.db.identities.put({ address: encodedAddress, pubKey: publicKey });
    if (!prev) return false;
    const a = new Uint8Array(prev.pubKey);
    const b = new Uint8Array(publicKey);
    return a.length !== b.length || a.some((v, i) => v !== b[i]);
  }
  async loadPreKey(keyId: string | number): Promise<KeyPairType | undefined> {
    const row = await this.db.preKeys.get(Number(keyId));
    return row ? { pubKey: row.pubKey, privKey: row.privKey } : undefined;
  }
  async storePreKey(keyId: number | string, keyPair: KeyPairType): Promise<void> {
    await this.db.preKeys.put({ keyId: Number(keyId), pubKey: keyPair.pubKey, privKey: keyPair.privKey });
  }
  async removePreKey(keyId: number | string): Promise<void> {
    await this.db.preKeys.delete(Number(keyId));
  }
  async storeSession(encodedAddress: string, record: string): Promise<void> {
    const { name, device } = splitAddress(encodedAddress);
    await this.db.sessions.put({ address: encodedAddress, name, device, record });
  }
  async loadSession(encodedAddress: string): Promise<string | undefined> {
    return (await this.db.sessions.get(encodedAddress))?.record;
  }
  async loadSignedPreKey(keyId: number | string): Promise<KeyPairType | undefined> {
    const row = await this.db.signedPreKeys.get(Number(keyId));
    return row ? { pubKey: row.pubKey, privKey: row.privKey } : undefined;
  }
  async storeSignedPreKey(keyId: number | string, keyPair: KeyPairType): Promise<void> {
    await this.db.signedPreKeys.put({ keyId: Number(keyId), pubKey: keyPair.pubKey, privKey: keyPair.privKey });
  }
  async removeSignedPreKey(keyId: number | string): Promise<void> {
    await this.db.signedPreKeys.delete(Number(keyId));
  }

  // --- SignalKeyStore extras ---
  async putIdentityKeyPair(pair: KeyPairType, registrationId: number): Promise<void> {
    await this.kvSet("identityKeyPair", pair);
    await this.kvSet("registrationId", registrationId);
  }
  async getSignedPreKeyMeta() {
    return this.kvGet<{ keyId: number; pubKey: ArrayBuffer; signature: ArrayBuffer }>("signedPreKeyMeta");
  }
  async putSignedPreKeyMeta(meta: { keyId: number; pubKey: ArrayBuffer; signature: ArrayBuffer }) {
    await this.kvSet("signedPreKeyMeta", meta);
  }
  async getNextPreKeyId(): Promise<number> {
    return (await this.kvGet<number>("nextPreKeyId")) ?? 1;
  }
  async setNextPreKeyId(id: number): Promise<void> {
    await this.kvSet("nextPreKeyId", id);
  }
  async getIdentity(encodedAddress: string): Promise<ArrayBuffer | undefined> {
    return (await this.db.identities.get(encodedAddress))?.pubKey;
  }
  async removeSession(encodedAddress: string): Promise<void> {
    await this.db.sessions.delete(encodedAddress);
  }
  async sessionDevicesOf(name: string): Promise<number[]> {
    return (await this.db.sessions.where("name").equals(name).toArray()).map((r) => r.device);
  }

  // --- flags & plaintext cache ---
  getFlag<T>(key: string): Promise<T | undefined> {
    return this.kvGet<T>(key);
  }
  setFlag(key: string, value: unknown): Promise<void> {
    return this.kvSet(key, value);
  }
  async getPlaintext(id: string): Promise<PlaintextRow | undefined> {
    return id ? this.db.plaintexts.get(id) : undefined;
  }
  async putPlaintext(ids: string[], conversationId: string, payload: string): Promise<void> {
    const now = Date.now();
    const plaintext = withoutViewOnceMedia(payload);
    const rows = Array.from(new Set(ids.filter(Boolean))).map((id) => ({
      id,
      conversationId,
      plaintext,
      cachedAt: now,
    }));
    if (rows.length) await this.db.plaintexts.bulkPut(rows);
  }
  /** Payloads of old messages; an id that is already here keeps what it has. */
  async addPlaintexts(rows: Array<{ id: string; conversationId: string; plaintext: string }>): Promise<void> {
    const have = await this.db.plaintexts.bulkGet(rows.map((r) => r.id));
    const now = Date.now();
    await this.db.plaintexts.bulkPut(
      rows
        .filter((_, i) => !have[i])
        .map((r) => ({ ...r, plaintext: withoutViewOnceMedia(r.plaintext), cachedAt: now }))
    );
  }
  /** Rows saved with view-once media still in them (before IndooWeb knew view once). */
  viewOnceMediaRows(): Promise<PlaintextRow[]> {
    return this.db.plaintexts.filter((r) => withoutViewOnceMedia(r.plaintext) !== r.plaintext).toArray();
  }
}
