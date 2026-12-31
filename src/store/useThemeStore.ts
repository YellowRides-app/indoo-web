"use client";

import { create } from "zustand";
import {
  applyCollection,
  resolveIsDark,
  type BrightnessMode,
  type DarkPreset,
} from "@/lib/themes";

export type AppTheme = "light" | "dark";

const THEME_STORAGE_KEY = "indoochat-theme";
const COLLECTION_STORAGE_KEY = "indoochat-theme-collection";
const BRAND_MIGRATED_KEY = "indoochat-brand-colours-v1";
const BRIGHTNESS_STORAGE_KEY = "indoochat-brightness-mode";
const DARK_PRESET_STORAGE_KEY = "indoochat-dark-preset";

interface ThemeState {
  theme: AppTheme;
  brightnessMode: BrightnessMode;
  collectionId: string;
  darkPreset: DarkPreset;
  setTheme: (theme: AppTheme) => void;
  toggleTheme: () => void;
  setBrightnessMode: (mode: BrightnessMode) => void;
  setCollectionId: (collectionId: string) => void;
  setDarkPreset: (preset: DarkPreset) => void;
  hydrateTheme: () => void;
}

function syncAll(collectionId: string, brightnessMode: BrightnessMode, darkPreset: DarkPreset): AppTheme {
  const isDark = resolveIsDark(brightnessMode);
  const resolved: AppTheme = isDark ? "dark" : "light";
  applyCollection(collectionId, isDark, darkPreset);
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, resolved);
      localStorage.setItem(BRIGHTNESS_STORAGE_KEY, brightnessMode);
      localStorage.setItem(COLLECTION_STORAGE_KEY, collectionId);
      localStorage.setItem(DARK_PRESET_STORAGE_KEY, darkPreset);
    } catch {
      // Ignore storage failures
    }
  }
  return resolved;
}

let systemMediaListenerAttached = false;

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: "light",
  brightnessMode: "light",
  collectionId: "indoo",
  darkPreset: "serene_blue_dark",

  setTheme: (theme) => {
    const mode: BrightnessMode = theme;
    const { collectionId, darkPreset } = get();
    const resolved = syncAll(collectionId, mode, darkPreset);
    set({ theme: resolved, brightnessMode: mode });
  },

  toggleTheme: () => {
    const next: AppTheme = get().theme === "light" ? "dark" : "light";
    get().setTheme(next);
  },

  setBrightnessMode: (mode) => {
    const { collectionId, darkPreset } = get();
    const resolved = syncAll(collectionId, mode, darkPreset);
    set({ brightnessMode: mode, theme: resolved });
  },

  setCollectionId: (collectionId) => {
    const { brightnessMode, darkPreset } = get();
    const resolved = syncAll(collectionId, brightnessMode, darkPreset);
    set({ collectionId, theme: resolved });
  },

  setDarkPreset: (darkPreset) => {
    const { collectionId, brightnessMode } = get();
    const nextMode: BrightnessMode = brightnessMode === "light" ? "dark" : brightnessMode;
    const resolved = syncAll(collectionId, nextMode, darkPreset);
    set({ darkPreset, brightnessMode: nextMode, theme: resolved });
  },

  hydrateTheme: () => {
    let collectionId = "indoo";
    let brightnessMode: BrightnessMode = "light";
    let darkPreset: DarkPreset = "serene_blue_dark";

    if (typeof window !== "undefined") {
      try {
        const storedCollection = localStorage.getItem(COLLECTION_STORAGE_KEY);
        const migrated = localStorage.getItem(BRAND_MIGRATED_KEY);
        const storedBrightness = localStorage.getItem(BRIGHTNESS_STORAGE_KEY);
        const storedPreset = localStorage.getItem(DARK_PRESET_STORAGE_KEY);
        const legacyTheme = localStorage.getItem(THEME_STORAGE_KEY);

        if (storedCollection) {
          if (!migrated && storedCollection === "serene_blue") {
            collectionId = "indoo";
          } else {
            collectionId = storedCollection;
          }
        }
        if (!migrated) {
          localStorage.setItem(BRAND_MIGRATED_KEY, "1");
        }
        if (
          storedBrightness === "light" ||
          storedBrightness === "dark" ||
          storedBrightness === "system" ||
          storedBrightness === "schedule"
        ) {
          brightnessMode = storedBrightness;
        } else if (legacyTheme === "dark" || legacyTheme === "light") {
          brightnessMode = legacyTheme;
        }
        if (
          storedPreset === "serene_blue_dark" ||
          storedPreset === "midnight" ||
          storedPreset === "amoled"
        ) {
          darkPreset = storedPreset;
        }
      } catch {
        // Ignore storage read failures
      }

      if (!systemMediaListenerAttached && typeof window.matchMedia === "function") {
        systemMediaListenerAttached = true;
        const mq = window.matchMedia("(prefers-color-scheme: dark)");
        mq.addEventListener("change", () => {
          const state = useThemeStore.getState();
          if (state.brightnessMode === "system") {
            const resolved = syncAll(state.collectionId, "system", state.darkPreset);
            useThemeStore.setState({ theme: resolved });
          }
        });
      }
    }

    const resolved = syncAll(collectionId, brightnessMode, darkPreset);
    set({ collectionId, brightnessMode, darkPreset, theme: resolved });
  },
}));
