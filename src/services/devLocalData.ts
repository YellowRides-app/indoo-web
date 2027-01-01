import { indooDb, type LocalChat } from "@/db/indooDb";
import type { Community, CommunityMember } from "@/services/communityService";
import type { StatusFeedUser, StatusItem, StatusViewer } from "@/components/status/statusApi";
import type {
  Group,
  GroupMember,
  NotificationPreferences,
  PollResults,
  PrivacySettings,
  UserProfile,
} from "@/types/api";

export interface DevContact {
  userId: string;
  displayName: string;
  localName?: string;
  phone: string;
  about: string;
  avatarUrl: string | null;
  preferredLang?: string;
}

const KEYS = {
  profile: "indoochat-dev-profile",
  notif: "indoochat-dev-notif-prefs",
  privacy: "indoochat-dev-privacy-settings",
  blocked: "indoochat-dev-blocked-ids",
  subscription: "indoochat-dev-subscription-v2",
  pollBallots: "indoochat-dev-poll-ballots",
  statuses: "indoochat-dev-statuses",
  communities: "indoochat-dev-communities",
  contacts: "indoochat-local-contacts",
} as const;

export const DEV_SEED_CONTACTS: DevContact[] = [
  {
    userId: "peer-dummy",
    displayName: "Dummy User",
    phone: "+91 98000 12345",
    about: "Testing IndooChat",
    avatarUrl: null,
    preferredLang: "en",
  },
  {
    userId: "peer-aarav",
    displayName: "Aarav",
    phone: "+91 98765 43210",
    about: "Building with IndooChat 🚀",
    avatarUrl: null,
    preferredLang: "hi",
  },
  {
    userId: "peer-riya",
    displayName: "Riya",
    phone: "+91 98111 22334",
    about: "Hey there! Using IndooChat",
    avatarUrl: null,
    preferredLang: "en",
  },
  {
    userId: "peer-kabir",
    displayName: "Kabir Mehta",
    phone: "+91 98222 33445",
    about: "Design & Product",
    avatarUrl: null,
    preferredLang: "hi",
  },
  {
    userId: "peer-ananya",
    displayName: "Ananya Iyer",
    phone: "+91 98333 44556",
    about: "Available",
    avatarUrl: null,
    preferredLang: "ta",
  },
];

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export async function getDevContactsList(): Promise<DevContact[]> {
  const map = new Map<string, DevContact>();
  for (const c of DEV_SEED_CONTACTS) map.set(c.userId, c);
  const extra = readJson<Array<{ userId: string; name?: string; phone?: string; about?: string | null; avatarUrl?: string | null }>>(
    KEYS.contacts,
    []
  );
  for (const c of extra) {
    if (!c.userId) continue;
    const base = map.get(c.userId);
    map.set(c.userId, {
      userId: c.userId,
      displayName: c.name || base?.displayName || c.phone || "IndooChat User",
      phone: c.phone || base?.phone || "+91 90000 00000",
      about: c.about ?? base?.about ?? "Hey there! Using IndooChat",
      avatarUrl: c.avatarUrl ?? base?.avatarUrl ?? null,
    });
  }
  try {
    const dbContacts = await indooDb.contacts.toArray();
    for (const c of dbContacts) {
      if (!c.userId) continue;
      const base = map.get(c.userId);
      map.set(c.userId, {
        userId: c.userId,
        displayName: c.displayName || base?.displayName || c.phone || "IndooChat User",
        phone: c.phone || base?.phone || "+91 90000 00000",
        about: c.about ?? base?.about ?? "Hey there! Using IndooChat",
        avatarUrl: c.avatarUrl ?? base?.avatarUrl ?? null,
      });
    }
  } catch {}
  return Array.from(map.values());
}

export async function getDevUserProfile(userId: string): Promise<UserProfile> {
  const contacts = await getDevContactsList();
  const hit = contacts.find((c) => c.userId === userId);
  return {
    userId,
    phone: hit?.phone || "+91 98765 00000",
    displayName: hit?.displayName || "IndooChat User",
    about: hit?.about || "Hey there! Using IndooChat",
    preferredLang: hit?.preferredLang || "en",
    avatarUrl: hit?.avatarUrl ?? null,
    avatarThumbnailUrl: hit?.avatarUrl ?? null,
    lastSeenPrivacy: "contacts",
    onlinePrivacy: "contacts",
    aboutPrivacy: "everyone",
    profilePhotoPrivacy: "everyone",
    readReceiptsEnabled: true,
    isProfileComplete: true,
  };
}

