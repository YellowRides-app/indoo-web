"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { AppNavRail } from "@/components/navigation/AppNavRail";
import { useNavBadges } from "@/components/navigation/useNavBadges";
import { ChatSidebar } from "@/components/sidebar/ChatSidebar";
import { CallsPanel, StatusPanel } from "@/components/sidebar/NavSidePanels";
import { CommunitiesPanel } from "@/components/community/CommunitiesPanel";
import { CommunityScreen } from "@/components/community/CommunityScreen";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { OfficialChat } from "@/components/official/OfficialChat";
import { OFFICIAL_ACCOUNT_ID } from "@/services/officialService";
import { WelcomeScreen } from "@/components/chat/WelcomeScreen";
import { AppLoading } from "@/components/common/AppLoading";
import { NewChatModal } from "@/components/chat/NewChatModal";
import { BroadcastListsModal } from "@/components/chat/BroadcastListsModal";
import { StarredMessagesModal } from "@/components/chat/StarredMessagesModal";
import { GlobalSearchModal } from "@/components/chat/GlobalSearchModal";
import { CallModal } from "@/components/calls/CallModal";
import { GroupCallScreen } from "@/components/calls/GroupCallScreen";
import { SettingsDrawer } from "@/components/settings/SettingsDrawer";
import { YouPanel, YouPreferencesPane } from "@/components/sidebar/YouPanel";
import { cn } from "@/lib/utils";

