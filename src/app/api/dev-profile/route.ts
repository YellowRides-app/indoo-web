import { NextRequest, NextResponse } from "next/server";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const UPLOAD_DIR = path.join(process.cwd(), ".indoochat-uploads");
const PROFILE_FILE = path.join(UPLOAD_DIR, "dev-me-profile.json");

const DEV_PROFILE_ENABLED =
  process.env.NODE_ENV !== "production" || process.env.ENABLE_LOCAL_MEDIA === "true";

interface StoredDevProfile {
  userId: string;
  phone?: string | null;
  displayName: string;
  about?: string | null;
  preferredLang?: string;
  avatarUrl?: string | null;
  avatarThumbnailUrl?: string | null;
  lastSeenPrivacy?: string;
  onlinePrivacy?: string;
  aboutPrivacy?: string;
  profilePhotoPrivacy?: string;
  readReceiptsEnabled?: boolean;
  isProfileComplete?: boolean;
  updatedAt?: number;
}

async function readStoredProfile(): Promise<StoredDevProfile | null> {
  try {
    const raw = await readFile(PROFILE_FILE, "utf-8");
    const parsed = JSON.parse(raw) as StoredDevProfile;
    if (!parsed || typeof parsed !== "object" || typeof parsed.userId !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** Shared local profile store so Dev Mahi edits/DP sync across browsers on localhost. */
export async function GET() {
  if (!DEV_PROFILE_ENABLED) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const profile = await readStoredProfile();
  return NextResponse.json({ profile }, { status: 200 });
}

export async function PUT(request: NextRequest) {
  if (!DEV_PROFILE_ENABLED) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    const body = (await request.json()) as { profile?: Partial<StoredDevProfile> } | Partial<StoredDevProfile>;
    const patch = (body && typeof body === "object" && "profile" in body && body.profile ? body.profile : body) as Partial<StoredDevProfile>;
    if (!patch || typeof patch !== "object") {
      return NextResponse.json({ error: "Invalid profile payload" }, { status: 400 });
    }

    const existing = await readStoredProfile();
    const merged: StoredDevProfile = {
      userId: "dev-mahi",
      phone: "+91 99999 99999",
      displayName: "Mahi",
      about: "Building IndooChat",
      preferredLang: "en",
      avatarUrl: null,
      avatarThumbnailUrl: null,
      lastSeenPrivacy: "contacts",
      onlinePrivacy: "contacts",
      aboutPrivacy: "everyone",
      profilePhotoPrivacy: "everyone",
      readReceiptsEnabled: true,
      isProfileComplete: true,
      ...existing,
      ...patch,
      updatedAt: typeof patch.updatedAt === "number" ? patch.updatedAt : Date.now(),
    };

    await mkdir(UPLOAD_DIR, { recursive: true });
    await writeFile(PROFILE_FILE, JSON.stringify(merged, null, 2), "utf-8");
    return NextResponse.json({ profile: merged }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save dev profile" },
      { status: 500 }
    );
  }
}
