"use client";
import { User } from "lucide-react";

import { People, ProfileCircle } from "iconsax-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { useAuthedSrc } from "@/components/status/statusApi";
import { useEffect, useState } from "react";
import { userService } from "@/services/userService";
import { isDevLocalSession } from "@/services/apiClient";
import { indooDb } from "@/db/indooDb";

/*
 * Profile photos come as signed storage links that stop working after an hour, but the
 * web keeps them in its local cache. When one fails, fetch the user's profile for a
 * fresh link (once per user per minute), show it, and update the cached chats too.
 */
const AVATAR_OWNER = /(?:^|\/)avatars\/([0-9a-f-]{36})\//i;
/** Chat members come with a bare storage key ("avatars/<user>/<file>"), not a link. */
const isBareKey = (url: string) => !/^(https?:|blob:|data:|\/)/i.test(url);
const freshAvatar = new Map<string, Promise<string | null>>();
const AVATAR_URL_CACHE_KEY = "indoochat-avatar-urls-v1";
const AVATAR_URL_TTL_MS = 45 * 60_000;
const resolvedAvatarMem = new Map<string, { url: string; at: number }>();
let resolvedCacheLoaded = false;

function loadResolvedAvatarCache() {
  if (resolvedCacheLoaded || typeof window === "undefined") return;
  resolvedCacheLoaded = true;
  try {
    const raw = window.localStorage.getItem(AVATAR_URL_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, { url: string; at: number }>;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.url === "string" && now - v.at < AVATAR_URL_TTL_MS) {
        resolvedAvatarMem.set(k, v);
      }
    }
  } catch {
    // Ignore malformed cache entries.
  }
}

function getCachedAvatarUrl(src?: string | null): string | null {
  if (!src) return null;
  loadResolvedAvatarCache();
  const entry = resolvedAvatarMem.get(src);
  if (!entry) return null;
  if (Date.now() - entry.at >= AVATAR_URL_TTL_MS) {
    resolvedAvatarMem.delete(src);
    return null;
  }
  return entry.url;
}

function setCachedAvatarUrl(src: string, url: string) {
  loadResolvedAvatarCache();
  resolvedAvatarMem.set(src, { url, at: Date.now() });
  if (typeof window === "undefined") return;
  try {
    const entries = Array.from(resolvedAvatarMem.entries()).slice(-200);
    window.localStorage.setItem(AVATAR_URL_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors.
  }
}

function refreshAvatar(staleUrl: string): Promise<string | null> {
  if (isDevLocalSession()) return Promise.resolve(null);
  const userId = staleUrl.match(AVATAR_OWNER)?.[1];
  if (!userId) return Promise.resolve(null);
  let job = freshAvatar.get(userId);
  if (!job) {
    job = userService
      .getUserById(userId)
      .then(async (u) => {
        const url = u.avatarThumbnailUrl || u.avatarUrl || null;
        if (url) {
          setCachedAvatarUrl(staleUrl, url);
          await indooDb.chats
            .filter((c) => c.peerUserId === userId || c.avatarUrl === staleUrl)
            .modify({ avatarUrl: url })
            .catch(() => undefined);
        }
        return url;
      })
      .catch(() => null);
    freshAvatar.set(userId, job);
    setTimeout(() => freshAvatar.delete(userId), 60_000);
  }
  return job;
}

interface AvatarProps {
  /** No-photo look: "icon" (default), "initials" (contact picker) or "plain" (grey outline user, You tab). */
  fallback?: "icon" | "initials" | "plain";
  name: string;
  src?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  isOnline?: boolean;
  isGroup?: boolean;
  className?: string;
  ringColor?: string;
}

const SIZE_PX: Record<NonNullable<AvatarProps["size"]>, number> = {
  xs: 32,
  sm: 40,
  md: 48,
  lg: 64,
  xl: 96,
};

const SIZE_CLASSES: Record<NonNullable<AvatarProps["size"]>, string> = {
  xs: "h-[32px] w-[32px]",
  sm: "h-[40px] w-[40px]",
  md: "h-[48px] w-[48px]",
  lg: "h-[64px] w-[64px]",
  xl: "h-[96px] w-[96px]",
};

/** Phone's _initials: first letters of the first and last word, skipping "+91…" parts. */
function initialsOf(name: string): string {
  const parts = (name || "").trim().split(/\s+/).filter((p) => p && !p.startsWith("+"));
  if (!parts.length) return "";
  const first = [...parts[0]][0] ?? "";
  const second = parts.length > 1 ? ([...parts[parts.length - 1]][0] ?? "") : "";
  return (first + second).toUpperCase();
}

/**
 * A profile photo URL that can be shown: bare storage keys are swapped for the user's
 * real link, and an expired link is refreshed once when the image fails to load.
 */
export function useAvatarSrc(src?: string | null) {
  const [fresh, setFresh] = useState<{ from: string; url: string } | null>(() => {
    if (!src) return null;
    const cached = getCachedAvatarUrl(src);
    return cached ? { from: src, url: cached } : null;
  });
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
    if (!src) return;
    const cached = getCachedAvatarUrl(src);
    if (cached) setFresh({ from: src, url: cached });
  }, [src]);
  // A bare storage key can't be shown: swap it for the user's real link right away.
  useEffect(() => {
    if (!src || !isBareKey(src) || fresh?.from === src || getCachedAvatarUrl(src)) return;
    let alive = true;
    void refreshAvatar(src).then((url) => {
      if (!alive) return;
      if (url) setFresh({ from: src, url });
      else setBroken(true);
    });
    return () => {
      alive = false;
    };
  }, [src, fresh?.from]);
  const cachedOrFresh = src ? (fresh?.from === src ? fresh.url : getCachedAvatarUrl(src)) : null;
  const effective = cachedOrFresh || (src && isBareKey(src) ? null : src);
  // Group icons are stored as `<gateway>/media/{id}/file`, which needs the login token.
  const shown = useAuthedSrc(effective || null);
  const onImgError = () => {
    if (!src || fresh?.from === src) {
      if (src) resolvedAvatarMem.delete(src);
      setBroken(true);
      return;
    }
    void refreshAvatar(src).then((url) => {
      if (url && url !== src) setFresh({ from: src, url });
      else setBroken(true);
    });
  };
  return { shown, broken, onImgError };
}

