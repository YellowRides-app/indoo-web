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
import { NewChatModal } from "@/components/chat/NewChatModal";
import { StarredMessagesModal } from "@/components/chat/StarredMessagesModal";
import { GlobalSearchModal } from "@/components/chat/GlobalSearchModal";
import { CallModal } from "@/components/calls/CallModal";
import { GroupCallScreen } from "@/components/calls/GroupCallScreen";
import { SettingsDrawer } from "@/components/settings/SettingsDrawer";
import { YouPanel, YouPreferencesPane } from "@/components/sidebar/YouPanel";
import { AppLockGate } from "@/components/common/AppLockGate";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

export default function ChatPage() {
  const t = useT();
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const activeChatId = useChatStore((s) => s.activeChatId);
  const activeNavTab = useChatStore((s) => s.activeNavTab);
  // On phones (<600px) the list shows first; a section opens full screen.
  const toast = useChatStore((s) => s.toast);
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
      if (st.newChatModalOpen || st.globalSearchModalOpen) return;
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
    if (isHydrated && !accessToken) {
      router.replace("/login");
    }
  }, [isHydrated, accessToken, router]);

  if (!isHydrated || !accessToken) {
    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-[var(--bg-primary)] text-[var(--text-secondary)]">
        <div className="flex flex-col items-center gap-3">
          <img src="/Indoochat.svg" alt="IndooChat" className="h-12 w-12 animate-pulse object-contain" />
          <p className="text-[14px]">{t("web_loading_workspace", undefined, "Loading IndooChat workspace...")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-screen flex-col min-[600px]:flex-row overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* Desktop/Tablet >= 600px: left NavigationRail renders on left; on < 600px bottom nav renders at bottom when no active chat */}
      <div className="hidden min-[600px]:block h-full shrink-0">
        <AppNavRail />
      </div>

      {/* Left Panel (Chats / Updates / Community / Calls): 300px (>=600), 320px (>=768), 380px (>=1024) */}
      <div
        className={cn(
          "min-h-0 flex-1 min-[600px]:flex-none min-[600px]:h-full min-[600px]:w-[300px] md:w-[320px] lg:w-[380px] shrink-0",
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
      <StarredMessagesModal />
      <GlobalSearchModal />
      <CallModal />
      <GroupCallScreen />
      <AppLockGate />
      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-[70] -translate-x-1/2 rounded-[24px] bg-[var(--text-primary)] px-4 py-2.5 text-[14px] text-[var(--bg-primary)] shadow-[var(--shadow-modal)]"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
