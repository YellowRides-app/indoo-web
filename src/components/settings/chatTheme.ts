"use client";

import type { CSSProperties } from "react";
import { create } from "zustand";
import { useChatStore } from "@/store/useChatStore";
import { useThemeStore } from "@/store/useThemeStore";

/**
 * App-wide chat wallpaper / bubble colour (phone: ChatTheme in
 * chat_wallpaper_controller.dart + WallpaperCatalog in wallpaper_catalog.dart).
 * `chatWallpaperStyle()` renders it like ChatWallpaperBackground.
 */

export type WallpaperType = "none" | "solid" | "gradient" | "pattern" | "scene" | "custom";

export interface ChatTheme {
  type: WallpaperType;
  value: string | null;
  gradientColors: string[];
  /** "0xFF2563EB" or null for the theme default. */
  bubbleColor: string | null;
  bubbleOpacity: number;
  /** 0..0.8 */
  dimAmount: number;
}

export const DEFAULT_CHAT_THEME: ChatTheme = {
  type: "pattern",
  value: "default",
  gradientColors: [],
  bubbleColor: null,
  bubbleOpacity: 1,
  dimAmount: 0,
};

const SOLIDS: Array<[string, string]> = [
  ["Pearl", "FFF3F5F8"],
  ["Linen", "FFF4EDE3"],
  ["Sage", "FFE9F0E5"],
  ["Blush", "FFF8E9EE"],
  ["Lavender", "FFF0EBF8"],
  ["Ice", "FFE8F3FA"],
  ["Sand", "FFF0E5D3"],
  ["Mint", "FFE4F4EE"],
  ["Midnight", "FF101B2D"],
  ["Charcoal", "FF171B22"],
  ["Deep Forest", "FF112820"],
  ["Aubergine", "FF291B32"],
];

const GRADIENTS: Array<[string, string[]]> = [
  ["Morning Sky", ["FFE3F0FF", "FFF7E8F2"]],
  ["Peach Sunrise", ["FFFFE5D0", "FFF6C9D6"]],
  ["Sea Glass", ["FFD9F1EC", "FFE6EDF9"]],
  ["Lavender Mist", ["FFE9E2FC", "FFF7ECF3"]],
  ["Golden Hour", ["FFFFE8B5", "FFF6D2BE"]],
  ["Mountain Air", ["FFE5EDE4", "FFD8E7ED"]],
  ["Rose Dusk", ["FF693452", "FF24243E"]],
  ["Ocean Glow", ["FF164D70", "FF0C243A"]],
  ["Northern Lights", ["FF123E43", "FF29345F", "FF462B5B"]],
  ["Blue Hour", ["FF243F69", "FF141B32"]],
  ["Ember", ["FF633A2B", "FF251E2A"]],
  ["Moonlight", ["FF333D57", "FF131C2D"]],
];

type Wallpaper = Pick<ChatTheme, "type" | "value" | "gradientColors">;

export const ANIMATED_WALLPAPER_PRESETS: Array<{ name: string; wallpaper: Wallpaper }> = [
  { name: "Sea Waves", wallpaper: { type: "scene", value: "tide", gradientColors: [] } },
  { name: "Rain", wallpaper: { type: "scene", value: "rain", gradientColors: [] } },
  { name: "Night Sky", wallpaper: { type: "scene", value: "night", gradientColors: [] } },
  { name: "Lanterns", wallpaper: { type: "scene", value: "lanterns", gradientColors: [] } },
  { name: "Kites", wallpaper: { type: "scene", value: "kites", gradientColors: [] } },
  { name: "Silk", wallpaper: { type: "scene", value: "silk", gradientColors: [] } },
];

