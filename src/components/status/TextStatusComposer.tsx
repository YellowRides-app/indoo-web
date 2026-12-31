"use client";

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Keyboard, Move, Palette, Send, X } from "lucide-react";
import { EmojiHappy } from "iconsax-react";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { AppLimits } from "@/lib/limits";
import { statusApi } from "./statusApi";
import { STATUS_FONT_STYLES, TEXT_STATUS_COLORS, statusFontStyle } from "./statusFonts";

const EMOJIS =
  "😀😃😄😁😆😅😂🤣😊😇🙂🙃😉😌😍🥰😘😗😙😚😋😛😝😜🤪🤨🧐🤓😎🥳😏😒😞😔😟😕🙁😣😖😫😩🥺😢😭😤😠😡🤯😳🥵🥶😱😨😰😥😓🤗🤔🤭🤫🤥😶😐😑😬🙄😯😦😧😮😲🥱😴🤤😪😵🤐🥴🤢🤮🤧😷🤒🤕🤑🤠👍👎👏🙌🙏💪👋🤝✌️🤞🤟🤘👌❤️🧡💛💚💙💜🖤🤍💔💯✨🔥🎉🎂🌹🌸☀️🌙⭐🌈".match(
    /\p{Extended_Pictographic}️?/gu
  ) ?? [];

const FONT_NAMES: Record<string, string> = {
  DEFAULT: "Classic",
  SERIF: "Serif",
  SCRIPT: "Script",
  MONO: "Mono",
  BOLD: "Bold",
};

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Text status (phone: text_status_screen.dart): borderless floating text
 * directly on the coloured canvas — tap anywhere to type, drag text anywhere
 * on the screen, toggle emoji / Tt font / colour palette, and Post.
 */
