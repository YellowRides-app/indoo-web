import { apiRequest } from "@/services/apiClient";
import { indooDb } from "@/db/indooDb";

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export const e2eeService = {
  async ensureKeysUploaded(userId: string): Promise<void> {
    if (typeof window === "undefined" || !window.crypto?.subtle) return;

    try {
      const existing = await indooDb.e2eeKeys.get(userId);
      const countRes = await apiRequest<{ remaining?: number }>("/keys/pre-keys/count", {
        method: "GET",
      }).catch(() => ({ remaining: 0 }));

      if (existing && (countRes.remaining ?? 0) > 5) {
        return;
      }

      // Generate ECDH P-256 identity & signed pre-key pair + 10 one-time pre-keys
      const identityPair = await crypto.subtle.generateKey(
        { name: "ECDH", namedCurve: "P-256" },
        true,
        ["deriveKey", "deriveBits"]
      );
      const signedPreKeyPair = await crypto.subtle.generateKey(
        { name: "ECDH", namedCurve: "P-256" },
        true,
        ["deriveKey", "deriveBits"]
      );
      const signingPair = await crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: "P-256" },
        true,
        ["sign", "verify"]
      );

      const identityPubRaw = await crypto.subtle.exportKey("spki", identityPair.publicKey);
      const identityPrivRaw = await crypto.subtle.exportKey("pkcs8", identityPair.privateKey);
      const signedPubRaw = await crypto.subtle.exportKey("spki", signedPreKeyPair.publicKey);
      const signedPrivRaw = await crypto.subtle.exportKey("pkcs8", signedPreKeyPair.privateKey);

      const signature = await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        signingPair.privateKey,
        signedPubRaw
      );

      const preKeys: Array<{ key_id: number; public_key: string }> = [];
      for (let i = 1; i <= 10; i++) {
        const otk = await crypto.subtle.generateKey(
          { name: "ECDH", namedCurve: "P-256" },
          true,
          ["deriveKey"]
        );
        const otkPub = await crypto.subtle.exportKey("spki", otk.publicKey);
        preKeys.push({
          key_id: Math.floor(Date.now() / 1000) + i,
          public_key: arrayBufferToBase64(otkPub),
        });
      }

      const identityKey = arrayBufferToBase64(identityPubRaw);
      const signedPreKeyPublic = arrayBufferToBase64(signedPubRaw);
      const signedPreKeyId = Math.floor(Date.now() / 1000) % 100000;

      await apiRequest("/keys/pre-keys", {
        method: "POST",
        body: {
          registration_id: Math.floor(1000 + Math.random() * 90000),
          identity_key: identityKey,
          signed_pre_key: {
            key_id: signedPreKeyId,
            public_key: signedPreKeyPublic,
            signature: arrayBufferToBase64(signature),
          },
          pre_keys: preKeys,
        },
      });

      await indooDb.e2eeKeys.put({
        userId,
        identityPublicKey: identityKey,
        identityPrivateKey: arrayBufferToBase64(identityPrivRaw),
        signedPreKeyPublic,
        signedPreKeyPrivate: arrayBufferToBase64(signedPrivRaw),
        signedPreKeyId,
        uploadedAt: Date.now(),
      });
    } catch (err) {
      // Non-blocking: E2EE key upload should never lock out the chat UI
      console.debug("E2EE key initialization skipped:", err);
    }
  },

  async fetchPeerPreKeyBundle(peerUserId: string) {
    return apiRequest(`/keys/${encodeURIComponent(peerUserId)}`, { method: "GET" });
  },

  async distributeGroupSenderKey(groupId: string, recipientId: string, encryptedSenderKey: string) {
    return apiRequest(`/groups/${encodeURIComponent(groupId)}/sender-key`, {
      method: "POST",
      body: { recipientId, encryptedSenderKey },
    });
  },
};

