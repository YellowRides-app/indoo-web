"use client";

import { createContext, useContext, type ComponentType, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft2, ArrowRight3, TickCircle } from "iconsax-react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* ──────────────────────────────────────────────────────────────────────────
 * Navigation inside the settings pane. The phone pushes routes
 * (/settings/blocked, /settings/storage, ...); here each section keeps a
 * small stack and renders the top screen.
 * ────────────────────────────────────────────────────────────────────────── */

export type SubScreen =
  | "translation-languages"
  | "blocked"
  | "account-safety"
  | "storage"
  | "backup"
  | "subscription"
  | "help-center"
  | "faq"
  | "delete-account"
  | "privacy-lastSeen"
  | "privacy-photo"
  | "privacy-about"
  | "privacy-status"
  | "link-scan";

interface SettingsNav {
  push: (s: SubScreen) => void;
  pop: () => void;
  /** Leave the section (phone: pop the pushed route back to the You tab). */
  close: () => void;
  /** True when this screen is the root of the section. */
  isRoot: boolean;
}

export const SettingsNavContext = createContext<SettingsNav>({
  push: () => undefined,
  pop: () => undefined,
  close: () => undefined,
  isRoot: true,
});

export const useSettingsNav = () => useContext(SettingsNavContext);

export type IconType = ComponentType<{ size?: number | string; color?: string; variant?: "Linear" | "Outline" | "Broken" | "Bold" | "Bulk" | "TwoTone"; className?: string }>;

/* ────────────────────────── Scaffold + AppBar ─────────────────────────── */

/**
 * Scaffold(appBar: AppBar(leading: back, centerTitle, title: RText bodyMd w800)).
 * The root screen of a section hides its back arrow from 600px up, where the
 * You list stays visible beside it.
 */
export function SettingsScaffold({
  title,
  children,
  centerTitle = true,
  titleClassName,
  bg = "var(--bg-primary)",
  headerBg = "var(--appbar-bg)",
  onBack,
  bodyClassName,
  footer,
}: {
  title: string;
  children: ReactNode;
  centerTitle?: boolean;
  titleClassName?: string;
  bg?: string;
  headerBg?: string;
  onBack?: () => void;
  bodyClassName?: string;
  footer?: ReactNode;
}) {
  const t = useT();
  const nav = useSettingsNav();
  const back = onBack ?? (nav.isRoot ? nav.close : nav.pop);
  return (
    <div className="flex h-full w-full flex-col text-[var(--text-primary)]" style={{ background: bg }}>
      <header
        className="relative flex h-[56px] shrink-0 items-center border-b border-[var(--appbar-border)] px-1"
        style={{ background: headerBg }}
      >
        <button
          type="button"
          onClick={back}
          aria-label={t("common_back", undefined, "Back")}
          className={cn(
            "indoo-pressable flex h-[48px] w-[48px] items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]",
            nav.isRoot && !onBack && "min-[600px]:invisible"
          )}
        >
          <ArrowLeft2 size={20} color="var(--appbar-icons)" className="rtl:rotate-180" />
        </button>
        <h2
          className={cn(
            "truncate text-[15px] font-extrabold text-[var(--appbar-text)]",
            centerTitle ? "pointer-events-none absolute inset-x-[56px] text-center" : "ms-1 flex-1",
            titleClassName
          )}
        >
          {title}
        </h2>
      </header>
      <div className={cn("min-h-0 flex-1 overflow-y-auto", bodyClassName)}>{children}</div>
      {footer}
    </div>
  );
}

/** Centered column used on wide panes so rows don't stretch edge to edge. */
export function Column({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-[720px]", className)}>{children}</div>;
}

/* ───────────────────────────── Header ─────────────────────────────────── */

/** _buildXxxHeader: tinted circle with a 48px icon, headline, subtitle. */
export function SettingsHeader({
  icon: Icon,
  color,
  title,
  subtitle,
}: {
  icon: IconType;
  color: string;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="flex flex-col items-center px-4 text-center">
      <div
        className="flex items-center justify-center rounded-full p-6"
        style={{ background: `color-mix(in srgb, ${color} 10%, transparent)` }}
      >
        <Icon size={48} color={color} />
      </div>
      <p className="mt-5 text-[22px] font-black leading-tight text-[var(--text-primary)]">{title}</p>
      <p className="mt-2 text-[14px] text-[color-mix(in_srgb,var(--text-secondary)_70%,transparent)]">{subtitle}</p>
    </div>
  );
}

/* ───────────────────────────── Section ────────────────────────────────── */

/** Section label: RTextVariant.badge, w900, 60% secondary. */
export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={cn(
        "pb-2 ps-6 text-[11px] font-black tracking-wide text-[color-mix(in_srgb,var(--text-secondary)_60%,transparent)]",
        className
      )}
    >
      {children}
    </p>
  );
}

/** _SettingsSection: label + rounded (24) card at 35% bgSecondary. */
export function SettingsSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div>
      {title && <SectionLabel>{title}</SectionLabel>}
      <div className="mx-4 overflow-hidden rounded-[24px] bg-[color-mix(in_srgb,var(--bg-secondary)_35%,transparent)]">
        {children}
      </div>
    </div>
  );
}

