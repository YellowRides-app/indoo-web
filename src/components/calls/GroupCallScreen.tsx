"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Circle, CircleDot } from "lucide-react";
import {
  Call,
  CallRemove,
  Microphone,
  MicrophoneSlash,
  Refresh,
  Setting4,
  UserAdd,
  Video,
  VideoSlash,
  VolumeHigh,
  VolumeLow,
} from "iconsax-react";
import { useGroupCallStore } from "@/store/useGroupCallStore";
import { useChatStore } from "@/store/useChatStore";
import { useAuthStore } from "@/store/useAuthStore";
import { BottomSheet } from "@/components/status/statusWidgets";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { formatCallDuration } from "./callApi";
import { AvatarBackdrop, CallControlPill, CallColors, Glass, useChromeAutoHide, useNow, type PillButtonSpec } from "./callUi";
import { AddPeopleSheet } from "./AddPeopleSheet";
import {
  declineGroupCall,
  ensureGroupCallListener,
  getLocalStream,
  getRemotePeers,
  inviteToGroupCall,
  joinGroupCall,
  leaveGroupCall,
  personFor,
  refreshLiveGroupCall,
  setGroupCallMinimized,
  setGroupCallQuality,
  startGroupCall,
  switchGroupCamera,
  toggleGroupCamera,
  toggleGroupMic,
  toggleGroupSpeaker,
} from "./groupCallController";

/** One person on the stage (phone: StageMember). */
interface StageMember {
  id: string;
  name: string;
  avatarUrl?: string | null;
  stream: MediaStream | null;
  hasVideo: boolean;
  mirror?: boolean;
  muted: boolean;
  status?: string | null;
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const MAX_GRID = 6;

/** Phone: CallStage._gridRects — 1 full · 2 stacked · 3 wide + two · 4 2×2 · 5+ two columns. */
function gridRects(n: number, a: Rect, gap: number): Rect[] {
  if (n === 0) return [];
  if (n === 1) return [a];
  const halfH = (a.height - gap) / 2;
  const halfW = (a.width - gap) / 2;
  const r = (x: number, y: number, width: number, height: number) => ({ left: a.left + x, top: a.top + y, width, height });
  switch (n) {
    case 2:
      return [r(0, 0, a.width, halfH), r(0, halfH + gap, a.width, halfH)];
    case 3:
      return [r(0, 0, a.width, halfH), r(0, halfH + gap, halfW, halfH), r(halfW + gap, halfH + gap, halfW, halfH)];
    case 4:
      return [
        r(0, 0, halfW, halfH),
        r(halfW + gap, 0, halfW, halfH),
        r(0, halfH + gap, halfW, halfH),
        r(halfW + gap, halfH + gap, halfW, halfH),
      ];
    default: {
      const rows = Math.ceil(n / 2);
      const h = (a.height - gap * (rows - 1)) / rows;
      return Array.from({ length: n }, (_, i) =>
        i === n - 1 && n % 2 === 1
          ? r(0, Math.floor(i / 2) * (h + gap), a.width, h)
          : r((i % 2) * (halfW + gap), Math.floor(i / 2) * (h + gap), halfW, h)
      );
    }
  }
}

function useViewport() {
  const [size, setSize] = useState(() =>
    typeof window === "undefined" ? { w: 400, h: 800 } : { w: window.innerWidth, h: window.innerHeight }
  );
  useEffect(() => {
    const on = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return size;
}

function StreamVideo({ stream, mirror }: { stream: MediaStream | null; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  });
  return (
    <video ref={ref} autoPlay muted playsInline className={cn("absolute inset-0 h-full w-full object-cover", mirror && "-scale-x-100")} />
  );
}

function StreamAudio({ stream, volume }: { stream: MediaStream; volume: number }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    el.volume = volume;
  });
  return <audio ref={ref} autoPlay className="hidden" />;
}

