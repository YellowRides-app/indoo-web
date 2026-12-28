"use client";

import { useEffect, useRef, useState } from "react";
import { Gallery, Record, TickCircle } from "iconsax-react";
import { Check, CheckCheck, CheckCircle2, Palette, Sparkles, Sun, SunDim } from "lucide-react";
import { mix } from "color2k";
import { useThemeStore } from "@/store/useThemeStore";
import { THEME_CATALOG, type BrightnessMode } from "@/lib/themes";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { BUBBLE_COLORS, WALLPAPER_PRESETS, argbToCss, chatWallpaperStyle, sameWallpaper, useChatTheme, type ChatTheme } from "./chatTheme";
import { SettingsScaffold } from "./ui";

/** Light / night colours of a palette card (ThemeCatalog collection). */
function palette(row: (typeof THEME_CATALOG)[number], dark: boolean) {
  return dark
    ? { bg: mix(row.ink, "#080F18", 0.93), bubbleIn: "#1C2735", bubbleOut: mix(row.ink, "#000000", 0.22), text: "#E8EDF4", primary: row.glow }
    : { bg: row.canvas, bubbleIn: "#FFFFFF", bubbleOut: row.ink, text: "#17243B", primary: row.ink };
}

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

/** ChatSettingsScreen (profile/screen/chat_settings_screen.dart), app-wide. */
export function ConversationExperienceScreen() {
  const t = useT();
  const brightnessMode = useThemeStore((s) => s.brightnessMode);
  const setBrightnessMode = useThemeStore((s) => s.setBrightnessMode);
  const collectionId = useThemeStore((s) => s.collectionId);
  const setCollectionId = useThemeStore((s) => s.setCollectionId);
  const isDark = useThemeStore((s) => s.theme === "dark");
  const chatTheme = useChatTheme((s) => s.theme);
  const hydrate = useChatTheme((s) => s.hydrate);
  const setGlobalTheme = useChatTheme((s) => s.setGlobalTheme);
  const [dimDraft, setDimDraft] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const update = (next: ChatTheme) => setGlobalTheme(next);
  /** _setWallpaper: changes only the background; bubble colour and dimming stay. */
  const setWallpaper = (w: Pick<ChatTheme, "type" | "value" | "gradientColors">) =>
    update({ ...chatTheme, type: w.type, value: w.value, gradientColors: w.gradientColors });

  const previewTheme = dimDraft == null ? chatTheme : { ...chatTheme, dimAmount: dimDraft };
  const outBg = chatTheme.bubbleColor ? argbToCss(chatTheme.bubbleColor) : undefined;
  const now = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  const modes: Array<{ id: BrightnessMode; label: string }> = [
    { id: "system", label: t("profile_follow_system") },
    { id: "light", label: t("profile_vibrant_light") },
    { id: "dark", label: t("profile_onyx_dark") },
    { id: "schedule", label: t("profile_smart_schedule") },
  ];

  return (
    <SettingsScaffold title={t("profile_conversation_experience")} titleClassName="text-[17px] font-bold">
      <div className="mx-auto w-full max-w-[720px] pb-20">
        {/* LIVE PREVIEW */}
        <div className="relative m-4 h-[260px] overflow-hidden rounded-[20px] bg-[var(--bg-secondary)] shadow-[0_10px_30px_rgba(0,0,0,0.15)]">
          <div className={cn("absolute inset-0", previewTheme.type === "pattern" && previewTheme.value === "default" && "chat-canvas")} style={chatWallpaperStyle(previewTheme)} />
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

        {/* VISUAL THEME */}
        <SectionHeader title={t("profile_visual_theme")} />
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
                  <span className={cn("flex-1 text-[15px]", selected ? "font-bold text-[var(--primary)]" : "font-medium text-[var(--text-primary)]")}>
                    {m.label}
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

        {/* THEME COLLECTIONS */}
        <SectionHeader title={t("profile_theme_collections", { count: THEME_CATALOG.length })} />
        <div className="flex gap-3 overflow-x-auto px-4 pb-1">
          {THEME_CATALOG.map((c) => {
            const p = palette(c, isDark);
            const selected = collectionId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={selected}
                aria-label={c.name}
                onClick={() => setCollectionId(c.id)}
                className="indoo-pressable flex h-[156px] w-[120px] shrink-0 flex-col rounded-[20px] p-3 text-start"
                style={{
                  background: p.bg,
                  border: selected ? "2px solid var(--primary)" : "1px solid var(--appbar-border)",
                }}
              >
                {selected ? <CheckCircle2 className="h-5 w-5" color={p.bg} fill={p.primary} /> : <Palette className="h-5 w-5" color={p.primary} />}
                <span className="flex-1" />
                <span className="block h-4 w-[60px] rounded-[8px]" style={{ background: p.bubbleIn }} />
                <span className="mt-1.5 block h-4 w-[64px] self-end rounded-[8px]" style={{ background: p.bubbleOut }} />
                <span className="mt-3 block truncate text-[12px] font-semibold" style={{ color: p.text }}>
                  {c.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* WALLPAPER DIMMING */}
        {chatTheme.type !== "none" && (
          <>
            <SectionHeader title={t("profile_wallpaper_dimming")} />
            <div className="mx-4 flex items-center gap-2 rounded-[20px] bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)] px-4 py-5">
              <SunDim className="h-[18px] w-[18px] text-[var(--text-secondary)]" />
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.01}
                value={Math.min(0.8, Math.max(0, dimDraft ?? chatTheme.dimAmount))}
                onChange={(e) => setDimDraft(Number(e.target.value))}
                onPointerUp={(e) => {
                  update({ ...chatTheme, dimAmount: Number((e.target as HTMLInputElement).value) });
                  setDimDraft(null);
                }}
                onKeyUp={(e) => {
                  update({ ...chatTheme, dimAmount: Number((e.target as HTMLInputElement).value) });
                  setDimDraft(null);
                }}
                aria-label={t("profile_wallpaper_dimming")}
                className="flex-1 accent-[var(--primary)]"
              />
              <Sun className="h-[18px] w-[18px] text-[var(--text-secondary)]" />
            </div>
          </>
        )}

        {/* CHAT WALLPAPER */}
        <SectionHeader title={t("profile_chat_wallpaper")} />
        <div className="grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-3 px-4">
          {/* GALLERY PICKER */}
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
                  />
                  {selected && (
                    <>
                      <span className="pointer-events-none absolute inset-0 rounded-[20px] border-[2.5px] border-[var(--primary)]" />
                      <span className="absolute end-2 top-2 rounded-full bg-[var(--primary)] p-1 shadow-[0_0_4px_rgba(0,0,0,0.2)]">
                        <Check className="h-3 w-3 text-[var(--on-primary)]" strokeWidth={3} />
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
        <div className="flex h-[70px] items-center overflow-x-auto px-4">
          {BUBBLE_COLORS.map((color) => {
            const selected = chatTheme.bubbleColor === color;
            const bg = color ? argbToCss(color) : "var(--primary)";
            return (
              <button aria-label={color ?? t("wallpaper_default", undefined, "Default")}
                key={color ?? "default"}
                type="button"
                aria-pressed={selected}
                onClick={() => update({ ...chatTheme, bubbleColor: color })}
                className="relative me-4 mb-2 flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full"
              >
                {selected && <span className="absolute inset-0 rounded-full border-2 border-[color-mix(in_srgb,var(--primary)_30%,transparent)]" />}
                <span
                  className="flex h-[44px] w-[44px] items-center justify-center rounded-full"
                  style={{ background: bg, boxShadow: selected ? `0 0 12px 2px color-mix(in srgb, ${bg} 40%, transparent)` : undefined }}
                >
                  {selected ? (
                    <Check className={cn("h-[22px] w-[22px]", color ? "text-white" : "text-[var(--on-primary)]")} strokeWidth={3} />
                  ) : color == null ? (
                    <Sparkles className="h-4 w-4 text-[var(--on-primary)]" />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </SettingsScaffold>
  );
}
