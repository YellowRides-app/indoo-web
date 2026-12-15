"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/useAuthStore";
import { useT } from "@/lib/i18n";

export default function HomePage() {
  const t = useT();
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const isHydrated = useAuthStore((s) => s.isHydrated);

  useEffect(() => {
    if (!isHydrated) return;
    if (accessToken) {
      router.replace("/chat");
    } else {
      router.replace("/login");
    }
  }, [accessToken, isHydrated, router]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#f0f4f8] dark:bg-[#090b0f]">
      <img
        src="/logo.png"
        alt="IndooChat"
        className="h-14 w-auto animate-pulse object-contain"
      />
      <div className="h-1 w-40 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
        <div className="h-full w-1/2 animate-[pulse_1.2s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-sky-400 to-emerald-400" />
      </div>
      <p className="text-xs tracking-wide text-slate-500 dark:text-slate-400">
        {t("web_loading_web", undefined, "Loading IndooChat Web...")}
      </p>
    </div>
  );
}

