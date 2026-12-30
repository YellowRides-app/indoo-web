"use client";

import { useEffect, useState } from "react";
import { Lock, ShieldCheck } from "lucide-react";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";

/** Lock only after the web has been minimised, hidden or closed for this long. */
const LOCK_AFTER_MS = 5 * 60 * 1000;
const AWAY_KEY = "indoochat-app-away-since";
const LOCKED_KEY = "indoochat-app-locked";

export function AppLockGate() {
  const t = useT();
  const appLockPin = useChatStore((s) => s.appLockPin);
  const appLocked = useChatStore((s) => s.appLocked);
  const setAppLocked = useChatStore((s) => s.setAppLocked);
  const [pinInput, setPinInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Note when the user leaves (minimise, other tab, close) and, on return, lock once
  // if they were away for LOCK_AFTER_MS or longer. Using the app never locks it.
  useEffect(() => {
    if (!appLockPin) return;
    const read = (k: string) => {
      try {
        return localStorage.getItem(k);
      } catch {
        return null;
      }
    };
    const markAway = () => {
      try {
        if (!read(AWAY_KEY)) localStorage.setItem(AWAY_KEY, String(Date.now()));
      } catch {}
    };
    const checkReturn = () => {
      if (document.hidden) return;
      const since = Number(read(AWAY_KEY) || 0);
      try {
        localStorage.removeItem(AWAY_KEY);
      } catch {}
      if (read(LOCKED_KEY) === "1" || (since && Date.now() - since >= LOCK_AFTER_MS)) {
        setAppLocked(true);
      }
    };
    checkReturn(); // page opened again after closing / reloading
    const onVisibility = () => (document.hidden ? markAway() : checkReturn());
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", markAway);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", markAway);
    };
  }, [appLockPin, setAppLocked]);

  if (!appLockPin || !appLocked) return null;

  const handleUnlock = () => {
    if (pinInput === appLockPin) {
      setPinInput("");
      setError(null);
      setAppLocked(false);
    } else {
      setError(t("web_app_lock_incorrect", undefined, "Incorrect passcode. Try again."));
      setPinInput("");
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--bg-primary)]/95 p-6 backdrop-blur-md">
      <div className="w-full max-w-sm space-y-5 rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-6 text-center shadow-[var(--shadow-modal)]">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--badge-primary-bg)] text-[var(--primary)]">
          <Lock className="h-7 w-7" />
        </div>
        <div>
          <h2 className="text-[19px] font-bold text-[var(--text-primary)]">{t("profile_indoochat_is_locked")}</h2>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            {t("web_app_lock_subtitle", undefined, "Enter your App Lock PIN to continue chatting")}
          </p>
        </div>

        <input
          type="password" autoComplete="new-password"
          inputMode="numeric"
          maxLength={8}
          autoFocus
          value={pinInput}
          onChange={(e) => {
            setPinInput(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => e.key === "Enter" && handleUnlock()}
          placeholder={t("web_app_lock_pin_hint", undefined, "Enter PIN")}
          className="w-full rounded-[20px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 py-3 text-center text-[18px] font-bold tracking-[0.4em] outline-none focus:border-2 focus:border-[var(--primary)]"
        />

        {error && <p className="text-[12px] font-medium text-[var(--error)]">{error}</p>}

        <button
          type="button"
          onClick={handleUnlock}
          className="indoo-pressable flex h-[46px] w-full items-center justify-center gap-2 rounded-[24px] bg-[var(--primary)] text-[14px] font-semibold text-[var(--on-primary)]"
        >
          <ShieldCheck className="h-4 w-4" />
          {t("profile_unlock")}
        </button>
      </div>
    </div>
  );
}

