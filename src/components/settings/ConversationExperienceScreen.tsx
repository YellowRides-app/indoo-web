"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight3, EmojiHappy, Gallery, MessageText, Microphone2, Mobile, Record, TickCircle, Timer1, VolumeHigh } from "iconsax-react";
import { Check, CheckCheck, CheckCircle2, ChevronLeft, ChevronRight, Palette, Sparkles, Sun, SunDim } from "lucide-react";
import { mix } from "color2k";
import { useThemeStore } from "@/store/useThemeStore";
import { defaultBubbleOutColor, THEME_CATALOG, type BrightnessMode } from "@/lib/themes";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { AppDialog, DialogActions, DialogButton } from "@/components/common/Dialogs";
import { soundService } from "@/services/soundService";
import { AnimationStylePreview } from "./AnimationStylePreview";
import { SceneWallpaperCanvas, type WallpaperSceneId } from "./SceneWallpaper";
import {
  useAnimationPrefs,
  type ChatOpenStyle,
  type OnceStyle,
  type PhotoStyle,
  type ReactionStyle,
  type SoundLevel,
  type SplashStyle,
  type VoiceStyle,
} from "./animationPrefs";
import {
  ANIMATED_WALLPAPER_PRESETS,
  BUBBLE_COLORS,
  WALLPAPER_PRESETS,
  argbToCss,
  chatWallpaperStyle,
  sameWallpaper,
  useChatTheme,
  type ChatTheme,
} from "./chatTheme";
import { SettingsScaffold, Switch } from "./ui";

/** Light / night colours of a palette card (ThemeCatalog collection). */
function palette(row: (typeof THEME_CATALOG)[number], dark: boolean) {
  if (row.id === "indoo") {
    return dark
      ? { bg: "#0E161A", bubbleIn: "#073B4C", bubbleOut: "#0B6E69", text: "#E8EEF0", primary: "#F4A62A" }
      : { bg: "#E8EEF0", bubbleIn: "#FFFFFF", bubbleOut: "#0B6E69", text: "#0E161A", primary: "#0B6E69" };
  }
  if (row.id === "serene_blue") {
    return dark
      ? { bg: "#101923", bubbleIn: "#1A2735", bubbleOut: "#1A4570", text: "#E8EDF2", primary: "#8AB4FF" }
      : { bg: "#EFF3F8", bubbleIn: "#FFFFFF", bubbleOut: "#245EDB", text: "#17243B", primary: "#245EDB" };
  }
  return dark
    ? { bg: mix(row.ink, "#080F18", 0.93), bubbleIn: "#1C2735", bubbleOut: mix(row.ink, "#000000", 0.22), text: "#E8EDF4", primary: row.glow }
    : { bg: row.canvas, bubbleIn: "#FFFFFF", bubbleOut: row.ink, text: "#17243B", primary: row.ink };
}

function SectionHeader({ title }: { title: string }) {
  return (
    <p className="pb-3 pe-4 ps-5 pt-8 text-[12px] font-extrabold tracking-[1.2px] text-[var(--text-tertiary)]">{title}</p>
  );
}

