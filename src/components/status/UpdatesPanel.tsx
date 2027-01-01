"use client";
/* eslint-disable @next/next/no-img-element -- blob: and gateway media URLs, not optimisable by next/image */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Add, ArrowDown2, ArrowUp2, Camera, CloseCircle, Edit2, EyeSlash, SearchNormal1, User } from "iconsax-react";
import { Loader2, X } from "lucide-react";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  allViewed,
  latestAt,
  readMutedStatusUsers,
  readSeenOwnStatuses,
  statusApi,
  statusTimeLabel,
  writeMutedStatusUsers,
  type StatusFeedUser,
  type StatusItem,
} from "./statusApi";
import { StatusViewer, myViewerUser, viewerUserFromFeed, type ViewerUser } from "./StatusViewer";
import { TextStatusComposer } from "./TextStatusComposer";
import { MediaStatusComposer } from "./MediaStatusComposer";
import { QuickCameraModal } from "@/components/chat/QuickCameraModal";
import { useAvatarSrc } from "@/components/common/Avatar";

/**
 * Updates tab (phone: features/status/screen/updates_screen.dart):
 * header with search (and camera on narrow screens), My status, Recent /
 * Viewed / Muted sections.
 */
export function UpdatesPanel() {
  const t = useT();
  const user = useAuthStore((s) => s.user);
  const showToast = useChatStore((s) => s.showToast);
  const setUnviewedStatusCount = useChatStore((s) => s.setUnviewedStatusCount);

  const [mine, setMine] = useState<StatusItem[]>([]);
  const [others, setOthers] = useState<StatusFeedUser[]>([]);
  const [seenOwn, setSeenOwn] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [muted, setMuted] = useState<string[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [viewer, setViewer] = useState<{ users: ViewerUser[]; index: number } | null>(null);
  const [textOpen, setTextOpen] = useState(false);
  const [quickCameraOpen, setQuickCameraOpen] = useState(false);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMuted(readMutedStatusUsers());
    setSeenOwn(readSeenOwnStatuses());
  }, []);

  const refresh = useCallback(async () => {
    // One failing half should not blank the whole tab.
    const [m, f] = await Promise.all([
      statusApi.getMine().catch(() => [] as StatusItem[]),
      statusApi.getFeed().catch(() => [] as StatusFeedUser[]),
    ]);
    setMine(m);
    setOthers(f);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleMute = useCallback((userId: string) => {
    setMuted((prev) => {
      const next = prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId];
      writeMutedStatusUsers(next);
      return next;
    });
  }, []);

  /** Greys the ring out locally before the next feed reload. */
  const onViewed = useCallback((statusId: string) => {
    setSeenOwn(readSeenOwnStatuses());
    setOthers((prev) =>
      prev.map((u) =>
        u.statuses.some((s) => s.id === statusId)
          ? { ...u, statuses: u.statuses.map((s) => (s.id === statusId ? { ...s, viewedByMe: true } : s)) }
          : u
      )
    );
  }, []);

  const q = query.trim().toLowerCase();
  const selfId = user?.userId;
  const matches = useCallback(
    (u: StatusFeedUser) =>
      u.userId !== selfId &&
      !muted.includes(u.userId) &&
      (!q || u.displayName.toLowerCase().includes(q)),
    [selfId, muted, q]
  );
  const recent = useMemo(() => others.filter((u) => !allViewed(u)).filter(matches), [others, matches]);
  const viewed = useMemo(() => others.filter((u) => allViewed(u)).filter(matches), [others, matches]);
  // Muted people are hidden above, so they get their own list to unmute.
  const mutedUsers = useMemo(
    () => others.filter((u) => u.userId !== selfId && muted.includes(u.userId) && (!q || u.displayName.toLowerCase().includes(q))),
    [others, selfId, muted, q]
  );

  useEffect(() => {
    setUnviewedStatusCount(
      others.filter((u) => u.userId !== selfId && !allViewed(u) && !muted.includes(u.userId)).length
    );
  }, [others, selfId, muted, setUnviewedStatusCount]);

  const myUser = mine.length ? myViewerUser(mine, user?.displayName || "My status", user?.avatarUrl) : null;
  const viewerUsers: ViewerUser[] = [
    ...(myUser ? [myUser] : []),
    ...recent.map(viewerUserFromFeed),
    ...viewed.map(viewerUserFromFeed),
  ];
  const myOffset = myUser ? 1 : 0;
  const open = (index: number) => viewerUsers.length && setViewer({ users: viewerUsers, index });

  const openSearch = () => {
    setSearching(true);
    window.setTimeout(() => searchRef.current?.focus(), 280);
  };
  const closeSearch = () => {
    setSearching(false);
    setQuery("");
  };

  const pickFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
      showToast(t("updates_failed_pick_image"));
      return;
    }
    setMediaFile(file);
  };

  const roundBtn =
    "indoo-pressable flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--text-primary)_5%,transparent)] text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]";

  return (
    <aside className="flex h-full w-full flex-col border-r border-[var(--appbar-border)] bg-[var(--chatlist-bg)]">
      <header className="flex h-[64px] shrink-0 items-center gap-2 border-b border-[var(--appbar-border)] bg-[var(--appbar-bg)] px-4">
        {searching ? (
          <div className="flex h-[40px] min-w-0 flex-1 items-center gap-3 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_5%,transparent)] px-4">
            <SearchNormal1 size={18} color="var(--text-secondary)" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && closeSearch()}
              placeholder={t("updates_search_status_hint")}
              className="min-w-0 flex-1 bg-transparent text-[15px] font-medium text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]"
            />
            {query && (
              <button aria-label={t("web_a11y_clear_search", undefined, "Clear search")} type="button" onClick={() => setQuery("")}>
                <CloseCircle size={18} variant="Bold" color="var(--text-secondary)" />
              </button>
            )}
          </div>
        ) : (
          <span className="min-w-0 flex-1 truncate text-[22px] font-bold text-[var(--appbar-text)]">
            {t("updates_screen_title")}
          </span>
        )}
        {searching ? (
          <button aria-label={t("web_a11y_close_search", undefined, "Close search")} type="button" onClick={closeSearch} className={roundBtn}>
            <X className="h-[18px] w-[18px]" />
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setQuickCameraOpen(true)}
              aria-label={t("calls_control_camera")}
              title={t("calls_control_camera")}
              className={roundBtn}
            >
              <Camera size={18} color="currentColor" />
            </button>
            <button type="button" onClick={openSearch} className={roundBtn} title={t("updates_search_status_hint")}>
              <SearchNormal1 size={18} color="currentColor" />
            </button>
          </>
        )}
      </header>

      <input
        ref={galleryRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          pickFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          pickFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      <div className="flex-1 overflow-y-auto">
        {/* My status: tap to view mine (or add), "+" always adds. */}
        <div className="px-4 py-4">
          <div
            onClick={() => (myUser ? open(0) : galleryRef.current?.click())}
            className="indoo-pressable flex cursor-pointer items-center rounded-[12px]"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                galleryRef.current?.click();
              }}
              aria-label={t("web_a11y_add_status", undefined, "Add status")}
              className="relative h-[56px] w-[56px] shrink-0"
            >
              <MyStatusAvatar
                photoUrl={user?.avatarUrl}
                hasStatus={mine.length > 0}
                allSeen={mine.length > 0 && mine.every((s) => seenOwn.has(s.id))}
              />
              <span className="absolute -bottom-[2px] -right-[2px] flex h-[20px] w-[20px] items-center justify-center rounded-full border-2 border-[var(--chatlist-bg)] bg-[var(--primary)]">
                <Add size={12} color="#fff" />
              </span>
            </button>
            <div className="ml-4 min-w-0 flex-1">
              <p className="truncate text-[16px] font-bold text-[var(--text-primary)]">{t("camera_my_status")}</p>
              <p className="mt-[2px] truncate text-[14px] text-[var(--text-secondary)]">
                {mine.length === 0
                  ? t("updates_tap_add_status")
                  : `${mine.length} update${mine.length === 1 ? "" : "s"} · ${statusTimeLabel(mine[0].createdAt)}`}
              </p>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setTextOpen(true);
              }}
              aria-label={t("web_a11y_text_status", undefined, "Text status")}
              className="flex h-[40px] w-[40px] items-center justify-center rounded-full bg-[var(--badge-primary-bg)]"
            >
              <Edit2 size={18} color="var(--primary)" />
            </button>
          </div>
        </div>

        {loading && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />
          </div>
        )}

        {!loading && recent.length === 0 && viewed.length === 0 && (
          <p className="px-4 py-10 text-center text-[15px] text-[var(--text-secondary)]">
            {q ? t("web_updates_no_match", undefined, "No matching updates.") : t("web_updates_none", undefined, "No updates from your contacts yet.")}
          </p>
        )}

        {recent.length > 0 && (
          <>
            <SectionTitle className="pt-3">{t("updates_recent_title")}</SectionTitle>
            {recent.map((u, i) => (
              <StatusTile key={u.userId} user={u} onClick={() => open(myOffset + i)} />
            ))}
          </>
        )}
        {viewed.length > 0 && (
          <>
            <SectionTitle className="pt-6">{t("updates_viewed_title")}</SectionTitle>
            {viewed.map((u, i) => (
              <StatusTile key={u.userId} user={u} isViewed onClick={() => open(myOffset + recent.length + i)} />
            ))}
          </>
        )}
        {mutedUsers.length > 0 && (
          <div className="pt-4">
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              className="indoo-pressable flex w-full items-center justify-between px-4 py-2 text-start hover:bg-[var(--chatlist-active)]"
            >
              <span className="flex items-center gap-2 text-[12px] font-semibold text-[var(--text-secondary)]">
                <EyeSlash size={15} color="currentColor" />
                {`${t("status_menu_hidden_updates")} (${mutedUsers.length})`}
              </span>
              {showHidden ? (
                <ArrowUp2 size={16} color="var(--text-secondary)" />
              ) : (
                <ArrowDown2 size={16} color="var(--text-secondary)" />
              )}
            </button>
            {showHidden &&
              mutedUsers.map((u) => (
                <div key={u.userId} className="flex items-center">
                  <div className="min-w-0 flex-1">
                    <StatusTile
                      user={u}
                      isViewed
                      subtitle={statusTimeLabel(latestAt(u))}
                      onClick={() => {
                        toggleMute(u.userId);
                        showToast(t("status_menu_unhidden_done", { name: u.displayName }));
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      toggleMute(u.userId);
                      showToast(t("status_menu_unhidden_done", { name: u.displayName }));
                    }}
                    className="me-4 shrink-0 rounded-full px-3 py-1 text-[12.5px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
                  >
                    {t("status_menu_unhide")}
                  </button>
                </div>
              ))}
          </div>
        )}
        <div className="h-6" />
      </div>

      {viewer && (
        <StatusViewer
          users={viewer.users}
          initialIndex={viewer.index}
          mutedIds={muted}
          onToggleMute={toggleMute}
          onViewed={onViewed}
          onDeleted={() => void refresh()}
          onClose={() => setViewer(null)}
        />
      )}
      {textOpen && <TextStatusComposer onClose={() => setTextOpen(false)} onPosted={() => void refresh()} />}
      <QuickCameraModal
        open={quickCameraOpen}
        onOpenChange={(o) => {
          setQuickCameraOpen(o);
          if (!o) void refresh();
        }}
      />
      {mediaFile && (
        <MediaStatusComposer
          file={mediaFile}
          onClose={(posted) => {
            setMediaFile(null);
            if (posted) {
              showToast(t("status_update_success"));
              void refresh();
            }
          }}
        />
      )}
    </aside>
  );
}

function SectionTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("px-4 pb-2 text-[12px] font-semibold text-[var(--text-secondary)]", className)}>{children}</p>
  );
}

function MyStatusAvatar({
  photoUrl,
  hasStatus,
  allSeen = false,
}: {
  photoUrl?: string | null;
  hasStatus: boolean;
  allSeen?: boolean;
}) {
  const { shown: src, broken, onImgError } = useAvatarSrc(photoUrl);
  const ringColor = !hasStatus
    ? "var(--bg-secondary)"
    : allSeen
      ? "color-mix(in srgb, var(--text-secondary) 35%, transparent)"
      : "var(--primary)";
  return (
    <span
      className="flex h-full w-full items-center justify-center rounded-full p-[2px]"
      style={{ border: `2px solid ${ringColor}` }}
    >
      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[var(--bg-secondary)]">
        {src && !broken ? (
          <img src={src} alt="" onError={onImgError} className="h-full w-full object-cover" />
        ) : (
          <User size={24} color="var(--text-tertiary)" />
        )}
      </span>
    </span>
  );
}

/** Segmented ring: one arc per status, grey once seen (phone: _StatusArcPainter). */
function StatusRing({ total, viewed, size }: { total: number; viewed: number; size: number }) {
  if (total === 0) return null;
  const r = size / 2 - 2;
  const c = size / 2;
  const active = "var(--primary)";
  const inactive = "color-mix(in srgb, var(--text-secondary) 30%, transparent)";
  if (total === 1) {
    return (
      <svg width={size} height={size} className="absolute inset-0">
        <circle cx={c} cy={c} r={r} fill="none" strokeWidth={2} stroke={viewed > 0 ? inactive : active} />
      </svg>
    );
  }
  const spacing = 0.15;
  const seg = (2 * Math.PI) / total - spacing;
  const arcs = Array.from({ length: total }, (_, i) => {
    const a0 = -Math.PI / 2 + (i * 2 * Math.PI) / total + spacing / 2;
    const a1 = a0 + seg;
    const p = (a: number) => `${c + r * Math.cos(a)} ${c + r * Math.sin(a)}`;
    return { d: `M ${p(a0)} A ${r} ${r} 0 ${seg > Math.PI ? 1 : 0} 1 ${p(a1)}`, color: i < viewed ? inactive : active };
  });
  return (
    <svg width={size} height={size} className="absolute inset-0">
      {arcs.map((a, i) => (
        <path key={i} d={a.d} fill="none" strokeWidth={2} strokeLinecap="round" stroke={a.color} />
      ))}
    </svg>
  );
}

