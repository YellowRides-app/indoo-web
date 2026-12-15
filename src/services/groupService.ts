import { apiRequest } from "@/services/apiClient";

/** Group calls not covered by chatService (gateway GroupRoutes.kt). */
export const groupService = {
  /** POST /groups/{id}/transfer-ownership — owner only; the old owner becomes an admin. */
  transferOwnership: (groupId: string, newOwnerId: string) =>
    apiRequest<{ transferred?: boolean }>(`/groups/${encodeURIComponent(groupId)}/transfer-ownership`, {
      method: "POST",
      body: { newOwnerId },
    }),
};
