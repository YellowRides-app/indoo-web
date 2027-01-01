"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight3,
  CloudChange,
  Crown,
  Edit2,
  Global,
  Logout,
  Mask,
  Message2,
  MessageQuestion,
  NotificationBing,
  ScanBarcode,
  Setting2,
  Share,
  ShieldTick,
} from "iconsax-react";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore, type SettingsTab } from "@/store/useChatStore";
import { authService } from "@/services/authService";
import { apiRequest, isDevLocalSession } from "@/services/apiClient";
import { getDevSubscription } from "@/services/devLocalData";
import { Avatar } from "@/components/common/Avatar";
import { DpViewerModal } from "@/components/common/DpViewerModal";
import { ProfileQrDialog } from "@/components/settings/ProfileQrDialog";
import { requestEditProfile } from "@/components/settings/ProfileEditScreen";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** GET /api/v1/subscription (same shape the phone reads). */
interface SubscriptionStatus {
  active: boolean;
  charLimit: number;
  charsUsed: number;
  periodEnd?: string | null;
  available?: boolean;
  price?: string | null;
  currency?: string | null;
}

/** "+918929071632" → "+91 89290 71632" (Indian numbers, as the phone shows them). */
function formatPhone(raw?: string | null): string {
  const v = (raw || "").trim();
  const m = /^\+?91(\d{5})(\d{5})$/.exec(v.replace(/\s+/g, ""));
  return m ? `+91 ${m[1]} ${m[2]}` : v;
}

function compact(n: number): string {
  const one = (v: number, unit: number, suffix: string) => {
    const tenths = Math.floor((v * 10) / unit);
    return (tenths % 10 === 0 || tenths >= 1000 ? `${Math.floor(tenths / 10)}` : `${Math.floor(tenths / 10)}.${tenths % 10}`) + suffix;
  };
  if (n >= 1_000_000) return one(n, 1_000_000, "M");
  if (n >= 1000) return one(n, 1000, "k");
  return String(n);
}

interface Item {
  tab?: SettingsTab;
  icon: React.ComponentType<{ size?: number; color?: string; variant?: "Linear" | "Bold" }>;
  titleKey: string;
  titleFallback: string;
  subKey: string;
  subFallback: string;
  onClick?: () => void;
}

/**
 * The phone's "You" tab (profile_view_screen.dart): profile card, grouped
 * settings rows, Sign Out and the "built with precision by" footer. Each row
 * opens its section in the right-hand pane.
 */
