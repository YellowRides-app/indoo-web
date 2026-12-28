"use client";
/* eslint-disable @next/next/no-img-element -- blob: and gateway media URLs, not optimisable by next/image */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useAvatarSrc } from "@/components/common/Avatar";

/** Fixed call colours (phone: CallColors) — green answers, red hangs up. */
export const CallColors = {
  accept: "#22C55E",
  decline: "#EF4444",
  ongoingBar: "#16A34A",
} as const;

/** Frosted-glass surface for the header and control pill (phone: _Glass). */
export function Glass({
  children,
  className,
  radius = 999,
}: {
  children: ReactNode;
  className?: string;
  radius?: number;
}) {
  return (
    <div
      className={cn("border-[0.5px] border-white/[0.12] bg-black/[0.32] backdrop-blur-[24px]", className)}
      style={{ borderRadius: radius }}
    >
      {children}
    </div>
  );
}

/** First letter on the primary colour, photo on top when there is one (phone: CallAvatar). */
export function CallAvatar({ name, src: raw, size }: { name: string; src?: string | null; size: number }) {
  // Bare storage keys ("avatars/…", e.g. from the call.ringing frame) → a loadable link.
  const { shown, broken, onImgError } = useAvatarSrc(raw);
  const src = broken ? null : shown;
  const initial = name.trim() ? String.fromCodePoint(name.trim().codePointAt(0) ?? 63).toUpperCase() : "?";
  return (
    <span
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--primary)] font-semibold text-[var(--on-primary)]"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
    >
      {initial}
      {src && (
        <img
          src={src}
          alt=""
          onError={onImgError}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
    </span>
  );
}

/** Initials on a soft primary tint (phone: _Initials on avatar tiles). */
export function Initials({ name, compact }: { name: string; compact?: boolean }) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const text = parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  const size = compact ? 48 : 112;
  return (
    <span
      className="flex items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary)_18%,transparent)] font-semibold text-[var(--primary)]"
      style={{ width: size, height: size, fontSize: compact ? 15 : 34 }}
    >
      {text || "?"}
    </span>
  );
}

/** Blurred avatar backdrop + avatar + status line (phone: _AvatarBackdrop). */
export function AvatarBackdrop({
  name,
  src,
  status,
  compact,
  speaking,
}: {
  name: string;
  src?: string | null;
  status?: string | null;
  compact?: boolean;
  speaking?: boolean;
}) {
  const { shown, broken } = useAvatarSrc(src);
  const backdrop = broken ? null : shown;
  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      {backdrop && (
        <>
          <img src={backdrop} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover blur-[40px]" />
          <div className="absolute inset-0 bg-black/25" />
        </>
      )}
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className={cn("rounded-full transition-shadow", speaking && "animate-pulse")}
          style={speaking ? { boxShadow: "0 0 0 10px color-mix(in srgb, var(--primary) 35%, transparent)" } : undefined}
        >
          {src ? <CallAvatar name={name} src={src} size={compact ? 48 : 112} /> : <Initials name={name} compact={compact} />}
        </span>
        {!compact && status && (
          <p className={cn("mt-4 text-[15px]", src ? "text-white" : "text-[var(--text-secondary)]")}>{status}</p>
        )}
      </div>
    </div>
  );
}

/** One button in the control pill. `on` = feature active (white fill). */
export interface PillButtonSpec {
  icon: ReactNode;
  label: string;
  onTap?: (() => void) | null;
  on?: boolean;
  danger?: boolean;
}

/** The frosted control pill along the bottom (phone: CallControlPill). */
export function CallControlPill({ buttons }: { buttons: PillButtonSpec[] }) {
  // 50px circles, smaller only when the row would not fit: End must never leave the screen.
  const units = buttons.reduce((sum, b) => sum + (b.danger ? 1.36 : 1), 0);
  const size = `min(50px, calc((100vw - ${40 + 8 * (buttons.length - 1)}px) / ${units}))`;
  return (
    <Glass radius={40} className="flex max-w-[calc(100vw-24px)] items-center gap-2 p-2">
      {buttons.map((b, i) => {
        const disabled = !b.onTap;
        return (
          <button
            key={i}
            type="button"
            title={b.label}
            aria-label={b.label}
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation();
              b.onTap?.();
            }}
            className={cn(
              "flex shrink-0 items-center justify-center rounded-full transition-all duration-200 active:scale-90",
              b.danger ? "text-white" : b.on ? "bg-white text-black" : "bg-white/[0.16] text-white",
              disabled && "opacity-100"
            )}
            style={{
              height: size,
              width: b.danger ? `calc(${size} * 1.36)` : size,
              ...(b.danger && { backgroundColor: CallColors.decline }),
            }}
          >
            <span className={cn("flex", disabled && "opacity-40")}>{b.icon}</span>
          </button>
        );
      })}
    </Glass>
  );
}

/** mm:ss ticking every second (used by header, bar and status line). */
export function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

/** Ripple rings around the ringing avatar (phone: _PulsingAvatar). */
export function PulsingAvatar({ children, size }: { children: ReactNode; size: number }) {
  return (
    <div className="relative flex items-center justify-center" style={{ width: size * 1.7, height: size * 1.7 }}>
      {[0, 1.2].map((delay) => (
        <span
          key={delay}
          className="absolute rounded-full border border-white/35 bg-white/5"
          style={{
            width: size,
            height: size,
            animation: `indoo-call-ripple 2.4s linear ${delay}s infinite`,
          }}
        />
      ))}
      <style>{`@keyframes indoo-call-ripple{0%{transform:scale(1);opacity:1}100%{transform:scale(1.7);opacity:0}}`}</style>
      {children}
    </div>
  );
}

/** Auto-hide for the header + pill: tap toggles, buttons keep it awake (phone: CallChromeAutoHide). */
export function useChromeAutoHide(canHide: boolean) {
  const [visible, setVisible] = useState(true);
  const [tick, setTick] = useState(0);
  const timer = useRef<number | null>(null);
  useEffect(() => {
    if (!canHide) {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = null;
      setVisible(true);
      return;
    }
    if (visible && timer.current === null) {
      timer.current = window.setTimeout(() => {
        timer.current = null;
        setVisible(false);
      }, 5000);
    }
  }, [canHide, visible, tick]);
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    []
  );
  const clear = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    visible,
    toggle: () => {
      clear();
      setVisible((v) => !v);
      setTick((n) => n + 1);
    },
    poke: () => {
      clear();
      setVisible(true);
      setTick((n) => n + 1);
    },
  };
}
