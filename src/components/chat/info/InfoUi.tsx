"use client";

import { useEffect, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ArrowRight3 } from "iconsax-react";
import { ApiError } from "@/services/apiClient";
import { useChatStore } from "@/store/useChatStore";
import { cn } from "@/lib/utils";

/** group_profile_screen.dart `_destructive`: red even in themes whose error colour is not. */
export const DESTRUCTIVE = "#E5484D";
/** theme.success (favourites / lists / export rows). */
export const SUCCESS = "#1FA855";

export const toast = (msg: string) => useChatStore.getState().showToast(msg);

/** Server error text (e.g. "Transfer ownership before leaving"), else [fallback]. */
export function serverMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.message && !/^Request failed \(\d+\)$/.test(err.message)) return err.message;
  return fallback;
}

/** attachment_utils.dart formatBytes. */
export function formatBytes(bytes?: number | null): string {
  const b = typeof bytes === "number" ? Math.round(bytes) : 0;
  if (!b || b <= 0) return "";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

/** chat_media_items.dart mediaTimeLabel: "Today, 9:05" / "Yesterday, 9:05" / "12 Mar, 9:05". */
export function mediaTimeLabel(ts: number, labels: { today: string; yesterday: string }): string {
  const d = new Date(ts);
  const now = new Date();
  const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diff = Math.round((today - day) / 86400000);
  let date: string;
  if (diff === 0) date = labels.today;
  else if (diff === 1) date = labels.yesterday;
  else
    date = d.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
    });
  return `${date}, ${time}`;
}

/** Width < 600px = the phone's narrow layout. */
export function useIsNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 599px)");
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return narrow;
}

/** A pushed route: app bar with back arrow, title and actions; scrolling body. */
export function InfoScreen({
  title,
  onBack,
  actions,
  leading,
  centerTitle = true,
  bg = "var(--bg-primary)",
  children,
  bottom,
}: {
  title?: ReactNode;
  onBack?: () => void;
  actions?: ReactNode;
  leading?: ReactNode;
  centerTitle?: boolean;
  bg?: string;
  children: ReactNode;
  bottom?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 w-full flex-col" style={{ background: bg }}>
      <div className="relative flex h-[56px] shrink-0 items-center px-1" style={{ background: bg }}>
        {leading ?? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="indoo-pressable flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
          >
            <ArrowLeft size={22} color="currentColor" className="rtl:rotate-180" />
          </button>
        )}
        {title !== undefined && (
          <div
            className={cn(
              "pointer-events-none min-w-0 truncate text-[17px] font-bold text-[var(--text-primary)]",
              centerTitle ? "absolute left-1/2 max-w-[60%] -translate-x-1/2" : "ml-2 flex-1"
            )}
          >
            {title}
          </div>
        )}
        <div className="ml-auto flex items-center gap-1 pr-1">{actions}</div>
      </div>
      {bottom}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
    </div>
  );
}

export function AppBarIconButton({
  onClick,
  label,
  children,
}: {
  onClick: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="indoo-pressable flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
    >
      {children}
    </button>
  );
}

/** group_profile_screen.dart `_SectionCard`. */
export function SectionCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn("mx-4 mt-4 overflow-hidden rounded-[20px]", className)}
      style={{ background: "color-mix(in srgb, var(--bg-secondary) 85%, transparent)" }}
    >
      {children}
    </div>
  );
}

