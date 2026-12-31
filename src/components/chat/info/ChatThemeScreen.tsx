"use client";

import { useRef, useState } from "react";
import { Gallery, Record, Refresh, TickCircle } from "iconsax-react";
import { Check, CheckCheck, Sparkles, Sun, SunDim } from "lucide-react";
import { useThemeStore } from "@/store/useThemeStore";
import { defaultBubbleOutColor, type BrightnessMode } from "@/lib/themes";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  ANIMATED_WALLPAPER_PRESETS,
  BUBBLE_COLORS,
  WALLPAPER_PRESETS,
  argbToCss,
  chatWallpaperStyle,
  sameWallpaper,
  type ChatTheme,
} from "@/components/settings/chatTheme";
import { useAnimationPrefs } from "@/components/settings/animationPrefs";
import { SceneWallpaperCanvas, type WallpaperSceneId } from "@/components/settings/SceneWallpaper";
import { useChatWallpaper, useConversationTheme } from "@/components/chat/chatWallpaper";
import { ThemeCollectionsStrip } from "@/components/settings/ConversationExperienceScreen";
import { InfoScreen, toast } from "./InfoUi";

function SectionHeader({ title }: { title: string }) {
  return (
    <p className="pb-3 pe-4 ps-5 pt-8 text-[12px] font-extrabold tracking-[1.2px] text-[var(--text-tertiary)]">{title}</p>
  );
}

/** Downscales a picked picture so it fits in local storage. */
async function imageToDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * The "Chat theme" row: chat_settings_screen.dart opened with a conversation
 * id ("Chat customization"). Wallpaper, dimming and bubble colour are saved
 * for this chat only; "Use app default for this chat" drops them again.
 */
