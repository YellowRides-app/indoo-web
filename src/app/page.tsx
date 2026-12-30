"use client";

import { AppLoading } from "@/components/common/AppLoading";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/useAuthStore";

export default function HomePage() {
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

  return <AppLoading />;
}

