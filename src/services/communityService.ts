import { apiRequest, ApiError, isDevLocalSession } from "@/services/apiClient";
import { chatService } from "@/services/chatService";
import { getDevCommunities, getDevCommunityMembers, saveDevCommunities } from "@/services/devLocalData";
import { useAuthStore } from "@/store/useAuthStore";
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
    if (isDevLocalSession()) return getDevCommunities();
    const payload = await apiRequest<unknown>("/communities", { method: "GET" });
    return Array.isArray(payload) ? payload.map(toCommunity) : [];
  },

  async get(id: string): Promise<Community> {
    if (isDevLocalSession()) {
      const hit = getDevCommunities().find((c) => c.id === id);
      if (!hit) throw new Error("Community not found");
      return hit;
    }
    return toCommunity(await apiRequest(`/communities/${id}`, { method: "GET" }));
  },

  async create(name: string, description?: string, groupIds: string[] = []): Promise<Community> {
    if (isDevLocalSession()) {
      const existing = getDevCommunities();
      const id = `dev-community-${Date.now()}`;
      const groups: CommunityGroup[] = [
        {
          id: `${id}-ann`,
          conversationId: "dev-chat-2",
          name: "Announcements",
          iconUrl: null,
          memberCount: 4,
          isAnnouncement: true,
          joined: true,
        },
      ];
      for (const gid of groupIds) {
        const chat = await indooDb.chats.get(gid).catch(() => undefined);
        groups.push({
          id: gid,
          conversationId: gid,
          name: chat?.title || "Group",
          iconUrl: chat?.avatarUrl ?? null,
          memberCount: chat?.memberCount ?? 4,
          isAnnouncement: false,
          joined: true,
        });
      }
      const created: Community = {
        id,
        name,
        description: description?.trim() || null,
        iconUrl: null,
        allowMemberSubgroups: true,
        memberCount: 4,
        memberCap: 1024,
        groupCap: 100,
        myRole: "OWNER",
        groups,
      };
      saveDevCommunities([created, ...existing]);
      return created;
    }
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
    if (isDevLocalSession()) {
      const list = getDevCommunities().map((c) => (c.id === id ? { ...c, ...patch } : c));
      saveDevCommunities(list);
      return list.find((c) => c.id === id)!;
    }
    return toCommunity(await apiRequest(`/communities/${id}`, { method: "PUT", body: patch }));
  },

  deactivate: async (id: string) => {
    if (isDevLocalSession()) {
      saveDevCommunities(getDevCommunities().filter((c) => c.id !== id));
      return {};
    }
    return apiRequest(`/communities/${id}`, { method: "DELETE" });
  },

  async linkGroups(id: string, groupIds: string[]) {
    if (isDevLocalSession()) {
      const list = getDevCommunities();
      const idx = list.findIndex((c) => c.id === id);
      if (idx >= 0) {
        const added: CommunityGroup[] = [];
        for (const gid of groupIds) {
          const chat = await indooDb.chats.get(gid).catch(() => undefined);
          added.push({
            id: gid,
            conversationId: gid,
            name: chat?.title || "Group",
            iconUrl: chat?.avatarUrl ?? null,
            memberCount: chat?.memberCount ?? 4,
            isAnnouncement: false,
            joined: true,
          });
        }
        list[idx] = { ...list[idx], groups: [...list[idx].groups, ...added] };
        saveDevCommunities(list);
        return list[idx];
      }
    }
    return toCommunity(await apiRequest(`/communities/${id}/groups`, { method: "POST", body: { groupIds } }));
  },

  unlinkGroup: async (id: string, groupId: string) => {
    if (isDevLocalSession()) {
      saveDevCommunities(
        getDevCommunities().map((c) =>
          c.id === id ? { ...c, groups: c.groups.filter((g) => g.id !== groupId) } : c
        )
      );
      return {};
    }
    return apiRequest(`/communities/${id}/groups/${groupId}`, { method: "DELETE" });
  },

  async createGroup(id: string, name: string, memberIds: string[] = []): Promise<string> {
    if (isDevLocalSession()) {
      const conversationId = `dev-group-${Date.now()}`;
      await ensureLocalGroup(conversationId, name);
      saveDevCommunities(
        getDevCommunities().map((c) =>
          c.id === id
            ? {
                ...c,
                groups: [
                  ...c.groups,
                  {
                    id: conversationId,
                    conversationId,
                    name,
                    iconUrl: null,
                    memberCount: memberIds.length + 1,
                    isAnnouncement: false,
                    joined: true,
                  },
                ],
              }
            : c
        )
      );
      return conversationId;
    }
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
    if (isDevLocalSession()) {
      const conversationId = group.conversationId || `dev-group-${group.id}`;
      await ensureLocalGroup(conversationId, group.name);
      saveDevCommunities(
        getDevCommunities().map((c) =>
          c.id === id
            ? { ...c, groups: c.groups.map((g) => (g.id === group.id ? { ...g, joined: true } : g)) }
            : c
        )
      );
      return conversationId;
    }
    await apiRequest(`/communities/${id}/groups/${group.id}/join`, { method: "POST", body: {} });
    if (!group.conversationId) throw new Error("Group has no conversation");
    await ensureLocalGroup(group.conversationId, group.name);
    return group.conversationId;
  },

  async members(id: string, myId?: string | null): Promise<CommunityMember[]> {
    if (isDevLocalSession()) {
      const u = useAuthStore.getState().user;
      return getDevCommunityMembers(myId || u?.userId || "dev-mahi", u?.displayName || "Mahi");
    }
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
    if (isDevLocalSession()) return `https://indoochat.com/communities/join/${id}`;
    const payload = await apiRequest<{ inviteUrl?: string }>(`/communities/${id}/invite-link`, {
      method: "POST",
      body: { baseUrl: "https://indoochat.com" },
    });
    return payload?.inviteUrl ?? "";
  },

  revokeInviteLink: (id: string) => apiRequest(`/communities/${id}/invite-link`, { method: "DELETE" }),

  /** group_admin_sheets.dart joinGroupWithLink: POST /groups/join/<token>; returns the conversation id. */
  async joinGroupViaLink(token: string): Promise<string | null> {
    if (isDevLocalSession()) {
      const id = `dev-group-${Date.now()}`;
      await ensureLocalGroup(id, `Group (${token.slice(0, 12)})`);
      return id;
    }
    const group = await apiRequest<{ conversationId?: string }>(`/groups/join/${encodeURIComponent(token)}`, {
      method: "POST",
      body: {},
    });
    await chatService.syncChats().catch(() => undefined);
    return group?.conversationId ? String(group.conversationId) : null;
  },

  async joinViaInvite(token: string): Promise<Community> {
    if (isDevLocalSession()) {
      const existing = getDevCommunities();
      const match = existing.find((c) => c.id === token);
      if (match) return match;
      const id = token.startsWith("dev-community-") ? token : `dev-community-${Date.now()}`;
      const joined: Community = {
        id,
        name: "Joined Community",
        description: null,
        iconUrl: null,
        allowMemberSubgroups: true,
        memberCount: 5,
        memberCap: 1024,
        groupCap: 100,
        myRole: "MEMBER",
        groups: [
          {
            id: `${id}-ann`,
            conversationId: "dev-chat-2",
            name: "Announcements",
            iconUrl: null,
            memberCount: 5,
            isAnnouncement: true,
            joined: true,
          },
        ],
      };
      saveDevCommunities([joined, ...existing]);
      return joined;
    }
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