export default function ChatPage() {
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const activeChatId = useChatStore((s) => s.activeChatId);
  const activeNavTab = useChatStore((s) => s.activeNavTab);
  // On phones (<600px) the list shows first; a section opens full screen.
  const toast = useChatStore((s) => s.toast);
  const hasCallOverlay = useChatStore((s) => Boolean(s.activeCall) && !s.callMinimized);
  const activeCommunityId = useChatStore((s) => s.activeCommunityId);
  const showCommunity = activeNavTab === "community" && !!activeCommunityId && !activeChatId;
  const showSettingsPane = useChatStore((s) => s.settingsPaneOpen);
  const hydrateTranslationPrefs = useChatStore((s) => s.hydrateTranslationPrefs);

  useEffect(() => {
    hydrateTranslationPrefs();
  }, [hydrateTranslationPrefs]);

  useNavBadges();

  // Web shortcuts (Spec §19): Ctrl/Cmd+K search, Ctrl/Cmd+N new chat (Esc is handled by each panel).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const st = useChatStore.getState();
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        st.setGlobalSearchModalOpen(true);
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        st.setNewChatModalOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Esc closes the open chat / community (Spec §19), but only when nothing else used it:
  // dialogs, menus, the full-screen pickers, and the chat's own selection/search/info
  // panes handle Esc first. We snapshot the right pane before the event and close only
  // if it did not change.
  useEffect(() => {
    const onKeyCapture = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const st = useChatStore.getState();
      if (!st.activeChatId && !st.activeCommunityId) return;
      if (st.newChatModalOpen || st.broadcastModalOpen || st.globalSearchModalOpen) return;
      if (document.querySelector('[role="dialog"], [role="menu"], [role="alertdialog"], [data-radix-popper-content-wrapper]')) return;
      const main = document.querySelector("main");
      const before = main?.innerHTML ?? "";
      const chatId = st.activeChatId;
      const communityId = st.activeCommunityId;
      window.setTimeout(() => {
        if (e.defaultPrevented) return;
        const now = useChatStore.getState();
        if ((document.querySelector("main")?.innerHTML ?? "") !== before) return;
        if (chatId && now.activeChatId === chatId) now.setActiveChatId(null);
        else if (!chatId && communityId && now.activeCommunityId === communityId) now.setActiveCommunityId(null);
      }, 0);
    };
    window.addEventListener("keydown", onKeyCapture, true);
    return () => window.removeEventListener("keydown", onKeyCapture, true);
  }, []);

  useEffect(() => {
    if (!isHydrated) return;
    if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
      const dev = new URLSearchParams(window.location.search).get("dev");
      if (dev === "dummy" || dev === "mahi") {
        router.replace(`/login?dev=${encodeURIComponent(dev)}`);
        return;
      }
    }
    if (!accessToken) {
      router.replace("/login");
    }
  }, [isHydrated, accessToken, router]);

  // Keep authenticated users on /chat if they press browser Back/Forward or swipe back
  // so they never jump onto the /login QR scanner page and back to /chat.
  useEffect(() => {
    if (!isHydrated || !accessToken || typeof window === "undefined") return;
    if (!window.history.state?.indooChatStay) {
      window.history.pushState({ indooChatStay: true }, "", "/chat");
    }
    const onPopState = () => {
      if (!useAuthStore.getState().accessToken) return;
      window.history.pushState({ indooChatStay: true }, "", "/chat");
    };
    const onPageShow = () => {
      if (!useAuthStore.getState().accessToken) router.replace("/login");
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [isHydrated, accessToken, router]);

  if (!isHydrated || !accessToken) {
    return <AppLoading />;
  }

  return (
    <div className="flex h-dvh w-full flex-col min-[600px]:flex-row overflow-hidden overscroll-x-none bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* Desktop/Tablet >= 600px: left NavigationRail renders on left; on < 600px bottom nav renders at bottom when no active chat */}
      <div className="hidden min-[600px]:block h-full shrink-0">
        <AppNavRail />
      </div>

      {/* Left Panel (Chats / Updates / Community / Calls): full mobile, compact tablet, wide desktop */}
      <div
        className={cn(
          "min-h-0 flex-1 min-[600px]:flex-none min-[600px]:h-full min-[600px]:w-[276px] sm:w-[296px] md:w-[324px] lg:w-[360px] xl:w-[380px] shrink-0",
          activeChatId || showCommunity || (activeNavTab === "settings" && showSettingsPane) ? "hidden min-[600px]:block" : "block"
        )}
      >
        {activeNavTab === "status" ? (
          <StatusPanel />
        ) : activeNavTab === "community" ? (
          <CommunitiesPanel />
        ) : activeNavTab === "calls" ? (
          <CallsPanel />
        ) : activeNavTab === "settings" ? (
          <YouPanel />
        ) : (
          <ChatSidebar />
        )}
      </div>

      {/* Mobile < 600px bottom nav bar when chat list is showing */}
      {/* Pushed screens (settings, a community) cover the bottom nav, as on the phone. */}
      {!activeChatId && !showCommunity && !(activeNavTab === "settings" && showSettingsPane) && (
        <div className="block min-[600px]:hidden shrink-0">
          <AppNavRail />
        </div>
      )}

      {/* Right Chat Panel (flex) */}
      <main
        className={cn(
          "min-h-0 h-full flex-1 min-w-0",
          activeChatId || showCommunity || (activeNavTab === "settings" && showSettingsPane) ? "block" : "hidden min-[600px]:block"
        )}
      >
        {activeNavTab === "settings" ? (
          showSettingsPane ? <SettingsDrawer embedded /> : <YouPreferencesPane />
        ) : showCommunity ? (
          <CommunityScreen key={activeCommunityId!} communityId={activeCommunityId!} />
        ) : activeChatId === OFFICIAL_ACCOUNT_ID ? (
          <OfficialChat />
        ) : activeChatId ? (
          <ChatWindow chatId={activeChatId} />
        ) : (
          <WelcomeScreen />
        )}
      </main>

      <NewChatModal />
      <BroadcastListsModal />
      <StarredMessagesModal />
      <GlobalSearchModal />
      <CallModal />
      <GroupCallScreen />
      {toast && (
        <div
          role="status"
          className={cn(
            "fixed left-1/2 z-[110] max-w-[calc(100vw-24px)] -translate-x-1/2 truncate rounded-[24px] bg-[var(--text-primary)] px-4 py-2.5 text-center text-[13px] sm:text-[14px] text-[var(--bg-primary)] shadow-[var(--shadow-modal)]",
            hasCallOverlay ? "top-16" : "bottom-6"
          )}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