export const WALLPAPER_PRESETS: Array<{ name: string; wallpaper: Wallpaper }> = [
  { name: "Default", wallpaper: { type: "pattern", value: "default", gradientColors: [] } },
  { name: "Minimal", wallpaper: { type: "none", value: "none", gradientColors: [] } },
  { name: "Hills", wallpaper: { type: "scene", value: "hills", gradientColors: [] } },
  { name: "Jaali", wallpaper: { type: "scene", value: "jaali", gradientColors: [] } },
  { name: "Block Print", wallpaper: { type: "scene", value: "blockPrint", gradientColors: [] } },
  ...SOLIDS.map(([name, value]) => ({ name, wallpaper: { type: "solid" as const, value, gradientColors: [] } })),
  ...GRADIENTS.map(([name, colors]) => ({ name, wallpaper: { type: "gradient" as const, value: name, gradientColors: colors } })),
  ...["dots", "grid", "waves"].flatMap((pattern) =>
    [false, true].map((dark) => ({
      name: `${dark ? "Night" : "Soft"} ${pattern[0].toUpperCase()}${pattern.slice(1)}`,
      wallpaper: { type: "pattern" as const, value: `${pattern}:${dark ? "dark" : "light"}`, gradientColors: [] },
    }))
  ),
];

export const BUBBLE_COLORS: Array<string | null> = [
  null,
  "0xFF2563EB",
  "0xFF047857",
  "0xFFB45309",
  "0xFF7C3AED",
  "0xFFE11D48",
];

/** "FFF3F5F8" / "0xFF2563EB" / "#2563EB" -> "#F3F5F8". */
export function argbToCss(hex: string | null | undefined, fallback = "#EFF3F8"): string {
  if (!hex) return fallback;
  let n = hex.trim();
  if (n.startsWith("#")) n = n.slice(1);
  else if (/^0x/i.test(n)) n = n.slice(2);
  if (n.length === 8) {
    const a = parseInt(n.slice(0, 2), 16) / 255;
    const rgb = n.slice(2);
    if (!/^[0-9a-f]{6}$/i.test(rgb)) return fallback;
    return a >= 1 ? `#${rgb}` : `rgba(${parseInt(rgb.slice(0, 2), 16)}, ${parseInt(rgb.slice(2, 4), 16)}, ${parseInt(rgb.slice(4, 6), 16)}, ${a.toFixed(3)})`;
  }
  return /^[0-9a-f]{6}$/i.test(n) ? `#${n}` : fallback;
}

function patternImage(kind: string, color: string, opacity: number, spacing: number, size: number): Pick<CSSProperties, "backgroundImage" | "backgroundSize"> {
  const c = `color-mix(in srgb, ${color} ${opacity * 100}%, transparent)`;
  if (kind === "grid") {
    return {
      backgroundImage: `linear-gradient(${c} 0.5px, transparent 0.5px), linear-gradient(90deg, ${c} 0.5px, transparent 0.5px)`,
      backgroundSize: `${spacing}px ${spacing}px`,
    };
  }
  if (kind === "waves") {
    const pts: string[] = [];
    const w = Math.round(Math.PI * 2 * spacing);
    for (let x = 0; x <= w; x += 4) pts.push(`${x},${(spacing / 2 + Math.sin(x / spacing) * size).toFixed(2)}`);
    const hex = color.replace("#", "%23");
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${spacing}'><polyline fill='none' stroke='${hex}' stroke-opacity='${opacity}' stroke-width='0.5' points='${pts.join(" ")}'/></svg>`;
    return { backgroundImage: `url("data:image/svg+xml;utf8,${svg}")`, backgroundSize: `${w}px ${spacing}px` };
  }
  return {
    backgroundImage: `radial-gradient(${c} ${size / 2}px, transparent ${size / 2 + 0.5}px)`,
    backgroundSize: `${spacing}px ${spacing}px`,
  };
}

/**
 * ChatWallpaperBackground as CSS. Returns `undefined` for the default pattern:
 * the `.chat-canvas` class already draws the theme's own pattern.
 */
