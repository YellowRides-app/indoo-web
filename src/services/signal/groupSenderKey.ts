/**
 * Group Sender Keys, byte-compatible with the phone
 * (IndooChat/lib/core/encryption/group_sender_key_service.dart).
 *
 * - A key record is a 32-byte AES-256 key, a 32-byte chain key and an iteration.
 * - Each message: AES-256-GCM with the current key, wire = IV(12) ++ ct ++ tag(16).
 *   Then the ratchet advances: chain' = HMAC(chain, [1]), key' = HMAC(chain, [2]).
 * - Wire message (base64 of UTF-8 JSON): {senderId, groupId, iteration, ciphertext}.
 * - A linked device's key is named "userId#deviceId"; the phone's key is "userId".
 *
 * Unlike the phone, a receiver keeps the keys of skipped iterations (bounded),
 * so history loaded newest-first still decrypts.
 */
import { isPrimaryDeviceId } from "./deviceNumber";

export interface SenderKeyRecord {
  senderKey: string; // base64
  chainKey: string; // base64
  iteration: number;
  senderId: string; // key name
  groupId: string;
  /** Receiver only: message keys of iterations passed over, by iteration. */
  skipped?: Record<string, string>;
}

export interface GroupWireMessage {
  senderId: string;
  groupId: string;
  iteration: number;
  ciphertext: string;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const MAX_ADVANCE = 2000;
const MAX_SKIPPED = 500;

export function senderKeyName(userId: string, deviceId?: string | null): string {
  return isPrimaryDeviceId(deviceId) ? userId : `${userId}#${deviceId}`;
}

/** A key named [keyName] may only be used by [userId] (their phone or linked devices). */
export function keyBelongsTo(keyName: string, userId: string): boolean {
  return keyName === userId || keyName.startsWith(`${userId}#`);
}

export function userOfKey(keyName: string): string {
  const i = keyName.indexOf("#");
  return i < 0 ? keyName : keyName.slice(0, i);
}

function ab(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function hmac(key: Uint8Array, byte: number): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", ab(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, ab(new Uint8Array([byte]))));
}

export async function advance(rec: SenderKeyRecord): Promise<SenderKeyRecord> {
  const chain = base64ToBytes(rec.chainKey);
  return {
    ...rec,
    chainKey: bytesToBase64(await hmac(chain, 0x01)),
    senderKey: bytesToBase64(await hmac(chain, 0x02)),
    iteration: rec.iteration + 1,
  };
}

export function newRecord(keyName: string, groupId: string): SenderKeyRecord {
  return {
    senderKey: bytesToBase64(crypto.getRandomValues(new Uint8Array(32))),
    chainKey: bytesToBase64(crypto.getRandomValues(new Uint8Array(32))),
    iteration: 0,
    senderId: keyName,
    groupId,
  };
}

async function aesKey(raw: string, usage: KeyUsage): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", ab(base64ToBytes(raw)), { name: "AES-GCM" }, false, [usage]);
}

export async function aesGcmEncrypt(keyB64: string, plaintext: string): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(keyB64, "encrypt"), ab(new TextEncoder().encode(plaintext)))
  );
  const out = new Uint8Array(12 + ct.length);
  out.set(iv, 0);
  out.set(ct, 12);
  return out;
}

export async function aesGcmDecrypt(keyB64: string, combined: Uint8Array): Promise<string> {
  if (combined.length < 28) throw new Error("Group ciphertext too short");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: ab(combined.subarray(0, 12)) },
    await aesKey(keyB64, "decrypt"),
    ab(combined.subarray(12))
  );
  return new TextDecoder().decode(plain);
}

export function encodeWire(msg: GroupWireMessage): string {
  return bytesToBase64(new TextEncoder().encode(JSON.stringify(msg)));
}

