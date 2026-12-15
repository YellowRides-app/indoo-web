import { apiRequest, ApiError } from "@/services/apiClient";
import { chatService } from "@/services/chatService";
import { indooDb } from "@/db/indooDb";

/** Same shapes as the phone's community_models.dart. */
export interface CommunityGroup {
  id: string;
  conversationId?: string | null;
  name: string;
  iconUrl?: string | null;
  memberCount: number;
  isAnnouncement: boolean;
  joined: boolean;
}

export interface Community {
  id: string;
  name: string;
  description?: string | null;
  iconUrl?: string | null;
  allowMemberSubgroups: boolean;
  memberCount: number;
  memberCap: number;
  groupCap: number;
  myRole?: string | null;
  groups: CommunityGroup[];
}

export interface CommunityMember {
  userId: string;
  role: "OWNER" | "ADMIN" | "MEMBER" | string;
  name: string;
  isMe: boolean;
}

function toGroup(j: Record<string, unknown>): CommunityGroup {
  return {
    id: String(j.id ?? ""),
    conversationId: j.conversationId ? String(j.conversationId) : null,
    name: String(j.name ?? ""),
    iconUrl: j.iconUrl ? String(j.iconUrl) : null,
    memberCount: Number(j.memberCount ?? 0),
    isAnnouncement: j.isAnnouncement === true,
    joined: j.joined === true,
  };
}

function toCommunity(j: unknown): Community {
  const o = (j && typeof j === "object" ? j : {}) as Record<string, unknown>;
  return {
    id: String(o.id ?? ""),
    name: String(o.name ?? ""),
    description: o.description ? String(o.description) : null,
    iconUrl: o.iconUrl ? String(o.iconUrl) : null,
    allowMemberSubgroups: o.allowMemberSubgroups === true,
    memberCount: Number(o.memberCount ?? 0),
    memberCap: Number(o.memberCap ?? 1024),
    groupCap: Number(o.groupCap ?? 100),
    myRole: o.myRole ? String(o.myRole) : null,
    groups: Array.isArray(o.groups) ? (o.groups as Record<string, unknown>[]).map(toGroup) : [],
  };
}

export const isCommunityAdmin = (c: Community) => c.myRole === "OWNER" || c.myRole === "ADMIN";
export const isCommunityOwner = (c: Community) => c.myRole === "OWNER";
export const announcementOf = (c: Community) => c.groups.find((g) => g.isAnnouncement) ?? null;
export const joinedGroupsOf = (c: Community) => c.groups.filter((g) => !g.isAnnouncement && g.joined);
export const otherGroupsOf = (c: Community) => c.groups.filter((g) => !g.isAnnouncement && !g.joined);

/** The server's ProblemDetails `detail`, or `fallback` (community_widgets.dart). */
export function communityError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.message && !/^HTTP \d+/.test(err.message)) return err.message;
  return fallback;
}

/** Puts the group row in the local DB so the chat opens at once, then syncs. */
async function ensureLocalGroup(conversationId: string, title: string) {
  const existing = await indooDb.chats.get(conversationId);
  if (!existing) {
    await indooDb.chats.put({
      id: conversationId,
      kind: "group",
      title,
      lastMessagePreview: "",
      lastMessageAt: Date.now(),
      unreadCount: 0,
      isPinned: false,
      isMuted: false,
      isArchived: false,
      updatedAt: Date.now(),
    });
  }
  chatService.syncChats().catch(() => undefined);
}

/** "New community" from the new-chat picker: the Communities tab opens the create screen. */
let createCommunityRequested = false;
export function requestCreateCommunity() {
  createCommunityRequested = true;
}
export function consumeCreateCommunityRequest(): boolean {
  const v = createCommunityRequested;
  createCommunityRequested = false;
  return v;
}

