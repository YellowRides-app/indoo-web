import { useSyncExternalStore } from "react";

const STORAGE_PREFIX = "indoochat:draft:";
const listeners = new Set<() => void>();
const memoryCache = new Map<string, string>();
let initialized = false;

function ensureLoaded() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        const chatId = k.slice(STORAGE_PREFIX.length);
        const val = localStorage.getItem(k);
        if (chatId && val) memoryCache.set(chatId, val);
      }
    }
  } catch {
    // ignore storage access issues
  }
}

function notify() {
  listeners.forEach((cb) => cb());
}

export function getChatDraft(chatId: string): string {
  if (!chatId) return "";
  ensureLoaded();
  return memoryCache.get(chatId) ?? "";
}

export function setChatDraft(chatId: string, text: string): void {
  if (!chatId) return;
  ensureLoaded();
  const normalized = text;
  if (!normalized.trim()) {
    if (!memoryCache.has(chatId)) return;
    memoryCache.delete(chatId);
    try {
      localStorage.removeItem(`${STORAGE_PREFIX}${chatId}`);
    } catch {
      // ignore
    }
  } else {
    if (memoryCache.get(chatId) === normalized) return;
    memoryCache.set(chatId, normalized);
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${chatId}`, normalized);
    } catch {
      // ignore
    }
  }
  notify();
}

export function clearChatDraft(chatId: string): void {
  setChatDraft(chatId, "");
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useChatDraft(chatId: string): string {
  return useSyncExternalStore(
    subscribe,
    () => getChatDraft(chatId),
    () => ""
  );
}

/** Signing out: unsent text must not stay in this browser. */
export function clearAllChatDrafts(): void {
  ensureLoaded();
  for (const chatId of [...memoryCache.keys()]) clearChatDraft(chatId);
}
