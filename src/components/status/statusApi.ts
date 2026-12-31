"use client";

/**
 * Status data layer for the Updates tab, mirroring the phone's
 * features/status/repository/status_repository.dart and models/status_models.dart.
 * Kept next to the screens so the shared statusService stays untouched.
 */
import { useEffect, useState } from "react";
import { apiRequest, GATEWAY_BASE_URL, isDevLocalSession } from "@/services/apiClient";
import {
  addDevStatus,
  getDevMyStatuses,
  getDevStatusFeed,
  getDevStatusViewers,
  removeDevStatus,
} from "@/services/devLocalData";
import { getBuiltInMusicTracks } from "./statusMusicCatalog";
import { mediaService } from "@/services/mediaService";
import { chatService } from "@/services/chatService";
import { useAuthStore } from "@/store/useAuthStore";

/** A song clip laid over a photo/video status (phone: StatusMusic). */
export interface StatusMusic {
  source: string;
  trackId?: string | null;
  title: string;
  artist?: string | null;
  audioUrl: string;
  artworkUrl?: string | null;
  startMs: number;
  durationMs: number;
  isExplicit?: boolean;
}

export function musicLabel(m: { title: string; artist?: string | null }): string {
  const artist = (m.artist ?? "").trim();
  return artist ? `${m.title} · ${artist}` : m.title;
}

/** One status update (phone: StatusItem). */
export interface StatusItem {
  id: string;
  userId: string;
  mediaUrl?: string | null;
  mediaType?: string | null; // 'image' | 'video'
  textContent?: string | null;
  backgroundColor?: string | null;
  createdAt: number;
  expiresAt: number;
  viewCount: number;
  viewedByMe: boolean;
  music?: StatusMusic | null;
  fontStyle?: string | null;
  textX?: number | null;
  textY?: number | null;
  myReaction?: string | null;
}

export const isMediaStatus = (s: StatusItem) => Boolean(s.mediaUrl);
export const isVideoStatus = (s: StatusItem) => (s.mediaType ?? "").toLowerCase() === "video";

/** `#RRGGBB`, falling back to the phone's purple so a bad value never renders black. */
export function statusBackground(s: { backgroundColor?: string | null }): string {
  const raw = (s.backgroundColor ?? "").replace("#", "");
  return /^[0-9a-fA-F]{6}$/.test(raw) ? `#${raw}` : "#6A3DE8";
}

/** All of one person's live statuses (phone: StatusFeedUser). */
export interface StatusFeedUser {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  statuses: StatusItem[];
  official: boolean;
}

export const allViewed = (u: StatusFeedUser) => u.statuses.every((s) => s.viewedByMe);
export const latestAt = (u: StatusFeedUser) =>
  u.statuses.reduce((max, s) => Math.max(max, s.createdAt), 0);

export interface StatusViewer {
  userId: string;
  displayName: string;
  viewedAt: number;
}

/** "Just now" / "5m ago" / "3h ago" / "2d ago" (phone: statusTimeLabel, English in Dart). */
export function statusTimeLabel(time: number): string {
  const diff = Date.now() - time;
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/* ---------------- local "seen" receipts ----------------
 * The gateway does not return `viewedByMe` yet, so the ids this browser has
 * opened are remembered locally and merged in. */
const VIEWED_KEY = "indoo_viewed_status_ids";
const SEEN_OWN_KEY = "indoo_seen_own_status_ids_v1";

function readViewed(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const v = JSON.parse(window.localStorage.getItem(VIEWED_KEY) || "[]");
    return new Set(Array.isArray(v) ? (v as string[]) : []);
  } catch {
    return new Set();
  }
}

export function readSeenOwnStatuses(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const v = JSON.parse(window.localStorage.getItem(SEEN_OWN_KEY) || "[]");
    return new Set(Array.isArray(v) ? (v as string[]) : []);
  } catch {
    return new Set();
  }
}

