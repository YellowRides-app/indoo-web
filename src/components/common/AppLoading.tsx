"use client";

import { Lock } from "lucide-react";
import { useT } from "@/lib/i18n";

/** Full-screen splash shown while the web app restores the session. */
export function AppLoading() {
  const t = useT();
  return (
    <div className="relative flex h-dvh w-screen flex-col items-center justify-center overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)]">
      <div className="flex flex-col items-center">
        <div className="relative">
          <img
            src="/logo.png"
            alt="IndooChat"
            className="indoo-splash-float relative h-[88px] w-[88px] rounded-[24px] object-cover shadow-[0_12px_32px_rgba(15,23,42,0.28)]"
          />
        </div>

        <span className="mt-7 text-[22px] font-semibold tracking-tight text-[var(--primary)]">IndooChat</span>

        <div className="mt-5 h-[3px] w-44 overflow-hidden rounded-full bg-[var(--appbar-border)]">
          <div className="indoo-splash-bar h-full w-2/5 rounded-full bg-[var(--primary)]" />
        </div>
      </div>

      <p className="absolute bottom-10 flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
        <Lock className="h-3.5 w-3.5" />
        {t("calls_incoming_e2e", undefined, "End-to-end encrypted")}
      </p>
    </div>
  );
}
