"use client";

import { create } from "zustand";
import { useChatTheme, type ChatTheme } from "@/components/settings/chatTheme";

/**
 * chat_wallpaper_controller.dart ConversationThemeController: a chat may have
 * its own wallpaper (saved under "chat_wallpaper_<conversationId>"); chats
 * without one follow the app-wide theme from settings/chatTheme.ts.
 */
const keyFor = (conversationId: string) => `chat_wallpaper_${conversationId}`;

function read(conversationId: string): ChatTheme | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(keyFor(conversationId));
    return raw ? (JSON.parse(raw) as ChatTheme) : null;
  } catch {
    return null;
  }
}

interface ConversationThemeState {
  /** conversationId -> own theme, or null when it follows the global one. */
  own: Record<string, ChatTheme | null>;
  load: (conversationId: string) => void;
  setTheme: (conversationId: string, theme: ChatTheme) => void;
  resetToGlobal: (conversationId: string) => void;
}

export const useConversationTheme = create<ConversationThemeState>((set, get) => ({
  own: {},
  load: (conversationId) => {
    if (conversationId in get().own) return;
    set((s) => ({ own: { ...s.own, [conversationId]: read(conversationId) } }));
  },
  setTheme: (conversationId, theme) => {
    set((s) => ({ own: { ...s.own, [conversationId]: theme } }));
    try {
      localStorage.setItem(keyFor(conversationId), JSON.stringify(theme));
    } catch {
      // A large gallery picture can exceed the storage quota.
    }
  },
  resetToGlobal: (conversationId) => {
    set((s) => ({ own: { ...s.own, [conversationId]: null } }));
    try {
      localStorage.removeItem(keyFor(conversationId));
    } catch {
      // ignore
    }
  },
}));

/** watchChatWallpaper(): per-chat wallpaper if set, otherwise the global default. */
export function useChatWallpaper(conversationId: string): { theme: ChatTheme; hasOwn: boolean } {
  const global = useChatTheme((s) => s.theme);
  const own = useConversationTheme((s) => s.own[conversationId]);
  if (own === undefined && typeof window !== "undefined") {
    // Lazy first read; setState inside render is avoided by deferring.
    queueMicrotask(() => useConversationTheme.getState().load(conversationId));
  }
  return { theme: own ?? global, hasOwn: Boolean(own) };
}
