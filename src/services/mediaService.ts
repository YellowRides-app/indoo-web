import { apiRequest, GATEWAY_BASE_URL, isDevLocalSession } from "@/services/apiClient";
import { cacheAuthedBlob } from "@/components/status/statusApi";
import {
  MediaDirectUploadResponseSchema,
  MediaUploadUrlResponseSchema,
} from "@/types/api";
import { generateUuid } from "@/lib/utils";

export const MAX_IMAGE_AUDIO_BYTES = 16 * 1024 * 1024; // 16 MB
export const MAX_VIDEO_DOC_BYTES = 100 * 1024 * 1024; // 100 MB

export interface UploadedMediaResult {
  mediaId: string;
  key: string | null;
  url: string;
  mimeType: string;
  filename: string;
  fileSize: number;
}

export function getMaxSizeForMime(mimeType: string): number {
  if (mimeType.startsWith("image/") || mimeType.startsWith("audio/")) {
    return MAX_IMAGE_AUDIO_BYTES;
  }
  return MAX_VIDEO_DOC_BYTES;
}

/**
 * §17 Media rule: Compress photos to 1600px (Standard · Smarter, Faster)
 * or 4096px (HD · Sharper, Bigger File) on the longest edge before upload.
 */
export async function compressImage(
  file: Blob,
  hd = false
): Promise<{ blob: Blob; mimeType: string }> {
  const mime = file.type || "image/jpeg";
  if (
    typeof window === "undefined" ||
    !mime.startsWith("image/") ||
    mime.includes("gif") ||
    mime.includes("svg") ||
    mime.includes("webp") && hd
  ) {
    return { blob: file, mimeType: mime };
  }

  const maxDim = hd ? 4096 : 1600;
  const quality = hd ? 0.92 : 0.82;

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const { width, height } = img;
        if (!width || !height || (width <= maxDim && height <= maxDim && file.size <= 1.2 * 1024 * 1024)) {
          URL.revokeObjectURL(objectUrl);
          resolve({ blob: file, mimeType: mime });
          return;
        }
        const scale = Math.min(1, maxDim / Math.max(width, height));
        const targetW = Math.max(1, Math.round(width * scale));
        const targetH = Math.max(1, Math.round(height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve({ blob: file, mimeType: mime });
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const outMime = mime === "image/png" && file.size < 2 * 1024 * 1024 ? "image/png" : "image/jpeg";
        canvas.toBlob(
          (compressed) => {
            URL.revokeObjectURL(objectUrl);
            if (compressed && (compressed.size < file.size || width > maxDim || height > maxDim)) {
              resolve({ blob: compressed, mimeType: outMime });
            } else {
              resolve({ blob: file, mimeType: mime });
            }
          },
          outMime,
          quality
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve({ blob: file, mimeType: mime });
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob: file, mimeType: mime });
    };
    img.src = objectUrl;
  });
}

const EXT_MIME_MAP: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  bmp: "image/bmp",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  m4v: "video/mp4",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  "3gp": "video/3gpp",
  avif: "image/avif",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
};

function inferMimeFromFilename(filename: string, rawMime?: string): string {
  const clean = (rawMime || "").split(";")[0].trim();
  if (clean && clean !== "application/octet-stream") return clean;
  const ext = filename.match(/\.([A-Za-z0-9]{1,8})$/)?.[1]?.toLowerCase() ?? "";
  return EXT_MIME_MAP[ext] || "application/octet-stream";
}

/** Resolves once the server's safety scan approves the upload; throws otherwise. */
async function waitForModeration(mediaId: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 2000));
    // One failed check (network blip) is not a verdict; ask again.
    const res = await apiRequest<{ status?: string }>(
      `/media/${encodeURIComponent(mediaId)}/moderation`
    ).catch(() => null);
    if (res?.status === "approved" || res?.status === "legacy") return;
    if (res?.status === "rejected") {
      throw new Error("This media cannot be shared under our safety policy.");
    }
  }
  throw new Error("Media is still under safety review. Try again later.");
}