/** The group wire message inside a base64 ciphertext, or null if it is something else. */
export function parseWire(b64: string | null | undefined): GroupWireMessage | null {
  if (!b64) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(base64ToBytes(b64.trim()));
    if (!text.startsWith("{")) return null;
    const o = JSON.parse(text) as Partial<GroupWireMessage>;
    if (
      typeof o.senderId === "string" &&
      typeof o.groupId === "string" &&
      typeof o.iteration === "number" &&
      typeof o.ciphertext === "string"
    ) {
      return o as GroupWireMessage;
    }
  } catch {
    // not a group message
  }
  return null;
}

/**
 * Message key for [iteration] from a receiver's record. Returns the key and the
 * record to persist afterwards (advanced past it, or with the skipped key used up).
 */
export async function keyForIteration(
  rec: SenderKeyRecord,
  iteration: number
): Promise<{ key: string; next: SenderKeyRecord }> {
  if (iteration < rec.iteration) {
    const key = rec.skipped?.[String(iteration)];
    if (!key) throw new Error(`Iteration ${iteration} already used (at ${rec.iteration})`);
    const skipped = { ...rec.skipped };
    delete skipped[String(iteration)];
    return { key, next: { ...rec, skipped } };
  }
  if (iteration - rec.iteration > MAX_ADVANCE) throw new Error(`Iteration ${iteration} too far ahead`);
  let cur = rec;
  const skipped: Record<string, string> = { ...(rec.skipped ?? {}) };
  while (cur.iteration < iteration) {
    skipped[String(cur.iteration)] = cur.senderKey;
    cur = await advance(cur);
  }
  const key = cur.senderKey;
  const after = await advance(cur);
  // Bound the skipped keys: drop the oldest.
  const its = Object.keys(skipped).map(Number).sort((a, b) => a - b);
  for (const it of its.slice(0, Math.max(0, its.length - MAX_SKIPPED))) delete skipped[String(it)];
  return { key, next: { ...after, skipped } };
}

/** Plaintext of the phone's GROUP_SENDER_KEY_DIST system payload. */
export function distributionPayload(rec: SenderKeyRecord, senderUserId: string): string {
  const bundle = {
    encodedSenderKey: rec.senderKey,
    encodedChainKey: rec.chainKey,
    iteration: rec.iteration,
    senderId: senderUserId,
    groupId: rec.groupId,
  };
  return JSON.stringify({ v: 1, t: 8, d: { systemType: "GROUP_SENDER_KEY_DIST", bundle: JSON.stringify(bundle) } });
}

/** Parses a decrypted distribution into the receiver's record for key [keyName]. */
export function parseDistribution(plaintext: string, keyName: string): SenderKeyRecord | null {
  try {
    const p = JSON.parse(plaintext) as { t?: number; d?: { systemType?: string; bundle?: string } };
    if (p.d?.systemType !== "GROUP_SENDER_KEY_DIST" || typeof p.d.bundle !== "string") return null;
    const b = JSON.parse(p.d.bundle) as {
      encodedSenderKey: string;
      encodedChainKey: string;
      iteration: number;
      groupId: string;
    };
    if (!b.encodedSenderKey || !b.encodedChainKey || typeof b.iteration !== "number" || !b.groupId) return null;
    return {
      senderKey: b.encodedSenderKey,
      chainKey: b.encodedChainKey,
      iteration: b.iteration,
      senderId: keyName,
      groupId: b.groupId,
    };
  } catch {
    return null;
  }
}

/**
 * A distribution for a key this device may already hold. A re-send of the same
 * chain (the sender's ratchet moved on) must not drop iterations this device
 * has not read yet, so the older position (with skipped keys) is kept. A
 * different chain (the sender rotated) replaces the old record.
 */
export async function mergeDistribution(
  existing: SenderKeyRecord | undefined,
  incoming: SenderKeyRecord
): Promise<SenderKeyRecord> {
  if (!existing) return incoming;
  const [low, high] = existing.iteration <= incoming.iteration ? [existing, incoming] : [incoming, existing];
  if (high.iteration - low.iteration > MAX_ADVANCE) return incoming;
  let cur = low;
  while (cur.iteration < high.iteration) cur = await advance(cur);
  if (cur.chainKey !== high.chainKey) return incoming; // a new key
  return low === existing ? existing : { ...incoming, skipped: existing.skipped };
}