export function Avatar({
  name,
  src,
  size = "md",
  isOnline,
  isGroup = false,
  className,
  ringColor = "var(--bg-primary)",
  fallback = "icon",
}: AvatarProps) {
  const t = useT();
  const { shown, broken, onImgError } = useAvatarSrc(src);
  const px = SIZE_PX[size];
  const iconSize = Math.round(px * (isGroup ? 0.5 : 0.56));
  const dotSize = size === "xs" ? 10 : size === "lg" || size === "xl" ? 14 : 12;

  return (
    <div className={cn("relative inline-flex shrink-0 items-center justify-center", className)}>
      {src && shown && !broken ? (
        <img
          src={shown}
          onError={onImgError}
          alt={name}
          loading="eager"
          decoding="async"
          className={cn("rounded-full object-cover bg-[var(--bg-secondary)]", SIZE_CLASSES[size])}
        />
      ) : (
        <div
          role="img"
          aria-label={name}
          className={cn(
            "flex items-center justify-center rounded-full bg-[var(--bg-secondary)] select-none",
            SIZE_CLASSES[size]
          )}
        >
          {fallback === "initials" && !isGroup && initialsOf(name) ? (
            <span className="font-semibold tracking-[0.5px] text-[var(--text-secondary)]" style={{ fontSize: Math.round(px * 0.3) }}>
              {initialsOf(name)}
            </span>
          ) : fallback === "plain" && !isGroup ? (
            <User size={Math.round(px * 0.42)} strokeWidth={1.6} className="text-[var(--text-tertiary)]" />
          ) : isGroup ? (
            <People
              size={iconSize}
              variant="Bold"
              color="var(--primary)"
              style={{ opacity: 0.85 }}
            />
          ) : (
            <ProfileCircle
              size={iconSize}
              variant="Bold"
              color="var(--primary)"
              style={{ opacity: 0.85 }}
            />
          )}
        </div>
      )}

      {isOnline && (
        <span
          style={{
            width: dotSize,
            height: dotSize,
            backgroundColor: "var(--online)",
            boxShadow: `0 0 0 2px ${ringColor}`,
          }}
          className="absolute bottom-0 right-0 rounded-full"
          title={t("chat_appbar_online")}
        />
      )}
    </div>
  );
}
