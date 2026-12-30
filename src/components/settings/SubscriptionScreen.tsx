"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Globe, Languages, Sparkles } from "lucide-react";
import { Crown } from "iconsax-react";
import { apiRequest, isDevLocalSession } from "@/services/apiClient";
import { getDevSubscription, setDevSubscriptionActive } from "@/services/devLocalData";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { LegalSheet } from "./SupportScreen";
import { SettingsScaffold, Spinner } from "./ui";

/** GET /api/v1/subscription */
export interface SubscriptionStatus {
  active: boolean;
  charLimit: number;
  charsUsed: number;
  periodEnd?: string | null;
  available?: boolean;
  price?: string | null;
  currency?: string | null;
}

const GOLD = "var(--pro-gold, #F59E0B)";

function money(s: SubscriptionStatus, amount?: string): string {
  const symbols: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£", AED: "AED " };
  return `${symbols[s.currency ?? ""] ?? `${s.currency} `}${amount ?? s.price}`;
}

function perDay(s: SubscriptionStatus): string {
  const p = Number.parseFloat(s.price ?? "") || 0;
  return money(s, (p / 30).toFixed(s.currency === "INR" ? 1 : 2));
}

const fmt = (n: number) => String(n).replace(/(\d)(?=(\d{3})+$)/g, "$1,");

const remainingOf = (s: SubscriptionStatus) => Math.min(s.charLimit, Math.max(0, s.charLimit - s.charsUsed));

interface CashfreeCheckout {
  checkout: (o: { paymentSessionId: string; redirectTarget: "_modal" | "_self" }) => Promise<{
    error?: { message?: string };
    paymentDetails?: unknown;
    redirect?: boolean;
  }>;
}
type CashfreeFactory = (o: { mode: "sandbox" | "production" }) => CashfreeCheckout;

/** Cashfree's web checkout (the phone uses the Cashfree Flutter SDK). */
function loadCashfree(): Promise<CashfreeFactory> {
  const w = window as unknown as { Cashfree?: CashfreeFactory };
  if (w.Cashfree) return Promise.resolve(w.Cashfree);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
    s.async = true;
    s.onload = () => (w.Cashfree ? resolve(w.Cashfree) : reject(new Error("Cashfree unavailable")));
    s.onerror = () => reject(new Error("Cashfree unavailable"));
    document.head.appendChild(s);
  });
}

