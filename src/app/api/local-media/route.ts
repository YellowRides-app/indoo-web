import { NextRequest, NextResponse } from "next/server";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const UPLOAD_DIR = path.join(process.cwd(), ".indoochat-uploads");
const MAX_LOCAL_BYTES = 100 * 1024 * 1024; // 100 MB (matches backend media-service video/doc limit)

interface StoredMeta {
  filename: string;
  mimeType: string;
  size: number;
  storedFile: string;
}

// Dev-only relay for when the gateway is down. In production it would be an open,
// unauthenticated file store, so it is off unless ENABLE_LOCAL_MEDIA=true.
const LOCAL_MEDIA_ENABLED =
  process.env.NODE_ENV !== "production" || process.env.ENABLE_LOCAL_MEDIA === "true";

function sanitizeId(raw: string | null): string | null {
  if (!raw) return null;
  const clean = raw.trim();
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(clean)) return null;
  return clean;
}

export async function POST(request: NextRequest) {
  if (!LOCAL_MEDIA_ENABLED) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof Blob)) {
      return NextResponse.json({ error: "Missing file field" }, { status: 400 });
    }

    if (file.size > MAX_LOCAL_BYTES) {
      return NextResponse.json(
        { error: "File exceeds 100 MB limit" },
        { status: 413 }
      );
    }

    const rawFilename = String(formData.get("filename") || (file as File).name || "file.bin");
    const safeName = rawFilename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "file.bin";
    const mimeType = String(formData.get("mimeType") || file.type || "application/octet-stream");

    const id = crypto.randomUUID();
    const storedFile = `${id}-${safeName}`;
    await mkdir(UPLOAD_DIR, { recursive: true });

    const buffer = Buffer.from(await file.arrayBuffer());
    await writeFile(path.join(UPLOAD_DIR, storedFile), buffer);

    const meta: StoredMeta = {
      filename: rawFilename,
      mimeType,
      size: buffer.length,
      storedFile,
    };
    await writeFile(path.join(UPLOAD_DIR, `${id}.meta.json`), JSON.stringify(meta));

    const url = `/api/local-media?id=${encodeURIComponent(id)}`;
    return NextResponse.json({ id, url, filename: rawFilename, mimeType, size: buffer.length }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save local media" },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  if (!LOCAL_MEDIA_ENABLED) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const id = sanitizeId(request.nextUrl.searchParams.get("id"));
  if (!id) {
    return NextResponse.json({ error: "Invalid media id" }, { status: 400 });
  }

  try {
    const metaRaw = await readFile(path.join(UPLOAD_DIR, `${id}.meta.json`), "utf-8");
    const meta = JSON.parse(metaRaw) as StoredMeta;
    const data = await readFile(path.join(UPLOAD_DIR, path.basename(meta.storedFile)));

    const safeDownloadName = meta.filename.replace(/["\r\n]/g, "_");
    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": meta.mimeType || "application/octet-stream",
        "Content-Length": String(data.length),
        "Content-Disposition": `inline; filename="${safeDownloadName}"`,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "Media not found" }, { status: 404 });
  }
}