function devProfileStorageKey(userId?: string | null): string {
  return !userId || userId === "dev-mahi" ? KEYS.profile : `${KEYS.profile}:${userId}`;
}

export function getDevMeProfile(fallback?: UserProfile | null): UserProfile {
  const base: UserProfile = fallback ?? {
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
  };
  const saved = readJson<Partial<UserProfile>>(devProfileStorageKey(base.userId), {});
  if (saved.userId && saved.userId !== base.userId) return base;
  return { ...base, ...saved };
}

export function saveDevMeProfile(patch: Partial<UserProfile>, current?: UserProfile | null): UserProfile {
  const merged = { ...getDevMeProfile(current), ...patch };
  writeJson(devProfileStorageKey(merged.userId), merged);
  return merged;
}

const PROFILE_SYNC_AT_KEY = "indoo_dev_profile_sync_at_v1";

function getLocalProfileSyncAt(): number {
  if (typeof window === "undefined") return 0;
  const n = Number(window.localStorage.getItem(PROFILE_SYNC_AT_KEY) || "0");
  return Number.isFinite(n) ? n : 0;
}

function setLocalProfileSyncAt(ts: number) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROFILE_SYNC_AT_KEY, String(ts));
  } catch {
    // ignore storage errors
  }
}

async function promoteCachedAvatarToLocalMedia(avatarUrl?: string | null): Promise<string | null> {
  if (!avatarUrl || avatarUrl.startsWith("/api/local-media")) return avatarUrl ?? null;
  if (typeof window === "undefined" || typeof caches === "undefined") return avatarUrl;
  if (!avatarUrl.startsWith("/api/gateway/media/")) return avatarUrl;
  try {
    const cache = await caches.open("indoochat-media-v1");
    const cached = await cache.match(avatarUrl);
    if (!cached || !cached.ok) return avatarUrl;
    const blob = await cached.blob();
    const ext = blob.type.includes("png") ? "png" : "jpg";
    const formData = new FormData();
    formData.append("file", blob, `avatar.${ext}`);
    formData.append("filename", `avatar.${ext}`);
    formData.append("mimeType", blob.type || "image/jpeg");
    const res = await fetch("/api/local-media", { method: "POST", body: formData });
    if (!res.ok) return avatarUrl;
    const saved = (await res.json()) as { url?: string };
    if (saved.url) {
      await cache.put(saved.url, new Response(blob, { status: 200, headers: { "Content-Type": blob.type || "image/jpeg" } })).catch(() => undefined);
      return saved.url;
    }
  } catch {
    // keep existing URL if Cache Storage migration fails
  }
  return avatarUrl;
}

function isCustomizedDevProfile(profile: UserProfile): boolean {
  const name = (profile.displayName || "").trim();
  const about = (profile.about || "").trim();
  return Boolean(profile.avatarUrl) || (name !== "" && name !== "Mahi") || (about !== "" && about !== "Building IndooChat");
}

export async function pushDevProfileToServer(profile: UserProfile): Promise<UserProfile> {
  if (profile.userId !== "dev-mahi") return profile;
  const sharedAvatar = await promoteCachedAvatarToLocalMedia(profile.avatarUrl);
  const nextProfile: UserProfile =
    sharedAvatar && sharedAvatar !== profile.avatarUrl
      ? saveDevMeProfile({ avatarUrl: sharedAvatar, avatarThumbnailUrl: sharedAvatar }, profile)
      : profile;
  const updatedAt = Date.now();
  try {
    const res = await fetch("/api/dev-profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: { ...nextProfile, updatedAt } }),
    });
    if (res.ok) {
      const data = (await res.json()) as { profile?: UserProfile & { updatedAt?: number } };
      const savedTs = typeof data.profile?.updatedAt === "number" ? data.profile.updatedAt : updatedAt;
      setLocalProfileSyncAt(savedTs);
    }
  } catch {
    // offline or disabled
  }
  return nextProfile;
}

