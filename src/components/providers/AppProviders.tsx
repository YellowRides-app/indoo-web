"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Tooltip from "@radix-ui/react-tooltip";
import { useLiveQuery } from "dexie-react-hooks";
import { Workbox } from "workbox-window";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatTheme } from "@/components/settings/chatTheme";
import { useChatStore } from "@/store/useChatStore";
import { useThemeStore } from "@/store/useThemeStore";
import { indooDb } from "@/db/indooDb";
import { wsClient } from "@/services/wsClient";
import { authService, ensureCacheOwner } from "@/services/authService";
import { isDevLocalSession } from "@/services/apiClient";
import { chatService } from "@/services/chatService";
import { userService } from "@/services/userService";
import { signalService } from "@/services/signal/signalService";
import { useDevRelaySync } from "@/services/devRelaySync";
import { TermsDialog } from "@/components/safety/TermsDialog";
import { NotificationPrompt } from "@/components/settings/NotificationPrompt";

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  const accessToken = useAuthStore((s) => s.accessToken);
  const userId = useAuthStore((s) => s.user?.userId);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  useDevRelaySync(isHydrated && Boolean(accessToken));
  const hydrateTheme = useThemeStore((s) => s.hydrateTheme);
  const hydrateTranslationPrefs = useChatStore((s) => s.hydrateTranslationPrefs);
  const sessionReplacedNotice = useChatStore((s) => s.sessionReplacedNotice);
  const setSessionReplacedNotice = useChatStore((s) => s.setSessionReplacedNotice);

  const chats = useLiveQuery(() => indooDb.chats.toArray(), [], []);
  const totalUnread = useMemo(
    () => (chats ?? []).reduce((acc, c) => acc + (c.unreadCount || 0), 0),
    [chats]
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = totalUnread > 0 ? `(${totalUnread > 99 ? "99+" : totalUnread}) IndooChat` : "IndooChat Web";
  }, [totalUnread]);

  // Hydrate persisted light/dark theme + i18n/translation prefs
  useEffect(() => {
    hydrateTheme();
    hydrateTranslationPrefs();
    // Phone's chat theme (bubble colour, wallpaper) applies from startup.
    useChatTheme.getState().hydrate();
  }, [hydrateTheme, hydrateTranslationPrefs]);

  // One account per browser, like the phone: when another tab logs in, logs out or
  // refreshes the token, follow it. Otherwise an older tab writes its own account's
  // tokens back to localStorage and this tab silently becomes that account on reload.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const subOf = (token: string | null | undefined): string | null => {
      try {
        const part = (token || "").split(".")[1];
        if (!part) return null;
        const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
        return typeof json.sub === "string" ? json.sub : null;
      } catch {
        return null;
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key !== "indoochat-auth-storage") return;
      let next: { accessToken?: string | null } = {};
      try {
        next = JSON.parse(e.newValue || "{}")?.state ?? {};
      } catch {}
      const mine = subOf(useAuthStore.getState().accessToken);
      const theirs = subOf(next.accessToken);
      if (mine && theirs && mine !== theirs) {
        // Another tab switched account: show the same here.
        window.location.reload();
        return;
      }
      if (mine && !next.accessToken) {
        useAuthStore.getState().clearAuth();
        return;
      }
      // Same account, new tokens (a refresh in the other tab): pick them up so
      // this tab never reuses the old refresh token.
      void useAuthStore.persist.rehydrate();
    };
    window.addEventListener("storage", onStorage);
    // The saved profile must belong to the saved token; if not, reload it from the server.
    const st = useAuthStore.getState();
    const tokenUser = subOf(st.accessToken);
    if (tokenUser && st.user?.userId && st.user.userId !== tokenUser) {
      st.setUser(null);
      void authService.hydrateCurrentUser();
    }
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Register Workbox Service Worker (production only; in dev, unregister any stale SW so HMR/bundles stay fresh)
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => undefined);
      return;
    }
    const wb = new Workbox("/sw.js");
    wb.register().catch((err) => console.debug("SW registration skipped:", err));
  }, []);

  // Hydrate current user, connect WebSocket, sync Dexie chats & upload E2EE keys
  useEffect(() => {
    if (!isHydrated) return;

    if (!accessToken) {
      wsClient.disconnect();
      return;
    }

    let cancelled = false;
    (async () => {
      if (isDevLocalSession()) {
        await Promise.all([
          chatService.ensureDefaultStickers(),
          userService.getMe().catch(() => undefined),
        ]);
        return;
      }
      if (!userId) {
        await authService.hydrateCurrentUser();
      }
      if (cancelled) return;
      wsClient.connect();
      const ownerId = useAuthStore.getState().user?.userId;
      if (ownerId) await ensureCacheOwner(ownerId);
      await Promise.all([chatService.ensureDefaultStickers(), chatService.syncChats()]);
      const uid = useAuthStore.getState().user?.userId;
      if (uid) {
        // A linked web uses Signal only (its own device keys). The old WebCrypto
        // bundle must never be uploaded as the account's primary keys.
        // Signal keys are only for a QR-linked web. The old WebCrypto (P-256) bundle
        // was never Signal-compatible and must not be uploaded as account keys.
        if (signalService.isActive()) {
          await signalService.init();
        }
      }
    })();

    const handleOnline = () => {
      if (isDevLocalSession()) return;
      wsClient.connect();
      chatService.flushOutbox().catch(() => undefined);
    };
    const handleFocusSync = () => {
      if (!isDevLocalSession() || document.visibilityState === "hidden") return;
      void userService.getMe().catch(() => undefined);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("focus", handleFocusSync);
    document.addEventListener("visibilitychange", handleFocusSync);

    return () => {
      cancelled = true;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("focus", handleFocusSync);
      document.removeEventListener("visibilitychange", handleFocusSync);
    };
  }, [accessToken, userId, isHydrated]);

  return (
    <QueryClientProvider client={queryClient}>
      <Tooltip.Provider delayDuration={250}>
        {children}

        {sessionReplacedNotice && (
          <div className="fixed bottom-4 right-4 z-[120] flex items-center gap-3 rounded-[16px] border border-[#FF3B30]/30 bg-[var(--bg-secondary)] px-4 py-3 text-[13px] text-[var(--text-primary)] shadow-[var(--shadow-modal)]">
            <span>{sessionReplacedNotice}</span>
            <button
              type="button"
              onClick={() => setSessionReplacedNotice(null)}
              className="font-semibold text-[var(--primary)]"
            >
              Dismiss
            </button>
          </div>
        )}

        <TermsDialog />
        <NotificationPrompt />
      </Tooltip.Provider>
    </QueryClientProvider>
  );
}

