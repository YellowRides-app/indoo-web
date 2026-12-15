"use client";

import { Moon, Sun1 } from "iconsax-react";
import { useThemeStore } from "@/store/useThemeStore";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

interface ThemeToggleProps {
  className?: string;
  variant?: "icon" | "pill";
}

export function ThemeToggle({ className, variant = "icon" }: ThemeToggleProps) {
  const t = useT();
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const isDark = theme === "dark";

  if (variant === "pill") {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={
          isDark
            ? t("web_switch_to_light_theme", undefined, "Switch to light theme")
            : t("web_switch_to_dark_theme", undefined, "Switch to dark theme")
        }
        className={cn(
          "indoo-pressable inline-flex h-[40px] items-center gap-2 rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] px-3.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]",
          className
        )}
      >
        {isDark ? (
          <>
            <Sun1 size={18} variant="Bold" color="var(--primary)" />
            <span>{t("web_theme_light", undefined, "Light")}</span>
          </>
        ) : (
          <>
            <Moon size={18} variant="Bold" color="var(--primary)" />
            <span>{t("web_theme_dark", undefined, "Dark")}</span>
          </>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={
        isDark
          ? t("web_switch_to_light_mode", undefined, "Switch to Light Mode")
          : t("web_switch_to_dark_mode", undefined, "Switch to Dark Mode")
      }
      aria-label={
        isDark
          ? t("web_switch_to_light_mode", undefined, "Switch to Light Mode")
          : t("web_switch_to_dark_mode", undefined, "Switch to Dark Mode")
      }
      className={cn(
        "indoo-pressable flex h-[40px] w-[40px] items-center justify-center rounded-full text-[var(--appbar-icons)] hover:bg-[var(--chatlist-active)]",
        className
      )}
    >
      {isDark ? (
        <Sun1 size={20} variant="Bold" color="var(--primary)" />
      ) : (
        <Moon size={20} variant="Linear" color="var(--appbar-icons)" />
      )}
    </button>
  );
}