export async function syncDevProfileFromServer(fallback?: UserProfile | null): Promise<UserProfile> {
  if (fallback && fallback.userId && fallback.userId !== "dev-mahi") {
    return getDevMeProfile(fallback);
  }
  let local = getDevMeProfile(fallback);
  try {
    const res = await fetch("/api/dev-profile", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { profile?: (UserProfile & { updatedAt?: number }) | null };
      const server = data.profile;
      const localSyncAt = getLocalProfileSyncAt();

      if (server && typeof server.userId === "string") {
        const serverTs = typeof server.updatedAt === "number" ? server.updatedAt : 1;
        // If server has newer updates (or this browser hasn't synced yet while server is already customized), apply server state.
        if (serverTs > localSyncAt && (!isCustomizedDevProfile(local) || localSyncAt > 0 || isCustomizedDevProfile(server))) {
          const { updatedAt: _u, ...cleanServer } = server;
          local = saveDevMeProfile(cleanServer, local);
          setLocalProfileSyncAt(serverTs);
          return local;
        }
        // If server still holds an old browser-local /api/gateway/media URL while this browser owns the cached image, upgrade it.
        if (local.avatarUrl && local.avatarUrl.startsWith("/api/gateway/media/") && server.avatarUrl === local.avatarUrl) {
          return await pushDevProfileToServer(local);
        }
      } else if (isCustomizedDevProfile(local)) {
        // Bootstrap the shared store from whichever browser already customized Dev Mahi.
        return await pushDevProfileToServer(local);
      }
    }
  } catch {
    // keep local profile if dev-profile API is unreachable
  }
  return local;
}

export interface DevNotificationPreferences extends NotificationPreferences {
  tone?: string;
}

export function getDevNotificationPrefs(): DevNotificationPreferences {
  return readJson<DevNotificationPreferences>(KEYS.notif, {
    globalEnabled: true,
    messagePreview: true,
    sound: true,
    vibration: true,
    tone: "default",
  });
}

export function saveDevNotificationPrefs(patch: Partial<DevNotificationPreferences>): DevNotificationPreferences {
  const next = { ...getDevNotificationPrefs(), ...patch };
  writeJson(KEYS.notif, next);
  return next;
}

export function getDevPrivacySettings(): PrivacySettings {
  return readJson<PrivacySettings>(KEYS.privacy, {
    lastSeenVisibility: "contacts",
    onlineStatusVisibility: "contacts",
    profilePhotoVisibility: "everyone",
    aboutVisibility: "everyone",
    readReceiptsEnabled: true,
    groupAddPolicy: "contacts",
    statusVisibility: "contacts",
  });
}

export function saveDevPrivacySettings(patch: Partial<PrivacySettings>): PrivacySettings {
  const next = { ...getDevPrivacySettings(), ...patch };
  writeJson(KEYS.privacy, next);
  return next;
}

export function getDevBlockedIds(): string[] {
  return readJson<string[]>(KEYS.blocked, []);
}

export function setDevUserBlocked(userId: string, blocked: boolean): string[] {
  const cur = new Set(getDevBlockedIds());
  if (blocked) cur.add(userId);
  else cur.delete(userId);
  const next = Array.from(cur);
  writeJson(KEYS.blocked, next);
  return next;
}

export interface DevSubscriptionState {
  active: boolean;
  charLimit: number;
  charsUsed: number;
  periodEnd: string;
  available: boolean;
  price: string;
  currency: string;
}

export function getDevSubscription(): DevSubscriptionState {
  const future = new Date(Date.now() + 28 * 86_400_000).toISOString();
  return readJson<DevSubscriptionState>(KEYS.subscription, {
    active: false,
    charLimit: 45000,
    charsUsed: 420,
    periodEnd: future,
    available: true,
    price: "99",
    currency: "INR",
  });
}

export function setDevSubscriptionActive(active: boolean): DevSubscriptionState {
  const next: DevSubscriptionState = {
    ...getDevSubscription(),
    active,
    periodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  };
  writeJson(KEYS.subscription, next);
  return next;
}

