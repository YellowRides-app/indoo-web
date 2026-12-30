"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, Globe, Languages, Sparkles } from "lucide-react";
import { Crown } from "iconsax-react";
import { apiRequest, isDevLocalSession } from "@/services/apiClient";
import { getDevSubscription, setDevSubscriptionActive } from "@/services/devLocalData";
import { useChatStore } from "@/store/useChatStore";
import { translate, useT } from "@/lib/i18n";
import { ConfirmDialog } from "@/components/common/Dialogs";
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
  /** once | trial | apple | google | cashfree | paypal: where the current plan is managed. */
  source?: string | null;
  /** periodEnd is a renewal date, not an end date. */
  autoRenew?: boolean;
  /** Sold in the phone app, through its store. */
  storeAvailable?: boolean;
  /** India: a monthly UPI or card mandate instead of a single payment. */
  autopayAvailable?: boolean;
  /** Cashfree needs an email for a mandate and the account has none. */
  autopayNeedsEmail?: boolean;
  /** Outside India: a monthly PayPal subscription instead of a single payment. */
  paypalAvailable?: boolean;
  /** Free days that start with the first translation; 0 once used. */
  trialDays?: number;
}

const GOLD = "var(--pro-gold, #F59E0B)";

export function money(s: Pick<SubscriptionStatus, "currency" | "price">, amount?: string): string {
  const symbols: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£", AED: "AED " };
  return `${symbols[s.currency ?? ""] ?? `${s.currency} `}${amount ?? s.price}`;
}

function perDay(s: SubscriptionStatus): string {
  const p = Number.parseFloat(s.price ?? "") || 0;
  return money(s, (p / 30).toFixed(s.currency === "INR" ? 1 : 2));
}

const fmt = (n: number) => String(n).replace(/(\d)(?=(\d{3})+$)/g, "$1,");

const remainingOf = (s: SubscriptionStatus) => Math.min(s.charLimit, Math.max(0, s.charLimit - s.charsUsed));

/** A plan that was paid for and has characters left; the free trial is not one. */
const paidAndUsable = (s: SubscriptionStatus) => s.active && s.source !== "trial" && remainingOf(s) > 0;