export function TextStatusComposer({ onClose, onPosted }: { onClose: () => void; onPosted: () => void }) {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [text, setText] = useState("");
  const [colorIdx, setColorIdx] = useState(0);
  const [fontIdx, setFontIdx] = useState(0);
  const [showEmoji, setShowEmoji] = useState(false);
  const [posting, setPosting] = useState(false);
  const [pos, setPos] = useState({ xPct: 50, yPct: 50 });
  const [dragging, setDragging] = useState(false);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const cursorRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const background = TEXT_STATUS_COLORS[colorIdx];
  const fontStyle = STATUS_FONT_STYLES[fontIdx];

  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      const canvas = canvasRef.current;
      if (!d || !canvas) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (!d.moved && Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      d.moved = true;
      setDragging(true);
      window.getSelection()?.removeAllRanges();
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      setPos({
        xPct: clamp(d.origX + (dx / rect.width) * 100, 18, 82),
        yPct: clamp(d.origY + (dy / rect.height) * 100, 18, 80),
      });
    };
    const onUp = () => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      setDragging(false);
      if (!d.moved) {
        setShowEmoji(false);
        inputRef.current?.focus();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  const post = async () => {
    const body = text.trim();
    if (!body || posting) {
      if (!body) inputRef.current?.focus();
      return;
    }
    setPosting(true);
    try {
      await statusApi.createText(body, background.toUpperCase(), fontStyle, pos);
      showToast(t("status_update_success"));
      onPosted();
      onClose();
    } catch {
      setPosting(false);
      showToast(t("status_status_could_not_be_posted"));
    }
  };

  const syncCursor = (el?: HTMLTextAreaElement | null) => {
    const target = el ?? inputRef.current;
    if (!target) return;
    cursorRef.current = {
      start: target.selectionStart ?? target.value.length,
      end: target.selectionEnd ?? target.value.length,
    };
  };

  const insertEmoji = (emoji: string) => {
    const el = inputRef.current;
    const cur = cursorRef.current;
    setText((prev) => {
      const start = Math.max(0, Math.min(prev.length, cur.start));
      const end = Math.max(start, Math.min(prev.length, cur.end));
      const next = (prev.slice(0, start) + emoji + prev.slice(end)).slice(0, 700);
      const nextPos = Math.min(next.length, start + emoji.length);
      cursorRef.current = { start: nextPos, end: nextPos };
      if (el) {
        window.requestAnimationFrame(() => {
          try {
            el.setSelectionRange(nextPos, nextPos);
          } catch {
            // ignore on blurred mobile inputs
          }
        });
      }
      return next;
    });
  };

  const onTextPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.xPct,
      origY: pos.yPct,
      moved: false,
    };
  };

  const iconBtn =
    "flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/25 text-white backdrop-blur-sm transition hover:bg-black/40";

  return (
    <Dialog.Root
      open
      onOpenChange={(o) => {
        if (o) return;
        if (showEmoji) setShowEmoji(false);
        else onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            if (showEmoji) {
              e.preventDefault();
              setShowEmoji(false);
              inputRef.current?.focus();
            }
          }}
          className="fixed inset-0 z-[60] flex flex-col text-white outline-none"
          style={{ backgroundColor: background }}
        >
          <Dialog.Title className="sr-only">{t("status_type_hint")}</Dialog.Title>

          {/* Touch/click anywhere on the screen to start typing right away */}
          <div
            ref={canvasRef}
            onClick={() => {
              setShowEmoji(false);
              inputRef.current?.focus();
            }}
            className="relative flex-1 cursor-text overflow-hidden"
          >
            {/* Header */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-x-3 top-3 z-20 flex items-center justify-between gap-2 pr-12 text-white sm:inset-x-5 sm:pr-14"
            >
              <button
                type="button"
                aria-label={t("common_close", undefined, "Close")}
                onClick={onClose}
                className={iconBtn}
              >
                <X className="h-5 w-5" />
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={showEmoji ? t("web_keyboard", undefined, "Keyboard") : t("web_emoji", undefined, "Emoji")}
                  title={showEmoji ? t("web_keyboard", undefined, "Keyboard") : t("web_emoji", undefined, "Emoji")}
                  onClick={() => {
                    syncCursor();
                    if (showEmoji) {
                      setShowEmoji(false);
                      inputRef.current?.focus();
                    } else {
                      inputRef.current?.blur();
                      setShowEmoji(true);
                    }
                  }}
                  className={iconBtn}
                >
                  {showEmoji ? <Keyboard className="h-5 w-5" /> : <EmojiHappy size={20} color="#fff" />}
                </button>
                <button
                  type="button"
                  aria-label={t("web_status_font", undefined, "Font style")}
                  title={`${t("web_status_font", undefined, "Font style")}: ${FONT_NAMES[fontStyle] ?? fontStyle}`}
                  onClick={() => {
                    setFontIdx((i) => (i + 1) % STATUS_FONT_STYLES.length);
                    inputRef.current?.focus();
                  }}
                  className={iconBtn}
                >
                  <span
                    className="text-[16px] font-bold leading-none"
                    style={{ fontFamily: statusFontStyle(fontStyle, 16).fontFamily }}
                  >
                    Tt
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={t("web_status_color", undefined, "Background color")}
                  title={t("web_status_color", undefined, "Background color")}
                  onClick={() => {
                    setColorIdx((i) => (i + 1) % TEXT_STATUS_COLORS.length);
                    inputRef.current?.focus();
                  }}
                  className={iconBtn}
                >
                  <Palette className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Borderless floating draggable text directly on the canvas */}
            <div
              data-testid="status-text-draggable"
              onPointerDown={onTextPointerDown}
              style={{ left: `${pos.xPct}%`, top: `${pos.yPct}%` }}
              className={`group absolute z-10 w-[min(86vw,640px)] -translate-x-1/2 -translate-y-1/2 touch-none ${
                dragging ? "cursor-grabbing" : text.trim() ? "cursor-grab" : "cursor-text"
              }`}
            >
              {text.trim() && (
                <div className="mb-1 flex justify-center opacity-0 transition-opacity group-hover:opacity-100">
                  <span className="inline-flex items-center gap-1 rounded-full bg-black/30 px-2.5 py-0.5 text-[11px] font-medium text-white/90">
                    <Move className="h-3 w-3" />
                    Drag
                  </span>
                </div>
              )}
              <textarea
                ref={inputRef}
                autoFocus
                value={text}
                maxLength={AppLimits.status}
                onFocus={(e) => {
                  setShowEmoji(false);
                  syncCursor(e.currentTarget);
                }}
                onChange={(e) => {
                  setText(e.target.value);
                  syncCursor(e.currentTarget);
                }}
                onClick={(e) => syncCursor(e.currentTarget)}
                onKeyUp={(e) => syncCursor(e.currentTarget)}
                onSelect={(e) => syncCursor(e.currentTarget)}
                onBlur={(e) => syncCursor(e.currentTarget)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    void post();
                  }
                }}
                placeholder={t("status_type_hint", undefined, "Type a status")}
                rows={Math.min(8, Math.max(1, text.split("\n").length))}
                className="w-full resize-none border-0 bg-transparent text-center text-white caret-white outline-none placeholder:text-white/60"
                style={statusFontStyle(fontStyle, 32)}
              />
            </div>

            {/* Bottom bar — offset away from corner badge */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-x-4 bottom-5 z-20 mx-auto flex max-w-[640px] items-center justify-end pr-12"
            >
              <button
                type="button"
                aria-label={t("web_send", undefined, "Send status")}
                disabled={posting || !text.trim()}
                onClick={() => void post()}
                className="indoo-pressable flex h-12 items-center gap-2 rounded-full bg-white px-5 font-semibold shadow-lg transition hover:opacity-95 disabled:opacity-45"
                style={{ color: background === "#000000" ? "#111827" : background }}
              >
                {posting ? (
                  <span
                    className="h-5 w-5 animate-spin rounded-full border-2 border-t-transparent"
                    style={{ borderColor: background === "#000000" ? "#111827" : background, borderTopColor: "transparent" }}
                  />
                ) : (
                  <>
                    <Send className="h-5 w-5" />
                    <span>Post</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {showEmoji && (
            <div className="h-[260px] shrink-0 overflow-y-auto bg-[var(--bg-primary)] p-2 text-[var(--text-primary)]">
              <div className="grid grid-cols-8 gap-1 sm:grid-cols-12">
                {EMOJIS.map((e, i) => (
                  <button
                    key={`${e}-${i}`}
                    type="button"
                    onMouseDown={(ev) => ev.preventDefault()}
                    onClick={() => insertEmoji(e)}
                    className="flex h-10 items-center justify-center rounded-lg text-[26px] hover:bg-[var(--chatlist-active)]"
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
