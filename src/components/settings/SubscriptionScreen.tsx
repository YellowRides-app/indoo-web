"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, Languages, Globe, Sparkles } from "lucide-react";
import { apiRequest } from "@/services/apiClient";
import { useChatStore } from "@/store/useChatStore";
import { useThemeStore } from "@/store/useThemeStore";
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
}

const INK = "#111113";
const GOLD = "#C8A96A";

function money(s: SubscriptionStatus, amount?: string): string {
  const symbols: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£", AED: "AED " };
  return `${symbols[s.currency ?? ""] ?? `${s.currency} `}${amount ?? s.price}`;
}

function perDay(s: SubscriptionStatus): string {
  const p = Number.parseFloat(s.price ?? "") || 0;
  return `Less than ${money(s, (p / 30).toFixed(s.currency === "INR" ? 1 : 2))} a day`;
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
  const nav = useSettingsNav();
  const showToast = useChatStore((s) => s.showToast);
  const dark = useThemeStore((s) => s.theme === "dark");
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError(false);
    setStatus(null);
    apiRequest<SubscriptionStatus>("/api/v1/subscription", { method: "GET" })
      .then((s) => setStatus(s))
      .catch(() => setError(true));
  }, []);
  useEffect(load, [load]);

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
        showToast(result.error.message || "Payment cancelled");
        setBusy(false);
        return;
      }
      try {
        await apiRequest("/api/v1/subscription/verify", { method: "POST", body: { orderId: d.orderId } });
        load();
        showToast("Subscription active. Happy chatting!");
      } catch {
        showToast("Payment received; activating shortly.");
      } finally {
        setBusy(false);
      }
    } catch {
      showToast("Could not start payment. Please try again.");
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
            Could not load. Tap to retry
          </button>
        ) : (
          <Spinner color={GOLD} />
        )}
      </div>
    );
  }

  const s = status;
  const remaining = remainingOf(s);
  const daysLeft = s.periodEnd ? Math.min(9999, Math.max(0, Math.floor((new Date(s.periodEnd).getTime() - Date.now()) / 86_400_000))) : null;
  const locked = s.active && remaining > 0;
  const until = s.periodEnd ? ` till ${new Date(s.periodEnd).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : "";
  const features: Array<{ icon: typeof Languages; title: string; sub: string }> = [
    { icon: Languages, title: "45,000 characters every month", sub: "About 1,500 everyday messages" },
    { icon: Globe, title: "400+ languages", sub: "Every Indian language and the world's major ones" },
    { icon: Sparkles, title: "Automatic translation", sub: "Incoming messages, in your language" },
    { icon: CalendarDays, title: "No auto-debit", sub: "30 days per payment. Renew anytime" },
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
              {s.active ? "PREMIUM · ACTIVE" : "INDOOCHAT PREMIUM"}
            </span>
            <p className="mt-5 whitespace-pre-line text-center text-[28px] font-semibold leading-[1.2] tracking-[-0.5px] text-white">
              {"Talk to anyone,\nin any language."}
            </p>
            <span className="my-6 h-px w-8" style={{ background: `${GOLD}80` }} />
            {s.available ? (
              <>
                <div className="flex items-end justify-center">
                  <span className="text-[44px] font-light leading-none tracking-[-1px] text-white">{money(s)}</span>
                  <span className="mb-1.5 ms-2 text-[15px] text-[#9A9893]">per month</span>
                </div>
                <p className="mt-2 text-[13px] text-[#6F6E6A]">{perDay(s)}</p>
              </>
            ) : (
              <p className="text-[18px] text-white">Coming soon in your country</p>
            )}
          </div>
        </div>

        <div className="mx-auto max-w-[720px] px-5 pb-3 pt-6">
          {s.active && (
            <div className="mb-7 rounded-[18px] p-5" style={{ background: card, border: `1px solid ${line}` }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-[2px]" style={{ color: muted }}>
                  CHARACTERS LEFT
                </span>
                {daysLeft != null && <span className="text-[13px]" style={{ color: muted }}>{`${daysLeft} days left`}</span>}
              </div>
              <div className="mt-2.5 flex items-end">
                <span className="text-[34px] font-light leading-none tracking-[-0.5px]" style={{ color: text }}>
                  {fmt(remaining)}
                </span>
                <span className="mb-[3px] ms-1.5 text-[14px]" style={{ color: muted }}>{`/ ${fmt(s.charLimit)}`}</span>
              </div>
              <div className="mt-4 h-[3px] overflow-hidden rounded-[2px]" style={{ background: line }}>
                <div className="h-full" style={{ width: `${s.charLimit === 0 ? 0 : (remaining / s.charLimit) * 100}%`, background: GOLD }} />
              </div>
            </div>
          )}
          <p className="text-[12px] font-semibold tracking-[2px]" style={{ color: muted }}>
            INCLUDED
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

      {s.available && (
        <div className="shrink-0 px-5 py-3.5" style={{ background: card, borderTop: `1px solid ${line}` }}>
          <div className="mx-auto flex max-w-[720px] flex-col items-center">
            <button
              type="button"
              disabled={busy || locked}
              onClick={buy}
              className="flex h-[54px] w-full items-center justify-center rounded-[14px] text-[16px] font-semibold tracking-[0.2px]"
              style={
                busy || locked
                  ? { background: line, color: muted }
                  : { background: dark ? GOLD : INK, color: dark ? INK : "#FFFFFF" }
              }
            >
              {busy ? <Spinner size={20} color={muted} /> : locked ? `Plan active${until}` : s.active ? `Renew  ·  ${money(s)}` : `Continue  ·  ${money(s)}`}
            </button>
            <p className="mt-2.5 text-[12px]" style={{ color: muted }}>
              {locked ? "You can renew once your characters run out or the plan ends" : "Secure payment by Cashfree"}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