/** group_profile_screen.dart `_SectionItem`. */
export function SectionItem({
  icon,
  title,
  subtitle,
  trailingText,
  color,
  isLast,
  onClick,
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  trailingText?: string | null;
  color?: string;
  isLast?: boolean;
  onClick?: () => void;
}) {
  const resolved = color ?? "var(--text-primary)";
  const Row = onClick ? "button" : "div";
  return (
    <div>
      <Row
        {...(onClick ? { type: "button" as const, onClick } : {})}
        className={cn(
          "flex w-full gap-4 p-4 text-left",
          subtitle ? "items-start" : "items-center",
          onClick && "transition-colors hover:bg-[var(--chatlist-active)]"
        )}
      >
        {icon && (
          <span className="flex h-5 w-5 shrink-0 items-center justify-center" style={{ color: resolved }}>
            {icon}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium leading-5" style={{ color: resolved }}>
            {title}
          </span>
          {subtitle && (
            <span className="mt-1 block text-[12px] leading-4 text-[var(--text-tertiary)] [overflow-wrap:anywhere]">{subtitle}</span>
          )}
        </span>
        {trailingText && (
          <span className="ml-3 max-w-[40%] shrink-0 truncate text-[13px] text-[var(--text-tertiary)]">
            {trailingText}
          </span>
        )}
        <span className="shrink-0 self-center text-[var(--text-tertiary)] opacity-70">
          <ArrowRight3 size={16} color="currentColor" className="rtl:rotate-180" />
        </span>
      </Row>
      {!isLast && (
        <div
          className="mr-4 h-[0.5px]"
          style={{
            marginLeft: icon ? 56 : 16,
            background: "color-mix(in srgb, var(--text-primary) 8%, transparent)",
          }}
        />
      )}
    </div>
  );
}

/** NativeSwitch. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={cn(
        "relative inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full transition-colors",
        checked ? "bg-[var(--primary)]" : "bg-[color-mix(in_srgb,var(--text-tertiary)_35%,transparent)]"
      )}
    >
      <span
        className={cn(
          "inline-block h-[22px] w-[22px] rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-[23px]" : "translate-x-[3px]"
        )}
      />
    </button>
  );
}

export function CheckboxRow({
  checked,
  onChange,
  title,
  subtitle,
  leading,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  subtitle?: string;
  leading?: boolean;
}) {
  const box = (
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--primary)]"
    />
  );
  return (
    <label className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-[var(--chatlist-active)]">
      {leading && box}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] text-[var(--text-primary)]">{title}</span>
        {subtitle && <span className="mt-0.5 block text-[13px] text-[var(--text-secondary)]">{subtitle}</span>}
      </span>
      {!leading && box}
    </label>
  );
}

/**
 * showModalBottomSheet: a bottom sheet below 600px, a centred card above.
 * `title` is the `_Sheet` heading (headingSm).
 */
export function InfoSheet({
  open,
  onClose,
  title,
  headerTrailing,
  children,
  tall,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  headerTrailing?: ReactNode;
  children: ReactNode;
  tall?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/45" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(
            "fixed inset-x-0 bottom-0 z-[61] flex max-h-[85dvh] flex-col rounded-t-[20px] bg-[var(--bg-primary)] pb-2 text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none",
            "min-[600px]:inset-x-auto min-[600px]:bottom-auto min-[600px]:left-1/2 min-[600px]:top-1/2 min-[600px]:w-[440px] min-[600px]:-translate-x-1/2 min-[600px]:-translate-y-1/2 min-[600px]:rounded-[20px]",
            tall && "h-[70dvh]"
          )}
        >
          <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-[color-mix(in_srgb,var(--text-tertiary)_40%,transparent)] min-[600px]:hidden" />
          <div className="flex items-center gap-3 px-4 pb-2 pt-4">
            <Dialog.Title className="min-w-0 flex-1 text-[17px] font-semibold text-[var(--text-primary)]">
              {title}
            </Dialog.Title>
            {headerTrailing}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** ListTile inside a sheet. */
export function SheetRow({
  icon,
  label,
  subtitle,
  onClick,
  trailing,
  color,
  selected,
  disabled,
}: {
  icon?: ReactNode;
  label: string;
  subtitle?: string;
  onClick?: () => void;
  trailing?: ReactNode;
  color?: string;
  selected?: boolean;
  disabled?: boolean;
}) {
  const Row = onClick ? "button" : "div";
  return (
    <Row
      {...(onClick ? { type: "button" as const, onClick, disabled } : {})}
      aria-pressed={selected}
      className={cn(
        "flex w-full items-center gap-4 px-4 py-3 text-left",
        onClick && !disabled && "hover:bg-[var(--chatlist-active)]",
        disabled && "opacity-60"
      )}
      style={{ color: color ?? "var(--text-primary)" }}
    >
      {icon && <span className="flex h-6 w-6 shrink-0 items-center justify-center">{icon}</span>}
      <span className="min-w-0 flex-1 break-words">
        <span className="block text-[15px]">{label}</span>
        {subtitle && <span className="mt-0.5 block text-[13px] text-[var(--text-secondary)]">{subtitle}</span>}
      </span>
      {trailing}
    </Row>
  );
}

export function SheetHint({ children }: { children: ReactNode }) {
  return <p className="px-4 pb-2 pt-0 text-[12px] leading-4 text-[var(--text-tertiary)]">{children}</p>;
}

/** FilledButton used in sheet headers (Done / Add (n)). */
export function FilledButton({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="indoo-pressable h-10 shrink-0 rounded-full bg-[var(--primary)] px-5 text-[14px] font-semibold text-[var(--on-primary)] disabled:opacity-40"
    >
      {children}
    </button>
  );
}
