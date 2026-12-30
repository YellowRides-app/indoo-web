"use client";

/**
 * End-to-end encrypted chat media, same as the phone
 * (features/chat/service/e2ee_media.dart + media_uploader.dart):
 *
 * - AES-256-GCM with a fresh random key per file.
 * - Wire format: IV (12 bytes) ++ ciphertext ++ GCM tag (16 bytes).
 * - Only the ciphertext goes to `POST /media/upload-encrypted`; the key travels
 *   inside the Signal-encrypted message as `meta.e2ee = {v:1, k, ext, tk?}`.
 */
import { useEffect, useState } from "react";
import { attemptTokenRefresh, GATEWAY_BASE_URL } from "@/services/apiClient";
import { useAuthStore } from "@/store/useAuthStore";

const IV_LENGTH = 12;

export interface E2eeMediaInfo {
  v?: number;
  /** base64 AES-256 key of the file */
  k?: string;
  /** file extension, without the dot */
  ext?: string;
  /** base64 key of the video thumbnail */
  tk?: string;
  /** base64 JPEG, ~20 px: shown blurred until the file is here (media_preview.dart) */
  p?: string;
}

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function extOf(name?: string): string {
  const m = name?.match(/\.([A-Za-z0-9]{1,8})$/);
  return m ? m[1].toLowerCase() : "";
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  avif: "image/avif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  "3gp": "video/3gpp",
  m4a: "audio/mp4",
  aac: "audio/aac",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
  pdf: "application/pdf",
  txt: "text/plain",
};

export function mimeForExt(ext?: string, fallback = "application/octet-stream"): string {
  return (ext && MIME_BY_EXT[ext.toLowerCase()]) || fallback;
}

export async function encryptMediaBytes(plain: ArrayBuffer): Promise<{ sealed: Uint8Array<ArrayBuffer>; key: string }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  const sealed = new Uint8Array(IV_LENGTH + ct.length);
  sealed.set(iv, 0);
  sealed.set(ct, IV_LENGTH);
  return { sealed, key: toB64(raw) };
}

/** Throws if the file was changed or the key is wrong (GCM tag check). */
export async function decryptMediaBytes(sealed: Uint8Array<ArrayBuffer>, keyB64: string): Promise<ArrayBuffer> {
  if (sealed.length <= IV_LENGTH) throw new Error("Media too short");
  const key = await crypto.subtle.importKey("raw", fromB64(keyB64), "AES-GCM", false, ["decrypt"]);
  return crypto.subtle.decrypt(
    { name: "AES-GCM", iv: sealed.subarray(0, IV_LENGTH) },
    key,
    sealed.subarray(IV_LENGTH)
  );
}

function authHeaders(): Record<string, string> {
  const token = useAuthStore.getState().accessToken;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Like MediaPreview on the phone. Best effort: undefined if it can't be made. */
async function tinyPreview(image: Blob): Promise<string | undefined> {
  try {
    const bmp = await createImageBitmap(image);
    const scale = Math.min(1, 20 / Math.min(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const b64 = canvas.toDataURL("image/jpeg", 0.4).split(",")[1];
    return b64 && b64.length <= 1400 ? b64 : undefined;
  } catch {
    return undefined;
  }
}

/** Encrypts in the browser and uploads only the ciphertext. */
export async function uploadEncryptedMedia(
  file: Blob,
  filename: string
): Promise<{ mediaId: string; url: string; e2ee: E2eeMediaInfo }> {
  const { sealed, key } = await encryptMediaBytes(await file.arrayBuffer());
  const send = () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 120_000);
    return fetch(`${GATEWAY_BASE_URL}/media/upload-encrypted`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { ...authHeaders(), "Content-Type": "application/octet-stream" },
      body: sealed,
    }).finally(() => clearTimeout(timer));
  };
  let res = await send();
  if (res.status === 401) {
    // One refresh and retry, like the phone's session interceptor.
    await attemptTokenRefresh().catch(() => null);
    res = await send();
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => null) as { detail?: string; message?: string; error?: string } | null;
    const msg = errBody?.detail || errBody?.message || errBody?.error;
    throw new Error(msg ? `Encrypted upload failed (${res.status}): ${msg}` : `Encrypted upload failed (${res.status})`);
  }
  const body = (await res.json().catch(() => ({}))) as { data?: { mediaId?: string }; mediaId?: string };
  const mediaId = body.data?.mediaId ?? body.mediaId;
  if (!mediaId) throw new Error("Media upload returned no mediaId");
  const url = `${GATEWAY_BASE_URL}/media/${encodeURIComponent(mediaId)}/file`;
  const ext = extOf(filename);
  // The sender already has the plain file: never download its own send.
  decrypted.set(url, URL.createObjectURL(file));
  return { mediaId, url, e2ee: { v: 1, k: key, ext } };
}

