"use client";

import { getLuminance, mix } from "color2k";

export type BrightnessMode = "light" | "dark" | "system" | "schedule";
export type DarkPreset = "serene_blue_dark" | "midnight" | "amoled";

export interface ThemeCollection {
  id: string;
  name: string;
  ink: string;
  glow: string;
  canvas: string;
}

export const THEME_CATALOG: readonly ThemeCollection[] = [
  { id: "indoo", name: "IndooChat", ink: "#0B6E69", glow: "#F4A62A", canvas: "#E8EEF0" },
  { id: "serene_blue", name: "Signature Blue", ink: "#245EDB", glow: "#8AB4FF", canvas: "#EFF3F8" },
  { id: "emerald", name: "Emerald", ink: "#087354", glow: "#65DBB3", canvas: "#EDF7F2" },
  { id: "violet", name: "Violet", ink: "#6D38C5", glow: "#C6A3FF", canvas: "#F4EFFB" },
  { id: "rose", name: "Rose", ink: "#B62E61", glow: "#FFA1C2", canvas: "#FCF0F5" },
  { id: "teal", name: "Lagoon", ink: "#08747D", glow: "#70DCE3", canvas: "#EDF8F8" },
  { id: "amber", name: "Amber", ink: "#93530B", glow: "#F0C078", canvas: "#FBF5E9" },
  { id: "indigo", name: "Indigo", ink: "#414BC0", glow: "#AAB2FF", canvas: "#F0F1FA" },
  { id: "terracotta", name: "Terracotta", ink: "#A6422C", glow: "#FFAD99", canvas: "#FBF0EB" },
  { id: "forest", name: "Forest", ink: "#426B35", glow: "#A6D697", canvas: "#F1F6EC" },
  { id: "slate", name: "Graphite", ink: "#46566D", glow: "#B0C4DF", canvas: "#F0F3F7" },
  { id: "cocoa", name: "Cocoa", ink: "#79513D", glow: "#E3BDA5", canvas: "#F8F1EB" },
  { id: "ocean", name: "Ocean", ink: "#146AAB", glow: "#8ACBFF", canvas: "#EDF5FC" },
] as const;

export const DARK_PRESETS: ReadonlyArray<{
  id: DarkPreset;
  name: string;
  description: string;
  swatchBg: string;
  swatchBubble: string;
}> = [
  {
    id: "serene_blue_dark",
    name: "Night",
    description: "Deep slate & emerald teal",
    swatchBg: "#0E161A",
    swatchBubble: "#0B6E69",
  },
  {
    id: "midnight",
    name: "Midnight",
    description: "Teal glow & navy slate",
    swatchBg: "#111820",
    swatchBubble: "#1A4570",
  },
  {
    id: "amoled",
    name: "AMOLED Black",
    description: "Pure black OLED contrast",
    swatchBg: "#0A0A0A",
    swatchBubble: "#003D2E",
  },
];

const OVERRIDABLE_VARS = [
  "--primary",
  "--primary-dark",
  "--primary-light",
  "--accent",
  "--on-primary",
  "--bubble-out-bg",
  "--bubble-out-text",
  "--bubble-in-bg",
  "--bubble-in-text",
  "--bubble-in-border",
  "--send-btn-bg",
  "--send-btn-icon",
  "--text-primary",
  "--text-secondary",
  "--text-tertiary",
  "--text-timestamp",
  "--text-sender-name",
  "--text-link",
  "--nav-active",
  "--nav-inactive",
  "--nav-badge-bg",
  "--nav-badge-text",
  "--unread-bg",
  "--unread-text",
  "--badge-primary-text",
  "--badge-primary-bg",
  "--badge-primary-border",
  "--promo-bg",
  "--tick-sent",
  "--tick-delivered",
  "--tick-read",
  "--sys-msg-bg",
  "--sys-msg-text",
  "--pattern-color",
  "--pattern-opacity",
  "--bg-primary",
  "--bg-secondary",
  "--bg-tertiary",
  "--bg-input",
  "--appbar-bg",
  "--appbar-text",
  "--appbar-icons",
  "--appbar-border",
  "--inputbar-bg",
  "--input-field-bg",
  "--input-placeholder",
  "--nav-bg",
  "--chatlist-bg",
  "--chatlist-item-bg",
  "--chatlist-active",
  "--chatlist-divider",
  "--pill-bg",
  "--pill-text",
  "--pill-border",
  "--pill-expanded-bg",
] as const;

