/**
 * Signal protocol operations shared by the browser service and the interop
 * tests. Pure: everything persistent goes through the StorageType passed in.
 *
 * Wire format matches the phone (libsignal_protocol_dart, v3):
 * - public keys are libsignal-serialized, 33 bytes with the 0x05 type prefix,
 *   standard base64 (what KeyDistributionService uploads);
 * - signed prekey signature is XEdDSA over those 33 bytes, 64 bytes;
 * - ciphertext is base64 of a serialized PreKeySignalMessage or SignalMessage.
 */
import {
  KeyHelper,
  SessionBuilder,
  SessionCipher,
  SignalProtocolAddress,
  type DeviceType,
  type KeyPairType,
  type StorageType,
} from "@privacyresearch/libsignal-protocol-typescript";

/** One device entry of GET /keys/{userId}/devices (PreKeyBundleResponse JSON). */
export interface DeviceBundleJson {
  device_id: string;
  primary?: boolean;
  registration_id: number;
  identity_key: string;
  signed_pre_key: { key_id: number; public_key: string; signature: string };
  one_time_pre_key?: { key_id: number; public_key: string } | null;
}

/** Body of POST /keys/pre-keys (the gateway files it under this device by the token's `did`). */
export interface KeyBundleUpload {
  registration_id: number;
  identity_key: string;
  signed_pre_key: { key_id: number; public_key: string; signature: string };
  pre_keys: Array<{ key_id: number; public_key: string }>;
}

/** Extra persistence the protocol store needs beyond libsignal's interface. */
export interface SignalKeyStore extends StorageType {
  putIdentityKeyPair(pair: KeyPairType, registrationId: number): Promise<void>;
  getSignedPreKeyMeta(): Promise<{ keyId: number; pubKey: ArrayBuffer; signature: ArrayBuffer } | undefined>;
  putSignedPreKeyMeta(meta: { keyId: number; pubKey: ArrayBuffer; signature: ArrayBuffer }): Promise<void>;
  getNextPreKeyId(): Promise<number>;
  setNextPreKeyId(id: number): Promise<void>;
  getIdentity(encodedAddress: string): Promise<ArrayBuffer | undefined>;
  removeSession(encodedAddress: string): Promise<void>;
  /** Device numbers that have a stored session with [name]. */
  sessionDevicesOf(name: string): Promise<number[]>;
}