export function chatWallpaperStyle(w: Wallpaper): CSSProperties | undefined {
  switch (w.type) {
    case "none":
      return { backgroundColor: "var(--bg-tertiary)", backgroundImage: "none" };
    case "solid":
      return { backgroundColor: argbToCss(w.value, "#E8F4FC"), backgroundImage: "none" };
    case "gradient": {
      const colors = w.gradientColors.map((c) => argbToCss(c));
      if (colors.length === 0) return { backgroundColor: "var(--bg-tertiary)", backgroundImage: "none" };
      if (colors.length === 1) return { backgroundColor: colors[0], backgroundImage: "none" };
      return { backgroundImage: `linear-gradient(135deg, ${colors.join(", ")})` };
    }
    case "pattern": {
      const parts = (w.value ?? "default").split(":");
      if (parts.length !== 2) return undefined;
      const dark = parts[1] === "dark";
      const kind = parts[0];
      return {
        backgroundColor: dark ? "#111C2D" : "#F0F4F9",
        ...patternImage(kind, dark ? "#93B4DD" : "#526C90", dark ? 0.14 : 0.1, kind === "waves" ? 28 : 22, kind === "waves" ? 5 : 2),
      };
    }
    case "scene":
      return undefined;
    case "custom":
      return w.value
        ? { backgroundImage: `url("${w.value}")`, backgroundSize: "cover", backgroundPosition: "center" }
        : { backgroundColor: "var(--bg-tertiary)", backgroundImage: "none" };
  }
}

/** _WallpaperTile.isSelected */
export function sameWallpaper(a: Wallpaper, b: Wallpaper): boolean {
  if (a.type !== b.type || a.value !== b.value) return false;
  if (a.type === "gradient") {
    return a.gradientColors.length === b.gradientColors.length && a.gradientColors.every((c, i) => c === b.gradientColors[i]);
  }
  return true;
}

const KEY = "chat_wallpaper_global";

interface ChatThemeState {
  theme: ChatTheme;
  hydrated: boolean;
  hydrate: () => void;
  setGlobalTheme: (t: ChatTheme) => void;
}

/** Keeps the older web wallpaper settings (used by the chat window) in step. */
function syncLegacy(t: ChatTheme) {
  const chat = useChatStore.getState();
  chat.setWallpaperDimming(Math.round(t.dimAmount * 100));
  if (t.type === "none") chat.setWallpaperPreset("minimal");
  else if (t.type === "pattern" && t.value === "default") chat.setWallpaperPreset("dots");
}

/** Bubble colour override for outgoing bubbles (`--bubble-out-bg`). */
export function applyBubbleColor(t: ChatTheme = useChatTheme.getState().theme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (t.bubbleColor) {
    root.style.setProperty("--bubble-out-bg", argbToCss(t.bubbleColor));
    root.style.setProperty("--bubble-out-text", "#FFFFFF");
  } else {
    // Re-apply the palette so its own bubble colour comes back.
    const ts = useThemeStore.getState();
    ts.setCollectionId(ts.collectionId);
  }
}

export const useChatTheme = create<ChatThemeState>((set, get) => ({
  theme: DEFAULT_CHAT_THEME,
  hydrated: false,
  hydrate: () => {
    if (get().hydrated) return;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) set({ theme: { ...DEFAULT_CHAT_THEME, ...(JSON.parse(raw) as Partial<ChatTheme>) } });
    } catch {
      // ignore bad data
    }
    set({ hydrated: true });
    if (get().theme.bubbleColor) applyBubbleColor(get().theme);
  },
  setGlobalTheme: (theme) => {
    const prevBubble = get().theme.bubbleColor;
    set({ theme });
    try {
      localStorage.setItem(KEY, JSON.stringify(theme));
    } catch {
      // A large gallery picture can exceed the storage quota.
    }
    syncLegacy(theme);
    if (prevBubble !== theme.bubbleColor) applyBubbleColor(theme);
  },
}));

// The palette resets CSS variables on every theme change; put the chosen
// bubble colour back afterwards.
if (typeof window !== "undefined") {
  useThemeStore.subscribe((s, prev) => {
    if (s.collectionId === prev.collectionId && s.theme === prev.theme && s.darkPreset === prev.darkPreset) return;
    const bubble = useChatTheme.getState().theme.bubbleColor;
    if (bubble) {
      document.documentElement.style.setProperty("--bubble-out-bg", argbToCss(bubble));
      document.documentElement.style.setProperty("--bubble-out-text", "#FFFFFF");
    }
  });
}
