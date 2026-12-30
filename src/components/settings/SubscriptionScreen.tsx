"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, Languages, Globe, Sparkles } from "lucide-react";
import { apiRequest } from "@/services/apiClient";
import { useChatStore } from "@/store/useChatStore";
import { useThemeStore } from "@/store/useThemeStore";
import { translate, useT } from "@/lib/i18n";
import { ConfirmDialog } from "@/components/common/Dialogs";
import { useSettingsNav, Spinner } from "./ui";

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

const INK = "#111113";
const GOLD = "#C8A96A";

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
  /**
   * Posts a form to the window named by redirectTarget and resolves at once, long before anything
   * is paid. There is no modal: "_modal" would only be a window with that name.
   */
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
  const nav = useSettingsNav();
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const dark = useThemeStore((s) => s.theme === "dark");
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  /** Id of the subscription being paid for in the other tab. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const checking = useRef(false);

  const load = useCallback(() => {
    setError(false);
    setStatus(null);
    const read = () => apiRequest<SubscriptionStatus>("/api/v1/subscription", { method: "GET" });
    const pending = localStorage.getItem(PENDING);
    localStorage.removeItem(PENDING);
    // Paid, but this page was closed before it heard: ask once more.
    (pending ? verifyAutopay(pending).catch(read) : read()).then((s) => setStatus(s)).catch(() => setError(true));
  }, []);
  useEffect(load, [load]);

  const stopWaiting = useCallback(() => {
    localStorage.removeItem(PENDING);
    setWaiting(null);
  }, []);

  /** [asked]: the user pressed the button, so say it when nothing is paid yet. */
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
    // Browsers slow timers in background tabs, so ask as soon as the user is back.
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
    // Opened during the click, or the browser blocks it. Blocked anyway: pay in this tab.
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
        showToast(t("plan_payment_not_confirmed"));
      } finally {
        setBusy(false);
      }
    } catch {
      showToast(t("plan_payment_start_failed"));
      setBusy(false);
    }
  };

  const surface = dark ? "#0B0B0C" : "#F6F5F2";
  const card = dark ? "#17171A" : "#FFFFFF";
  const text = dark ? "#F2F1EE" : INK;
  const muted = dark ? "#8E8D89" : "#7A7873";
  const line = dark ? "#26262A" : "#E8E6E1";

  if (error || !status) {
    return (
      <div className="flex h-full w-full items-center justify-center" style={{ background: surface }}>
        {error ? (
          <button type="button" onClick={load} className="rounded-[20px] px-4 py-2 text-[14px] font-medium" style={{ color: text }}>
            {t("safety_could_not_load_retry")}
          </button>
        ) : (
          <Spinner color={GOLD} />
        )}
      </div>
    );
  }

  const s = status;
  const remaining = remainingOf(s);
  const trial = s.active && s.source === "trial";
  const daysLeft = s.periodEnd ? Math.min(9999, Math.max(0, Math[trial ? "ceil" : "floor"]((new Date(s.periodEnd).getTime() - Date.now()) / 86_400_000))) : null;
  const locked = paidAndUsable(s);
  const date = s.periodEnd ? new Date(s.periodEnd).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
  /** Renews by itself, or was bought in a store and still runs. */
  const managed = s.active && (!!s.autoRenew || s.source === "apple" || s.source === "google");
  const autopay = !!s.autopayAvailable;
  const paypal = !!s.paypalAvailable;
  /** Renewed by us, so it is cancelled here and not in a store. */
  const ours = s.source === "cashfree" || s.source === "paypal";
  const price = s.price ? money(s) : "";
  const action = managed
    ? ours
      ? { label: t("plan_cancel_autopay"), run: () => setConfirmCancel(true), danger: true }
      : null
    : locked
      ? { label: date ? t("plan_active_until", { date }) : t("plan_active") }
      : autopay
        ? { label: t("web_plan_autopay", { price }), run: startAutopay }
        : paypal
          ? { label: t("web_plan_paypal", { price }), run: startPayPal }
          : s.available
            ? { label: s.active && !trial ? t("plan_renew", { price }) : t("plan_continue", { price }), run: buy }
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
  const askEmail = !managed && !locked && autopay && !!s.autopayNeedsEmail;
  const features: Array<{ icon: typeof Languages; title: string; sub: string }> = [
    { icon: Languages, title: t("plan_feature_chars"), sub: t("plan_feature_chars_desc") },
    { icon: Globe, title: t("plan_feature_langs"), sub: t("plan_feature_langs_desc") },
    { icon: Sparkles, title: t("plan_feature_auto"), sub: t("plan_feature_auto_desc") },
    autopay || paypal || managed || !s.available
      ? { icon: CalendarDays, title: t("plan_feature_cancel"), sub: t("plan_feature_cancel_desc") }
      : { icon: CalendarDays, title: t("plan_feature_no_debit"), sub: t("plan_feature_no_debit_desc") },
  ];

  return (
    <div className="flex h-full w-full flex-col" style={{ background: surface }}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Hero */}
        <div className="rounded-b-[28px] px-5 pb-9 pt-1" style={{ background: INK }}>
          <div className="mx-auto flex max-w-[720px] flex-col items-center">
            <button type="button" onClick={nav.isRoot ? nav.close : nav.pop} aria-label="Back" className="self-start py-3 pe-3">
              <ChevronLeft className="h-6 w-6 text-white rtl:rotate-180" />
            </button>
            <span className="mt-1 rounded-[30px] px-3 py-1.5 text-[11px] font-semibold tracking-[2px]" style={{ color: GOLD, border: `1px solid ${GOLD}99` }}>
              {trial ? t("plan_trial_active").toUpperCase() : s.active ? t("plan_premium_active").toUpperCase() : "INDOOCHAT PREMIUM"}
            </span>
            <p className="mt-5 whitespace-pre-line text-center text-[28px] font-semibold leading-[1.2] tracking-[-0.5px] text-white">
              {t("plan_tagline")}
            </p>
            {!!s.trialDays && (
              <p className="mt-3 text-center text-[15px] font-semibold" style={{ color: GOLD }}>
                {t("plan_trial_offer", { days: s.trialDays })}
              </p>
            )}
            <span className="my-6 h-px w-8" style={{ background: `${GOLD}80` }} />
            {s.available ? (
              <>
                <div className="flex items-end justify-center">
                  <span className="text-[44px] font-light leading-none tracking-[-1px] text-white">{money(s)}</span>
                  <span className="mb-1.5 ms-2 text-[15px] text-[#9A9893]">{t("plan_per_month")}</span>
                </div>
                <p className="mt-2 text-[13px] text-[#6F6E6A]">{t("plan_per_day", { price: perDay(s) })}</p>
              </>
            ) : (
              !s.active && <p className="text-[18px] text-white">{t(s.storeAvailable ? "web_plan_phone_only" : "plan_coming_soon")}</p>
            )}
          </div>
        </div>

        <div className="mx-auto max-w-[720px] px-5 pb-3 pt-6">
          {s.active && (
            <div className="mb-7 rounded-[18px] p-5" style={{ background: card, border: `1px solid ${line}` }}>
              <div className="flex items-center justify-between">
                <span className="text-[13px]" style={{ color: muted }}>
                  {t("plan_chars_left", { limit: fmt(s.charLimit) })}
                </span>
                {daysLeft != null && (
                  <span className="ms-3 text-end text-[13px]" style={{ color: muted }}>
                    {s.autoRenew ? t("plan_renews_on", { date }) : t("plan_days_left", { days: daysLeft })}
                  </span>
                )}
              </div>
              <div className="mt-2.5 flex items-end">
                <span className="text-[34px] font-light leading-none tracking-[-0.5px]" style={{ color: text }}>
                  {fmt(remaining)}
                </span>
              </div>
              <div className="mt-4 h-[3px] overflow-hidden rounded-[2px]" style={{ background: line }}>
                <div className="h-full" style={{ width: `${s.charLimit === 0 ? 0 : (remaining / s.charLimit) * 100}%`, background: GOLD }} />
              </div>
            </div>
          )}
          <p className="text-[12px] font-semibold tracking-[2px]" style={{ color: muted }}>
            {t("plan_included").toUpperCase()}
          </p>
          <div className="mt-3 overflow-hidden rounded-[18px]" style={{ background: card, border: `1px solid ${line}` }}>
            {features.map((f, i) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="flex items-center gap-4 px-[18px] py-4" style={i < features.length - 1 ? { borderBottom: `1px solid ${line}` } : undefined}>
                  <Icon className="h-5 w-5 shrink-0" color={text} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-medium" style={{ color: text }}>
                      {f.title}
                    </p>
                    <p className="mt-0.5 text-[13px]" style={{ color: muted }}>
                      {f.sub}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {(action || note) && (
        <div className="shrink-0 px-5 py-3.5" style={{ background: card, borderTop: `1px solid ${line}` }}>
          <div className="mx-auto flex max-w-[720px] flex-col items-center">
            {waiting ? (
              <>
                <p role="status" className="mb-3 text-center text-[14px]" style={{ color: text }}>
                  {t("web_plan_waiting")}
                </p>
                <div className="flex w-full gap-3">
                  <button type="button" onClick={stopWaiting} className="h-[54px] flex-1 rounded-[14px] text-[16px] font-semibold" style={{ background: line, color: text }}>
                    {t("legal_close")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void check(waiting, true)}
                    className="h-[54px] flex-1 rounded-[14px] text-[16px] font-semibold"
                    style={{ background: dark ? GOLD : INK, color: dark ? INK : "#FFFFFF" }}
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
                    className="mb-3 h-[50px] w-full rounded-[14px] bg-transparent px-4 text-[16px] outline-none"
                    style={{ color: text, border: `1px solid ${muted}` }}
                  />
                )}
                {action && (
                  <button
                    type="button"
                    disabled={busy || !action.run}
                    onClick={action.run}
                    className="flex min-h-[54px] w-full items-center justify-center rounded-[14px] px-3 text-[16px] font-semibold tracking-[0.2px]"
                    style={
                      busy || !action.run
                        ? { background: line, color: muted }
                        : action.danger
                          ? { background: "var(--error)", color: "#FFFFFF" }
                          : { background: dark ? GOLD : INK, color: dark ? INK : "#FFFFFF" }
                    }
                  >
                    {busy ? <Spinner size={20} color={muted} /> : action.label}
                  </button>
                )}
                {note && (
                  <p className="mt-2.5 text-center text-[12px]" style={{ color: muted }}>
                    {note}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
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
    </div>
  );
}
