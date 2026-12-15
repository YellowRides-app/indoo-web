import { apiRequest, GATEWAY_BASE_URL } from "@/services/apiClient";
import { useAuthStore } from "@/store/useAuthStore";
import {
  BackupInitiateResponseSchema,
  BackupStatusResponseSchema,
  LinkedDeviceSchema,
  NotificationPreferencesSchema,
  PrivacySettingsSchema,
  UserProfileSchema,
  type BackupStatusResponse,
  type BlockedUser,
  type LinkedDevice,
  type NotificationPreferences,
  type PrivacySettings,
  type UserProfile,
} from "@/types/api";
import { z } from "zod";

export const userService = {
  async getMe(): Promise<UserProfile> {
    const profile = await apiRequest("/users/me", { method: "GET" }, UserProfileSchema);
    useAuthStore.getState().setUser(profile);
    return profile;
  },

  async updateProfile(displayName: string, about: string): Promise<UserProfile> {
    const updated = await apiRequest(
      "/users/me",
      {
        method: "PUT",
        body: { displayName, about },
      },
      UserProfileSchema
    );
    useAuthStore.getState().setUser(updated);
    return updated;
  },

  /**
   * profile_repository.dart uploadAvatarFromFile: GET /users/me/avatar-upload-url
   * → PUT the bytes to the presigned URL → POST /users/me/avatar-confirm {key}.
   * Browsers can't PUT to R2 when the bucket has no CORS rule for this origin,
   * so on failure the bytes go through the gateway (PUT /users/me/avatar-upload)
   * to the same key before confirming.
   */
  async uploadAvatar(file: File): Promise<UserProfile> {
    const contentType = file.type || "image/jpeg";
    const urlRes = await apiRequest<{ uploadUrl: string; key: string }>(
      `/users/me/avatar-upload-url?contentType=${encodeURIComponent(contentType)}&fileSizeBytes=${file.size}`,
      { method: "GET" }
    );

    const direct = await fetch(urlRes.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: file,
    })
      .then((r) => r.ok)
      .catch(() => false);
    if (!direct) {
      await apiRequest(`/users/me/avatar-upload?key=${encodeURIComponent(urlRes.key)}`, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: file,
      });
    }

    const updated = await apiRequest(
      "/users/me/avatar-confirm",
      {
        method: "POST",
        body: { key: urlRes.key },
      },
      UserProfileSchema
    );
    useAuthStore.getState().setUser(updated);
    return updated;
  },

  /** profile_repository.dart updatePreferredLanguage: PUT /users/language {preferredLang}. */
  async updatePreferredLanguage(preferredLang: string): Promise<void> {
    await apiRequest("/users/language", { method: "PUT", body: { preferredLang } });
    const u = useAuthStore.getState().user;
    if (u) useAuthStore.getState().setUser({ ...u, preferredLang });
  },

  async getPrivacySettings(): Promise<PrivacySettings> {
    return apiRequest("/users/me/privacy-settings", { method: "GET" }, PrivacySettingsSchema);
  },

  async updatePrivacySettings(settings: Partial<PrivacySettings>): Promise<PrivacySettings> {
    return apiRequest(
      "/users/me/privacy-settings",
      {
        method: "PUT",
        body: settings,
      },
      PrivacySettingsSchema
    );
  },

  async listDevices(): Promise<LinkedDevice[]> {
    try {
      return await apiRequest("/devices", { method: "GET" }, z.array(LinkedDeviceSchema));
    } catch {
      // Fallback to /auth/sessions
      const sessions = await apiRequest<Array<{ sessionId: string; deviceName?: string; platform?: string; lastActive?: string; isCurrent?: boolean }>>(
        "/auth/sessions",
        { method: "GET" }
      ).catch(() => []);
      return sessions.map((s) => ({
        deviceId: s.sessionId,
        deviceName: s.deviceName || "Web Session",
        platform: s.platform || "web",
        lastActive: s.lastActive ?? null,
        isCurrentDevice: s.isCurrent ?? false,
      }));
    }
  },

  async renameDevice(deviceId: string, name: string): Promise<void> {
    await apiRequest(`/devices/${encodeURIComponent(deviceId)}/name`, {
      method: "PUT",
      body: { name },
    }).catch(() => undefined);
  },

  async unlinkDevice(deviceId: string): Promise<void> {
    await apiRequest(`/devices/${encodeURIComponent(deviceId)}`, {
      method: "DELETE",
    }).catch(async () => {
      await apiRequest(`/auth/sessions/${encodeURIComponent(deviceId)}`, {
        method: "DELETE",
      });
    });
  },

  async initiateBackup(backupType = "FULL") {
    return apiRequest(
      "/backup/initiate",
      {
        method: "POST",
        body: { backupType },
      },
      BackupInitiateResponseSchema
    );
  },

  async getBackupStatus(backupId: string): Promise<BackupStatusResponse> {
    return apiRequest(
      `/backup/${encodeURIComponent(backupId)}/status`,
      { method: "GET" },
      BackupStatusResponseSchema
    );
  },

  async exportBackup(): Promise<string> {
    const token = useAuthStore.getState().accessToken;
    const res = await fetch(`${GATEWAY_BASE_URL}/backup/export`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error("Failed to export backup");
    return res.text();
  },

  async blockUser(userId: string) {
    return apiRequest(`/users/${encodeURIComponent(userId)}/block`, { method: "POST" });
  },

  async unblockUser(userId: string) {
    return apiRequest(`/users/${encodeURIComponent(userId)}/block`, { method: "DELETE" });
  },

  async getUserById(userId: string): Promise<UserProfile> {
    return apiRequest(`/users/${encodeURIComponent(userId)}`, { method: "GET" }, UserProfileSchema);
  },

  async getBlockStatus(userId: string): Promise<boolean> {
    try {
      const res = await apiRequest<{ blocked?: boolean }>(
        `/users/${encodeURIComponent(userId)}/block-status`,
        { method: "GET" }
      );
      return Boolean(res.blocked);
    } catch {
      return false;
    }
  },

  /**
   * GET /users/me/blocked (settings_repository.dart). The gateway sends only ids
   * (displayName/phone null), so names and photos are filled from GET /users/{id}.
   * Throws when the list itself can't be loaded.
   */
  async listBlockedUsers(opts: { resolveNames?: boolean } = {}): Promise<BlockedUser[]> {
    const res = await apiRequest<unknown>("/users/me/blocked", { method: "GET" });
    const rows = (Array.isArray(res) ? res : []) as Array<Record<string, unknown>>;
    const list: BlockedUser[] = rows
      .filter((r) => r && typeof r.userId === "string")
      .map((r) => ({
        userId: String(r.userId),
        displayName: typeof r.displayName === "string" && r.displayName.trim() ? r.displayName : undefined,
        phone: typeof r.phone === "string" ? r.phone : null,
        avatarThumbnailUrl: typeof r.avatarUrl === "string" ? r.avatarUrl : null,
        blockedAt: typeof r.blockedAt === "string" ? r.blockedAt : null,
      }));
    if (!opts.resolveNames) return list;
    return Promise.all(
      list.map(async (u) => {
        if (u.displayName) return u;
        try {
          const p = await userService.getUserById(u.userId);
          return {
            ...u,
            displayName: p.displayName?.trim() ? p.displayName : undefined,
            phone: u.phone ?? p.phone ?? null,
            avatarThumbnailUrl: u.avatarThumbnailUrl ?? p.avatarThumbnailUrl ?? p.avatarUrl ?? null,
          };
        } catch {
          return u;
        }
      })
    );
  },

  async getBlockedUsers(): Promise<BlockedUser[]> {
    try {
      return await userService.listBlockedUsers();
    } catch {
      return [];
    }
  },

  async getNotificationPreferences(): Promise<NotificationPreferences> {
    try {
      return await apiRequest(
        "/users/me/notification-preferences",
        { method: "GET" },
        NotificationPreferencesSchema
      );
    } catch {
      return { globalEnabled: true, messagePreview: true, sound: true, vibration: true };
    }
  },

  async updateNotificationPreferences(
    prefs: NotificationPreferences
  ): Promise<NotificationPreferences> {
    return apiRequest(
      "/users/me/notification-preferences",
      { method: "PUT", body: prefs },
      NotificationPreferencesSchema
    );
  },

  async restoreBackup(backupId?: string) {
    return apiRequest("/backup/restore", {
      method: "POST",
      body: { backupId: backupId ?? null },
    });
  },

  async requestDataExport() {
    return apiRequest<{ exportId?: string; status?: string }>("/users/me/data-export/request", {
      method: "POST",
    });
  },

  async deleteAccount(reason: string, password?: string) {
    return apiRequest("/users/me/account", {
      method: "DELETE",
      body: { reason, password: password ?? null },
    });
  },

  async getTwoFactorStatus(): Promise<{ enabled: boolean }> {
    try {
      return await apiRequest<{ enabled: boolean }>("/auth/two-factor/status", { method: "GET" });
    } catch {
      return { enabled: false };
    }
  },

  async enableTwoFactor(): Promise<{ secret?: string; qrUri?: string; backupCodes?: string[] }> {
    return apiRequest("/auth/two-factor/enable", { method: "POST", body: {} });
  },

  async confirmTwoFactor(code: string) {
    return apiRequest("/auth/two-factor/confirm", { method: "POST", body: { code } });
  },

  async disableTwoFactor(code: string) {
    return apiRequest("/auth/two-factor/disable", { method: "POST", body: { code } });
  },

  async getLegalLinks(locale = "en"): Promise<Array<{ docType: string; title: string; url?: string }>> {
    try {
      const res = await apiRequest<Array<{ docType: string; title: string; url?: string }>>(
        `/meta/legal-links?locale=${encodeURIComponent(locale)}`,
        { method: "GET" }
      );
      return Array.isArray(res) ? res : [];
    } catch {
      return [];
    }
  },

  async getLegalDocument(
    docType: string,
    locale = "en"
  ): Promise<{ title: string; content: string; version?: string } | null> {
    try {
      return await apiRequest(
        `/legal/${encodeURIComponent(docType)}?locale=${encodeURIComponent(locale)}`,
        { method: "GET" }
      );
    } catch {
      return null;
    }
  },
};

