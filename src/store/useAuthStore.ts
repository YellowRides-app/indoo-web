"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { UserProfile } from "@/types/api";
import { getOrCreateDeviceId } from "@/lib/utils";

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: UserProfile | null;
  deviceId: string;
  keepSignedIn: boolean;
  isHydrated: boolean;
  setTokens: (accessToken: string, refreshToken: string) => void;
  setUser: (user: UserProfile | null) => void;
  setKeepSignedIn: (keep: boolean) => void;
  setHydrated: (hydrated: boolean) => void;
  clearAuth: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      user: null,
      deviceId: typeof window !== "undefined" ? getOrCreateDeviceId() : "web-ssr",
      keepSignedIn: true,
      isHydrated: false,
      setTokens: (accessToken, refreshToken) =>
        set((state) => ({
          accessToken,
          refreshToken,
          deviceId: state.deviceId === "web-ssr" ? getOrCreateDeviceId() : state.deviceId,
        })),
      setUser: (user) => set({ user }),
      setKeepSignedIn: (keepSignedIn) => {
        if (typeof window !== "undefined") {
          try {
            if (!keepSignedIn) sessionStorage.setItem("indoochat-session-active", "1");
          } catch {}
        }
        set({ keepSignedIn });
      },
      setHydrated: (isHydrated) => set({ isHydrated }),
      clearAuth: () =>
        set({
          accessToken: null,
          refreshToken: null,
          user: null,
        }),
    }),
    {
      name: "indoochat-auth-storage",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        user: state.user,
        deviceId: state.deviceId,
        keepSignedIn: state.keepSignedIn,
      }),
      onRehydrateStorage: () => (state) => {
        if (state && state.keepSignedIn === false && typeof window !== "undefined") {
          try {
            if (!sessionStorage.getItem("indoochat-session-active")) {
              state.clearAuth();
            }
          } catch {}
        }
        state?.setHydrated(true);
      },
    }
  )
);