/** A rounded video tile, or a blurred-avatar tile without video (phone: _StageTile). */
function StageTile({
  member,
  radius,
  showLabel,
  compact,
}: {
  member: StageMember;
  radius: number;
  showLabel: boolean;
  compact?: boolean;
}) {
  return (
    <div className="relative h-full w-full overflow-hidden bg-black" style={{ borderRadius: radius }}>
      {member.hasVideo ? (
        <StreamVideo stream={member.stream} mirror={member.mirror} />
      ) : (
        <AvatarBackdrop name={member.name} src={member.avatarUrl} status={member.status} compact={compact} />
      )}
      {showLabel && !compact && (
        <div className="absolute inset-x-3 bottom-3 flex items-center gap-1.5">
          {member.muted && (
            <Glass className="p-1">
              <MicrophoneSlash size={14} color="#fff" />
            </Glass>
          )}
          <span className="min-w-0 truncate text-[13px] font-semibold text-white [text-shadow:0_0_6px_rgba(0,0,0,0.6)]">
            {member.name}
          </span>
        </div>
      )}
      {compact && member.muted && (
        <Glass className="absolute right-1.5 top-1.5 p-1">
          <MicrophoneSlash size={14} color="#fff" />
        </Glass>
      )}
    </div>
  );
}

/**
 * Group call (phone: group_call_screen.dart): everyone else tiled, us in the
 * corner preview, frosted header with the group name and an "Add people"
 * button, and the control pill. Also the incoming ring screen and the green
 * "Tap to return to call" bar while minimized.
 */
