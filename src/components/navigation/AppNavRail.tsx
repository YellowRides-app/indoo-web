"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Call, Messages2, People, StatusUp, User } from "iconsax-react";
import { indooDb } from "@/db/indooDb";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore, type NavTab } from "@/store/useChatStore";
import { Avatar } from "@/components/common/Avatar";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

interface NavItem {
  id: NavTab;
  labelKey: string;
  fallback: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: "chats", labelKey: "home_chats", fallback: "Chats" },
  { id: "status", labelKey: "updates_screen_title", fallback: "Updates" },
  { id: "community", labelKey: "community_tab_title", fallback: "Communities" },
  { id: "calls", labelKey: "calls_screen_title", fallback: "Calls" },
  { id: "settings", labelKey: "common_you", fallback: "You" },
];

function renderNavIcon(id: NavTab, active: boolean) {
  const variant = active ? "Bold" : "Linear";
  const color = active ? "var(--nav-active)" : "var(--nav-inactive)";
  switch (id) {
    case "chats":
      return <Messages2 size={24} variant={variant} color={color} />;
    case "status":
      return <StatusUp size={24} variant={variant} color={color} />;
    case "community":
      return <People size={24} variant={variant} color={color} />;
    case "calls":
      return <Call size={24} variant={variant} color={color} />;
    case "settings":
      return <User size={24} variant={variant} color={color} />;
  }
}

export function AppNavRail() {
  const t = useT();
  const user = useAuthStore((s) => s.user);
  const activeNavTab = useChatStore((s) => s.activeNavTab);
  const setActiveNavTab = useChatStore((s) => s.setActiveNavTab);
  const openSettingsDrawer = useChatStore((s) => s.openSettingsDrawer);
  const unviewedStatusCount = useChatStore((s) => s.unviewedStatusCount);
  const missedCallBadgeCount = useChatStore((s) => s.missedCallBadgeCount);

  const chats = useLiveQuery(() => indooDb.chats.toArray(), [], []);
  const totalUnread = useMemo(
    () => (chats ?? []).reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [chats]
  );

  const fmtBadge = (n: number) => (n > 99 ? "99+" : n > 0 ? String(n) : null);
  const badgeFor = (id: NavTab) => {
    if (id === "chats") return fmtBadge(totalUnread);
    if (id === "status") return fmtBadge(unviewedStatusCount);
    if (id === "calls") return fmtBadge(missedCallBadgeCount);
    return null;
  };

  const handleSelect = (id: NavTab) => {
    setActiveNavTab(id);
  };

  return (
    <>
      {/* Desktop / Tablet >= 600px: 72px NavigationRail */}
      <nav
        aria-label={t("web_primary_navigation", undefined, "Primary navigation")}
        className="hidden min-[600px]:flex h-full w-[72px] shrink-0 flex-col items-center justify-between overflow-y-auto no-scrollbar border-r border-[var(--appbar-border)] bg-[var(--nav-bg)] py-3 select-none"
      >
        <div className="flex flex-col items-center gap-4">
          <button
            type="button"
            onClick={() => setActiveNavTab("chats")}
            className="indoo-pressable flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-secondary)] shadow-xs"
            title="IndooChat"
          >
            <img src="/logo.png" alt="IndooChat" className="h-8 w-8 rounded-[9px] object-cover" />
          </button>

          <div className="mt-1 flex flex-col items-center gap-2">
            {NAV_ITEMS.map((item) => {
              const active = activeNavTab === item.id;
              const label = t(item.labelKey, undefined, item.fallback);
              const badge = badgeFor(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  className="indoo-pressable group flex w-[64px] flex-col items-center gap-[3px] py-1 focus:outline-none"
                  title={label}
                  aria-label={badge ? `${label}, ${badge}` : label}
                  aria-current={active ? "page" : undefined}
                >
                  <div
                    className={cn(
                      "relative flex items-center justify-center rounded-full px-4 py-1 transition-colors",
                      active
                        ? "bg-[color-mix(in_srgb,var(--primary)_12%,transparent)]"
                        : "group-hover:bg-[var(--chatlist-active)]"
                    )}
                  >
                    {renderNavIcon(item.id, active)}
                    {badge && (
                      <span className="absolute -right-0.5 -top-0.5 flex min-w-[18px] items-center justify-center rounded-full bg-[var(--nav-badge-bg)] px-1 py-[1px] text-[10px] font-semibold leading-none text-[var(--nav-badge-text)]">
                        {badge}
                      </span>
                    )}
                  </div>
                  {active && (
                    <span className="max-w-[64px] truncate text-[10.5px] font-semibold leading-[1.2] text-[var(--nav-active)]">
                      {label}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col items-center gap-3">
          <ThemeToggle variant="icon" />
          <button
            type="button"
            onClick={() => openSettingsDrawer("profile")}
            className="indoo-pressable rounded-full focus:outline-none"
            title={t("account_account_settings")}
          >
            <Avatar
              name={user?.displayName || "Me"}
              src={user?.avatarUrl}
              size="sm"
              isOnline={true}
              ringColor="var(--nav-bg)"
            />
          </button>
        </div>
      </nav>

      {/* Mobile < 600px: 56px Bottom Navigation Bar with Safe Area */}
      <nav
        aria-label={t("web_mobile_navigation", undefined, "Mobile navigation")}
        className="flex min-[600px]:hidden min-h-[56px] w-full shrink-0 items-center justify-around border-t border-[var(--appbar-border)] bg-[var(--nav-bg)] px-1 pb-[env(safe-area-inset-bottom)] select-none"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeNavTab === item.id;
          const label = t(item.labelKey, undefined, item.fallback);
          const badge = badgeFor(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              aria-label={badge ? `${label}, ${badge}` : label}
              aria-current={active ? "page" : undefined}
              className="indoo-pressable flex flex-1 min-w-0 flex-col items-center justify-center gap-[3px] py-1.5"
            >
              <div
                className={cn(
                  "relative flex items-center justify-center rounded-full px-4 py-1 transition-colors",
                  active && "bg-[color-mix(in_srgb,var(--primary)_12%,transparent)]"
                )}
              >
                {renderNavIcon(item.id, active)}
                {badge && (
                  <span className="absolute -right-0.5 -top-0.5 flex min-w-[18px] items-center justify-center rounded-full bg-[var(--nav-badge-bg)] px-1 py-[1px] text-[10px] font-semibold leading-none text-[var(--nav-badge-text)]">
                    {badge}
                  </span>
                )}
              </div>
              <span
                className={cn(
                  "max-w-full truncate text-[10.5px] leading-[1.2]",
                  active
                    ? "font-semibold text-[var(--nav-active)]"
                    : "font-medium text-[var(--nav-inactive)]"
                )}
              >
                {label}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