function Divider({ indent }: { indent: number }) {
  return (
    <div
      className="h-px bg-[color-mix(in_srgb,var(--text-primary)_5%,transparent)]"
      style={{ marginInlineStart: indent }}
    />
  );
}

/** _SettingsItem: icon, title, primary-coloured trailing value, chevron. */
export function SettingsItem({
  icon: Icon,
  title,
  trailing,
  onClick,
  isLast,
  indent = 54,
}: {
  icon: IconType;
  title: string;
  trailing: string;
  onClick?: () => void;
  isLast?: boolean;
  indent?: number;
}) {
  return (
    <>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "flex w-full items-center gap-4 p-4 text-start transition-colors",
          onClick ? "indoo-pressable hover:bg-[var(--chatlist-active)]" : "cursor-default"
        )}
      >
        <Icon size={22} color="color-mix(in srgb, var(--text-primary) 80%, transparent)" />
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text-primary)]">{title}</span>
        <span className="shrink-0 text-[14px] font-bold text-[var(--primary)]">{trailing}</span>
        <ArrowRight3 size={14} color="color-mix(in srgb, var(--text-tertiary) 30%, transparent)" className="shrink-0 rtl:rotate-180" />
      </button>
      {!isLast && <Divider indent={indent} />}
    </>
  );
}

/** _SettingsToggle: icon, title + caption, switch. */
export function SettingsToggle({
  icon: Icon,
  title,
  subtitle,
  value,
  onChange,
  isLast,
  indent = 54,
}: {
  icon: IconType;
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  isLast?: boolean;
  indent?: number;
}) {
  return (
    <>
      <div className="flex items-center gap-4 p-4">
        <Icon size={22} color="color-mix(in srgb, var(--text-primary) 80%, transparent)" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-[var(--text-primary)]">{title}</p>
          {subtitle && (
            <p className="text-[12px] text-[color-mix(in_srgb,var(--text-secondary)_60%,transparent)]">{subtitle}</p>
          )}
        </div>
        <Switch checked={value} onChange={onChange} label={title} />
      </div>
      {!isLast && <Divider indent={indent} />}
    </>
  );
}

/** NativeSwitch (Material 3 switch). */
export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled || !onChange}
      onClick={() => onChange?.(!checked)}
      className={cn(
        "relative h-[32px] w-[52px] shrink-0 rounded-full border-2 transition-colors disabled:opacity-50",
        checked ? "border-[var(--primary)] bg-[var(--primary)]" : "border-[var(--text-tertiary)] bg-[var(--bg-primary)]"
      )}
    >
      <span
        className={cn(
          "absolute top-1/2 -translate-y-1/2 rounded-full transition-all",
          checked ? "end-[2px] h-[24px] w-[24px] bg-[var(--on-primary)]" : "start-[6px] h-[16px] w-[16px] bg-[var(--text-tertiary)]"
        )}
      />
    </button>
  );
}

/* ───────────────────────────── Sheets ─────────────────────────────────── */

/** showModalBottomSheet. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  className,
  centered = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
  centered?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(
            centered
              ? "fixed left-1/2 top-1/2 z-[61] flex max-h-[85dvh] w-[calc(100%-32px)] max-w-[460px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none"
              : "fixed bottom-0 left-1/2 z-[61] flex max-h-[85dvh] w-full max-w-[640px] -translate-x-1/2 flex-col overflow-hidden rounded-t-[28px] bg-[var(--bg-primary)] pb-[env(safe-area-inset-bottom)] text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none",
            className
          )}
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Picker sheet: bold title row, ListTile options with a check on the current one. */
export function PickerSheet<T extends string>({
  open,
  onClose,
  title,
  options,
  current,
  onPick,
  circleChecks,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  options: Array<{ value: T; label: string }>;
  current: T;
  onPick: (v: T) => void;
  /** Backup frequency sheet: check_circle / circle_outlined on every row. */
  circleChecks?: boolean;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <p className={cn("p-4 font-bold", circleChecks ? "text-center text-[17px] font-extrabold" : "text-[15px]")}>{title}</p>
      <div className="overflow-y-auto pb-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => {
              onPick(o.value);
              onClose();
            }}
            className="indoo-pressable flex min-h-[56px] w-full items-center justify-between px-4 text-start text-[15px] hover:bg-[var(--chatlist-active)]"
          >
            <span>{o.label}</span>
            {o.value === current ? (
              circleChecks ? (
                <TickCircle size={24} color="var(--primary)" variant="Bold" />
              ) : (
                <span className="text-[20px] leading-none text-[var(--primary)]">✓</span>
              )
            ) : circleChecks ? (
              <span className="h-[20px] w-[20px] rounded-full border-2 border-[var(--text-secondary)]" />
            ) : null}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** CircularProgressIndicator. */
export function Spinner({ size = 32, color = "var(--primary)" }: { size?: number; color?: string }) {
  return (
    <span
      className="inline-block animate-spin rounded-full border-[3px] border-t-transparent"
      style={{ width: size, height: size, borderColor: color, borderTopColor: "transparent" }}
    />
  );
}
