import { NextRequest, NextResponse } from "next/server";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const UPLOAD_DIR = path.join(process.cwd(), ".indoochat-uploads");
const RELAY_FILE = path.join(UPLOAD_DIR, "dev-relay.json");
const ENABLED = process.env.NODE_ENV !== "production";

export interface DevRelayMsg {
  id: string;
  clientMessageId: string;
  fromUserId: string;
  fromName: string;
  toUserId: string;
  contentType: string;
  decodedText: string;
  meta: Record<string, unknown>;
  createdAt: number;
  relayedAt?: number;
}

export interface DevRelayCall {
  id: string;
  fromUserId: string;
  fromName: string;
  toUserId: string;
  callType: "VOICE" | "VIDEO";
  status: "ringing" | "accepted" | "rejected" | "ended";
  updatedAt: number;
}

interface RelayStore {
  messages: DevRelayMsg[];
  calls: DevRelayCall[];
}

async function readStore(): Promise<RelayStore> {
  try {
    const raw = await readFile(RELAY_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<RelayStore>;
    return {
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      calls: Array.isArray(parsed.calls) ? parsed.calls : [],
    };
  } catch {
    return { messages: [], calls: [] };
  }
}

async function writeStore(store: RelayStore): Promise<void> {
  await mkdir(UPLOAD_DIR, { recursive: true });
  await writeFile(RELAY_FILE, JSON.stringify(store), "utf-8");
}

/** Dev-only two-way relay between localhost (Mahi) and 127.0.0.1 (Dummy). */
export async function GET(request: NextRequest) {
  if (!ENABLED) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { searchParams } = new URL(request.url);
  const userId = searchParams.get("userId") || "";
  const since = Number(searchParams.get("since") || "0") || 0;
  if (!userId) return NextResponse.json({ messages: [], calls: [] });

  const store = await readStore();
  const messages = store.messages.filter((m) => m.toUserId === userId && (m.relayedAt ?? m.createdAt) > since);
  const calls = store.calls.filter(
    (c) => (c.toUserId === userId || c.fromUserId === userId) && c.updatedAt > since
  );
  return NextResponse.json({ messages, calls, now: Date.now() });
}

export async function POST(request: NextRequest) {
  if (!ENABLED) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const body = (await request.json()) as
      | { type: "message"; msg: DevRelayMsg }
      | { type: "call"; call: Partial<DevRelayCall> & { id: string } };
    const store = await readStore();
    const now = Date.now();

    if (body.type === "message" && body.msg?.id) {
      if (!store.messages.some((m) => m.id === body.msg.id)) {
        store.messages.push({ ...body.msg, createdAt: body.msg.createdAt || now, relayedAt: now });
        if (store.messages.length > 200) store.messages = store.messages.slice(-200);
      }
      await writeStore(store);
      return NextResponse.json({ ok: true });
    }

    if (body.type === "call" && body.call?.id) {
      const idx = store.calls.findIndex((c) => c.id === body.call.id);
      if (idx >= 0) {
        store.calls[idx] = { ...store.calls[idx], ...body.call, updatedAt: now };
      } else {
        store.calls.push({
          id: body.call.id,
          fromUserId: body.call.fromUserId || "",
          fromName: body.call.fromName || "User",
          toUserId: body.call.toUserId || "",
          callType: body.call.callType === "VIDEO" ? "VIDEO" : "VOICE",
          status: body.call.status || "ringing",
          updatedAt: now,
        });
      }
      if (store.calls.length > 50) store.calls = store.calls.slice(-50);
      await writeStore(store);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Bad payload" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Relay failed" },
      { status: 500 }
    );
  }
}
