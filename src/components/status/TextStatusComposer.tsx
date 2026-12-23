"use client";

import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Keyboard, Palette, Send, Type, X } from "lucide-react";
import { EmojiHappy } from "iconsax-react";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { statusApi } from "./statusApi";
import { STATUS_FONT_STYLES, TEXT_STATUS_COLORS, statusFontStyle } from "./statusFonts";

const EMOJIS =
  "😀😃😄😁😆😅😂🤣😊😇🙂🙃😉😌😍🥰😘😗😙😚😋😛😝😜🤪🤨🧐🤓😎🥳😏😒😞😔😟😕🙁😣😖😫😩🥺😢😭😤😠😡🤯😳🥵🥶😱😨😰😥😓🤗🤔🤭🤫🤥😶😐😑😬🙄😯😦😧😮😲🥱😴🤤😪😵🤐🥴🤢🤮🤧😷🤒🤕🤑🤠👍👎👏🙌🙏💪👋🤝✌️🤞🤟🤘👌❤️🧡💛💚💙💜🖤🤍💔💯✨🔥🎉🎂🌹🌸☀️🌙⭐🌈".match(
    /\p{Extended_Pictographic}️?/gu
  ) ?? [];

/**
 * Text status (phone: text_status_screen.dart): coloured page, big centred
 * text, emoji / font / colour buttons at the top, white send FAB.
 */
export function TextStatusComposer({ onClose, onPosted }: { onClose: () => void; onPosted: () => void }) {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [text, setText] = useState("");
  const [colorIdx, setColorIdx] = useState(0);
  const [fontIdx, setFontIdx] = useState(0);
  const [showEmoji, setShowEmoji] = useState(false);
  const [posting, setPosting] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const background = TEXT_STATUS_COLORS[colorIdx];
  const fontStyle = STATUS_FONT_STYLES[fontIdx];

  const post = async () => {
    const body = text.trim();
    if (!body) {
      onClose();
      return;
    }
    setPosting(true);
    try {
      await statusApi.createText(body, background.toUpperCase(), fontStyle);
      showToast(t("status_update_success"));
      onPosted();
      onClose();
    } catch {
      setPosting(false);
      showToast(t("status_status_could_not_be_posted"));
    }
  };

  const insertEmoji = (e: string) => {
    const el = inputRef.current;
    if (!el) {
      setText((v) => (v + e).slice(0, 700));
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    setText((text.slice(0, start) + e + text.slice(end)).slice(0, 700));
  };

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
          className="fixed inset-0 z-[60] flex flex-col outline-none"
          style={{ backgroundColor: background }}
        >
          <Dialog.Title className="sr-only">{t("status_type_hint")}</Dialog.Title>
          <div className="relative flex-1">
            <div className="absolute inset-0 flex items-center justify-center px-10">
              <textarea
                ref={inputRef}
                autoFocus
                value={text}
                maxLength={700}
                onFocus={() => setShowEmoji(false)}
                onChange={(e) => setText(e.target.value)}
                placeholder={t("status_type_hint")}
                rows={Math.min(8, Math.max(1, text.split("\n").length))}
                className="w-full max-w-[640px] resize-none bg-transparent text-center caret-white outline-none placeholder:text-white/60"
                style={statusFontStyle(fontStyle, 32)}
              />
            </div>

            {/* Header */}
            <div className="absolute inset-x-[10px] top-[10px] flex items-center justify-between text-white">
              <button aria-label={t("common_close", undefined, "Close")} type="button" onClick={onClose} className="flex h-12 w-12 items-center justify-center rounded-full hover:bg-white/10">
                <X className="h-6 w-6" />
              </button>
              <div className="flex items-center">
                <button aria-label={t("web_picker_emoji", undefined, "Emoji")}
                  type="button"
                  onClick={() => {
                    if (showEmoji) {
                      setShowEmoji(false);
                      inputRef.current?.focus();
                    } else {
                      inputRef.current?.blur();
                      setShowEmoji(true);
                    }
                  }}
                  className="flex h-12 w-12 items-center justify-center rounded-full hover:bg-white/10"
                >
                  {showEmoji ? <Keyboard className="h-5 w-5" /> : <EmojiHappy size={20} color="#fff" />}
                </button>
                <button aria-label={t("web_a11y_font", undefined, "Font")}
                  type="button"
                  onClick={() => setFontIdx((i) => (i + 1) % STATUS_FONT_STYLES.length)}
                  className="flex h-12 w-12 items-center justify-center rounded-full hover:bg-white/10"
                >
                  <Type className="h-5 w-5" />
                </button>
                <button aria-label={t("web_a11y_background_color", undefined, "Background color")}
                  type="button"
                  onClick={() => setColorIdx((i) => (i + 1) % TEXT_STATUS_COLORS.length)}
                  className="flex h-12 w-12 items-center justify-center rounded-full hover:bg-white/10"
                >
                  <Palette className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Send FAB */}
            <button aria-label={t("chat_send", undefined, "Send")}
              type="button"
              disabled={posting}
              onClick={() => void post()}
              className="indoo-pressable absolute bottom-5 right-5 flex h-14 w-14 items-center justify-center rounded-[16px] bg-white shadow-lg"
            >
              {posting ? (
                <span
                  className="h-5 w-5 animate-spin rounded-full border-2 border-t-transparent"
                  style={{ borderColor: background, borderTopColor: "transparent" }}
                />
              ) : (
                <Send className="h-6 w-6" style={{ color: background }} fill={background} />
              )}
            </button>
          </div>

          {showEmoji && (
            <div className="h-[280px] shrink-0 overflow-y-auto bg-[var(--bg-primary)] p-2">
              <div className="grid grid-cols-8 gap-1 sm:grid-cols-12">
                {EMOJIS.map((e, i) => (
                  <button
                    key={`${e}-${i}`}
                    type="button"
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
