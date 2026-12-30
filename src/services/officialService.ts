import { create } from "zustand";
import { apiRequest, isDevLocalSession } from "@/services/apiClient";
import { DEV_OFFICIAL_MESSAGES } from "@/services/devLocalData";

/** The official IndooChat account (phone: features/official/official_feed.dart). */
export const OFFICIAL_ACCOUNT_ID = "00000000-0000-0000-0000-0000000000a1";

export interface OfficialMessage {
  id: string;
  title: string | null;
  body: string;
  createdAt: number; // epoch ms
}

interface OfficialFeedState {
  messages: OfficialMessage[]; // oldest first
  about: string;
  lastReadAt: number | null;
  loaded: boolean;
}

const READ_KEY = "indoochat-official-last-read-at";

function parseMessage(raw: Record<string, unknown>): OfficialMessage {
  const title = typeof raw.title === "string" && raw.title.trim() ? raw.title : null;
  const at = Date.parse(String(raw.createdAt ?? ""));
  return {
    id: String(raw.id),
    title,
    body: raw.body == null ? "" : String(raw.body),
    createdAt: Number.isFinite(at) ? at : Date.now(),
  };
}

function readLastRead(): number | null {
  if (typeof window === "undefined") return null;
  const v = Number(window.localStorage.getItem(READ_KEY));
  return Number.isFinite(v) && v > 0 ? v : null;
}

export const useOfficialFeed = create<OfficialFeedState>(() => ({
  messages: [],
  about: "",
  lastReadAt: readLastRead(),
  loaded: false,
}));

export function officialUnread(state: OfficialFeedState): number {
  const { lastReadAt, messages } = state;
  return lastReadAt == null ? messages.length : messages.filter((m) => m.createdAt > lastReadAt).length;
}

let officialInFlight: Promise<void> | null = null;
let lastOfficialRefreshAt = 0;

export const officialService = {
  /** Read-only broadcast feed: GET /official/messages (not end-to-end encrypted). */
  async refresh(): Promise<void> {
    if (isDevLocalSession()) {
      useOfficialFeed.setState({
        messages: DEV_OFFICIAL_MESSAGES,
        about: "Official announcements and product updates from IndooChat.",
        lastReadAt: readLastRead(),
        loaded: true,
      });
      return;
    }
    if (officialInFlight) return officialInFlight;
    if (Date.now() - lastOfficialRefreshAt < 30_000 && useOfficialFeed.getState().loaded) return;

    officialInFlight = (async () => {
      try {
        const data = await apiRequest<{ messages?: Record<string, unknown>[]; about?: string }>(
          "/official/messages?limit=100",
          { method: "GET" }
        );
        const messages = (data?.messages ?? [])
          .map(parseMessage)
          .sort((a, b) => a.createdAt - b.createdAt);
        lastOfficialRefreshAt = Date.now();
        useOfficialFeed.setState({
          messages,
          about: data?.about ?? "",
          lastReadAt: readLastRead(),
          loaded: true,
        });
      } catch {
        // Offline or signed out: keep what we have.
        useOfficialFeed.setState({ loaded: true });
      }
    })().finally(() => {
      officialInFlight = null;
    });

    return officialInFlight;
  },

  /** A live OFFICIAL_MESSAGE socket frame. */
  addLive(raw: Record<string, unknown>): void {
    const m = parseMessage(raw);
    const { messages } = useOfficialFeed.getState();
    if (messages.some((x) => x.id === m.id)) return;
    useOfficialFeed.setState({ messages: [...messages, m], loaded: true });
  },

  markRead(): void {
    const { messages, lastReadAt } = useOfficialFeed.getState();
    const at = messages.length ? messages[messages.length - 1].createdAt : Date.now();
    if (lastReadAt != null && at <= lastReadAt) return;
    useOfficialFeed.setState({ lastReadAt: at });
    if (typeof window !== "undefined") window.localStorage.setItem(READ_KEY, String(at));
  },
};
