"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useChatStore } from "@/store/useChatStore";

interface UseCaptureShieldOptions {
  active: boolean;
  onEscape?: () => void;
  toastMessage: string;
  /** Also blackout as soon as Cmd/Ctrl+Shift modifiers are held (before 3/4/5/S). */
  strictModShift?: boolean;
}

/**
 * Shared browser capture/print/copy/blur shield for protected media viewers
 * (DP preview and View Once viewer). Note: browsers cannot block OS-level
 * hardware/compositor capture outside focus/shortcut events.
 */
export function useCaptureShield({
  active,
  onEscape,
  toastMessage,
  strictModShift = false,
}: UseCaptureShieldOptions) {
  const showToast = useChatStore((s) => s.showToast);
  const [shielded, setShielded] = useState(false);
  const shieldTimerRef = useRef<number | null>(null);
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  const triggerShield = useCallback(
    (notify = true) => {
      setShielded(true);
      if (shieldTimerRef.current) window.clearTimeout(shieldTimerRef.current);
      if (notify) showToast(toastMessage);
      shieldTimerRef.current = window.setTimeout(() => {
        if (typeof document !== "undefined" && document.hasFocus() && document.visibilityState === "visible") {
          setShielded(false);
        }
      }, 1800);
    },
    [showToast, toastMessage]
  );

  useEffect(() => {
    if (!active) {
      setShielded(false);
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onEscapeRef.current?.();
        return;
      }
      const key = e.key.toLowerCase();
      const mod = e.metaKey || e.ctrlKey;
      const isPrintScreen = e.key === "PrintScreen" || e.code === "PrintScreen";
      const isModShift = mod && e.shiftKey;
      const isScreenshotCombo =
        isPrintScreen ||
        (isModShift && ["3", "4", "5", "6", "s", "r", "p"].includes(key)) ||
        (mod && ["s", "p", "c", "u"].includes(key)) ||
        (strictModShift && isModShift);

      if (isScreenshotCombo) {
        e.preventDefault();
        e.stopPropagation();
        if (isPrintScreen && navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText("").catch(() => undefined);
        }
        triggerShield(!strictModShift || !["shift", "meta", "control"].includes(key));
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "PrintScreen" || e.code === "PrintScreen") {
        e.preventDefault();
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText("").catch(() => undefined);
        }
        triggerShield(true);
      }
    };

    const onBlur = () => setShielded(true);
    const onFocus = () => {
      if (document.visibilityState === "visible") setShielded(false);
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") setShielded(true);
      else if (document.hasFocus()) setShielded(false);
    };
    const onBeforePrint = () => setShielded(true);
    const onCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      triggerShield(true);
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("beforeprint", onBeforePrint);
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("copy", onCopy);

    return () => {
      if (shieldTimerRef.current) window.clearTimeout(shieldTimerRef.current);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("beforeprint", onBeforePrint);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("copy", onCopy);
    };
  }, [active, strictModShift, triggerShield]);

  return { shielded, triggerShield };
}