/** Computes WCAG relative luminance of a #RRGGBB color and returns crisp white or #101923 foreground. */
export function contrastOnPrimary(hex: string): "#FFFFFF" | "#101923" {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return "#FFFFFF";
  const r8 = parseInt(clean.slice(0, 2), 16) / 255;
  const g8 = parseInt(clean.slice(2, 4), 16) / 255;
  const b8 = parseInt(clean.slice(4, 6), 16) / 255;

  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const L = 0.2126 * lin(r8) + 0.7152 * lin(g8) + 0.0722 * lin(b8);
  const contrastWhite = 1.05 / (L + 0.05);
  const contrastDark = (L + 0.05) / 0.05;
  return contrastWhite >= contrastDark ? "#FFFFFF" : "#101923";
}

export function resolveIsDark(mode: BrightnessMode): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  if (mode === "schedule") {
    const hour = new Date().getHours();
    return hour < 7 || hour >= 19;
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  return false;
}

export function defaultBubbleOutColor(
  collectionId: string,
  dark: boolean,
  darkPreset: DarkPreset = "serene_blue_dark"
): string {
  if (dark && darkPreset === "midnight" && collectionId === "indoo") return "#1A4570";
  if (dark && darkPreset === "amoled" && collectionId === "indoo") return "#003D2E";
  const row = THEME_CATALOG.find((c) => c.id === collectionId) ?? THEME_CATALOG[0];
  if (row.id === "indoo") return dark ? "#134E4A" : "#0B6E69";
  if (row.id === "serene_blue") return dark ? "#244D8F" : "#245EDB";
  return dark ? mix(row.ink, "#000000", 0.22) : row.ink;
}

/**
 * Applies the selected IndooChat theme collection + dark preset directly to <html>
 * using the exact CSS variables from the Flutter IndooChat Design System.
 */
export function applyCollection(
  collectionId: string,
  dark: boolean,
  darkPreset: DarkPreset = "serene_blue_dark"
) {
  if (typeof document === "undefined") return;
  applyCollectionVars(collectionId, dark, darkPreset);
  // message_bubble_out.dart: when tickRead is too close to the outgoing
  // bubble colour (the default theme), read ticks use #B3E5FC instead.
  const root = document.documentElement;
  root.style.removeProperty("--tick-read-out");
  const cs = getComputedStyle(root);
  const tick = cs.getPropertyValue("--tick-read").trim();
  const bg = cs.getPropertyValue("--bubble-out-bg").trim();
  try {
    const close = Math.abs(getLuminance(tick) - getLuminance(bg)) < 0.15;
    root.style.setProperty("--tick-read-out", close ? "#B3E5FC" : tick);
  } catch {
    root.style.setProperty("--tick-read-out", "#B3E5FC");
  }
}