export function rememberSeenOwnStatus(id: string) {
  if (!id || typeof window === "undefined") return;
  const set = readSeenOwnStatuses();
  if (set.has(id)) return;
  set.add(id);
  const list = [...set].slice(-200);
  try {
    window.localStorage.setItem(SEEN_OWN_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

function rememberViewed(id: string) {
  const set = readViewed();
  if (set.has(id)) return;
  set.add(id);
  // Statuses live 24h; keep the list small.
  const list = [...set].slice(-500);
  try {
    window.localStorage.setItem(VIEWED_KEY, JSON.stringify(list));
  } catch {
    // storage full / disabled
  }
}

/* ---------------- muted people (phone: MutedStatusUsers, per device) ---------------- */
const MUTED_KEY = "muted_status_users";

export function readMutedStatusUsers(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(window.localStorage.getItem(MUTED_KEY) || "[]");
    return Array.isArray(v) ? (v as string[]) : [];
  } catch {
    return [];
  }
}

export function writeMutedStatusUsers(ids: string[]) {
  try {
    window.localStorage.setItem(MUTED_KEY, JSON.stringify(ids));
  } catch {
    // ignore
  }
}

/* ---------------- parsing ---------------- */
type Raw = Record<string, unknown>;

const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

function absoluteMedia(raw: string | null): string | null {
  if (!raw) return null;
  if (raw.startsWith("http://") || raw.startsWith("https://") || raw.startsWith("blob:") || raw.startsWith("data:")) return raw;
  if (raw.startsWith("avatars/") || raw.startsWith("media/")) return `${GATEWAY_BASE_URL}/${raw}`;
  if (raw.startsWith("/")) return `${GATEWAY_BASE_URL}${raw}`;
  return `${GATEWAY_BASE_URL}/media/${raw}/file`;
}

function parseDate(v: unknown): number {
  const t = Date.parse(String(v ?? ""));
  return Number.isNaN(t) ? Date.now() : t;
}

function parseMusic(v: unknown): StatusMusic | null {
  if (!v || typeof v !== "object") return null;
  const m = v as Raw;
  const title = str(m.title) ?? "";
  const audio = absoluteMedia(str(m.audioUrl));
  const duration = Number(m.durationMs ?? 0);
  if (!title || !audio || duration <= 0) return null;
  return {
    source: str(m.source) ?? "DEVICE",
    trackId: str(m.trackId),
    title,
    artist: str(m.artist),
    audioUrl: audio,
    artworkUrl: str(m.artworkUrl),
    startMs: Number(m.startMs ?? 0),
    durationMs: duration,
    isExplicit: m.isExplicit === true,
  };
}

function parseItem(v: Raw, viewed: Set<string>): StatusItem {
  const id = str(v.id) ?? "";
  return {
    id,
    userId: str(v.userId) ?? "",
    mediaUrl: absoluteMedia(str(v.mediaUrl)),
    mediaType: str(v.mediaType),
    textContent: str(v.textContent),
    backgroundColor: str(v.backgroundColor),
    createdAt: parseDate(v.createdAt),
    expiresAt: parseDate(v.expiresAt),
    viewCount: Number(v.viewCount ?? 0),
    viewedByMe: v.viewedByMe === true || viewed.has(id),
    music: parseMusic(v.music),
    fontStyle: str(v.fontStyle),
    myReaction: str(v.myReaction),
  };
}

/* ---------------- API (same endpoints as the phone) ---------------- */
let statusFeedCache: { list: StatusFeedUser[]; at: number } | null = null;
let statusFeedInFlight: Promise<StatusFeedUser[]> | null = null;

export const statusApi = {
  /** GET /status/feed — newest poster first. */
  async getFeed(): Promise<StatusFeedUser[]> {
    if (isDevLocalSession()) {
      return getDevStatusFeed(readViewed());
    }
    if (statusFeedCache && Date.now() - statusFeedCache.at < 20_000) {
      return statusFeedCache.list;
    }
    if (statusFeedInFlight) return statusFeedInFlight;

    statusFeedInFlight = (async () => {
      const res = await apiRequest<{ users?: Raw[] }>("/status/feed", { method: "GET" });
      const viewed = readViewed();
      const list = (res?.users ?? [])
        .map((u) => {
          const avatar = str(u.avatarThumbnailUrl);
          return {
            userId: str(u.userId) ?? "",
            displayName: str(u.displayName) ?? "",
            official: u.official === true,
            avatarUrl: avatar && (/^https?:\/\//.test(avatar) || avatar.startsWith("avatars/")) ? avatar : null,
            statuses: ((u.statuses as Raw[] | undefined) ?? []).map((s) => parseItem(s, viewed)),
          } satisfies StatusFeedUser;
        })
        .filter((u) => u.statuses.length > 0);
      list.sort((a, b) => latestAt(b) - latestAt(a));
      statusFeedCache = { list, at: Date.now() };
      return list;
    })().finally(() => {
      statusFeedInFlight = null;
    });

    return statusFeedInFlight;
  },

  /** GET /users/me/status/history?limit=50 — my live statuses, newest first. */
  async getMine(): Promise<StatusItem[]> {
    if (isDevLocalSession()) return getDevMyStatuses(useAuthStore.getState().user?.userId || "dev-mahi");
    const res = await apiRequest<{ items?: Raw[] }>("/users/me/status/history?limit=50", { method: "GET" });
    const now = Date.now();
    const list = (res?.items ?? [])
      .map((s) => parseItem(s, new Set()))
      .filter((s) => s.expiresAt > now);
    list.sort((a, b) => b.createdAt - a.createdAt);
    return list;
  },

  async createText(
    text: string,
    backgroundColor: string,
    fontStyle?: string,
    pos?: { xPct: number; yPct: number }
  ) {
    if (isDevLocalSession()) {
      addDevStatus({
        userId: useAuthStore.getState().user?.userId || "dev-mahi",
        mediaUrl: null,
        mediaType: null,
        textContent: text,
        backgroundColor,
        music: null,
        fontStyle: fontStyle && fontStyle !== "DEFAULT" ? fontStyle : null,
        textX: pos ? Math.round(pos.xPct) : null,
        textY: pos ? Math.round(pos.yPct) : null,
      });
      return;
    }
    await apiRequest("/status", {
      method: "POST",
      body: {
        textContent: text,
        backgroundColor,
        ...(fontStyle && fontStyle !== "DEFAULT" ? { fontStyle } : {}),
        privacy: "CONTACTS",
      },
    });
  },

  async createMedia(file: File, caption: string, music: SelectedMusic | null) {
    if (isDevLocalSession()) {
      const up = await mediaService.uploadFile(file, file.name, file.type || "application/octet-stream");
      let musicAudioUrl = music?.remoteUrl ?? null;
      if (music?.file) {
        const upMusic = await mediaService.uploadFile(
          music.file,
          music.file.name,
          music.file.type || "audio/mpeg",
          undefined,
          undefined,
          { compress: false }
        );
        musicAudioUrl = upMusic.url;
      } else if (music?.remoteUrl?.startsWith("blob:")) {
        const blob = await fetch(music.remoteUrl).then((r) => r.blob()).catch(() => null);
        if (blob) {
          const upMusic = await mediaService.uploadFile(
            blob,
            `${music.trackId || "track"}.wav`,
            blob.type || "audio/wav",
            undefined,
            undefined,
            { compress: false }
          );
          musicAudioUrl = upMusic.url;
        }
      }
      addDevStatus({
        userId: useAuthStore.getState().user?.userId || "dev-mahi",
        mediaUrl: up.url,
        mediaType: file.type.startsWith("video/") ? "video" : "image",
        textContent: caption.trim() || null,
        backgroundColor: null,
        music:
          music && musicAudioUrl
            ? {
                source: music.source,
                trackId: music.trackId,
                title: music.title,
                artist: music.artist,
                audioUrl: musicAudioUrl,
                artworkUrl: music.artworkUrl,
                startMs: music.startMs,
                durationMs: music.durationMs,
                isExplicit: music.isExplicit ?? false,
              }
            : null,
        fontStyle: null,
      });
      return;
    }
    const url = await uploadStatusMedia(file);
    const musicUrl = music ? (music.file ? await uploadStatusMedia(music.file) : music.remoteUrl) : null;
    await apiRequest("/status", {
      method: "POST",
      body: {
        mediaUrl: url,
        mediaType: file.type.startsWith("video/") ? "video" : "image",
        ...(caption.trim() ? { textContent: caption.trim() } : {}),
        privacy: "CONTACTS",
        ...(music && musicUrl
          ? {
              music: {
                source: music.source,
                ...(music.trackId ? { trackId: music.trackId } : {}),
                title: music.title,
                ...(music.artist?.trim() ? { artist: music.artist.trim() } : {}),
                audioUrl: musicUrl,
                ...(music.artworkUrl ? { artworkUrl: music.artworkUrl } : {}),
                startMs: music.startMs,
                durationMs: music.durationMs,
                isExplicit: music.isExplicit ?? false,
              },
            }
          : {}),
      },
    });
  },

  /** POST /status/{id}/view — failures never interrupt the story. */
  async markViewed(statusId: string) {
    rememberViewed(statusId);
    if (isDevLocalSession()) return;
    await apiRequest(`/status/${encodeURIComponent(statusId)}/view`, { method: "POST", body: {} }).catch(
      () => undefined
    );
  },

  /** POST /status/{id}/react — stores status reaction without sending a DM. */
  async react(statusId: string, emoji: string | null) {
    if (isDevLocalSession()) return;
    await apiRequest(`/status/${encodeURIComponent(statusId)}/react`, {
      method: "POST",
      body: { emoji },
    });
  },

  async deleteStatus(statusId: string) {
    if (isDevLocalSession()) {
      removeDevStatus(statusId);
      return;
    }
    await apiRequest(`/status/${encodeURIComponent(statusId)}`, { method: "DELETE" });
  },

  async getViewers(statusId: string): Promise<{ viewers: StatusViewer[]; readReceiptsEnabled: boolean }> {
    if (isDevLocalSession()) {
      return { viewers: getDevStatusViewers(), readReceiptsEnabled: true };
    }
    const res = await apiRequest<{ viewers?: Raw[]; readReceiptsEnabled?: boolean }>(
      `/status/${encodeURIComponent(statusId)}/viewers`,
      { method: "GET" }
    );
    return {
      readReceiptsEnabled: res?.readReceiptsEnabled !== false,
      viewers: (res?.viewers ?? []).map((v) => ({
        userId: str(v.userId) ?? "",
        displayName: str(v.displayName) ?? "",
        viewedAt: parseDate(v.viewedAt),
      })),
    };
  },

  async reportUser(userId: string, statusId: string) {
    await chatService.reportTarget(
      { scope: "user", userId },
      "INAPPROPRIATE_STATUS",
      `Reported from status ${statusId}`
    );
  },

  async getNotifications(): Promise<string[]> {
    const KEY = "indoochat-status-notify-ids";
    if (isDevLocalSession()) {
      try {
        const raw = typeof window !== "undefined" ? window.localStorage.getItem(KEY) : null;
        return raw ? (JSON.parse(raw) as string[]) : [];
      } catch {
        return [];
      }
    }
    try {
      const res = await apiRequest<{ owners?: string[]; userIds?: string[] }>("/status/notifications", { method: "GET" });
      const list = Array.isArray(res?.owners) ? res.owners : Array.isArray(res?.userIds) ? res.userIds : [];
      return list.map(String);
    } catch {
      return [];
    }
  },

  async setNotifications(ownerId: string, enabled: boolean): Promise<void> {
    const KEY = "indoochat-status-notify-ids";
    if (isDevLocalSession()) {
      try {
        if (typeof window !== "undefined") {
          const raw = window.localStorage.getItem(KEY);
          const cur = raw ? new Set<string>(JSON.parse(raw) as string[]) : new Set<string>();
          if (enabled) cur.add(ownerId);
          else cur.delete(ownerId);
          window.localStorage.setItem(KEY, JSON.stringify([...cur]));
        }
      } catch {}
      return;
    }
    await apiRequest(`/status/notifications/${encodeURIComponent(ownerId)}`, {
      method: "PUT",
      body: { enabled },
    });
  },

  /** GET /status/music/search?q= → { enabled, source, tracks }. */
  async searchMusic(q: string): Promise<{ enabled: boolean; source: string; tracks: MusicTrack[] }> {
    if (isDevLocalSession()) {
      return { enabled: true, source: "CATALOG", tracks: getBuiltInMusicTracks(q) };
    }
    const res = await apiRequest<Raw>(`/status/music/search?q=${encodeURIComponent(q)}`, { method: "GET" });
    const tracks = ((res?.tracks as Raw[] | undefined) ?? [])
      .map((t) => ({
        trackId: str(t.trackId) ?? "",
        title: str(t.title) ?? "",
        artist: str(t.artist),
        artworkUrl: str(t.artworkUrl),
        audioUrl: str(t.audioUrl) ?? "",
        durationMs: Number(t.durationMs ?? 0),
        isExplicit: t.isExplicit === true,
      }))
      .filter((t) => t.audioUrl && t.durationMs > 0);
    return { enabled: res?.enabled === true, source: str(res?.source) ?? "CATALOG", tracks };
  },
};

/** Uploads like the phone and returns `<base>/media/{id}/file`. */
async function uploadStatusMedia(file: File): Promise<string> {
  const up = await mediaService.uploadFile(file, file.name, file.type || "application/octet-stream");
  return up.mediaId ? `${GATEWAY_BASE_URL}/media/${up.mediaId}/file` : up.url;
}

/* ---------------- music picker types (phone: status_music.dart) ---------------- */
export const MAX_PHOTO_MUSIC_MS = 15000;
export const MAX_VIDEO_MUSIC_MS = 60000;
export const MIN_MUSIC_MS = 1000;
export const STATUS_MUSIC_EXTENSIONS = [".mp3", ".m4a", ".aac", ".ogg", ".opus"];

export interface MusicTrack {
  trackId: string;
  title: string;
  artist?: string | null;
  artworkUrl?: string | null;
  audioUrl: string;
  durationMs: number;
  isExplicit: boolean;
}

export interface SelectedMusic {
  file?: File | null;
  remoteUrl?: string | null;
  source: string;
  trackId?: string | null;
  title: string;
  artist?: string | null;
  artworkUrl?: string | null;
  startMs: number;
  durationMs: number;
  isExplicit?: boolean;
}

/** "Artist - Title.mp3" → { artist, title } (phone: guessFromFilename). */
export function guessFromFilename(name: string): { title: string; artist: string | null } {
  let base = name;
  const dot = base.lastIndexOf(".");
  if (dot > 0) base = base.slice(0, dot);
  base = base.replace(/_/g, " ").trim();
  const parts = base.split(/\s+-\s+/);
  if (parts.length >= 2) return { artist: parts[0].trim(), title: parts.slice(1).join(" - ").trim() };
  return { title: base || "Unknown song", artist: null };
}

/* ---------------- authed media ----------------
 * `<base>/media/{id}/file` needs the bearer token, which <img>/<video> can't
 * send, so those are fetched into a blob URL, deduplicated in-flight, and
 * persisted in Cache Storage so reloads render DPs/media instantly. */
const MEDIA_CACHE_NAME = "indoochat-media-v1";
const blobCache = new Map<string, string>();
const inFlightMedia = new Map<string, Promise<string>>();

export async function cacheAuthedBlob(url: string, blob: Blob): Promise<string> {
  const existing = blobCache.get(url);
  if (existing) return existing;
  const obj = URL.createObjectURL(blob);
  blobCache.set(url, obj);
  try {
    if (typeof caches !== "undefined") {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      const res = new Response(blob, {
        status: 200,
        headers: { "Content-Type": blob.type || "application/octet-stream" },
      });
      await cache.put(url, res);
    }
  } catch {
    // Ignore quota/storage errors.
  }
  return obj;
}

async function loadAuthedBlobUrl(url: string): Promise<string> {
  const mem = blobCache.get(url);
  if (mem) return mem;

  let pending = inFlightMedia.get(url);
  if (pending) return pending;

  pending = (async () => {
    try {
      if (typeof caches !== "undefined") {
        const cache = await caches.open(MEDIA_CACHE_NAME);
        const cachedRes = await cache.match(url);
        if (cachedRes && cachedRes.ok) {
          const obj = URL.createObjectURL(await cachedRes.blob());
          blobCache.set(url, obj);
          return obj;
        }
      }
    } catch {
      // Cache Storage unavailable: fall through to network.
    }

    const token = useAuthStore.getState().accessToken;
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error(String(res.status));

    try {
      if (typeof caches !== "undefined") {
        const cache = await caches.open(MEDIA_CACHE_NAME);
        await cache.put(url, res.clone());
      }
    } catch {
      // Ignore quota/storage errors.
    }

    const obj = URL.createObjectURL(await res.blob());
    blobCache.set(url, obj);
    return obj;
  })().finally(() => {
    inFlightMedia.delete(url);
  });

  inFlightMedia.set(url, pending);
  return pending;
}

export function useAuthedSrc(url?: string | null): string | null {
  const needsAuth = Boolean(url && url.startsWith(`${GATEWAY_BASE_URL}/media/`));
  const [src, setSrc] = useState<string | null>(() =>
    !url ? null : needsAuth ? (blobCache.get(url) ?? null) : url
  );
  useEffect(() => {
    if (!url) {
      setSrc(null);
      return;
    }
    if (!needsAuth) {
      setSrc(url);
      return;
    }
    const cached = blobCache.get(url);
    if (cached) {
      setSrc(cached);
      return;
    }
    let cancelled = false;
    void loadAuthedBlobUrl(url)
      .then((obj) => {
        if (!cancelled) setSrc(obj);
      })
      .catch(() => {
        if (!cancelled) setSrc(url);
      });
    return () => {
      cancelled = true;
    };
  }, [url, needsAuth]);
  return src;
}
