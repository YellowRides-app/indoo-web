"use client";

import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";

export function WelcomeScreen() {
  const setNewChatModalOpen = useChatStore((s) => s.setNewChatModalOpen);
  const t = useT();

  return (
    <div className="chat-canvas flex h-full w-full flex-col items-center justify-center px-8 text-center">
      <div className="flex max-w-sm flex-col items-center space-y-4">
        <img
          src="/logo.png"
          alt="IndooChat"
          className="h-24 w-24 rounded-[22px] object-cover shadow-[var(--shadow-card)]"
        />

        <div className="space-y-1.5">
          <h2 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
            {t("home_empty_title")}
          </h2>
          <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">
            {t("home_empty_subtitle")}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setNewChatModalOpen(true)}
          className="indoo-pressable mt-2 inline-flex h-[48px] items-center justify-center rounded-[24px] bg-[var(--primary)] px-6 text-[15px] font-semibold text-[var(--on-primary)] shadow-sm hover:opacity-95"
        >
          {t("chat_list_new_chat")}
        </button>
      </div>
    </div>
  );
}