interface CashfreeCheckout {
  checkout: (o: { paymentSessionId: string; redirectTarget: "_modal" | "_self" }) => Promise<{
    error?: { message?: string };
    paymentDetails?: unknown;
    redirect?: boolean;
  }>;
  subscriptionsCheckout: (o: { subsSessionId: string; redirectTarget: string }) => Promise<{ error?: { message?: string } }>;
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

/** A Cashfree mandate or a PayPal subscription. */
const verifyAutopay = (subscriptionId: string) =>
  apiRequest<SubscriptionStatus>("/api/v1/subscription/autopay/verify", { method: "POST", body: { subscriptionId } });

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PAY_TAB = "indoochat-autopay";
/** The subscription being paid for, so closing or reloading this page does not lose it. */
const PENDING = "indoochat-autopay-pending";
const POLL_MS = 5_000;
const POLL_FOR_MS = 10 * 60_000;

/** SubscriptionScreen (features/subscription/subscription_screen.dart). */
export function SubscriptionScreen() {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [legal, setLegal] = useState<"tos" | "privacy" | null>(null);
  const [email, setEmail] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  /** Id of the subscription being paid for in the other tab. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const checking = useRef(false);

  const load = useCallback(() => {
    setError(false);
    setStatus(null);
    if (isDevLocalSession()) {
      setStatus(getDevSubscription());
      return;
    }
    const read = () => apiRequest<SubscriptionStatus>("/api/v1/subscription", { method: "GET" });
    const pending = typeof localStorage !== "undefined" ? localStorage.getItem(PENDING) : null;
    if (typeof localStorage !== "undefined") localStorage.removeItem(PENDING);
    (pending ? verifyAutopay(pending).catch(read) : read()).then((s) => setStatus(s)).catch(() => setError(true));
  }, []);
  useEffect(load, [load]);

  const stopWaiting = useCallback(() => {
    if (typeof localStorage !== "undefined") localStorage.removeItem(PENDING);
    setWaiting(null);
  }, []);

  const check = useCallback(
    async (id: string, asked: boolean) => {
      if (checking.current) return;
      checking.current = true;
      try {
        const s = await verifyAutopay(id);
        if (paidAndUsable(s)) {
          stopWaiting();
          setStatus(s);
          showToast(translate("plan_payment_done"));
        } else if (asked) showToast(translate("plan_payment_not_confirmed"));
      } catch {
        if (asked) showToast(translate("plan_payment_not_confirmed"));
      } finally {
        checking.current = false;
      }
    },
    [showToast, stopWaiting]
  );

  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    const poll = setInterval(() => {
      if (Date.now() - started > POLL_FOR_MS) {
        stopWaiting();
        showToast(translate("plan_payment_not_confirmed"));
      } else void check(waiting, false);
    }, POLL_MS);
    const back = () => document.visibilityState === "visible" && void check(waiting, false);
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", back);
    };
  }, [waiting, check, showToast, stopWaiting]);

  const startAutopay = async () => {
    const address = email.trim();
    if (status?.autopayNeedsEmail && !EMAIL.test(address)) {
      showToast(t("web_plan_email_invalid"));
      return;
    }
    setBusy(true);
    const tab = window.open("", PAY_TAB);
    try {
      const d = await apiRequest<{ subscriptionId: string; subscriptionSessionId: string; environment?: string }>("/api/v1/subscription/autopay", {
        method: "POST",
        body: address ? { email: address } : {},
      });
      const Cashfree = await loadCashfree();
      const cf = Cashfree({ mode: d.environment === "production" ? "production" : "sandbox" });
      localStorage.setItem(PENDING, d.subscriptionId);
      const result = await cf.subscriptionsCheckout({ subsSessionId: d.subscriptionSessionId, redirectTarget: tab ? PAY_TAB : "_self" });
      if (result.error) throw new Error(result.error.message);
      setWaiting(d.subscriptionId);
    } catch {
      tab?.close();
      localStorage.removeItem(PENDING);
      showToast(t("plan_payment_start_failed"));
    } finally {
      setBusy(false);
    }
  };

  const startPayPal = async () => {
    setBusy(true);
    // Opened during the click, or the browser blocks it. Blocked anyway: pay in this tab.
    const tab = window.open("", PAY_TAB);
    try {
      const d = await apiRequest<{ subscriptionId: string; approveUrl: string }>("/api/v1/subscription/paypal", { method: "POST", body: {} });
      localStorage.setItem(PENDING, d.subscriptionId);
      (tab ?? window).location.href = d.approveUrl;
      setWaiting(d.subscriptionId);
    } catch {
      tab?.close();
      localStorage.removeItem(PENDING);
      showToast(t("plan_payment_start_failed"));
    } finally {
      setBusy(false);
    }
  };

  const cancelAutopay = async () => {
    setConfirmCancel(false);
    setBusy(true);
    try {
      setStatus(await apiRequest<SubscriptionStatus>("/api/v1/subscription/autopay/cancel", { method: "POST", body: {} }));
      showToast(t("plan_autopay_cancelled"));
    } catch {
      showToast(t("community_action_failed"));
    } finally {
      setBusy(false);
    }
  };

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
        showToast(result.error.message || t("plan_payment_cancelled"));
        setBusy(false);
        return;
      }
      try {
        const s = await apiRequest<SubscriptionStatus>("/api/v1/subscription/verify", { method: "POST", body: { orderId: d.orderId } });
        load();
        // A plan is only sold when none has characters left, so this is true only if the order was paid.
        showToast(paidAndUsable(s) ? t("plan_payment_done") : t("plan_payment_not_confirmed"));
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
  const trial = s.active && s.source === "trial";
  const daysLeft = s.periodEnd ? Math.min(9999, Math.max(0, Math[trial ? "ceil" : "floor"]((new Date(s.periodEnd).getTime() - Date.now()) / 86_400_000))) : null;
  const locked = paidAndUsable(s);
  const date = s.periodEnd ? new Date(s.periodEnd).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
  const managed = s.active && (!!s.autoRenew || s.source === "apple" || s.source === "google");
  const autopay = !!s.autopayAvailable;
  const paypal = !!s.paypalAvailable;
  /** Renewed by us, so it is cancelled here and not in a store. */
  const ours = s.source === "cashfree" || s.source === "paypal";
  const price = s.price ? money(s) : "";
  const askEmail = !managed && !locked && autopay && !!s.autopayNeedsEmail;

  const action = managed
    ? ours
      ? { label: t("plan_cancel_autopay"), run: () => setConfirmCancel(true), danger: true }
      : null
    : locked
      ? { label: date ? t("plan_active_until", { date }) : t("plan_active"), disabled: true }
      : autopay
        ? { label: t("web_plan_autopay", { price }), run: startAutopay }
        : paypal
          ? { label: t("web_plan_paypal", { price }), run: startPayPal }
          : s.available
            ? { label: s.active && !trial ? t("plan_renew", { price }) : t("plan_subscribe", { price }), run: buy }
            : null;

  const note = managed
    ? [
        s.autoRenew && remaining === 0 ? t("plan_chars_return", { date }) : !s.autoRenew ? t("plan_active_until", { date }) : "",
        ours ? "" : t("plan_manage_elsewhere"),
      ]
        .filter(Boolean)
        .join(" · ")
    : locked
      ? t("plan_renew_later")
      : autopay
        ? t("web_plan_autopay_note", { price })
        : paypal
          ? t("web_plan_paypal_note", { price })
          : s.available
            ? t("plan_secure_payment")
            : "";

  const features: Array<{ icon: typeof Languages; title: string; sub: string }> = [
    { icon: Languages, title: t("plan_feature_chars"), sub: t("plan_feature_chars_desc") },
    { icon: Globe, title: t("plan_feature_langs"), sub: t("plan_feature_langs_desc") },
    { icon: Sparkles, title: t("plan_feature_auto"), sub: t("plan_feature_auto_desc") },
    autopay || paypal || managed || !s.available
      ? { icon: CalendarDays, title: t("plan_feature_cancel"), sub: t("plan_feature_cancel_desc") }
      : { icon: CalendarDays, title: t("plan_feature_no_debit"), sub: t("plan_feature_no_debit_desc") },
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
                  {trial ? t("plan_trial_active") : s.active ? t("plan_premium_active") : "IndooChat Premium"}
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
                    <p className="mt-2.5 text-[14px] text-white/75">
                      {s.autoRenew ? t("plan_renews_on", { date }) : t("plan_days_left", { days: daysLeft })}
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-2.5">
                  <p className="text-[20px] font-extrabold leading-[1.25] text-white">{t("plan_tagline")}</p>
                  {!!s.trialDays && (
                    <p className="mt-1.5 text-[14px] font-semibold" style={{ color: GOLD }}>
                      {t("plan_trial_offer", { days: s.trialDays })}
                    </p>
                  )}
                  {s.available ? (
                    <div className="mt-3">
                      <div className="flex flex-wrap items-end gap-2">
                        <span className="text-[36px] font-extrabold leading-[1.08] tracking-[-1px] text-white">{money(s)}</span>
                        <span className="pb-0.5 text-[15px] text-white/75">{t("plan_per_month")}</span>
                      </div>
                      <p className="mt-1 text-[13px] text-white/75">{t("plan_per_day", { price: perDay(s) })}</p>
                    </div>
                  ) : (
                    <p className="mt-3 text-[15px] text-white/75">
                      {t(s.storeAvailable ? "web_plan_phone_only" : "plan_coming_soon")}
                    </p>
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

        {(action || note || waiting) && (
          <div className="shrink-0 border-t border-[var(--appbar-border)] bg-[var(--bg-primary)] px-4 py-2.5">
            <div className="mx-auto flex max-w-[720px] flex-col items-center">
              {waiting ? (
                <>
                  <p role="status" className="mb-2 text-center text-[13px] text-[var(--text-primary)]">
                    {t("web_plan_waiting")}
                  </p>
                  <div className="flex w-full gap-3">
                    <button
                      type="button"
                      onClick={stopWaiting}
                      className="h-[44px] flex-1 rounded-full bg-[var(--bg-secondary)] text-[14px] font-semibold text-[var(--text-primary)]"
                    >
                      {t("legal_close")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void check(waiting, true)}
                      className="indoo-pressable h-[44px] flex-1 rounded-full bg-[var(--primary)] text-[14px] font-bold text-white"
                    >
                      {t("web_plan_check")}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {askEmail && (
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t("web_plan_email")}
                      aria-label={t("web_plan_email")}
                      className="mb-2.5 h-[44px] w-full rounded-[14px] border border-[var(--appbar-border)] bg-transparent px-4 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--primary)]"
                    />
                  )}
                  {action && (
                    <button
                      type="button"
                      disabled={busy || action.disabled}
                      onClick={action.run}
                      className={`indoo-pressable flex h-[46px] w-full items-center justify-center rounded-full text-[15px] font-bold text-white disabled:opacity-50 ${
                        action.danger ? "bg-[var(--error)]" : "bg-[var(--primary)]"
                      }`}
                    >
                      {busy ? <Spinner size={20} color="#FFFFFF" /> : action.label}
                    </button>
                  )}
                  {note && (
                    <p className="mt-2 text-center text-[12px] text-[color-mix(in_srgb,var(--text-secondary)_70%,transparent)]">
                      {note}
                    </p>
                  )}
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
                </>
              )}
            </div>
          </div>
        )}
      </div>
      <LegalSheet type={legal} onClose={() => setLegal(null)} />
      <ConfirmDialog
        open={confirmCancel}
        title={t("plan_cancel_autopay")}
        message={t("plan_cancel_autopay_confirm", { date })}
        confirmLabel={t("plan_cancel_autopay")}
        cancelLabel={t("profile_go_back")}
        destructive
        onConfirm={cancelAutopay}
        onCancel={() => setConfirmCancel(false)}
      />
    </SettingsScaffold>
  );
}