function applyCollectionVars(
  collectionId: string,
  dark: boolean,
  darkPreset: DarkPreset
) {
  const root = document.documentElement;

  for (const key of OVERRIDABLE_VARS) {
    root.style.removeProperty(key);
  }

  const baseThemeAttr = dark ? "serene_blue_dark" : "serene_blue";
  root.dataset.theme = baseThemeAttr;
  root.dataset.collection = collectionId;
  root.dataset.darkPreset = dark ? darkPreset : "light";
  root.classList.remove("light", "dark");
  root.classList.add(dark ? "dark" : "light");
  root.style.colorScheme = dark ? "dark" : "light";

  const row = THEME_CATALOG.find((c) => c.id === collectionId) ?? THEME_CATALOG[0];

  // Apply Midnight / AMOLED dark surface presets if active
  if (dark && darkPreset === "midnight") {
    root.style.setProperty("--bg-primary", "#111820");
    root.style.setProperty("--appbar-bg", "#111820");
    root.style.setProperty("--inputbar-bg", "#111820");
    root.style.setProperty("--nav-bg", "#111820");
    root.style.setProperty("--chatlist-bg", "#111820");
    root.style.setProperty("--chatlist-item-bg", "#111820");
    root.style.setProperty("--bg-secondary", "#161E28");
    root.style.setProperty("--bg-input", "#161E28");
    root.style.setProperty("--input-field-bg", "#161E28");
    root.style.setProperty("--chatlist-active", "#161E28");
    root.style.setProperty("--chatlist-divider", "#1C2735");
    root.style.setProperty("--bg-tertiary", "#0A0E13");
    root.style.setProperty("--bubble-out-bg", "#1A4570");
    root.style.setProperty("--primary", "#00D4AA");
    root.style.setProperty("--accent", "#00D4AA");
    root.style.setProperty("--send-btn-bg", "#00D4AA");
    root.style.setProperty("--nav-active", "#00D4AA");
    root.style.setProperty("--unread-bg", "#00D4AA");
    root.style.setProperty("--text-sender-name", "#00D4AA");
    root.style.setProperty("--text-link", "#00D4AA");
    root.style.setProperty("--tick-read", "#00D4AA");
    root.style.setProperty("--pill-bg", "#003D35");
    root.style.setProperty("--pill-text", "#00D4AA");
    root.style.setProperty("--pill-border", "#00594D");
    root.style.setProperty("--pill-expanded-bg", "#072621");
    root.style.setProperty("--pattern-opacity", ".08");
    const onP = contrastOnPrimary("#00D4AA");
    root.style.setProperty("--on-primary", onP);
    root.style.setProperty("--send-btn-icon", onP);
    root.style.setProperty("--unread-text", onP);
    if (row.id === "indoo") return;
  } else if (dark && darkPreset === "amoled") {
    root.style.setProperty("--bg-primary", "#0A0A0A");
    root.style.setProperty("--appbar-bg", "#0A0A0A");
    root.style.setProperty("--inputbar-bg", "#0A0A0A");
    root.style.setProperty("--nav-bg", "#0A0A0A");
    root.style.setProperty("--chatlist-bg", "#0A0A0A");
    root.style.setProperty("--chatlist-item-bg", "#0A0A0A");
    root.style.setProperty("--bg-secondary", "#111111");
    root.style.setProperty("--bg-input", "#111111");
    root.style.setProperty("--input-field-bg", "#111111");
    root.style.setProperty("--chatlist-active", "#141414");
    root.style.setProperty("--chatlist-divider", "#1A1A1A");
    root.style.setProperty("--bg-tertiary", "#000000");
    root.style.setProperty("--bubble-out-bg", "#003D2E");
    root.style.setProperty("--primary", "#00D4AA");
    root.style.setProperty("--accent", "#00D4AA");
    root.style.setProperty("--send-btn-bg", "#00D4AA");
    root.style.setProperty("--nav-active", "#00D4AA");
    root.style.setProperty("--unread-bg", "#00D4AA");
    root.style.setProperty("--text-sender-name", "#00D4AA");
    root.style.setProperty("--text-link", "#00D4AA");
    root.style.setProperty("--tick-read", "#00D4AA");
    root.style.setProperty("--pill-bg", "#002B22");
    root.style.setProperty("--pill-text", "#65DBB3");
    root.style.setProperty("--pill-border", "#004D3D");
    root.style.setProperty("--pill-expanded-bg", "#051914");
    const onP = contrastOnPrimary("#00D4AA");
    root.style.setProperty("--on-primary", onP);
    root.style.setProperty("--send-btn-icon", onP);
    root.style.setProperty("--unread-text", onP);
    if (row.id === "indoo") return;
  }

  if (row.id === "indoo") {
    return;
  }

  const brand = dark ? row.glow : row.ink;
  const onPrimary = contrastOnPrimary(brand);

  const brandVars = [
    "--primary",
    "--accent",
    "--send-btn-bg",
    "--text-sender-name",
    "--text-link",
    "--nav-active",
    "--unread-bg",
    "--badge-primary-text",
    "--tick-read",
    "--pattern-color",
  ];
  for (const v of brandVars) {
    root.style.setProperty(v, brand);
  }
  root.style.setProperty("--on-primary", onPrimary);
  root.style.setProperty("--send-btn-icon", onPrimary);
  root.style.setProperty("--unread-text", onPrimary);
  root.style.setProperty("--nav-badge-bg", dark ? brand : "#FF3B30");
  root.style.setProperty("--nav-badge-text", dark ? onPrimary : "#FFFFFF");
  root.style.setProperty("--promo-bg", brand);
  root.style.setProperty("--badge-primary-bg", mix(brand, dark ? "#101923" : "#FFFFFF", dark ? 0.86 : 0.9));
  root.style.setProperty("--badge-primary-border", mix(brand, dark ? "#101923" : "#FFFFFF", dark ? 0.72 : 0.8));

  if (dark) {
    root.style.setProperty("--primary-light", row.glow);
    root.style.setProperty("--primary-dark", row.ink);
    if (darkPreset === "serene_blue_dark") {
      const isSerene = row.id === "serene_blue";
      const bgSurface = isSerene ? "#101923" : mix(row.ink, "#080B10", 0.86);
      const bgCard = isSerene ? "#1A2735" : mix(row.ink, "#0E131B", 0.78);
      const borderCol = isSerene ? "#26384A" : mix(row.ink, "#18202B", 0.68);
      const bubbleIn = isSerene ? "#202E3E" : mix(row.ink, "#111722", 0.74);
      const bubbleInBorder = isSerene ? "#304155" : mix(row.ink, "#1C2430", 0.68);

      root.style.setProperty("--bg-primary", bgSurface);
      root.style.setProperty("--appbar-bg", bgSurface);
      root.style.setProperty("--inputbar-bg", bgSurface);
      root.style.setProperty("--nav-bg", bgSurface);
      root.style.setProperty("--chatlist-bg", bgSurface);
      root.style.setProperty("--chatlist-item-bg", bgSurface);
      root.style.setProperty("--bg-secondary", bgCard);
      root.style.setProperty("--bg-input", bgCard);
      root.style.setProperty("--input-field-bg", bgCard);
      root.style.setProperty("--chatlist-active", bgCard);
      root.style.setProperty("--sys-msg-bg", bgCard);
      root.style.setProperty("--sys-msg-text", "#9BAEC3");
      root.style.setProperty("--appbar-border", borderCol);
      root.style.setProperty("--chatlist-divider", borderCol);
      root.style.setProperty("--bubble-in-bg", bubbleIn);
      root.style.setProperty("--bubble-in-text", "#E8EDF2");
      root.style.setProperty("--bubble-in-border", bubbleInBorder);
      root.style.setProperty("--text-primary", "#E8EDF2");
      root.style.setProperty("--text-secondary", "#B0BEC5");
      root.style.setProperty("--text-tertiary", "#9BAEC3");
      root.style.setProperty("--text-timestamp", "#A6B7CA");
      root.style.setProperty("--appbar-text", "#E8EDF2");
      root.style.setProperty("--appbar-icons", "#A6B7CA");
      root.style.setProperty("--nav-inactive", "#9BAEC3");
      root.style.setProperty("--input-placeholder", "#9BAEC3");
      root.style.setProperty("--tick-sent", "#8EB4E0");
      root.style.setProperty("--tick-delivered", "#8EB4E0");
      root.style.setProperty("--pill-bg", bgCard);
      root.style.setProperty("--pill-text", "#BDD0E7");
      root.style.setProperty("--pill-border", borderCol);
      root.style.setProperty("--pill-expanded-bg", bgSurface);
      root.style.setProperty(
        "--bubble-out-bg",
        isSerene ? "#244D8F" : mix(row.ink, "#000000", 0.22)
      );
      root.style.setProperty(
        "--bg-tertiary",
        isSerene ? "#0C141E" : mix(row.ink, "#06080D", 0.91)
      );
      root.style.setProperty("--pattern-opacity", ".035");
    }
  } else {
    const isSerene = row.id === "serene_blue";
    const bgSurface = isSerene ? "#FFFFFF" : mix(row.ink, "#FFFFFF", 0.96);
    const bgCard = isSerene ? "#F2F5FA" : mix(row.ink, "#FFFFFF", 0.9);
    const borderCol = isSerene ? "#E4EAF2" : mix(row.ink, "#FFFFFF", 0.84);

    root.style.setProperty("--bg-primary", bgSurface);
    root.style.setProperty("--appbar-bg", bgSurface);
    root.style.setProperty("--inputbar-bg", bgSurface);
    root.style.setProperty("--nav-bg", bgSurface);
    root.style.setProperty("--chatlist-bg", bgSurface);
    root.style.setProperty("--chatlist-item-bg", bgSurface);
    root.style.setProperty("--bg-secondary", bgCard);
    root.style.setProperty("--bg-input", bgCard);
    root.style.setProperty("--input-field-bg", bgCard);
    root.style.setProperty("--chatlist-active", bgCard);
    root.style.setProperty("--appbar-border", borderCol);
    root.style.setProperty("--chatlist-divider", borderCol);
    root.style.setProperty("--bubble-in-border", borderCol);
    root.style.setProperty("--sys-msg-bg", borderCol);
    root.style.setProperty("--sys-msg-text", "#526176");
    root.style.setProperty("--text-primary", "#17243B");
    root.style.setProperty("--text-secondary", "#526176");
    root.style.setProperty("--text-tertiary", "#596A80");
    root.style.setProperty("--text-timestamp", "#596A80");
    root.style.setProperty("--appbar-text", "#17243B");
    root.style.setProperty("--appbar-icons", "#596A80");
    root.style.setProperty("--nav-inactive", "#596A80");
    root.style.setProperty("--input-placeholder", "#596A80");
    root.style.setProperty("--tick-sent", "#596A80");
    root.style.setProperty("--tick-delivered", "#596A80");
    root.style.setProperty("--primary-dark", row.ink);
    root.style.setProperty("--bubble-out-bg", row.ink);
    root.style.setProperty("--bubble-out-text", onPrimary);
    root.style.setProperty("--bg-tertiary", row.canvas);
    root.style.setProperty("--primary-light", mix(row.ink, "#FFFFFF", 0.88));
  }
}