function StatusTile({
  user,
  isViewed,
  subtitle,
  onClick,
}: {
  user: StatusFeedUser;
  isViewed?: boolean;
  subtitle?: string;
  onClick: () => void;
}) {
  const { shown: src, broken, onImgError } = useAvatarSrc(user.avatarUrl);
  const seen = user.statuses.filter((s) => s.viewedByMe).length;
  const name = user.displayName || "Unknown";
  return (
    <div
      onClick={onClick}
      className="indoo-pressable flex cursor-pointer items-center gap-4 px-4 py-1 hover:bg-[var(--chatlist-active)]"
    >
      <div className="relative flex h-[56px] w-[56px] shrink-0 items-center justify-center">
        <StatusRing total={user.statuses.length} viewed={isViewed ? user.statuses.length : seen} size={56} />
        <span className="flex h-[48px] w-[48px] items-center justify-center overflow-hidden rounded-full bg-[var(--bg-secondary)] text-[16px] font-bold text-[var(--text-primary)]">
          {src && !broken ? <img src={src} alt="" onError={onImgError} className="h-full w-full object-cover" /> : (name[0] ?? "?").toUpperCase()}
        </span>
      </div>
      <div className="min-w-0 flex-1 py-2">
        <p className="truncate text-[16px] font-semibold text-[var(--text-primary)]">{name}</p>
        <p className="mt-[2px] text-[12px] text-[var(--text-secondary)]">{subtitle ?? statusTimeLabel(latestAt(user))}</p>
      </div>
    </div>
  );
}