/** Shared horizontal strip of the 13 Theme Collections (`THEME_CATALOG`). */
export function ThemeCollectionsStrip() {
  const t = useT();
  const collectionId = useThemeStore((s) => s.collectionId);
  const setCollectionId = useThemeStore((s) => s.setCollectionId);
  const isDark = useThemeStore((s) => s.theme === "dark");
  const stripRef = useRef<HTMLDivElement | null>(null);

  const scrollStrip = (dir: -1 | 1) => {
    stripRef.current?.scrollBy({ left: dir * 260, behavior: "smooth" });
  };

  return (
    <>
      <div className="flex items-center justify-between pe-4">
        <SectionHeader title={t("profile_theme_collections", { count: THEME_CATALOG.length })} />
        <div className="hidden items-center gap-1 pt-5 sm:flex">
          <button
            type="button"
            aria-label="Scroll themes left"
            onClick={() => scrollStrip(-1)}
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)] hover:text-[var(--text-primary)]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Scroll themes right"
            onClick={() => scrollStrip(1)}
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)] hover:text-[var(--text-primary)]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div
        ref={stripRef}
        className="flex gap-3 overflow-x-auto px-4 pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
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
    </>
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
  const isDark = useThemeStore((s) => s.theme === "dark");
  const collectionId = useThemeStore((s) => s.collectionId);
  const darkPreset = useThemeStore((s) => s.darkPreset);
  const defaultBubbleBg = defaultBubbleOutColor(collectionId, isDark, darkPreset);
  const chatTheme = useChatTheme((s) => s.theme);
  const hydrate = useChatTheme((s) => s.hydrate);
  const setGlobalTheme = useChatTheme((s) => s.setGlobalTheme);
  const anim = useAnimationPrefs();
  const [dimDraft, setDimDraft] = useState<number | null>(null);
  const [animModal, setAnimModal] = useState<"splash" | "chatOpen" | "reactions" | "voice" | "once" | "photo" | null>(null);
  const [playKey, setPlayKey] = useState(0);
  const [mixIdx, setMixIdx] = useState(0);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const MIX_EMOJIS = ["❤️", "👍", "😂", "😮", "🎉"];
  const mixEmoji = MIX_EMOJIS[mixIdx % MIX_EMOJIS.length];

  const triggerPreview = (
    kind: "splash" | "chatOpen" | "reactions" | "voice" | "once" | "photo",
    opts?: {
      reactionStyle?: ReactionStyle;
      reactionSound?: SoundLevel;
      voiceStyle?: VoiceStyle;
      voiceSound?: SoundLevel;
      onceStyle?: OnceStyle;
      onceSound?: SoundLevel;
      emoji?: string;
    }
  ) => {
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    setPlayKey((k) => k + 1);
    if (kind === "reactions") {
      const rs = opts?.reactionStyle ?? anim.reactionStyle;
      const rl = opts?.reactionSound ?? anim.reactionSound;
      soundService.playReaction(rs, rl, opts?.emoji ?? mixEmoji);
    } else if (kind === "voice") {
      const vs = opts?.voiceStyle ?? anim.voiceStyle;
      const vl = opts?.voiceSound ?? anim.voiceSound;
      soundService.playVoice(vs, vl, "start");
      previewTimerRef.current = window.setTimeout(() => {
        soundService.playVoice(vs, vl, "send");
      }, 2500);
    } else if (kind === "once") {
      const os = opts?.onceStyle ?? anim.onceStyle;
      const ol = opts?.onceSound ?? anim.onceSound;
      soundService.playOnce(os, ol, "open");
      if (os === "bhaap") {
        previewTimerRef.current = window.setTimeout(() => {
          soundService.playOnce(os, ol, "wipe");
        }, 650);
      }
    }
  };

  useEffect(() => {
    return () => {
      if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
    };
  }, []);

  useEffect(() => {
    hydrate();
    anim.hydrate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrate]);

  const update = (next: ChatTheme) => setGlobalTheme(next);
  /** _setWallpaper: changes only the background; bubble colour and dimming stay. */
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

  const splashNames: Record<SplashStyle, string> = {
    normal: t("animation_style_normal"),
    jodi: t("splash_style_jodi"),
    rekha: t("splash_style_rekha"),
    sitara: t("splash_style_sitara"),
    baatcheet: t("splash_style_baatcheet"),
    bhashayein: t("splash_style_bhashayein"),
    darwaza: t("splash_style_darwaza"),
  };
  const chatOpenNames: Record<ChatOpenStyle, string> = {
    normal: t("animation_style_normal"),
    steadyBar: t("chat_open_steady"),
  };
  const reactionNames: Record<ReactionStyle, string> = {
    mix: t("reaction_style_mix"),
    dori: t("reaction_style_dori"),
    moti: t("reaction_style_moti"),
    jhaanki: t("reaction_style_jhaanki"),
    udaan: t("reaction_style_udaan"),
    patang: t("reaction_style_patang"),
    normal: t("animation_style_normal"),
  };
  const voiceNames: Record<VoiceStyle, string> = {
    normal: t("animation_style_normal"),
    akshar: t("voice_style_akshar"),
    dori: t("reaction_style_dori"),
    moti: t("reaction_style_moti"),
    lehar: t("voice_style_lehar"),
    taal: t("voice_style_taal"),
  };
  const onceNames: Record<OnceStyle, string> = {
    normal: t("animation_style_normal"),
    patang: t("reaction_style_patang"),
    chiththi: t("once_style_chiththi"),
    diya: t("once_style_diya"),
    ret: t("once_style_ret"),
    parda: t("once_style_parda"),
    bhaap: t("once_style_bhaap"),
    bulbula: t("once_style_bulbula"),
    titli: t("once_style_titli"),
    kamal: t("once_style_kamal"),
    syahi: t("once_style_syahi"),
    tijori: t("once_style_tijori"),
    camera: t("once_style_camera"),
  };
  const photoNames: Record<PhotoStyle, string> = {
    normal: t("animation_style_normal"),
    chitra: t("photo_style_chitra"),
    khidki: t("photo_style_khidki"),
  };

  return (
    <SettingsScaffold title={t("profile_conversation_experience")} titleClassName="text-[17px] font-bold">
      <div className="mx-auto w-full max-w-[720px] pb-20">
        {/* LIVE PREVIEW */}
        <div className="relative m-4 h-[260px] overflow-hidden rounded-[20px] bg-[var(--bg-secondary)] shadow-[0_10px_30px_rgba(0,0,0,0.15)]">
          {previewTheme.type === "scene" && previewTheme.value ? (
            <SceneWallpaperCanvas
              scene={previewTheme.value as WallpaperSceneId}
              dark={isDark}
              animated={anim.animatedWallpapers}
            />
          ) : (
            <div
              className={cn(
                "absolute inset-0",
                previewTheme.type === "pattern" && previewTheme.value === "default" && "chat-canvas",
                anim.animatedWallpapers && previewTheme.type === "gradient" && "indoo-wallpaper-animated"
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

        {/* THEME COLLECTIONS */}
        <ThemeCollectionsStrip />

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

        {/* ANIMATIONS & SOUNDS */}
        <SectionHeader title={t("profile_animations_sounds")} />
        <div className="mx-4 overflow-hidden rounded-[20px] border border-[color-mix(in_srgb,var(--chatlist-divider)_10%,transparent)] bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)]">
          {(
            [
              { key: "splash", icon: Mobile, title: t("profile_splash_style"), value: splashNames[anim.splashStyle] },
              { key: "chatOpen", icon: MessageText, title: t("profile_chat_open_style"), value: chatOpenNames[anim.chatOpenStyle] },
              { key: "reactions", icon: EmojiHappy, title: t("profile_reaction_style"), value: reactionNames[anim.reactionStyle] },
              { key: "voice", icon: Microphone2, title: t("profile_voice_style"), value: voiceNames[anim.voiceStyle] },
              { key: "once", icon: Timer1, title: t("profile_once_style"), value: onceNames[anim.onceStyle] },
              { key: "photo", icon: Gallery, title: t("profile_photo_style"), value: photoNames[anim.photoStyle] },
            ] as const
          ).map((row, i, arr) => {
            const Icon = row.icon;
            return (
              <div key={row.key}>
                <button
                  type="button"
                  onClick={() => {
                    setAnimModal(row.key);
                    triggerPreview(row.key);
                  }}
                  className="indoo-pressable flex w-full items-center gap-3.5 px-4 py-3.5 text-start hover:bg-[var(--chatlist-active)]"
                >
                  <Icon size={20} color="var(--text-secondary)" />
                  <span className="min-w-0 flex-1 text-[15px] font-medium text-[var(--text-primary)]">{row.title}</span>
                  <span className="text-[13px] font-semibold text-[var(--primary)]">{row.value}</span>
                  <ArrowRight3 size={14} color="var(--text-tertiary)" />
                </button>
                {i < arr.length - 1 && <div className="ms-12 h-px bg-[color-mix(in_srgb,var(--chatlist-divider)_10%,transparent)]" />}
              </div>
            );
          })}
          <div className="ms-12 h-px bg-[color-mix(in_srgb,var(--chatlist-divider)_10%,transparent)]" />
          <div className="flex items-center justify-between px-4 py-3.5">
            <span className="text-[15px] font-medium text-[var(--text-primary)]">{t("profile_animated_wallpapers")}</span>
            <Switch checked={anim.animatedWallpapers} onChange={(v) => anim.setPref("animatedWallpapers", v)} label={t("profile_animated_wallpapers")} />
          </div>
        </div>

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
                onPointerUp={(e) => {
                  update({ ...chatTheme, dimAmount: Number((e.target as HTMLInputElement).value) });
                  setDimDraft(null);
                }}
                onKeyUp={(e) => {
                  update({ ...chatTheme, dimAmount: Number((e.target as HTMLInputElement).value) });
                  setDimDraft(null);
                }}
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
                      animated={anim.animatedWallpapers}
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
      </div>

      {/* Style & Sound picker dialog */}
      <AppDialog
        open={animModal !== null}
        onOpenChange={(o) => !o && setAnimModal(null)}
        title={
          animModal === "splash"
            ? t("profile_splash_style")
            : animModal === "chatOpen"
              ? t("profile_chat_open_style")
              : animModal === "reactions"
                ? t("profile_reaction_style")
                : animModal === "voice"
                  ? t("profile_voice_style")
                  : animModal === "photo"
                    ? t("profile_photo_style")
                    : t("profile_once_style")
        }
      >
        {animModal && (
          <div className="mt-2">
            <AnimationStylePreview
              kind={animModal}
              splashStyle={anim.splashStyle}
              chatOpenStyle={anim.chatOpenStyle}
              reactionStyle={anim.reactionStyle}
              reactionSound={anim.reactionSound}
              voiceStyle={anim.voiceStyle}
              voiceSound={anim.voiceSound}
              onceStyle={anim.onceStyle}
              onceSound={anim.onceSound}
              photoStyle={anim.photoStyle}
              mixEmoji={mixEmoji}
              styleLabel={
                animModal === "splash"
                  ? splashNames[anim.splashStyle]
                  : animModal === "chatOpen"
                    ? chatOpenNames[anim.chatOpenStyle]
                    : animModal === "reactions"
                      ? reactionNames[anim.reactionStyle]
                      : animModal === "voice"
                        ? voiceNames[anim.voiceStyle]
                        : animModal === "photo"
                          ? photoNames[anim.photoStyle]
                          : onceNames[anim.onceStyle]
              }
              playKey={playKey}
              onReplay={() => triggerPreview(animModal)}
            />

            <div className="max-h-[36dvh] space-y-2 overflow-y-auto pr-1">
              {(animModal === "splash"
                ? (Object.entries(splashNames) as Array<[SplashStyle, string]>).map(([id, label]) => ({
                    id,
                    label,
                    hint: t(`splash_style_${id}_hint`),
                    selected: anim.splashStyle === id,
                    onPick: () => {
                      anim.setPref("splashStyle", id);
                      triggerPreview("splash");
                    },
                  }))
                : animModal === "chatOpen"
                  ? (Object.entries(chatOpenNames) as Array<[ChatOpenStyle, string]>).map(([id, label]) => ({
                      id,
                      label,
                      hint: t(id === "steadyBar" ? "chat_open_steady_hint" : "chat_open_normal_hint"),
                      selected: anim.chatOpenStyle === id,
                      onPick: () => {
                        anim.setPref("chatOpenStyle", id);
                        triggerPreview("chatOpen");
                      },
                    }))
                  : animModal === "reactions"
                    ? (Object.entries(reactionNames) as Array<[ReactionStyle, string]>).map(([id, label]) => ({
                        id,
                        label,
                        hint: t(`reaction_style_${id}_hint`),
                        selected: anim.reactionStyle === id,
                        onPick: () => {
                          let nextEmoji = mixEmoji;
                          if (id === "mix") {
                            const nextIdx = (mixIdx + 1) % MIX_EMOJIS.length;
                            setMixIdx(nextIdx);
                            nextEmoji = MIX_EMOJIS[nextIdx];
                          }
                          anim.setPref("reactionStyle", id);
                          triggerPreview("reactions", { reactionStyle: id, emoji: nextEmoji });
                        },
                      }))
                    : animModal === "voice"
                      ? (Object.entries(voiceNames) as Array<[VoiceStyle, string]>).map(([id, label]) => ({
                          id,
                          label,
                          hint: t(`voice_style_${id}_hint`),
                          selected: anim.voiceStyle === id,
                          onPick: () => {
                            anim.setPref("voiceStyle", id);
                            triggerPreview("voice", { voiceStyle: id });
                          },
                        }))
                      : animModal === "photo"
                        ? (Object.entries(photoNames) as Array<[PhotoStyle, string]>).map(([id, label]) => ({
                            id,
                            label,
                            hint: t(`photo_style_${id}_hint`),
                            selected: anim.photoStyle === id,
                            onPick: () => {
                              anim.setPref("photoStyle", id);
                              triggerPreview("photo");
                            },
                          }))
                        : (Object.entries(onceNames) as Array<[OnceStyle, string]>).map(([id, label]) => ({
                          id,
                          label,
                          hint: t(`once_style_${id}_hint`),
                          selected: anim.onceStyle === id,
                          onPick: () => {
                            anim.setPref("onceStyle", id);
                            triggerPreview("once", { onceStyle: id });
                          },
                        }))
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={opt.onPick}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-[14px] border px-3.5 py-2.5 text-start transition",
                    opt.selected
                      ? "border-[var(--primary)] bg-[var(--badge-primary-bg)] text-[var(--primary)]"
                      : "border-[var(--appbar-border)] hover:bg-[var(--chatlist-active)]"
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-[14px]", opt.selected ? "font-bold text-[var(--primary)]" : "font-semibold text-[var(--text-primary)]")}>
                      {opt.label}
                    </span>
                    <span className="mt-0.5 block text-[12px] leading-snug text-[var(--text-secondary)]">
                      {opt.hint}
                    </span>
                  </span>
                  {opt.selected && <Check className="h-4 w-4 shrink-0 text-[var(--primary)]" strokeWidth={3} />}
                </button>
              ))}

              {(animModal === "reactions" || animModal === "voice" || animModal === "once") && (
                <div className="mt-3 border-t border-[var(--appbar-border)] pt-3">
                  <p className="mb-2 flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    <VolumeHigh size={15} color="currentColor" />
                    {animModal === "reactions"
                      ? t("profile_reaction_sound")
                      : animModal === "voice"
                        ? t("profile_voice_sound")
                        : t("profile_once_sound")}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ["full", t("reaction_sound_full")],
                        ["soft", t("reaction_sound_soft")],
                        ["off", t("reaction_sound_off")],
                      ] as Array<[SoundLevel, string]>
                    ).map(([lvl, label]) => {
                      const cur =
                        animModal === "reactions"
                          ? anim.reactionSound
                          : animModal === "voice"
                            ? anim.voiceSound
                            : anim.onceSound;
                      const active = cur === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => {
                            if (animModal === "reactions") {
                              anim.setPref("reactionSound", lvl);
                              triggerPreview("reactions", { reactionSound: lvl });
                            } else if (animModal === "voice") {
                              anim.setPref("voiceSound", lvl);
                              triggerPreview("voice", { voiceSound: lvl });
                            } else {
                              anim.setPref("onceSound", lvl);
                              triggerPreview("once", { onceSound: lvl });
                            }
                          }}
                          className={cn(
                            "rounded-full border py-1.5 text-[13px] font-semibold transition",
                            active
                              ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                              : "border-[var(--appbar-border)] text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        <DialogActions>
          <DialogButton variant="primary" onClick={() => setAnimModal(null)}>
            {t("translation_guide_done")}
          </DialogButton>
        </DialogActions>
      </AppDialog>
    </SettingsScaffold>
  );
}