export function bytesToBase64(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.trim().replace(/-/g, "+").replace(/_/g, "/");
  const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toArrayBuffer(u8: Uint8Array): ArrayBuffer {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
}

function binaryStringToBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

function sameBytes(a: ArrayBuffer | undefined, b: ArrayBuffer | undefined): boolean {
  if (!a || !b || a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

const MAX_PREKEY_ID = 0xfffffe;

function randomInt(maxExclusive: number): number {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] % maxExclusive;
}

/** Generates [count] one-time prekeys, stores their private halves, returns the public upload list. */
export async function generatePreKeys(
  store: SignalKeyStore,
  count: number
): Promise<KeyBundleUpload["pre_keys"]> {
  let id = await store.getNextPreKeyId();
  const out: KeyBundleUpload["pre_keys"] = [];
  for (let i = 0; i < count; i++) {
    if (id < 1 || id > MAX_PREKEY_ID) id = 1;
    const pk = await KeyHelper.generatePreKey(id);
    await store.storePreKey(pk.keyId, pk.keyPair);
    out.push({ key_id: pk.keyId, public_key: bytesToBase64(pk.keyPair.pubKey) });
    id += 1;
  }
  await store.setNextPreKeyId(id);
  return out;
}

/**
 * Creates this device's identity, signed prekey and [preKeyCount] one-time
 * prekeys (first run only). Returns the upload body.
 */
export async function createAccountKeys(
  store: SignalKeyStore,
  preKeyCount = 100
): Promise<KeyBundleUpload> {
  const identity = await KeyHelper.generateIdentityKeyPair();
  // The phone uses a 14-bit libsignal registration id too (never 0).
  const registrationId = KeyHelper.generateRegistrationId() || 1;
  await store.putIdentityKeyPair(identity, registrationId);
  const signedId = 1 + randomInt(0xfffffe);
  const signed = await KeyHelper.generateSignedPreKey(identity, signedId);
  await store.storeSignedPreKey(signed.keyId, signed.keyPair);
  await store.putSignedPreKeyMeta({
    keyId: signed.keyId,
    pubKey: signed.keyPair.pubKey,
    signature: signed.signature,
  });
  await store.setNextPreKeyId(1 + randomInt(MAX_PREKEY_ID - 20_000));
  const preKeys = await generatePreKeys(store, preKeyCount);
  return (await buildUpload(store, preKeys))!;
}

/** Upload body with the stored identity/signed prekey and the given one-time prekeys. */
export async function buildUpload(
  store: SignalKeyStore,
  preKeys: KeyBundleUpload["pre_keys"]
): Promise<KeyBundleUpload | null> {
  const identity = await store.getIdentityKeyPair();
  const registrationId = await store.getLocalRegistrationId();
  const signed = await store.getSignedPreKeyMeta();
  if (!identity || registrationId === undefined || !signed) return null;
  return {
    registration_id: registrationId,
    identity_key: bytesToBase64(identity.pubKey),
    signed_pre_key: {
      key_id: signed.keyId,
      public_key: bytesToBase64(signed.pubKey),
      signature: bytesToBase64(signed.signature),
    },
    pre_keys: preKeys,
  };
}

function bundleToDevice(bundle: DeviceBundleJson): DeviceType {
  const device: DeviceType = {
    registrationId: bundle.registration_id,
    identityKey: toArrayBuffer(base64ToBytes(bundle.identity_key)),
    signedPreKey: {
      keyId: bundle.signed_pre_key.key_id,
      publicKey: toArrayBuffer(base64ToBytes(bundle.signed_pre_key.public_key)),
      signature: toArrayBuffer(base64ToBytes(bundle.signed_pre_key.signature)),
    },
  };
  if (bundle.one_time_pre_key) {
    device.preKey = {
      keyId: bundle.one_time_pre_key.key_id,
      publicKey: toArrayBuffer(base64ToBytes(bundle.one_time_pre_key.public_key)),
    };
  }
  return device;
}

/**
 * Encrypts [plaintext] for (userId, deviceNumber), starting a session from
 * [bundle] when there is none, or when the bundle's identity no longer matches
 * the session's (the other side reinstalled). Returns base64 ciphertext.
 */
export async function encryptForDevice(
  store: SignalKeyStore,
  userId: string,
  deviceNumber: number,
  bundle: DeviceBundleJson | null,
  plaintext: string
): Promise<string> {
  const address = new SignalProtocolAddress(userId, deviceNumber);
  const cipher = new SessionCipher(store, address);
  let open = await cipher.hasOpenSession();
  if (open && bundle) {
    const known = await store.getIdentity(address.toString());
    const fresh = toArrayBuffer(base64ToBytes(bundle.identity_key));
    if (known && !sameBytes(known, fresh)) {
      await store.removeSession(address.toString());
      open = false;
    }
  }
  if (!open) {
    if (!bundle) throw new Error(`No session and no bundle for ${address.toString()}`);
    await new SessionBuilder(store, address).processPreKey(bundleToDevice(bundle));
  }
  const res = await cipher.encrypt(toArrayBuffer(new TextEncoder().encode(plaintext)));
  if (!res.body) throw new Error("Empty ciphertext");
  return bytesToBase64(binaryStringToBytes(res.body));
}

/** True when the serialized message looks like a SignalMessage (not PreKey). */
function looksLikeWhisper(bytes: Uint8Array): boolean {
  // Byte 0 is the version (0x33) for both kinds. A SignalMessage's first
  // field is ratchetKey (field 1, length-delimited: tag 0x0a); a
  // PreKeySignalMessage has no length-delimited field 1.
  return bytes.length > 1 && bytes[1] === 0x0a;
}

/** Decrypts base64 [ciphertext] from (userId, deviceNumber). Throws on failure. */
export async function decryptFromDevice(
  store: SignalKeyStore,
  userId: string,
  deviceNumber: number,
  ciphertext: string
): Promise<string> {
  const bytes = base64ToBytes(ciphertext);
  if (bytes.length < 2 || bytes[0] >> 4 !== 3) throw new Error("Not a Signal v3 message");
  const address = new SignalProtocolAddress(userId, deviceNumber);
  const cipher = new SessionCipher(store, address);
  const buf = toArrayBuffer(bytes);
  const whisperFirst = looksLikeWhisper(bytes);
  let plain: ArrayBuffer;
  try {
    plain = whisperFirst
      ? await cipher.decryptWhisperMessage(buf)
      : await cipher.decryptPreKeyWhisperMessage(buf);
  } catch (first) {
    try {
      plain = whisperFirst
        ? await cipher.decryptPreKeyWhisperMessage(buf)
        : await cipher.decryptWhisperMessage(buf);
    } catch {
      throw first;
    }
  }
  return new TextDecoder().decode(plain);
}