export function GroupCallScreen() {
  const t = useT();
  const phase = useGroupCallStore((s) => s.phase);
  const call = useGroupCallStore((s) => s.call);
  const micOn = useGroupCallStore((s) => s.micOn);
  const cameraOn = useGroupCallStore((s) => s.cameraOn);
  const speakerOn = useGroupCallStore((s) => s.speakerOn);
  const frontCamera = useGroupCallStore((s) => s.frontCamera);
  const minimized = useGroupCallStore((s) => s.minimized);
  const connectedAt = useGroupCallStore((s) => s.connectedAt);
  useGroupCallStore((s) => s.revision); // re-render on media changes
  const selfUser = useAuthStore((s) => s.user);
  const isAuthHydrated = useAuthStore((s) => s.isHydrated);
  const oneToOneActive = useChatStore((s) => Boolean(s.activeCall));
  const viewport = useViewport();
  const [addOpen, setAddOpen] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [quality, setQuality] = useState<"auto" | "hd" | "fullHd">("auto");
  const [selfFocused, setSelfFocused] = useState(false);

  useEffect(() => {
    if (!isAuthHydrated) return;
    ensureGroupCallListener();
  }, [isAuthHydrated]);

  const connected = phase === "connected";
  const live = phase === "connecting" || phase === "connected";
  const now = useNow(connected);

  const remotes: StageMember[] = getRemotePeers().map((p) => {
    const person = personFor(p.userId);
    const video = p.stream.getVideoTracks().find((tr) => tr.readyState === "live" && !tr.muted);
    return {
      id: p.userId,
      name: person?.name || "",
      avatarUrl: person?.avatarUrl,
      stream: p.stream,
      hasVideo: Boolean(video) && p.cameraOn,
      muted: !p.micOn,
      status: p.state === "connected" ? null : t("calls_status_connecting"),
    };
  });
  const localStream = getLocalStream();
  const self: StageMember = {
    id: "self",
    name: t("common_you"),
    avatarUrl: selfUser?.avatarUrl,
    stream: localStream,
    hasVideo: cameraOn && Boolean(localStream?.getVideoTracks().length),
    mirror: frontCamera,
    muted: !micOn,
  };
  const anyVideo = remotes.some((m) => m.hasVideo);
  const chrome = useChromeAutoHide(connected && anyVideo);

  const exclude = useMemo(
    () => new Set([...(call?.participantIds ?? []), ...(selfUser?.userId ? [selfUser.userId] : [])]),
    [call?.participantIds, selfUser?.userId]
  );

  // Escape = back, which minimizes (the call keeps running).
  useEffect(() => {
    if (!live || minimized || addOpen || qualityOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        if (document.querySelector('[role="dialog"][data-state="open"]')) return;
        setGroupCallMinimized(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live, minimized, addOpen, qualityOpen]);

  if (phase === "idle" || !call || typeof document === "undefined") return null;
  // A 1:1 call ringing / running on top: keep the group's ring out of its way.
  if (phase === "incoming" && oneToOneActive) return null;

  const video = call.type === "video";
  const elapsed = connected && connectedAt ? formatCallDuration(Math.floor((now - connectedAt) / 1000)) : "";
  const subtitle = connected ? elapsed : t("calls_status_connecting");

  const act = (f: () => void | Promise<void>) =>
    live
      ? () => {
          chrome.poke();
          void f();
        }
      : null;

  const applyQuality = async (q: "auto" | "hd" | "fullHd") => {
    setQuality(q);
    setQualityOpen(false);
    await setGroupCallQuality(q);
    const qLabel =
      q === "fullHd"
        ? t("calls_quality_full_hd")
        : q === "hd"
          ? t("calls_quality_hd")
          : t("calls_quality_auto");
    useChatStore.getState().showToast(`${t("calls_quality_title")}: ${qLabel}`);
  };

  const buttons: PillButtonSpec[] = [
    {
      icon: speakerOn ? <VolumeHigh size={22} color="currentColor" /> : <VolumeLow size={22} color="currentColor" />,
      label: t("calls_control_speaker"),
      on: speakerOn,
      onTap: act(toggleGroupSpeaker),
    },
    {
      icon: cameraOn ? <Video size={22} color="currentColor" /> : <VideoSlash size={22} color="currentColor" />,
      label: t("calls_control_camera"),
      on: !cameraOn,
      onTap: act(toggleGroupCamera),
    },
    {
      icon: micOn ? <Microphone size={22} color="currentColor" /> : <MicrophoneSlash size={22} color="currentColor" />,
      label: micOn ? t("calls_control_mute") : t("calls_control_unmute"),
      on: !micOn,
      onTap: act(toggleGroupMic),
    },
    ...(video || cameraOn
      ? [{ icon: <Setting4 size={22} color="currentColor" />, label: t("calls_control_quality"), on: quality !== "auto", onTap: act(() => setQualityOpen(true)) }]
      : []),
    ...(cameraOn
      ? [{ icon: <Refresh size={22} color="currentColor" />, label: t("calls_control_flip"), onTap: act(switchGroupCamera) }]
      : []),
    { icon: <CallRemove size={22} color="currentColor" />, label: t("calls_control_end"), danger: true, onTap: leaveGroupCall },
  ];

  /* ---------- stage geometry (phone: CallStage) ---------- */
  const grid = remotes.slice(0, MAX_GRID);
  const strip = remotes.slice(MAX_GRID);
  const alone = remotes.length === 0;
  const gap = 6;
  const fullBleed = grid.length <= 1;
  const stripH = strip.length ? 96 : 0;
  const area: Rect = fullBleed
    ? { left: 0, top: 0, width: viewport.w, height: viewport.h }
    : { left: gap, top: 56, width: viewport.w - 2 * gap, height: viewport.h - 56 - 96 - stripH };
  const rects = gridRects(grid.length, area, gap);
  const radius = fullBleed ? 0 : 22;
  const previewW = Math.max(76, Math.min(112, viewport.w * 0.28));
  const previewH = Math.min(previewW * 1.45, Math.max(88, viewport.h * 0.34));
  const peopleCount = remotes.length + 1;

  const screen = (
    <>
      {/* Remote audio, whatever the layout */}
      {remotes.map((m) => m.stream && <StreamAudio key={`a-${m.id}`} stream={m.stream} volume={speakerOn ? 1 : 0.6} />)}

      {minimized && live && (
        <button
          type="button"
          onClick={() => setGroupCallMinimized(false)}
          className="fixed inset-x-0 top-0 z-[85] flex items-center gap-2 px-4 py-2 text-left text-white"
          style={{ backgroundColor: CallColors.ongoingBar }}
        >
          {video || cameraOn ? <Video size={20} color="#fff" className="pointer-events-none" /> : <Call size={20} color="#fff" className="pointer-events-none" />}
          <span className="pointer-events-none min-w-0 flex-1 truncate text-[13px] font-semibold">
            {call.groupName} · {t("calls_ongoing_bar")}
          </span>
          <span className="pointer-events-none text-[15px] tabular-nums">{subtitle}</span>
        </button>
      )}

      <div
        role="dialog"
        aria-label={call.groupName}
        className={cn("fixed inset-0 z-[80] select-none overflow-hidden bg-black text-white", minimized && live && "hidden")}
      >
        {phase === "incoming" ? (
          <div className="absolute inset-0">
            <AvatarBackdrop
              name={call.groupName}
              status={`${call.startedByName} · ${video ? t("calls_status_incoming_video") : t("calls_status_incoming_voice")}`}
              speaking
            />
            <div className="absolute inset-0 flex flex-col items-center pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
              <p className="mt-6 line-clamp-2 px-6 text-center text-[26px] font-bold">{call.groupName}</p>
              <div className="flex-1" />
              <div className="pb-6">
                <CallControlPill
                  buttons={[
                    { icon: <CallRemove size={22} color="currentColor" />, label: t("calls_action_decline"), danger: true, onTap: declineGroupCall },
                    {
                      icon: video ? <Video size={22} color="currentColor" /> : <Call size={22} color="currentColor" />,
                      label: t("calls_action_accept"),
                      on: true,
                      onTap: () => void joinGroupCall(),
                    },
                  ]}
                />
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="absolute inset-0" onClick={chrome.toggle}>
              {alone || selfFocused ? (
                <StageTile member={self} radius={0} showLabel={false} />
              ) : (
                grid.map((m, i) => (
                  <div
                    key={`tile-${m.id}`}
                    className="absolute transition-all duration-[420ms] ease-[cubic-bezier(0.215,0.61,0.355,1)]"
                    style={rects[i]}
                  >
                    <StageTile member={m} radius={radius} showLabel={grid.length > 1} />
                  </div>
                ))
              )}
              {strip.length > 0 && !selfFocused && (
                <div className="absolute inset-x-0 flex gap-1.5 overflow-x-auto px-1.5" style={{ bottom: 96, height: stripH - 8 }}>
                  {strip.map((m) => (
                    <div key={`strip-${m.id}`} className="h-full shrink-0" style={{ aspectRatio: "0.8" }}>
                      <StageTile member={m} radius={16} showLabel={false} compact />
                    </div>
                  ))}
                </div>
              )}
              {!alone && (
                <button
                  type="button"
                  aria-label={selfFocused ? `Switch back to ${remotes[0]?.name || "group"}` : "Expand your camera view"}
                  onClick={(e) => {
                    e.stopPropagation();
                    chrome.poke();
                    setSelfFocused((v) => !v);
                  }}
                  className="absolute overflow-hidden rounded-[20px] border border-white/20 shadow-[0_6px_16px_rgba(0,0,0,0.3)] transition-all duration-[420ms]"
                  style={{ right: 12, top: chrome.visible ? 56 : 12, width: previewW, height: previewH }}
                >
                  <StageTile member={selfFocused ? remotes[0] : self} radius={20} showLabel={false} compact />
                </button>
              )}
              {phase === "connecting" && alone && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-white/80 border-t-transparent" />
                </div>
              )}
            </div>

            {/* Chrome: header + control pill */}
            <div className="pointer-events-none absolute inset-0 flex flex-col pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
              <div
                className={cn(
                  "px-3 pt-1 transition-all duration-300",
                  chrome.visible ? "translate-y-0 opacity-100" : "-translate-y-6 opacity-0"
                )}
              >
                <div className={cn("flex h-10 items-center gap-2", chrome.visible && "pointer-events-auto")}>
                  <div className="flex w-11 sm:w-16 shrink-0 justify-start">
                    <button type="button" title={t("calls_control_minimize")} onClick={() => setGroupCallMinimized(true)}>
                      <Glass className="flex h-10 w-10 items-center justify-center">
                        <ChevronDown className="h-5 w-5" />
                      </Glass>
                    </button>
                  </div>
                  <div className="flex min-w-0 flex-1 justify-center">
                    <Glass className="flex h-11 min-w-0 items-center pl-3 pr-4">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full bg-[var(--online)]"
                        style={{ boxShadow: "0 0 6px color-mix(in srgb, var(--online) 60%, transparent)" }}
                      />
                      <span className="ml-[10px] min-w-0">
                        <span className="block truncate text-[15px] font-semibold leading-[1.2] tracking-[-0.2px]">
                          {call.groupName}
                        </span>
                        <span className="block truncate text-[12px] font-medium leading-[1.2] tabular-nums text-white/70">
                          {subtitle}
                        </span>
                      </span>
                    </Glass>
                  </div>
                  <div className="flex w-11 sm:w-16 shrink-0 justify-end">
                    {connected && (
                      <button
                        type="button"
                        title={t("calls_add_people")}
                        onClick={() => {
                          chrome.poke();
                          setAddOpen(true);
                        }}
                        className="relative"
                      >
                        <Glass className="flex h-10 w-10 items-center justify-center">
                          <UserAdd size={20} color="#fff" />
                        </Glass>
                        {peopleCount > 1 && (
                          <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[11px] font-bold">
                            {peopleCount}
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex-1" />
              <div
                className={cn(
                  "flex justify-center pb-3 transition-all duration-300",
                  chrome.visible ? "pointer-events-auto translate-y-0 opacity-100" : "translate-y-6 opacity-0"
                )}
              >
                <CallControlPill buttons={buttons} />
              </div>
            </div>
          </>
        )}
      </div>

      <AddPeopleSheet
        open={addOpen}
        exclude={exclude}
        onClose={() => setAddOpen(false)}
        onRing={async (ids) => {
          setAddOpen(false);
          const ok = await inviteToGroupCall(ids);
          useChatStore
            .getState()
            .showToast(ok ? t("calls_add_people_sent", { count: ids.length }) : t("calls_add_people_failed"));
        }}
      />

      <BottomSheet open={qualityOpen} onClose={() => setQualityOpen(false)} title={t("calls_quality_title")}>
        <div className="py-2">
          <p className="px-5 py-2 text-[15px] font-bold">{t("calls_quality_title")}</p>
          {(
            [
              ["auto", t("calls_quality_auto"), t("calls_quality_auto_desc")],
              ["hd", t("calls_quality_hd"), t("calls_quality_hd_desc")],
              ["fullHd", t("calls_quality_full_hd"), t("calls_quality_full_hd_desc")],
            ] as const
          ).map(([q, title, desc]) => (
            <button
              key={q}
              type="button"
              onClick={() => void applyQuality(q)}
              className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-[var(--chatlist-active)]"
            >
              {quality === q ? (
                <CircleDot className="h-5 w-5 text-[var(--primary)]" />
              ) : (
                <Circle className="h-5 w-5 text-[var(--text-secondary)]" />
              )}
              <span>
                <span className="block text-[15px]">{title}</span>
                <span className="block text-[12px] text-[var(--text-secondary)]">{desc}</span>
              </span>
            </button>
          ))}
        </div>
      </BottomSheet>
    </>
  );

  return createPortal(screen, document.body);
}

/**
 * Green bar inside a group chat while a call runs there, so someone who missed
 * the ring (or left) can still join; "Return" when we're already in it
 * (phone: chat_screen.dart _GroupCallJoinBar).
 */
export function GroupCallJoinBar({ conversationId }: { conversationId: string }) {
  const t = useT();
  const call = useGroupCallStore((s) => s.live[conversationId] ?? null);
  const mine = useGroupCallStore((s) => s.call);
  const phase = useGroupCallStore((s) => s.phase);

  useEffect(() => {
    ensureGroupCallListener();
    void refreshLiveGroupCall(conversationId);
  }, [conversationId]);

  if (!call) return null;
  const inThisCall = phase !== "idle" && phase !== "incoming" && mine?.id === call.id;
  const video = call.type === "video";
  const count = call.participantIds.length;
  return (
    <button
      type="button"
      onClick={() => {
        if (inThisCall) setGroupCallMinimized(false);
        // Starting in a group with a running call joins that call.
        else void startGroupCall(conversationId, call.type);
      }}
      className="flex w-full shrink-0 items-center gap-2.5 px-4 py-2.5 text-left text-white"
      style={{ backgroundColor: "#1DAA61" }}
    >
      {video ? <Video size={20} color="#fff" variant="Bold" /> : <Call size={20} color="#fff" variant="Bold" />}
      <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">
        {video ? t("calls_group_video_in_progress", { count }) : t("calls_group_voice_in_progress", { count })}
      </span>
      <span className="rounded-[20px] bg-white px-3.5 py-1.5 text-[13px] font-bold" style={{ color: "#1DAA61" }}>
        {inThisCall ? t("calls_return_to_call") : t("calls_join")}
      </span>
    </button>
  );
}
