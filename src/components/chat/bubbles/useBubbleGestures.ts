"use client";

import { useEffect, useRef, useState } from "react";
import type React from "react";

const TRIGGER = 64;
const LIMIT = 72;
const LONG_PRESS_MS = 500;
const SLOP = 10;

/** sideways_drag.dart rubberBand: resistance past the limit. */
function rubberBand(raw: number, limit: number) {
  const d = Math.abs(raw);
  if (d <= limit) return raw;
  const over = d - limit;
  return Math.sign(raw) * (limit + ((over * limit) / (over + limit)) * 0.55);
}

/**
 * Touch gestures of a message row, like the phone:
 *  - swipe_reply.dart: drag right, the bubble follows with resistance, the reply
 *    icon grows in and pops once past 64px; releasing there replies.
 *  - message_bubble.dart onLongPress: hold ~500 ms (cancelled by movement) opens
 *    the actions sheet.
 * Mouse keeps right-click / hover controls; only touch and pen use these.
 */
export function useBubbleGestures({
  enabled,
  swipeEnabled,
  onReply,
  onLongPress,
}: {
  enabled: boolean;
  swipeEnabled: boolean;
  onReply: () => void;
  onLongPress: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [armed, setArmed] = useState(false);
  const g = useRef<{
    id: number;
    x: number;
    y: number;
    raw: number;
    lastX: number;
    mode: "pending" | "swipe" | "scroll" | "done";
    timer: ReturnType<typeof setTimeout> | null;
  } | null>(null);
  const suppressClick = useRef(false);
  const armedRef = useRef(false);

  useEffect(
    () => () => {
      if (g.current?.timer) clearTimeout(g.current.timer);
    },
    []
  );

  const clearTimer = () => {
    if (g.current?.timer) {
      clearTimeout(g.current.timer);
      g.current.timer = null;
    }
  };

  const setArm = (v: boolean) => {
    if (v === armedRef.current) return;
    armedRef.current = v;
    setArmed(v);
    if (v) navigator.vibrate?.(10);
  };

  const end = (commit: boolean) => {
    const st = g.current;
    clearTimer();
    g.current = null;
    if (st?.mode === "swipe") {
      if (commit && armedRef.current) onReply();
      suppressClick.current = true;
    }
    setArm(false);
    setDragging(false);
    setOffset(0);
  };

  const inside = (e: React.PointerEvent<HTMLElement>) => e.currentTarget.contains(e.target as Node);

  const handlers = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      suppressClick.current = false;
      if (!enabled || e.pointerType === "mouse" || !inside(e)) return;
      const target = e.target as HTMLElement;
      // Seek bars and inputs keep their own drag.
      if (target.closest("input, textarea, [data-no-gesture]")) return;
      const st = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        raw: 0,
        lastX: e.clientX,
        mode: "pending" as const,
        timer: null as ReturnType<typeof setTimeout> | null,
      };
      st.timer = setTimeout(() => {
        if (!g.current || g.current.mode !== "pending") return;
        g.current.mode = "done";
        g.current.timer = null;
        suppressClick.current = true;
        navigator.vibrate?.(20);
        onLongPress();
      }, LONG_PRESS_MS);
      g.current = st;
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const st = g.current;
      if (!st || st.id !== e.pointerId) return;
      const dx = e.clientX - st.x;
      const dy = e.clientY - st.y;
      if (st.mode === "pending") {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        clearTimer();
        if (swipeEnabled && dx > 0 && Math.abs(dx) > Math.abs(dy)) {
          st.mode = "swipe";
          st.lastX = e.clientX;
          setDragging(true);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // pointer already gone
          }
        } else {
          st.mode = "scroll";
          return;
        }
      }
      if (st.mode !== "swipe") return;
      st.raw = Math.max(0, st.raw + (e.clientX - st.lastX));
      st.lastX = e.clientX;
      const next = rubberBand(st.raw, LIMIT);
      setOffset(next);
      setArm(next >= TRIGGER);
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (g.current?.id === e.pointerId) end(true);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      if (g.current?.id === e.pointerId) end(false);
    },
    /** Swallows the click that follows a long-press or a swipe. */
    onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
      if (suppressClick.current) {
        suppressClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }
    },
  };

  return { handlers, offset, dragging, armed };
}