/** The gateway's `/communities` API, as community_repository.dart calls it. */
export const communityService = {
  async list(): Promise<Community[]> {
    const payload = await apiRequest<unknown>("/communities", { method: "GET" });
    return Array.isArray(payload) ? payload.map(toCommunity) : [];
  },

  async get(id: string): Promise<Community> {
    return toCommunity(await apiRequest(`/communities/${id}`, { method: "GET" }));
  },

  async create(name: string, description?: string, groupIds: string[] = []): Promise<Community> {
    const c = toCommunity(
      await apiRequest("/communities", {
        method: "POST",
        body: { name, ...(description?.trim() ? { description: description.trim() } : {}), groupIds },
      })
    );
    const a = announcementOf(c);
    if (a?.conversationId) await ensureLocalGroup(a.conversationId, c.name);
    return c;
  },

  async update(id: string, patch: { name?: string; description?: string; allowMemberSubgroups?: boolean }) {
    return toCommunity(await apiRequest(`/communities/${id}`, { method: "PUT", body: patch }));
  },

  deactivate: (id: string) => apiRequest(`/communities/${id}`, { method: "DELETE" }),

  async linkGroups(id: string, groupIds: string[]) {
    return toCommunity(await apiRequest(`/communities/${id}/groups`, { method: "POST", body: { groupIds } }));
  },

  unlinkGroup: (id: string, groupId: string) =>
    apiRequest(`/communities/${id}/groups/${groupId}`, { method: "DELETE" }),

  async createGroup(id: string, name: string, memberIds: string[] = []): Promise<string> {
    const payload = await apiRequest<{ conversationId?: string }>(`/communities/${id}/groups/new`, {
      method: "POST",
      body: { name, memberIds },
    });
    const conversationId = payload?.conversationId;
    if (!conversationId) throw new Error("Community group create returned no conversationId");
    await ensureLocalGroup(conversationId, name);
    return conversationId;
  },

  async joinGroup(id: string, group: CommunityGroup): Promise<string> {
    await apiRequest(`/communities/${id}/groups/${group.id}/join`, { method: "POST", body: {} });
    if (!group.conversationId) throw new Error("Group has no conversation");
    await ensureLocalGroup(group.conversationId, group.name);
    return group.conversationId;
  },

  async members(id: string, myId?: string | null): Promise<CommunityMember[]> {
    const payload = await apiRequest<unknown>(`/communities/${id}/members`, { method: "GET" });
    const rows = Array.isArray(payload) ? (payload as Record<string, unknown>[]) : [];
    const out: CommunityMember[] = [];
    for (const m of rows) {
      const userId = m.userId ? String(m.userId) : "";
      if (!userId) continue;
      const contact = await indooDb.contacts.get(userId).catch(() => undefined);
      const name =
        (m.displayName as string | undefined)?.trim() ||
        contact?.displayName?.trim() ||
        (contact as { phone?: string } | undefined)?.phone ||
        "Member";
      out.push({ userId, role: String(m.role ?? "MEMBER"), name, isMe: userId === myId });
    }
    const rank: Record<string, number> = { OWNER: 0, ADMIN: 1 };
    return out.sort((a, b) => (rank[a.role] ?? 2) - (rank[b.role] ?? 2) || a.name.localeCompare(b.name));
  },

  addMembers: (id: string, userIds: string[]) =>
    apiRequest(`/communities/${id}/members`, { method: "POST", body: { userIds } }),
  removeMember: (id: string, userId: string) =>
    apiRequest(`/communities/${id}/members/${userId}`, { method: "DELETE" }),
  leave: (id: string) => apiRequest(`/communities/${id}/leave`, { method: "POST", body: {} }),
  promote: (id: string, userId: string) =>
    apiRequest(`/communities/${id}/admins/${userId}`, { method: "POST", body: {} }),
  demote: (id: string, userId: string) =>
    apiRequest(`/communities/${id}/admins/${userId}`, { method: "DELETE" }),

  async inviteLink(id: string): Promise<string> {
    const payload = await apiRequest<{ inviteUrl?: string }>(`/communities/${id}/invite-link`, {
      method: "POST",
      body: { baseUrl: "https://indoochat.com" },
    });
    return payload?.inviteUrl ?? "";
  },

  revokeInviteLink: (id: string) => apiRequest(`/communities/${id}/invite-link`, { method: "DELETE" }),

  /** group_admin_sheets.dart joinGroupWithLink: POST /groups/join/<token>; returns the conversation id. */
  async joinGroupViaLink(token: string): Promise<string | null> {
    const group = await apiRequest<{ conversationId?: string }>(`/groups/join/${encodeURIComponent(token)}`, {
      method: "POST",
      body: {},
    });
    await chatService.syncChats().catch(() => undefined);
    return group?.conversationId ? String(group.conversationId) : null;
  },

  async joinViaInvite(token: string): Promise<Community> {
    const c = toCommunity(await apiRequest(`/communities/join/${token}`, { method: "POST", body: {} }));
    const a = announcementOf(c);
    if (a?.conversationId) await ensureLocalGroup(a.conversationId, c.name);
    return c;
  },

  /** Group chats I could link (not already in one of my communities). */
  async myGroupChats(): Promise<Array<{ conversationId: string; title: string }>> {
    const rows = await indooDb.chats.where("kind").equals("group").toArray();
    let taken = new Set<string>();
    try {
      taken = new Set(
        (await this.list()).flatMap((c) => c.groups.map((g) => g.conversationId).filter(Boolean) as string[])
      );
    } catch {
      // Offline: show everything and let the server refuse.
    }
    return rows.filter((r) => !taken.has(r.id)).map((r) => ({ conversationId: r.id, title: r.title || "Group" }));
  },
};