export const mediaService = {
  async uploadFile(
    rawFile: Blob,
    filename: string,
    mimeType: string,
    conversationId?: string,
    messageId?: string,
    options?: { hd?: boolean; compress?: boolean }
  ): Promise<UploadedMediaResult> {
    let file = rawFile;
    let resolvedMime = inferMimeFromFilename(filename, mimeType || rawFile.type);

    if (options?.compress !== false && resolvedMime.startsWith("image/")) {
      const compressed = await compressImage(rawFile, Boolean(options?.hd));
      file = compressed.blob;
      resolvedMime = compressed.mimeType;
    }

    const maxBytes = getMaxSizeForMime(resolvedMime);
    if (file.size > maxBytes) {
      const mbLimit = Math.round(maxBytes / (1024 * 1024));
      throw new Error(`File too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Max allowed is ${mbLimit} MB.`);
    }

    if (isDevLocalSession()) {
      try {
        const formData = new FormData();
        formData.append("file", file, filename);
        formData.append("filename", filename);
        formData.append("mimeType", resolvedMime);
        const res = await fetch("/api/local-media", { method: "POST", body: formData });
        if (res.ok) {
          const saved = (await res.json()) as { id: string; url: string };
          await cacheAuthedBlob(saved.url, file);
          return {
            mediaId: saved.id,
            key: null,
            url: saved.url,
            mimeType: resolvedMime,
            filename,
            fileSize: file.size,
          };
        }
      } catch {
        // Fall through to browser-only blob cache if local-media route is disabled.
      }
      const mediaId = generateUuid();
      const url = `${GATEWAY_BASE_URL}/media/${encodeURIComponent(mediaId)}/file`;
      await cacheAuthedBlob(url, file);
      return {
        mediaId,
        key: null,
        url,
        mimeType: resolvedMime,
        filename,
        fileSize: file.size,
      };
    }

    // Strategy 1: Direct multipart upload via Gateway -> Cloudflare R2 (/media/upload-direct)
    // Avoids browser PUT CORS restrictions on R2 while storing directly in Cloudflare R2.
    let uploadedId: string | undefined;
    try {
      const formData = new FormData();
      formData.append("mimeType", resolvedMime);
      formData.append("filename", filename);
      formData.append("file", file, filename);

      const direct = await apiRequest(
        "/media/upload-direct",
        {
          method: "POST",
          body: formData,
          timeoutMs: 120_000,
        },
        MediaDirectUploadResponseSchema
      );

      uploadedId = direct.mediaId || direct.id;
    } catch {
      // Fall through to presigned R2 upload URL or local media relay
    }
    if (uploadedId) {
      // The file is stored but stays unreadable (404) until its safety scan
      // passes. Wait like the phone (media_uploader.dart), then share the stable
      // link: signed download links expire after an hour.
      await waitForModeration(uploadedId);
      return {
        mediaId: uploadedId,
        key: null,
        url: `${GATEWAY_BASE_URL}/media/${encodeURIComponent(uploadedId)}/file`,
        mimeType: resolvedMime,
        filename,
        fileSize: file.size,
      };
    }

    // Strategy 2: Presigned R2 upload URL + confirm (/media/messages/upload-url)
    if (conversationId) {
      const msgId = messageId || generateUuid();
      try {
        const presigned = await apiRequest(
          "/media/messages/upload-url",
          {
            method: "POST",
            body: {
              conversationId,
              messageId: msgId,
              contentType: resolvedMime,
              fileSizeBytes: file.size || 1,
              filename,
            },
          },
          MediaUploadUrlResponseSchema
        );

        const putCtrl = new AbortController();
        const putTimer = setTimeout(() => putCtrl.abort(), 120_000);
        const putRes = await fetch(presigned.uploadUrl, {
          method: "PUT",
          signal: putCtrl.signal,
          headers: {
            "x-amz-server-side-encryption": "AES256",
            "Content-Type": resolvedMime,
          },
          body: file,
        }).finally(() => clearTimeout(putTimer));

        if (putRes.ok) {
          const r2Key = presigned.key || presigned.r2Key || "";
          const confirm = await apiRequest<{ url?: string; downloadUrl?: string; mediaId?: string }>(
            `/media/messages/confirm?messageId=${encodeURIComponent(msgId)}`,
            {
              method: "POST",
              body: { key: r2Key },
            }
          ).catch(() => ({} as { url?: string; downloadUrl?: string; mediaId?: string }));

          const mediaId = confirm.mediaId || presigned.mediaId || msgId;
          const resolvedUrl =
            confirm.downloadUrl ||
            confirm.url ||
            presigned.publicUrl ||
            (await this.getDownloadUrl(mediaId));

          if (resolvedUrl) {
            return {
              mediaId,
              key: r2Key || null,
              url: resolvedUrl,
              mimeType: resolvedMime,
              filename,
              fileSize: file.size,
            };
          }
        }
      } catch {
        // Fall through to local media relay
      }
    }

    // Strategy 3: Fallback local-media relay if Gateway is offline
    const localForm = new FormData();
    localForm.append("mimeType", resolvedMime);
    localForm.append("filename", filename);
    localForm.append("file", file, filename);

    const localRes = await fetch("/api/local-media", {
      method: "POST",
      body: localForm,
    });
    if (!localRes.ok) {
      const errJson = await localRes.json().catch(() => ({}));
      throw new Error(errJson?.error || "Failed to upload media file");
    }

    const saved = (await localRes.json()) as { id: string; url: string; size: number };
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return {
      mediaId: saved.id,
      key: null,
      url: saved.url.startsWith("http") ? saved.url : `${origin}${saved.url}`,
      mimeType: resolvedMime,
      filename,
      fileSize: saved.size || file.size,
    };
  },

  async getDownloadUrl(mediaId: string): Promise<string | null> {
    try {
      const res = await apiRequest<{ url?: string; downloadUrl?: string }>(`/media/${encodeURIComponent(mediaId)}`, {
        method: "GET",
      });
      return res.url || res.downloadUrl || null;
    } catch {
      return null;
    }
  },
};