export function ChatThemeScreen({ chatId, onBack }: { chatId: string; onBack: () => void }) {
  const t = useT();
  const brightnessMode = useThemeStore((s) => s.brightnessMode);
  const setBrightnessMode = useThemeStore((s) => s.setBrightnessMode);
  const collectionId = useThemeStore((s) => s.collectionId);
  const darkPreset = useThemeStore((s) => s.darkPreset);
  const isDark = useThemeStore((s) => s.theme === "dark");
  const defaultBubbleBg = defaultBubbleOutColor(collectionId, isDark, darkPreset);
  const animatedWallpapers = useAnimationPrefs((s) => s.animatedWallpapers);
  const { theme: chatTheme } = useChatWallpaper(chatId);
  const setTheme = useConversationTheme((s) => s.setTheme);
  const resetToGlobal = useConversationTheme((s) => s.resetToGlobal);
  const [dimDraft, setDimDraft] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const update = (next: ChatTheme) => setTheme(chatId, next);
  const setWallpaper = (w: Pick<ChatTheme, "type" | "value" | "gradientColors">) =>
    update({ ...chatTheme, type: w.type, value: w.value, gradientColors: w.gradientColors });

  const previewTheme = dimDraft == null ? chatTheme : { ...chatTheme, dimAmount: dimDraft };
  const outBg = chatTheme.bubbleColor ? argbToCss(chatTheme.bubbleColor) : undefined;
  const now = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  const modes: Array<{ id: BrightnessMode; label: string; hint: string }> = [
    { id: "system", label: t("theme_mode_phone"), hint: t("theme_mode_phone_hint") },
    { id: "light", label: t("theme_mode_light"), hint: t("theme_mode_light_hint") },
    { id: "dark", label: t("theme_mode_dark"), hint: t("theme_mode_dark_hint") },
    { id: "schedule", label: t("theme_mode_night"), hint: t("theme_mode_night_hint") },
  ];

  const commitDim = (v: number) => {
    update({ ...chatTheme, dimAmount: v });
    setDimDraft(null);
  };

  return (
    <InfoScreen title={t("profile_chat_customization")} onBack={onBack}>
      <div className="pb-20">
        {/* LIVE PREVIEW */}
        <div className="relative m-4 h-[260px] overflow-hidden rounded-[20px] bg-[var(--bg-secondary)] shadow-[0_10px_30px_rgba(0,0,0,0.15)]">
          {previewTheme.type === "scene" && previewTheme.value ? (
            <SceneWallpaperCanvas
              scene={previewTheme.value as WallpaperSceneId}
              dark={isDark}
              animated={animatedWallpapers}
            />
          ) : (
            <div
              className={cn(
                "absolute inset-0",
                previewTheme.type === "pattern" && previewTheme.value === "default" && "chat-canvas",
                animatedWallpapers && previewTheme.type === "gradient" && "indoo-wallpaper-animated"
              )}
              style={chatWallpaperStyle(previewTheme)}
            />
          )}
          {previewTheme.dimAmount > 0 && <div className="absolute inset-0 bg-black" style={{ opacity: previewTheme.dimAmount }} />}
          <div className="relative flex h-full flex-col justify-end gap-3 px-4 py-6">
            <div className="bubble in max-w-[80%] self-start text-[15px]">
              <p className="text-[13px] font-semibold text-[var(--text-sender-name)]">Lina</p>
              <p>{t("profile_preview_incoming")}</p>
              <p className="mt-0.5 text-end text-[11px] text-[var(--text-timestamp)]">{now}</p>
            </div>
            <div className="bubble out max-w-[80%] self-end text-[15px]" style={outBg ? { background: outBg, color: "#FFFFFF" } : undefined}>
              <p>{t("profile_preview_outgoing")}</p>
              <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] opacity-80">
                {now}
                <CheckCheck className="h-4 w-4 text-[var(--tick-read-out,#B3E5FC)]" />
              </p>
            </div>
          </div>
        </div>

        {/* VISUAL THEME / LIGHT & DARK */}
        <SectionHeader title={t("theme_mode_title")} />
        <div className="mx-4 overflow-hidden rounded-[20px] border border-[color-mix(in_srgb,var(--chatlist-divider)_10%,transparent)] bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)]">
          {modes.map((m, i) => {
            const selected = brightnessMode === m.id;
            return (
              <div key={m.id}>
                <button
                  type="button"
                  onClick={() => setBrightnessMode(m.id)}
                  className="indoo-pressable flex w-full items-center p-4 text-start hover:bg-[var(--chatlist-active)]"
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-[15px]", selected ? "font-bold text-[var(--primary)]" : "font-medium text-[var(--text-primary)]")}>
                      {m.label}
                    </span>
                    <span className="block text-[12px] text-[var(--text-secondary)]">{m.hint}</span>
                  </span>
                  {selected ? (
                    <TickCircle size={22} color="var(--primary)" variant="Bold" />
                  ) : (
                    <Record size={22} color="color-mix(in srgb, var(--text-secondary) 15%, transparent)" />
                  )}
                </button>
                {i < modes.length - 1 && <div className="ms-4 h-px bg-[color-mix(in_srgb,var(--chatlist-divider)_10%,transparent)]" />}
              </div>
            );
          })}
        </div>

        {/* THEME COLLECTIONS (app-wide 12 palettes) */}
        <ThemeCollectionsStrip />

        {/* WALLPAPER DIMMING */}
        {chatTheme.type !== "none" && (
          <>
            <SectionHeader title={t("wallpaper_dimming_title")} />
            <div className="mx-4 flex items-center gap-2 rounded-[20px] bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)] px-4 py-5">
              <SunDim className="h-[18px] w-[18px] text-[var(--text-secondary)]" />
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.01}
                value={Math.min(0.8, Math.max(0, dimDraft ?? chatTheme.dimAmount))}
                onChange={(e) => setDimDraft(Number(e.target.value))}
                onPointerUp={(e) => commitDim(Number((e.target as HTMLInputElement).value))}
                onKeyUp={(e) => commitDim(Number((e.target as HTMLInputElement).value))}
                aria-label={t("wallpaper_dimming_title")}
                className="flex-1 accent-[var(--primary)]"
              />
              <Sun className="h-[18px] w-[18px] text-[var(--text-secondary)]" />
            </div>
          </>
        )}

        {/* ANIMATED WALLPAPERS */}
        <SectionHeader title={t("profile_animated_wallpapers")} />
        <div className="grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-3 px-4">
          {ANIMATED_WALLPAPER_PRESETS.map((preset) => {
            const selected = sameWallpaper(preset.wallpaper, chatTheme);
            return (
              <button key={preset.name} type="button" onClick={() => setWallpaper(preset.wallpaper)} className="indoo-pressable flex aspect-[0.7] flex-col">
                <span className="relative flex-1">
                  <span
                    className="absolute inset-[2px] overflow-hidden rounded-[18px]"
                    style={{
                      boxShadow: selected ? "0 0 12px 2px color-mix(in srgb, var(--primary) 30%, transparent)" : undefined,
                    }}
                  >
                    <SceneWallpaperCanvas
                      scene={preset.wallpaper.value as WallpaperSceneId}
                      dark={isDark}
                      animated={animatedWallpapers}
                    />
                  </span>
                  {selected && (
                    <>
                      <span className="pointer-events-none absolute inset-0 rounded-[20px] border-[2.5px] border-[var(--primary)]" />
                      <span className="absolute end-2 top-2 rounded-full bg-[var(--primary)] p-1 shadow-[0_0_4px_rgba(0,0,0,0.2)]">
                        <Check className="h-3 w-3 text-white" strokeWidth={3} />
                      </span>
                    </>
                  )}
                </span>
                <span
                  className={cn(
                    "mt-2.5 truncate text-center text-[12px]",
                    selected ? "font-extrabold text-[var(--primary)]" : "font-medium text-[var(--text-secondary)]"
                  )}
                >
                  {preset.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* CHAT WALLPAPER */}
        <SectionHeader title={t("profile_chat_wallpaper")} />
        <div className="grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-3 px-4">
          <button type="button" onClick={() => fileRef.current?.click()} className="indoo-pressable flex aspect-[0.7] flex-col">
            <span
              className="flex flex-1 flex-col items-center justify-center rounded-[16px] bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)]"
              style={{
                border:
                  chatTheme.type === "custom"
                    ? "2px solid var(--primary)"
                    : "1px solid color-mix(in srgb, var(--chatlist-divider) 10%, transparent)",
              }}
            >
              <Gallery size={28} color="var(--primary)" />
              <span className="mt-2 text-[12px] text-[var(--text-secondary)]">{t("profile_gallery")}</span>
            </span>
            <span className="h-[26px]" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              const dataUrl = await imageToDataUrl(file).catch(() => null);
              if (dataUrl) setWallpaper({ type: "custom", value: dataUrl, gradientColors: [] });
            }}
          />
          {WALLPAPER_PRESETS.map((preset) => {
            const selected = sameWallpaper(preset.wallpaper, chatTheme);
            return (
              <button key={preset.name} type="button" onClick={() => setWallpaper(preset.wallpaper)} className="indoo-pressable flex aspect-[0.7] flex-col">
                <span className="relative flex-1">
                  <span
                    className={cn(
                      "absolute inset-[2px] overflow-hidden rounded-[18px]",
                      preset.wallpaper.type === "pattern" && preset.wallpaper.value === "default" && "chat-canvas"
                    )}
                    style={{
                      ...chatWallpaperStyle(preset.wallpaper),
                      boxShadow: selected ? "0 0 12px 2px color-mix(in srgb, var(--primary) 30%, transparent)" : undefined,
                    }}
                  >
                    {preset.wallpaper.type === "scene" && preset.wallpaper.value && (
                      <SceneWallpaperCanvas
                        scene={preset.wallpaper.value as WallpaperSceneId}
                        dark={isDark}
                        animated={false}
                      />
                    )}
                  </span>
                  {selected && (
                    <>
                      <span className="pointer-events-none absolute inset-0 rounded-[20px] border-[2.5px] border-[var(--primary)]" />
                      <span className="absolute end-2 top-2 rounded-full bg-[var(--primary)] p-1 shadow-[0_0_4px_rgba(0,0,0,0.2)]">
                        <Check className="h-3 w-3 text-white" strokeWidth={3} />
                      </span>
                    </>
                  )}
                </span>
                <span
                  className={cn(
                    "mt-2.5 truncate text-center text-[12px]",
                    selected ? "font-extrabold text-[var(--primary)]" : "font-medium text-[var(--text-secondary)]"
                  )}
                >
                  {preset.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* BUBBLE COLOR */}
        <SectionHeader title={t("profile_bubble_style")} />
        <div className="mx-4 rounded-[20px] border border-[color-mix(in_srgb,var(--chatlist-divider)_10%,transparent)] bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)] p-3">
          <div className="grid grid-cols-6 place-items-center gap-2">
            {BUBBLE_COLORS.map((color) => {
              const selected = chatTheme.bubbleColor === color;
              const bg = color ? argbToCss(color) : defaultBubbleBg;
              return (
                <button
                  key={color ?? "default"}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => update({ ...chatTheme, bubbleColor: color })}
                  className="indoo-pressable relative flex h-[48px] w-[48px] items-center justify-center rounded-full"
                >
                  {selected && (
                    <span className="absolute inset-0 rounded-full border-2 border-[var(--primary)]" />
                  )}
                  <span
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--text-primary)_14%,transparent)]"
                    style={{ background: bg }}
                  >
                    {selected ? (
                      <Check className="h-[18px] w-[18px] text-white" strokeWidth={3} />
                    ) : color == null ? (
                      <Sparkles className="h-4 w-4 text-white" />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* USE APP DEFAULT */}
        <div className="px-4 pt-8">
          <button
            type="button"
            onClick={() => {
              resetToGlobal(chatId);
              toast(t("profile_this_chat_now_uses_your"));
            }}
            className="indoo-pressable flex h-12 w-full items-center justify-center gap-2 rounded-[24px] border text-[15px] font-medium text-[var(--primary)]"
            style={{ borderColor: "color-mix(in srgb, var(--primary) 50%, transparent)" }}
          >
            <Refresh size={20} color="var(--primary)" />
            {t("profile_use_app_default_for_this")}
          </button>
        </div>
      </div>
    </InfoScreen>
  );
}
