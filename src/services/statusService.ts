import { apiRequest } from "@/services/apiClient";
import { encodeCiphertext } from "@/lib/utils";
import {
  StatusDtoSchema,
  StatusFeedResponseSchema,
  StatusViewersResponseSchema,
  type StatusDto,
  type StatusFeedUser,
  type StatusViewersResponse,
} from "@/types/api";
import { z } from "zod";

export const statusService = {
  async getFeed(): Promise<StatusFeedUser[]> {
    try {
      const res = await apiRequest("/status/feed", { method: "GET" }, StatusFeedResponseSchema);
      return res.users ?? [];
    } catch {
      return [];
    }
  },

  async getMyHistory(limit = 20): Promise<StatusDto[]> {
    try {
      const res = await apiRequest<{ items?: unknown[] }>(
        `/users/me/status/history?limit=${limit}`,
        { method: "GET" }
      );
      return z.array(StatusDtoSchema).parse(res.items ?? []);
    } catch {
      return [];
    }
  },

  async createStatus(params: {
    textContent?: string;
    backgroundColor?: string;
    mediaUrl?: string;
    mediaType?: string;
    privacy?: "CONTACTS" | "SELECTED" | "EXCEPT";
    selectedViewerIds?: string[];
    exceptViewerIds?: string[];
  }): Promise<StatusDto> {
    return apiRequest(
      "/status",
      {
        method: "POST",
        body: {
          textContent: params.textContent ?? null,
          backgroundColor: params.backgroundColor ?? "#0B6E69",
          mediaUrl: params.mediaUrl ?? null,
          mediaType: params.mediaType ?? null,
          privacy: params.privacy ?? "CONTACTS",
          selectedViewerIds: params.selectedViewerIds ?? [],
          exceptViewerIds: params.exceptViewerIds ?? [],
        },
      },
      StatusDtoSchema
    );
  },

  async markViewed(statusId: string): Promise<void> {
    await apiRequest(`/status/${encodeURIComponent(statusId)}/view`, {
      method: "POST",
    }).catch(() => undefined);
  },

  async getViewers(statusId: string): Promise<StatusViewersResponse> {
    try {
      return await apiRequest(
        `/status/${encodeURIComponent(statusId)}/viewers`,
        { method: "GET" },
        StatusViewersResponseSchema
      );
    } catch {
      return { viewerCount: 0, viewers: [], readReceiptsEnabled: true };
    }
  },

  async deleteStatus(statusId: string): Promise<void> {
    await apiRequest(`/status/${encodeURIComponent(statusId)}`, {
      method: "DELETE",
    });
  },

  async replyToStatus(
    statusId: string,
    text: string,
    conversationId?: string | null
  ): Promise<{ conversationId: string; messageId: string }> {
    return apiRequest(`/status/${encodeURIComponent(statusId)}/reply`, {
      method: "POST",
      body: {
        ciphertext: encodeCiphertext(text),
        conversationId: conversationId ?? null,
      },
    });
  },

  async updateViewerPrivacy(visibility: "CONTACTS" | "SELECTED" | "EXCEPT"): Promise<void> {
    await apiRequest("/users/me/privacy/status-viewers", {
      method: "PUT",
      body: { visibility },
    });
  },
};

