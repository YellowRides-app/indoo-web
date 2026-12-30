"use client";

import { useEffect, useMemo, useState } from "react";
import { useChatStore, type SettingsTab } from "@/store/useChatStore";
import { AlertsScreen } from "./AlertsScreen";
import { AppLanguageScreen } from "./AppLanguageScreen";
import { useChatTheme } from "./chatTheme";
import { ConversationExperienceScreen } from "./ConversationExperienceScreen";
import { ChatBackupScreen, DataSyncScreen, ManageStorageScreen } from "./DataSyncScreen";
import { IntelligenceScreen, TranslationLanguagesScreen } from "./IntelligenceScreen";
import { useDevicePrefs } from "./prefs";
import { ProfileEditScreen } from "./ProfileEditScreen";
import { AccountSafetyScreen, BlockedContactsScreen, DeleteAccountScreen, PrivacyAudienceScreen, SecurityScreen } from "./SecurityScreen";
import { SubscriptionScreen } from "./SubscriptionScreen";
import { HelpCenterScreen, SupportScreen } from "./SupportScreen";
import { SettingsNavContext, type SubScreen } from "./ui";

/** Root screen of each You-tab row (the route profile_view_screen.dart pushes). */
function RootScreen({ tab }: { tab: SettingsTab }) {
  switch (tab) {
    case "profile":
      return <ProfileEditScreen />; // /profile-edit
    case "intelligence":
      return <IntelligenceScreen />; // /settings/intelligence
    case "theme":
      return <ConversationExperienceScreen />; // /chat-settings
    case "alerts":
      return <AlertsScreen />; // /settings/alerts
    case "subscription":
      return <SubscriptionScreen />; // /subscription
    case "language":
      return <AppLanguageScreen />; // /language-settings
    case "privacy":
    case "security":
      return <SecurityScreen />; // /settings/security
    case "backup":
      return <DataSyncScreen />; // /settings/data
    case "support":
      return <SupportScreen />; // /settings/support
    default:
      return <ProfileEditScreen />;
  }
}

/** Screens pushed from inside a section. */
function PushedScreen({ screen }: { screen: SubScreen }) {
  switch (screen) {
    case "translation-languages":
      return <TranslationLanguagesScreen />; // /translation-languages
    case "blocked":
      return <BlockedContactsScreen />; // /settings/blocked
    case "account-safety":
      return <AccountSafetyScreen />; // /settings/account-safety
    case "storage":
      return <ManageStorageScreen />; // /settings/storage
    case "backup":
      return <ChatBackupScreen />; // /settings/backup
    case "subscription":
      return <SubscriptionScreen />; // /subscription
    case "help-center":
      return <HelpCenterScreen />; // /settings/help
    case "faq":
      return <HelpCenterScreen faqOnly />; // /settings/help?section=faq
    case "delete-account":
      return <DeleteAccountScreen />; // /settings/delete-account
    case "privacy-lastSeen":
      return <PrivacyAudienceScreen topic="lastSeen" />;
    case "privacy-photo":
      return <PrivacyAudienceScreen topic="photo" />;
    case "privacy-about":
      return <PrivacyAudienceScreen topic="about" />;
    case "privacy-status":
      return <PrivacyAudienceScreen topic="status" />;
    default:
      return null;
  }
}

function SectionStack({ tab }: { tab: SettingsTab }) {
  const closeSettingsDrawer = useChatStore((s) => s.closeSettingsDrawer);
  const [stack, setStack] = useState<SubScreen[]>([]);
  const top = stack[stack.length - 1];

  useEffect(() => {
    const resetStack = () => setStack([]);
    const pushSub = (ev: Event) => {
      const sub = (ev as CustomEvent<SubScreen>).detail;
      if (sub) setStack([sub]);
    };
    window.addEventListener("indoo:open-profile-editor", resetStack);
    window.addEventListener("indoo:push-settings-sub", pushSub);
    return () => {
      window.removeEventListener("indoo:open-profile-editor", resetStack);
      window.removeEventListener("indoo:push-settings-sub", pushSub);
    };
  }, []);

  const nav = useMemo(
    () => ({
      push: (s: SubScreen) => setStack((cur) => [...cur, s]),
      pop: () => setStack((cur) => cur.slice(0, -1)),
      close: closeSettingsDrawer,
    }),
    [closeSettingsDrawer]
  );

  return (
    <div className="relative h-full w-full">
      {/* The root stays mounted under pushed screens so it keeps its state, as on the phone. */}
      <div className={top ? "hidden" : "h-full w-full"}>
        <SettingsNavContext.Provider value={{ ...nav, isRoot: true }}>
          <RootScreen tab={tab} />
        </SettingsNavContext.Provider>
      </div>
      {stack.map((s, i) => (
        <div key={`${s}-${i}`} className={i === stack.length - 1 ? "absolute inset-0" : "hidden"}>
          <SettingsNavContext.Provider value={{ ...nav, isRoot: false }}>
            <PushedScreen screen={s} />
          </SettingsNavContext.Provider>
        </div>
      ))}
    </div>
  );
}

/**
 * Right-hand pane of the You tab: renders the screen for `settingsTab`
 * (phone: the route each You row pushes) and the screens nested inside it.
 * Full screen below 600px, beside the You list from 600px up.
 */
export function SettingsDrawer({ embedded = false }: { embedded?: boolean } = {}) {
  const tab = useChatStore((s) => s.settingsTab);
  const drawerOpen = useChatStore((s) => s.settingsDrawerOpen);
  const paneOpen = useChatStore((s) => s.settingsPaneOpen);
  const closeSettingsDrawer = useChatStore((s) => s.closeSettingsDrawer);
  const hydratePrefs = useDevicePrefs((s) => s.hydrate);
  const hydrateChatTheme = useChatTheme((s) => s.hydrate);

  useEffect(() => {
    hydratePrefs();
    hydrateChatTheme();
  }, [hydratePrefs, hydrateChatTheme]);

  if (!embedded && !drawerOpen) return null;

  const body = <SectionStack key={`${tab}-${paneOpen}`} tab={tab} />;
  if (embedded) return <div className="h-full w-full bg-[var(--bg-primary)]">{body}</div>;
  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/60" onClick={closeSettingsDrawer} />
      <aside className="fixed left-0 top-0 z-50 h-dvh w-full max-w-full border-r border-[var(--appbar-border)] bg-[var(--bg-primary)] shadow-[var(--shadow-modal)] sm:max-w-md">
        {body}
      </aside>
    </>
  );
}