/**
 * The sender writes its own API host into the URL (e.g. the emulator's
 * 10.0.2.2). Fetch `/media/{id}/file` from this browser's gateway instead,
 * like MediaAuth.onOwnServer on the phone.
 */
function onOwnServer(url: string): string {
  const m = url.match(/\/media\/([^/?#]+)\/file/);
  // /raw streams the (still encrypted) bytes through the gateway: /file redirects
  // to R2, which has no CORS rule for browsers, so fetch() failed there.
  return m ? `${GATEWAY_BASE_URL}/media/${m[1]}/raw` : url;
}

/**
 * The still encrypted bytes of an upload on our own server. Null when the file
 * can't come any more; throws when a later try may work.
 */
export async function downloadSealedMedia(url: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const own = onOwnServer(url);
  if (own === url) return null;
  let res = await fetch(own, { headers: authHeaders() });
  if (res.status === 401) {
    await attemptTokenRefresh().catch(() => null);
    res = await fetch(own, { headers: authHeaders() });
  }
  if ([400, 403, 404, 410].includes(res.status)) return null;
  if (!res.ok) throw new Error(`Media download failed (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

const E2EE_RAW_CACHE_NAME = "indoochat-e2ee-raw-v1";
const decrypted = new Map<string, string>();
const inFlight = new Map<string, Promise<string>>();

/** Signing out: drops the downloaded (still encrypted) files and the decrypted ones in memory. */
export async function clearSavedChatMedia(): Promise<void> {
  decrypted.forEach((objectUrl) => URL.revokeObjectURL(objectUrl));
  decrypted.clear();
  if (typeof caches !== "undefined") await caches.delete(E2EE_RAW_CACHE_NAME).catch(() => false);
}

async function loadDecrypted(url: string, keyB64: string, mime: string): Promise<string> {
  const cached = decrypted.get(url);
  if (cached) return cached;
  let p = inFlight.get(url);
  if (!p) {
    p = (async () => {
      const targetUrl = onOwnServer(url);
      let sealedBytes: ArrayBuffer | null = null;
      try {
        if (typeof caches !== "undefined") {
          const cache = await caches.open(E2EE_RAW_CACHE_NAME);
          const hit = await cache.match(targetUrl);
          if (hit && hit.ok) sealedBytes = await hit.arrayBuffer();
        }
      } catch {
        // Cache Storage unavailable: fall through to network.
      }
      if (!sealedBytes) {
        const res = await fetch(targetUrl, { headers: authHeaders() });
        if (!res.ok) throw new Error(String(res.status));
        try {
          if (typeof caches !== "undefined") {
            const cache = await caches.open(E2EE_RAW_CACHE_NAME);
            await cache.put(targetUrl, res.clone());
          }
        } catch {
          // Ignore quota errors.
        }
        sealedBytes = await res.arrayBuffer();
      }
      const plain = await decryptMediaBytes(new Uint8Array(sealedBytes), keyB64);
      const obj = URL.createObjectURL(new Blob([plain], { type: mime }));
      decrypted.set(url, obj);
      return obj;
    })().finally(() => inFlight.delete(url));
    inFlight.set(url, p);
  }
  return p;
}

/**
 * A playable/displayable URL for chat media. Encrypted media is downloaded and
 * decrypted into a blob URL; `null` while that is in progress.
 */
export function useE2eeMediaSrc(
  url: string | undefined,
  e2ee: E2eeMediaInfo | undefined,
  mimeFallback?: string
): { src: string | undefined; failed: boolean } {
  const key = e2ee?.k;
  const mime = mimeForExt(e2ee?.ext, mimeFallback || "application/octet-stream");
  const [state, setState] = useState<{ for?: string; src?: string; failed: boolean }>(() => ({
    for: url,
    src: url && key ? decrypted.get(url) : url,
    failed: false,
  }));
  useEffect(() => {
    if (!url || !key || url.startsWith("blob:") || url.startsWith("data:")) {
      setState({ for: url, src: url, failed: false });
      return;
    }
    const cached = decrypted.get(url);
    if (cached) {
      setState({ for: url, src: cached, failed: false });
      return;
    }
    let alive = true;
    setState({ for: url, src: undefined, failed: false });
    loadDecrypted(url, key, mime)
      .then((src) => alive && setState({ for: url, src, failed: false }))
      .catch(() => alive && setState({ for: url, src: undefined, failed: true }));
    return () => {
      alive = false;
    };
  }, [url, key, mime]);
  if (state.for !== url) return { src: key ? decrypted.get(url ?? "") : url, failed: false };
  return { src: state.src, failed: state.failed };
}

/**
 * Chat media upload. 1:1 chats from a QR-linked browser are encrypted like the
 * phone's; groups and channels keep the server upload (group E2EE is not on web).
 */
export async function uploadChatMedia(
  file: Blob,
  filename: string,
  mimeType: string,
  opts: { chatKind?: string; chatId?: string; hd?: boolean; compress?: boolean }
): Promise<{ mediaId: string; url: string; e2ee?: E2eeMediaInfo; mimeType: string; fileSize: number }> {
  const { mediaService, compressImage, getMaxSizeForMime } = await import("@/services/mediaService");
  const { isDevLocalSession } = await import("@/services/apiClient");
  const { signalService } = await import("@/services/signal/signalService");
  const direct = opts.chatKind !== "group" && opts.chatKind !== "channel";
  if (isDevLocalSession() || !direct || !signalService.isActive()) {
    const up = await mediaService.uploadFile(file, filename, mimeType, opts.chatId, undefined, {
      hd: opts.hd,
      compress: opts.compress,
    });
    return { mediaId: up.mediaId, url: up.url, mimeType: up.mimeType, fileSize: up.fileSize };
  }
  let blob = file;
  let mime = (mimeType || file.type || "application/octet-stream").split(";")[0].trim();
  let name = filename;
  if (opts.compress !== false && mime.startsWith("image/") && mime !== "image/gif") {
    const c = await compressImage(file, Boolean(opts.hd));
    blob = c.blob;
    mime = c.mimeType;
    if (mime === "image/jpeg" && !/\.jpe?g$/i.test(name)) name = name.replace(/\.[^.]*$/, "") + ".jpg";
  }
  const max = getMaxSizeForMime(mime);
  if (blob.size > max) {
    throw new Error(
      `File too large (${(blob.size / (1024 * 1024)).toFixed(1)} MB). Max allowed is ${Math.round(max / (1024 * 1024))} MB.`
    );
  }
  if (!extOf(name)) {
    const guess = Object.entries(MIME_BY_EXT).find(([, m]) => m === mime)?.[0];
    if (guess) name = `${name}.${guess}`;
  }
  const [up, p] = await Promise.all([
    uploadEncryptedMedia(blob, name),
    mime.startsWith("image/") ? tinyPreview(blob) : undefined,
  ]);
  return { ...up, e2ee: p ? { ...up.e2ee, p } : up.e2ee, mimeType: mime, fileSize: blob.size };
}
