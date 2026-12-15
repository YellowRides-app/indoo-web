"use client";

import { useEffect, useState } from "react";
import { NotificationBing } from "iconsax-react";
import { X } from "lucide-react";
import { useAuthStore } from "@/store/useAuthStore";
import { useT } from "@/lib/i18n";
import { dismissNotificationPrompt, shouldPromptForNotifications } from "./notifications";

/**
 * Web extra (spec §19): asks once to turn on desktop notifications for new
 * messages and calls. Hidden after the browser answers or the user closes it.
 */
export function NotificationPrompt() {
  const t = useT();
  const signedIn = useAuthStore((s) => !!s.accessToken);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!signedIn) return setShow(false);
    // Give the app a moment to load before asking.
    const id = window.setTimeout(() => setShow(shouldPromptForNotifications()), 4000);
    return () => window.clearTimeout(id);
  }, [signedIn]);

  if (!show) return null;
  return (
    <div className="fixed bottom-4 left-4 z-[110] flex max-w-[360px] items-start gap-3 rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-4 text-[var(--text-primary)] shadow-[var(--shadow-modal)] max-[599px]:bottom-20 max-[599px]:left-3 max-[599px]:right-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--badge-primary-bg)]">
        <NotificationBing size={20} color="var(--primary)" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold">{t("web_notifications_prompt_title", undefined, "Turn on desktop notifications")}</p>
        <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
          {t("web_notifications_prompt_body", undefined, "Get notified of new messages and calls while IndooChat is in the background.")}
        </p>
        <button
          type="button"
          onClick={() => {
            setShow(false);
            void Notification.requestPermission().finally(dismissNotificationPrompt);
          }}
          className="indoo-pressable mt-2 rounded-[20px] bg-[var(--primary)] px-4 py-1.5 text-[13px] font-semibold text-[var(--on-primary)]"
        >
          {t("web_notifications_prompt_enable", undefined, "Turn on")}
        </button>
      </div>
      <button
        type="button"
        aria-label={t("common_close", undefined, "Close")}
        onClick={() => {
          setShow(false);
          dismissNotificationPrompt();
        }}
        className="indoo-pressable rounded-full p-1 hover:bg-[var(--chatlist-active)]"
      >
        <X className="h-4 w-4 text-[var(--text-secondary)]" />
      </button>
    </div>
  );
}
