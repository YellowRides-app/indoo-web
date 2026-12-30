"use client";

import { useEffect } from "react";
import { Lock } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useAnimationPrefs } from "@/components/settings/animationPrefs";
import { SplashCanvas } from "@/components/settings/SplashCanvas";

/** Full-screen splash matching the IndooChat deep emerald-to-midnight brand screen. */
export function AppLoading() {
  const t = useT();
  const splashStyle = useAnimationPrefs((s) => s.splashStyle);
  const hydrate = useAnimationPrefs((s) => s.hydrate);
  useEffect(() => {
    hydrate();
  }, [hydrate]);

  return (
    <div
      className="relative flex h-dvh w-full flex-col items-center justify-center overflow-hidden text-white select-none"
      style={{
        background:
          "radial-gradient(circle at 18% 12%, #0F847D 0%, #0B6E69 28%, #094F54 62%, #073B4C 100%)",
      }}
    >
      <div className="h-full w-full">
        <SplashCanvas style={splashStyle} showWordmark />
      </div>

      <p className="pointer-events-none absolute bottom-10 flex items-center gap-1.5 text-[13px] font-medium text-[#E8EEF0]/75">
        <Lock className="h-3.5 w-3.5" />
        {t("calls_incoming_e2e", undefined, "End-to-end encrypted")}
      </p>
    </div>
  );
}
