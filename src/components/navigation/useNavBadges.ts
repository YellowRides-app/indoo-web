"use client";

import { useEffect } from "react";
import { isDevLocalSession } from "@/services/apiClient";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { allViewed, readMutedStatusUsers, statusApi } from "@/components/status/statusApi";
import { fetchCallHistory } from "@/components/calls/callApi";

/** Missed calls newer than this are counted on the Calls badge; set when the Calls tab opens. */
const CALLS_SEEN_KEY = "indoochat-web-calls-seen-at";
const POLL_MS = 60_000;

function callsSeenAt(): number {
  if (typeof window === "undefined") return 0;
  return Number(window.localStorage.getItem(CALLS_SEEN_KEY) || 0);
}

/**
 * Feeds the rail / bottom-nav badges (Spec §4): people with new (unviewed, not muted)
 * statuses, and incoming calls missed since the Calls tab was last opened.
 * Mount once (the chat page), not in each nav bar.
 */
export function useNavBadges() {
  const activeNavTab = useChatStore((s) => s.activeNavTab);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const auth = useAuthStore.getState();
      if (!auth.isHydrated || !auth.accessToken || isDevLocalSession()) return;
      const st = useChatStore.getState();
      if (st.activeNavTab === "calls") {
        window.localStorage.setItem(CALLS_SEEN_KEY, String(Date.now()));
        st.setMissedCallBadgeCount(0);
      } else {
        try {
          const seen = callsSeenAt();
          const calls = await fetchCallHistory(50);
          const missed = calls.filter(
            (c) => c.direction === "incoming" && (c.status === "MISSED" || c.status === "CANCELLED") && c.createdAt > seen
          ).length;
          if (alive) useChatStore.getState().setMissedCallBadgeCount(missed);
        } catch {
          // keep the last count
        }
      }
      try {
        const muted = new Set(readMutedStatusUsers());
        const feed = await statusApi.getFeed();
        const fresh = feed.filter((u) => !muted.has(u.userId) && u.statuses.length > 0 && !allViewed(u)).length;
        if (alive) useChatStore.getState().setUnviewedStatusCount(fresh);
      } catch {
        // keep the last count
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [activeNavTab]);
}