export async function getDevGroupInfo(groupId: string, selfId = "dev-mahi", selfName = "Mahi"): Promise<{
  group: Group;
  members: GroupMember[];
}> {
  const chat: LocalChat | undefined = await indooDb.chats.get(groupId).catch(() => undefined);
  const members: GroupMember[] = [
    { userId: selfId, role: "OWNER", displayName: selfName },
    { userId: "peer-aarav", role: "ADMIN", displayName: "Aarav" },
    { userId: "peer-riya", role: "MEMBER", displayName: "Riya" },
    { userId: "peer-kabir", role: "MEMBER", displayName: "Kabir Mehta" },
  ];
  const group: Group = {
    id: groupId,
    name: chat?.title || "IndooChat Team",
    description: chat?.subtitle || "Local test group for IndooChat Web features.",
    memberCount: members.length,
    onlyAdminsCanSend: false,
    onlyAdminsCanEditInfo: false,
    disappearingMessagesTtl: chat?.disappearingTtl ?? 0,
    conversationId: groupId,
    avatarThumbnailUrl: chat?.avatarUrl ?? null,
    iconUrl: chat?.avatarUrl ?? null,
  };
  return { group, members };
}

type StoredBallots = Record<string, { ballots: Record<string, string>; names: Record<string, string> }>;

export function getDevPollResults(
  conversationId: string,
  cid: string,
  optionTexts: string[],
  selfId = "dev-mahi"
): PollResults {
  const key = `${conversationId}:${cid}`;
  const all = readJson<StoredBallots>(KEYS.pollBallots, {});
  const entry = all[key] ?? { ballots: {}, names: {} };
  const options = optionTexts.map((text, i) => {
    const voters = Object.entries(entry.ballots)
      .filter(([, v]) => String(v).split(",").includes(String(i)))
      .map(([userId]) => ({
        userId,
        displayName: entry.names[userId] || (userId === selfId ? "Mahi" : userId),
        avatarUrl: null,
      }));
    return { id: String(i), text, voteCount: voters.length, percentage: 0, voters };
  });
  const totalVotes = Object.values(entry.ballots).filter((v) => String(v).length > 0).length;
  const mine = entry.ballots[selfId] ?? "";
  return {
    question: "",
    totalVotes,
    options,
    myVote: mine ? mine.split(",") : [],
    isClosed: false,
  };
}

export function voteDevPoll(
  conversationId: string,
  cid: string,
  optionIds: string[],
  selfId = "dev-mahi",
  selfName = "Mahi"
): void {
  const key = `${conversationId}:${cid}`;
  const all = readJson<StoredBallots>(KEYS.pollBallots, {});
  const entry = all[key] ?? { ballots: {}, names: {} };
  const clean = optionIds.map((id) => Number(id)).filter((n) => Number.isInteger(n) && n >= 0);
  if (clean.length === 0) delete entry.ballots[selfId];
  else entry.ballots[selfId] = clean.join(",");
  entry.names[selfId] = selfName;
  all[key] = entry;
  writeJson(KEYS.pollBallots, all);
}

const DEFAULT_PEER_STATUSES = (): StatusFeedUser[] => {
  const now = Date.now();
  return [
    {
      userId: "peer-aarav",
      displayName: "Aarav",
      official: false,
      avatarUrl: null,
      statuses: [
        {
          id: "dev-status-aarav-1",
          userId: "peer-aarav",
          mediaUrl: null,
          mediaType: null,
          textContent: "Testing IndooChat Web Updates! ✨",
          backgroundColor: "#1D4ED8",
          createdAt: now - 45 * 60_000,
          expiresAt: now + 23 * 3600_000,
          viewCount: 3,
          viewedByMe: false,
          music: null,
          fontStyle: "DEFAULT",
        },
      ],
    },
  ];
};

