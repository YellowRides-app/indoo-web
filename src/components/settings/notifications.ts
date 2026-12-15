"use client";

import { userService } from "@/services/userService";
import { translate } from "@/lib/i18n";
import type { NotificationPreferences } from "@/types/api";

/**
 * Browser notifications (spec §18) that follow Alerts & Pulse:
 * Push Notifications (globalEnabled) gates them, message previews follow
 * messagePreview, Notification Tone (sound) decides silent or not, and muted
 * chats never notify. The prefs live on the server
 * (/users/me/notification-preferences) and are cached here for the WS handler.
 */

const KEY = "indoochat-notification-prefs";
const DEFAULTS: NotificationPreferences = { globalEnabled: true, messagePreview: true, sound: true, vibration: true };

let cached: NotificationPreferences | null = null;
let fetched = false;

function read(): NotificationPreferences {
  if (cached) return cached;
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    cached = raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<NotificationPreferences>) } : DEFAULTS;
  } catch {
    cached = DEFAULTS;
  }
  return cached;
}

/** Called by Alerts & Pulse whenever it loads or saves the server prefs. */
export function setCachedNotificationPrefs(p: NotificationPreferences) {
  cached = {
    globalEnabled: p.globalEnabled,
    messagePreview: p.messagePreview,
    sound: p.sound,
    vibration: p.vibration,
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(cached));
  } catch {
    // storage blocked
  }
}

/** Current prefs; refreshed from the server once per page load. */
export function notificationPrefs(): NotificationPreferences {
  if (!fetched && typeof window !== "undefined") {
    fetched = true;
    void userService
      .getNotificationPreferences()
      .then(setCachedNotificationPrefs)
      .catch(() => undefined);
  }
  return read();
}

export function canNotify(): boolean {
  return typeof Notification !== "undefined" && Notification.permission === "granted" && notificationPrefs().globalEnabled;
}

/** True while a chat is muted (forever, or until a time still in the future). */
export function isChatMuted(chat?: { isMuted?: boolean; muteUntil?: number | string | null } | null): boolean {
  if (!chat?.isMuted) return false;
  if (chat.muteUntil == null) return true;
  const until = typeof chat.muteUntil === "number" ? chat.muteUntil : Date.parse(chat.muteUntil);
  return !Number.isFinite(until) || until <= 0 || until > Date.now();
}

function show(title: string, opts: NotificationOptions & { onClick?: () => void }): Notification | null {
  try {
    const { onClick, ...rest } = opts;
    const n = new Notification(title, { icon: "/logo.png", silent: !notificationPrefs().sound, ...rest });
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
    return n;
  } catch {
    // Some browsers only allow notifications from a service worker.
    return null;
  }
}

/** New message while the tab is in the background. */
export function notifyMessage(args: {
  conversationId: string;
  title?: string | null;
  text?: string | null;
  avatarUrl?: string | null;
  chat?: { isMuted?: boolean; muteUntil?: number | string | null } | null;
  onClick?: () => void;
}): void {
  if (typeof document !== "undefined" && !document.hidden) return;
  if (!canNotify() || isChatMuted(args.chat)) return;
  const preview = notificationPrefs().messagePreview && args.text?.trim() ? args.text : translate("web_notification_new_message", undefined, "New message");
  show(args.title || "IndooChat", {
    body: preview,
    icon: args.avatarUrl || "/logo.png",
    tag: `chat-${args.conversationId}`,
    onClick: args.onClick,
  });
}

/** Incoming call while the tab is in the background. */
export function notifyIncomingCall(args: { callId: string; name?: string | null; video: boolean; avatarUrl?: string | null }): void {
  if (typeof document !== "undefined" && !document.hidden) return;
  if (!canNotify()) return;
  show(args.name || "IndooChat", {
    body: translate(args.video ? "calls_status_incoming_video" : "calls_status_incoming_voice"),
    icon: args.avatarUrl || "/logo.png",
    tag: `call-${args.callId}`,
    requireInteraction: true,
  });
}

const DISMISS_KEY = "indoochat-notification-prompt-dismissed";

export function shouldPromptForNotifications(): boolean {
  if (typeof Notification === "undefined" || Notification.permission !== "default") return false;
  try {
    return localStorage.getItem(DISMISS_KEY) !== "1";
  } catch {
    return true;
  }
}

export function dismissNotificationPrompt() {
  try {
    localStorage.setItem(DISMISS_KEY, "1");
  } catch {
    // storage blocked
  }
}