export function YouPanel() {
  const t = useT();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const settingsTab = useChatStore((s) => s.settingsTab);
  const openSettingsDrawer = useChatStore((s) => s.openSettingsDrawer);
  const showToast = useChatStore((s) => s.showToast);
  const [plan, setPlan] = useState<SubscriptionStatus | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const [dpOpen, setDpOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const appLang = useChatStore((s) => s.appLang);
  const myAvatar = user?.avatarUrl || user?.avatarThumbnailUrl;
  const myDisplayName = user?.displayName || t("common_user_name", undefined, "User");

  // Like the phone (refreshCurrentUser on open): pick up name/phone changes.
  useEffect(() => {
    if (isDevLocalSession()) return;
    void authService.hydrateCurrentUser();
  }, []);

  useEffect(() => {
    if (isDevLocalSession()) {
      setPlan(getDevSubscription());
      return;
    }
    apiRequest<SubscriptionStatus>("/api/v1/subscription", { method: "GET" })
      .then((p) => setPlan(p ?? null))
      .catch(() => setPlan(null));
  }, []);

  const remaining = plan ? Math.max(0, plan.charLimit - plan.charsUsed) : 0;
  const daysLeft = plan?.periodEnd
    ? Math.max(0, Math.ceil((new Date(plan.periodEnd).getTime() - Date.now()) / 86_400_000))
    : null;

  const shareInvite = async () => {
    const text = t("invite_share_message", { url: "https://indoochat.com" });
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        showToast?.(t("common_copied", undefined, "Copied"));
      }
    } catch {
      // user dismissed the share sheet
    }
  };

  const primary: Item[] = [
    { tab: "intelligence", icon: Mask, titleKey: "profile_translation", titleFallback: "Language Intelligence", subKey: "profile_translation_subtitle", subFallback: "" },
    { tab: "theme", icon: Message2, titleKey: "profile_chats", titleFallback: "Conversation Experience", subKey: "profile_chats_subtitle", subFallback: "" },
    { tab: "alerts", icon: NotificationBing, titleKey: "profile_notifications", titleFallback: "Alerts & Pulse", subKey: "profile_notifications_subtitle", subFallback: "" },
    { tab: "subscription", icon: Crown, titleKey: "profile_translation_plan", titleFallback: "Translation plan", subKey: "profile_plan_monthly_chars", subFallback: "" },
    { tab: "language", icon: Global, titleKey: "onboarding_app_language", titleFallback: "App Language", subKey: "profile_app_language_subtitle", subFallback: "" },
  ];
  const security: Item[] = [
    { tab: "security", icon: ShieldTick, titleKey: "profile_privacy", titleFallback: "Security & Shield", subKey: "profile_privacy_subtitle", subFallback: "" },
    { tab: "backup", icon: CloudChange, titleKey: "profile_storage", titleFallback: "Data & Cloud Sync", subKey: "profile_storage_subtitle", subFallback: "" },
  ];
  const secondary: Item[] = [
    { tab: "support", icon: MessageQuestion, titleKey: "profile_help", titleFallback: "Support & Knowledge", subKey: "profile_help_subtitle", subFallback: "" },
    { icon: ScanBarcode, titleKey: "qr_share_profile", titleFallback: "Share Profile", subKey: "qr_share_profile_desc", subFallback: "Your QR code and a link to message you", onClick: () => setQrOpen(true) },
    { icon: Share, titleKey: "profile_invite", titleFallback: "Spread IndooChat", subKey: "invite_subtitle", subFallback: "", onClick: shareInvite },
  ];

  const renderGroup = (items: Item[]) => (
    <div className="mx-4 my-2 overflow-hidden rounded-[24px] bg-[color-mix(in_srgb,var(--bg-secondary)_35%,transparent)]">
      {items.map((it) => {
        const Icon = it.icon;
        const selected = !!it.tab && settingsTab === it.tab;
        return (
          <button
            key={it.titleKey}
            type="button"
            onClick={() => (it.onClick ? it.onClick() : it.tab && openSettingsDrawer(it.tab))}
            className={cn(
              "indoo-pressable flex w-full items-center gap-4 px-4 py-4 text-start transition-colors hover:bg-[var(--chatlist-active)]",
              selected && "bg-[var(--chatlist-active)]"
            )}
          >
            <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]">
              <Icon size={20} color="color-mix(in srgb, var(--text-primary) 80%, transparent)" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-bold text-[var(--text-primary)]">
                {t(it.titleKey, undefined, it.titleFallback)}
              </span>
              <span className="mt-0.5 block truncate text-[14px] text-[color-mix(in_srgb,var(--text-secondary)_70%,transparent)]">
                {t(it.subKey, undefined, it.subFallback)}
              </span>
            </span>
            <ArrowRight3 size={14} color="color-mix(in srgb, var(--text-tertiary) 30%, transparent)" className="rtl:rotate-180" />
          </button>
        );
      })}
    </div>
  );

  // _LanguageToggle: current app language, opens App Language.
  const langToggle = (
    <button
      type="button"
      onClick={() => openSettingsDrawer("language")}
      className="indoo-pressable rounded-[10px] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] px-3.5 py-2 text-[13px] font-bold text-[var(--primary)]"
    >
      {(appLang || "en").split(/[-_]/)[0].toUpperCase()}
    </button>
  );

  // _TranslatedStat: "—  No plan", or characters left on an active plan.
  const statCard = (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setShowPlan(true);
      }}
      className="indoo-pressable min-w-[77px] max-w-[115px] shrink-0 rounded-[12px] bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] px-3 py-2 text-center"
    >
      <p className="text-[17px] font-extrabold leading-tight text-[var(--primary)]">{plan?.active ? compact(remaining) : "—"}</p>
      <p className="truncate text-[12px] text-[var(--text-secondary)]">
        {plan?.active ? t("profile_plan_chars_left") : t("profile_no_plan")}
      </p>
    </button>
  );

  return (
    <aside className="flex h-full w-full flex-col border-r border-[var(--chatlist-divider)] bg-[var(--chatlist-bg)]">
      {/* Sticky themed top bar matching the app's header strip */}
      <header className="shrink-0 border-b border-[var(--appbar-border)] bg-[var(--appbar-bg)] px-4 py-3">
        {/* Narrow (phone) header: QR + language toggle in the app bar, big "You" title below. */}
        <div className="min-[600px]:hidden">
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              aria-label={t("qr_title")}
              title={t("qr_title")}
              onClick={() => setQrOpen(true)}
              className="indoo-pressable flex h-9 w-9 items-center justify-center rounded-[10px] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)]"
            >
              <ScanBarcode size={18} color="currentColor" />
            </button>
            {langToggle}
          </div>
          <h1 className="mt-3 text-[34px] font-bold leading-tight text-[var(--appbar-text)]">{t("profile_tab_title", undefined, "You")}</h1>
        </div>
        {/* Wide header */}
        <div className="hidden items-center justify-between min-[600px]:flex">
          <h1 className="text-[28px] font-bold text-[var(--appbar-text)]">{t("profile_tab_title", undefined, "You")}</h1>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={t("qr_title")}
              title={t("qr_title")}
              onClick={() => setQrOpen(true)}
              className="indoo-pressable flex h-9 w-9 items-center justify-center rounded-[10px] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)]"
            >
              <ScanBarcode size={18} color="currentColor" />
            </button>
            {langToggle}
          </div>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto pb-10">

        {/* Narrow profile row: avatar, name + phone, plan stat (profile_view_screen.dart mainContent). */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => openSettingsDrawer("profile")}
          onKeyDown={(e) => e.key === "Enter" && openSettingsDrawer("profile")}
          className="indoo-pressable mx-4 mt-5 flex cursor-pointer items-center gap-5 rounded-[12px] py-1 min-[600px]:hidden"
        >
          <button
            type="button"
            aria-label={myDisplayName}
            onClick={(e) => {
              if (!myAvatar) return;
              e.stopPropagation();
              setDpOpen(true);
            }}
            className="indoo-pressable rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Avatar name={user?.displayName || ""} src={myAvatar} size="xl" fallback="plain" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[22px] font-semibold text-[var(--text-primary)]">
              {myDisplayName}
            </p>
            <p className="mt-1 truncate text-[14px] text-[var(--text-secondary)]">{formatPhone(user?.phone)}</p>
          </div>
          {statCard}
        </div>

        {/* Wide profile card (_buildWideProfilePane) */}
        <div className="mx-4 mt-4 hidden flex-col items-center rounded-[24px] bg-[color-mix(in_srgb,var(--bg-secondary)_35%,transparent)] p-6 min-[600px]:flex">
          <button
            type="button"
            aria-label={myDisplayName}
            onClick={() => myAvatar ? setDpOpen(true) : openSettingsDrawer("profile")}
            className="indoo-pressable cursor-pointer rounded-full transition hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Avatar name={user?.displayName || ""} src={myAvatar} size="xl" fallback="plain" />
          </button>
          <p className="mt-4 max-w-full truncate text-center text-[22px] font-bold text-[var(--text-primary)]">
            {myDisplayName}
          </p>
          <p className="mt-1 text-[15px] text-[var(--text-secondary)]">{formatPhone(user?.phone)}</p>
          <div className="mt-5 flex items-center justify-center gap-3">
            {statCard}
          <button
              type="button"
              onClick={() => {
                requestEditProfile();
                openSettingsDrawer("profile");
              }}
              className="indoo-pressable inline-flex items-center gap-2 rounded-[12px] border border-[color-mix(in_srgb,var(--primary)_40%,transparent)] px-4 py-3 text-[15px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
            >
              <Edit2 size={20} color="var(--primary)" />
              {t("profile_edit")}
            </button>
          </div>
        </div>

        {/* _TranslationSummarySheet: bottom sheet opened from the plan stat */}
        {showPlan && (
          <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40" onClick={() => setShowPlan(false)}>
            <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[560px] rounded-t-[24px] bg-[var(--bg-primary)] p-5 pb-7">
              <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--appbar-border)]" />
        <div className="rounded-[24px] border border-[var(--badge-primary-border)] bg-[var(--badge-primary-bg)] p-4">
          <div className="flex items-center gap-2">
            <Crown size={18} color="var(--primary)" variant="Bold" />
            <span className="text-[15px] font-semibold text-[var(--text-primary)]">{t("profile_translation_plan")}</span>
          </div>
          <p className="mt-2 text-[14px] text-[var(--text-primary)]">
            {plan?.active
              ? t("profile_plan_remaining", { remaining: remaining.toLocaleString(), limit: plan.charLimit.toLocaleString() })
              : t("profile_no_translation_plan", undefined, "No translation plan")}
          </p>
          <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
            {plan?.active
              ? `${t("profile_plan_used", { used: plan.charsUsed.toLocaleString() })}${daysLeft == null ? "" : ` · ${t("profile_plan_days_left", { count: daysLeft })}`}`
              : plan?.price
                ? t("profile_plan_offer", { price: `₹${plan.price}` })
                : t("plan_tagline")}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => {
                setShowPlan(false);
                openSettingsDrawer("subscription");
              }}
              className="indoo-pressable rounded-[24px] bg-[var(--primary)] px-4 py-2 text-[13px] font-semibold text-[var(--on-primary)]"
            >
              {plan?.active ? t("profile_manage_plan") : t("profile_get_plan")}
            </button>
            <button
              type="button"
              onClick={() => openSettingsDrawer("intelligence")}
              className="indoo-pressable inline-flex items-center gap-1.5 rounded-[24px] px-3 py-2 text-[13px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
            >
              <Setting2 size={16} color="var(--primary)" />
              {t("profile_translation_settings", undefined, "Translation settings")}
            </button>
          </div>
        </div>
            </div>
          </div>
        )}

        {/* All groups are listed here on every width, so no option is ever out of reach. */}
        {renderGroup(primary)}
        {renderGroup(security)}
        {renderGroup(secondary)}

        {/* Sign out */}
        <div className="py-6">
          {confirmLogout ? (
            <div className="mx-4 rounded-[24px] bg-[var(--bg-secondary)] p-4 text-center shadow-[var(--shadow-card)]">
              <p className="text-[16px] font-semibold text-[var(--text-primary)]">{t("profile_logout")}</p>
              <p className="mt-1 text-[14px] text-[var(--text-secondary)]">{t("profile_logout_confirm")}</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmLogout(false)}
                  className="flex-1 rounded-[24px] border border-[var(--appbar-border)] py-2 text-[14px] font-medium text-[var(--text-primary)]"
                >
                  {t("common_cancel")}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await authService.logout();
                    router.replace("/login");
                  }}
                  className="flex-1 rounded-[24px] bg-[var(--error)] py-2 text-[14px] font-semibold text-white"
                >
                  {t("profile_logout")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmLogout(true)}
              className="indoo-pressable mx-auto flex items-center gap-2 text-[15px] font-semibold text-[var(--error)]"
            >
              <Logout size={20} color="var(--error)" />
              {t("profile_logout")}
            </button>
          )}
        </div>

        <p className="text-center text-[13px] font-medium text-[var(--text-secondary)]">
          {t("profile_signoff_tagline")}
        </p>
        <p className="mt-1 text-center text-[12px] text-[var(--text-tertiary)]">
          {t("profile_made_in_india")}
        </p>
        <p className="mt-4 text-center text-[12px] text-[color-mix(in_srgb,var(--text-tertiary)_60%,transparent)]">{t("profile_from")}</p>
        <p className="mt-1 text-center text-[14px] font-bold text-[color-mix(in_srgb,var(--text-secondary)_80%,transparent)]">
          {t("profile_indochat_team")}
        </p>
      </div>
      <DpViewerModal
        open={dpOpen}
        onClose={() => setDpOpen(false)}
        name={myDisplayName}
        subtitle={formatPhone(user?.phone) || undefined}
        src={myAvatar}
      />
      <ProfileQrDialog open={qrOpen} onOpenChange={setQrOpen} />
    </aside>
  );
}

/**
 * Right-hand pane of the You tab on wide screens (phone: _primarySections in the
 * two-pane layout): Language Intelligence, Conversation Experience, Alerts, Plan, App Language.
 */
export function YouPreferencesPane() {
  const t = useT();
  // Every option is in the left list; this pane shows the one you open.
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 bg-[color-mix(in_srgb,var(--bg-secondary)_30%,transparent)] p-6 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]">
        <Setting2 size={28} color="color-mix(in srgb, var(--text-primary) 60%, transparent)" />
      </span>
      <span className="text-[15px] text-[var(--text-secondary)]">
        {t("web_you_pick_setting", undefined, "Choose a setting on the left to open it here.")}
      </span>
    </div>
  );
}