export function getDevMyStatuses(selfId = "dev-mahi"): StatusItem[] {
  const now = Date.now();
  return readJson<StatusItem[]>(KEYS.statuses, [])
    .filter((s) => s.userId === selfId && s.expiresAt > now)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function addDevStatus(item: Omit<StatusItem, "id" | "createdAt" | "expiresAt" | "viewCount" | "viewedByMe">): StatusItem {
  const now = Date.now();
  const full: StatusItem = {
    ...item,
    id: `dev-status-${now}`,
    createdAt: now,
    expiresAt: now + 24 * 3600_000,
    viewCount: 0,
    viewedByMe: true,
  };
  const existing = readJson<StatusItem[]>(KEYS.statuses, []).filter((s) => s.expiresAt > now);
  writeJson(KEYS.statuses, [full, ...existing]);
  return full;
}

export function removeDevStatus(statusId: string): void {
  const existing = readJson<StatusItem[]>(KEYS.statuses, []);
  writeJson(KEYS.statuses, existing.filter((s) => s.id !== statusId));
}

export function getDevStatusFeed(viewedIds: Set<string>): StatusFeedUser[] {
  return DEFAULT_PEER_STATUSES().map((u) => ({
    ...u,
    statuses: u.statuses.map((s) => ({ ...s, viewedByMe: viewedIds.has(s.id) })),
  }));
}

export function getDevStatusViewers(): StatusViewer[] {
  const now = Date.now();
  return [
    { userId: "peer-aarav", displayName: "Aarav", viewedAt: now - 5 * 60_000 },
    { userId: "peer-riya", displayName: "Riya", viewedAt: now - 12 * 60_000 },
  ];
}

function seedCommunities(): Community[] {
  return [];
}

const COMMUNITIES_CLEAN_FLAG = "indoochat-dev-communities-clean-v1";

export function getDevCommunities(): Community[] {
  const saved = readJson<Community[] | null>(KEYS.communities, null);
  if (typeof window !== "undefined" && !localStorage.getItem(COMMUNITIES_CLEAN_FLAG)) {
    localStorage.setItem(COMMUNITIES_CLEAN_FLAG, "1");
    if (saved && Array.isArray(saved)) {
      const cleaned = saved.filter(
        (c) => c.id !== "dev-community-1" && c.name !== "IndooChat Builders" && c.name !== "Audit Community"
      );
      writeJson(KEYS.communities, cleaned);
      return cleaned;
    }
  }
  if (saved && Array.isArray(saved)) return saved;
  const seed = seedCommunities();
  writeJson(KEYS.communities, seed);
  return seed;
}

export function saveDevCommunities(list: Community[]): void {
  writeJson(KEYS.communities, list);
}

export function getDevCommunityMembers(selfId = "dev-mahi", selfName = "Mahi"): CommunityMember[] {
  return [
    { userId: selfId, role: "OWNER", name: selfName, isMe: true },
    { userId: "peer-aarav", role: "ADMIN", name: "Aarav", isMe: false },
    { userId: "peer-riya", role: "MEMBER", name: "Riya", isMe: false },
    { userId: "peer-kabir", role: "MEMBER", name: "Kabir Mehta", isMe: false },
  ];
}

function svgGifUri(emoji: string, label: string, bg1: string, bg2: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180" viewBox="0 0 240 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs><rect width="240" height="180" rx="18" fill="url(#g)"/><text x="120" y="96" text-anchor="middle" font-size="60">${emoji}</text><text x="120" y="146" text-anchor="middle" font-family="system-ui,sans-serif" font-size="20" font-weight="700" fill="#fff">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const DEV_GIFS = [
  { id: "dev-gif-hi", title: "hello hi wave", url: svgGifUri("👋", "HELLO!", "#2563EB", "#38BDF8") },
  { id: "dev-gif-happy", title: "happy celebration party", url: svgGifUri("🎉", "CELEBRATE", "#7C3AED", "#EC4899") },
  { id: "dev-gif-love", title: "love heart thanks", url: svgGifUri("❤️", "LOVE IT", "#E11D48", "#FB7185") },
  { id: "dev-gif-laugh", title: "funny laugh lol haha", url: svgGifUri("😂", "HAHAHA!", "#F59E0B", "#EF4444") },
  { id: "dev-gif-ok", title: "thumbs up ok cool nice", url: svgGifUri("👍", "AWESOME", "#059669", "#10B981") },
  { id: "dev-gif-fire", title: "fire lit amazing wow", url: svgGifUri("🔥", "ON FIRE!", "#EA580C", "#FACC15") },
].map((g) => ({ ...g, previewUrl: g.url }));

export function getDevGifs(query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return DEV_GIFS;
  return DEV_GIFS.filter((g) => g.title.toLowerCase().includes(q));
}

export const DEV_OFFICIAL_MESSAGES = [
  {
    id: "dev-official-1",
    title: "Welcome to IndooChat Web",
    body: "Your chats, calls, communities, and live translation work seamlessly across web and mobile with end-to-end encryption.",
    createdAt: Date.now() - 86_400_000,
  },
  {
    id: "dev-official-2",
    title: "Live Translation & Theme Collections",
    body: "Explore 12 visual theme collections in Chat Theme settings and translate messages privately in 400+ languages.",
    createdAt: Date.now() - 3_600_000,
  },
];