/** SubscriptionScreen (features/subscription/subscription_screen.dart). */
export function SubscriptionScreen() {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [legal, setLegal] = useState<"tos" | "privacy" | null>(null);

  const load = useCallback(() => {
    setError(false);
    setStatus(null);
    if (isDevLocalSession()) {
      setStatus(getDevSubscription());
      return;
    }
    apiRequest<SubscriptionStatus>("/api/v1/subscription", { method: "GET" })
      .then((s) => setStatus(s))
      .catch(() => setError(true));
  }, []);
  useEffect(load, [load]);

  const buy = async () => {
    if (isDevLocalSession()) {
      setBusy(true);
      const next = setDevSubscriptionActive(!status?.active);
      setStatus(next);
      showToast(next.active ? "Subscription active (Dev Preview)" : "Subscription paused (Dev Preview)");
      setBusy(false);
      return;
    }
    setBusy(true);
    try {
      const d = await apiRequest<{ environment?: string; orderId: string; paymentSessionId: string }>("/api/v1/subscription/order", {
        method: "POST",
        body: {},
      });
      const Cashfree = await loadCashfree();
      const cf = Cashfree({ mode: d.environment === "production" ? "production" : "sandbox" });
      const result = await cf.checkout({ paymentSessionId: d.paymentSessionId, redirectTarget: "_modal" });
      if (result.error) {
        showToast(result.error.message || "Payment cancelled");
        setBusy(false);
        return;
      }
      try {
        await apiRequest("/api/v1/subscription/verify", { method: "POST", body: { orderId: d.orderId } });
        load();
        showToast(t("plan_payment_done"));
      } catch {
        showToast(t("plan_payment_activating"));
      } finally {
        setBusy(false);
      }
    } catch {
      showToast(t("plan_payment_start_failed"));
      setBusy(false);
    }
  };

  if (error || !status) {
    return (
      <SettingsScaffold title={t("profile_translation_plan")}>
        <div className="flex h-full w-full items-center justify-center">
          {error ? (
            <button type="button" onClick={load} className="rounded-[20px] px-4 py-2 text-[14px] font-medium text-[var(--primary)]">
              {t("safety_could_not_load_retry")}
            </button>
          ) : (
            <Spinner />
          )}
        </div>
      </SettingsScaffold>
    );
  }

  const s = status;
  const remaining = remainingOf(s);
  const daysLeft = s.periodEnd ? Math.min(9999, Math.max(0, Math.floor((new Date(s.periodEnd).getTime() - Date.now()) / 86_400_000))) : null;
  const locked = s.active && remaining > 0;
  const until = s.periodEnd ? new Date(s.periodEnd).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
  const features: Array<{ icon: typeof Languages; title: string; sub: string }> = [
    { icon: Languages, title: t("plan_feature_chars"), sub: t("plan_feature_chars_desc") },
    { icon: Globe, title: t("plan_feature_langs"), sub: t("plan_feature_langs_desc") },
    { icon: Sparkles, title: t("plan_feature_auto"), sub: t("plan_feature_auto_desc") },
    { icon: CalendarDays, title: t("plan_feature_cancel"), sub: t("plan_feature_cancel_desc") },
  ];

  return (
    <SettingsScaffold title={t("profile_translation_plan")}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3 pt-1">
          <div className="mx-auto max-w-[720px]">
            {/* Hero card matching subscription_screen.dart (_hero) */}
            <div
              className="rounded-[22px] px-5 py-4"
              style={{
                background:
                  "linear-gradient(135deg, color-mix(in srgb, var(--primary) 72%, #091316), color-mix(in srgb, var(--primary) 42%, #060D10))",
              }}
            >
              <div className="flex items-center gap-2">
                <Crown size={18} color={GOLD} variant="Bold" />
                <span className="text-[14px] font-bold" style={{ color: GOLD }}>
                  {s.active ? t("plan_premium_active") : "IndooChat Premium"}
                </span>
              </div>

              {s.active ? (
                <div className="mt-3">
                  <p className="text-[36px] font-extrabold leading-[1.1] tracking-[-1px] text-white">{fmt(remaining)}</p>
                  <p className="mt-1 text-[14px] text-white/75">{t("plan_chars_left", { limit: fmt(s.charLimit) })}</p>
                  <div className="mt-3 h-2 overflow-hidden rounded-[4px] bg-white/20">
                    <div
                      className="h-full rounded-[4px]"
                      style={{
                        width: `${s.charLimit === 0 ? 0 : (remaining / s.charLimit) * 100}%`,
                        background: GOLD,
                      }}
                    />
                  </div>
                  {daysLeft != null && (
                    <p className="mt-2.5 text-[14px] text-white/75">{t("plan_days_left", { days: daysLeft })}</p>
                  )}
                </div>
              ) : (
                <div className="mt-2.5">
                  <p className="text-[20px] font-extrabold leading-[1.25] text-white">{t("plan_tagline")}</p>
                  {s.available ? (
                    <div className="mt-3">
                      <div className="flex flex-wrap items-end gap-2">
                        <span className="text-[36px] font-extrabold leading-[1.08] tracking-[-1px] text-white">{money(s)}</span>
                        <span className="pb-0.5 text-[15px] text-white/75">{t("plan_per_month")}</span>
                      </div>
                      <p className="mt-1 text-[13px] text-white/75">{t("plan_per_day", { price: perDay(s) })}</p>
                    </div>
                  ) : (
                    <p className="mt-3 text-[15px] text-white/75">{t("plan_coming_soon")}</p>
                  )}
                </div>
              )}
            </div>

            {/* Included section matching subscription_screen.dart */}
            <p className="mt-4 ps-2 text-[11px] font-black uppercase tracking-[0.06em] text-[color-mix(in_srgb,var(--text-secondary)_60%,transparent)]">
              {t("plan_included")}
            </p>
            <div className="mt-1.5 overflow-hidden rounded-[22px] bg-[color-mix(in_srgb,var(--bg-secondary)_35%,transparent)]">
              {features.map((f, i) => {
                const Icon = f.icon;
                return (
                  <div key={f.title}>
                    <div className="flex items-center gap-3.5 px-4 py-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)]">
                        <Icon className="h-[18px] w-[18px]" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-semibold leading-snug text-[var(--text-primary)]">{f.title}</p>
                        <p className="text-[12px] leading-snug text-[color-mix(in_srgb,var(--text-secondary)_80%,transparent)]">{f.sub}</p>
                      </div>
                    </div>
                    {i < features.length - 1 && (
                      <div className="h-[0.5px] bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]" />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {s.available && (
          <div className="shrink-0 border-t border-[var(--appbar-border)] bg-[var(--bg-primary)] px-4 py-2.5">
            <div className="mx-auto flex max-w-[720px] flex-col items-center">
              <button
                type="button"
                disabled={busy || locked}
                onClick={buy}
                className="indoo-pressable flex h-[46px] w-full items-center justify-center rounded-full bg-[var(--primary)] text-[15px] font-bold text-white disabled:opacity-50"
              >
                {busy ? (
                  <Spinner size={20} color="#FFFFFF" />
                ) : locked ? (
                  until ? (
                    t("plan_active_until", { date: until })
                  ) : (
                    t("plan_active")
                  )
                ) : s.active ? (
                  t("plan_renew", { price: money(s) })
                ) : (
                  t("plan_subscribe", { price: money(s) })
                )}
              </button>
              <p className="mt-2 text-center text-[12px] text-[color-mix(in_srgb,var(--text-secondary)_70%,transparent)]">
                {locked ? t("plan_renew_later") : t("plan_auto_renew_note", { price: money(s) })}
              </p>
              {!s.active && (
                <div className="mt-1 flex flex-wrap items-center justify-center gap-4">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      load();
                      showToast(t("plan_restore_none"));
                    }}
                    className="text-[12px] font-semibold text-[var(--primary)] hover:underline disabled:opacity-50"
                  >
                    {t("plan_restore")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLegal("tos")}
                    className="text-[12px] font-semibold text-[var(--primary)] hover:underline"
                  >
                    {t("onboarding_legal_tos")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLegal("privacy")}
                    className="text-[12px] font-semibold text-[var(--primary)] hover:underline"
                  >
                    {t("onboarding_legal_privacy")}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      <LegalSheet type={legal} onClose={() => setLegal(null)} />
    </SettingsScaffold>
  );
}
