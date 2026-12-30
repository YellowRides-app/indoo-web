"use client";

import { useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";

/** showModalBottomSheet: rounded top sheet, max 75% of the screen height. */
export function BottomSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** Visually hidden title for screen readers when the sheet has no header row. */
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed bottom-0 left-1/2 z-[61] flex max-h-[75dvh] w-full max-w-[640px] -translate-x-1/2 flex-col overflow-hidden rounded-t-[28px] bg-[var(--bg-secondary)] pb-[env(safe-area-inset-bottom)] text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none"
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** ListTile(title, trailing: TextButton) used as the header of a picker sheet. */
export function SheetHeader({
  title,
  actionLabel,
  actionDisabled,
  onAction,
}: {
  title: string;
  actionLabel: string;
  actionDisabled?: boolean;
  onAction: () => void;
}) {
  return (
    <div className="flex shrink-0 items-center justify-between px-4 py-3">
      <span className="text-[16px] font-semibold text-[var(--text-primary)]">{title}</span>
      <button
        type="button"
        disabled={actionDisabled}
        onClick={onAction}
        className="indoo-pressable min-h-[40px] rounded-[20px] px-3 text-[14px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)] disabled:text-[var(--text-tertiary)] disabled:hover:bg-transparent"
      >
        {actionLabel}
      </button>
    </div>
  );
}

/** CheckboxListTile: optional leading widget, title, trailing checkbox. */
export function CheckboxTile({
  checked,
  onToggle,
  leading,
  title,
  disabled,
  className,
}: {
  checked: boolean;
  onToggle: () => void;
  leading?: ReactNode;
  title: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "flex min-h-[56px] items-center gap-4 px-4 py-2",
        disabled ? "opacity-60" : "cursor-pointer hover:bg-[var(--chatlist-active)]",
        className
      )}
    >
      {leading}
      <span className="min-w-0 flex-1 truncate text-[15px] text-[var(--text-primary)]">{title}</span>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onToggle}
        className="h-[18px] w-[18px] shrink-0 accent-[var(--primary)]"
      />
    </label>
  );
}

/** Material Switch. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-[32px] w-[52px] shrink-0 rounded-full border-2 transition-colors",
        checked
          ? "border-[var(--primary)] bg-[var(--primary)]"
          : "border-[var(--text-tertiary)] bg-[var(--bg-primary)]"
      )}
    >
      <span
        className={cn(
          "absolute top-1/2 -translate-y-1/2 rounded-full transition-all",
          checked
            ? "end-[2px] h-[24px] w-[24px] bg-[var(--on-primary)]"
            : "start-[6px] h-[16px] w-[16px] bg-[var(--text-tertiary)]"
        )}
      />
    </button>
  );
}

/** TextField with InputDecoration(labelText, hintText) and a maxLength counter. */
export function LabeledField({
  label,
  hint,
  value,
  onChange,
  maxLength,
  multiline,
  minRows = 1,
  maxRows = 1,
  disabled,
  autoFocus,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  maxLength: number;
  multiline?: boolean;
  minRows?: number;
  maxRows?: number;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const floating = focused || value.length > 0;
  const input =
    "w-full bg-transparent pb-2 pt-1 text-[16px] text-[var(--text-primary)] outline-none placeholder:text-[var(--input-placeholder)] disabled:opacity-60";
  const lines = Math.min(maxRows, Math.max(minRows, value.split("\n").length));
  return (
    <div className="pt-2">
      <div
        className={cn(
          "relative border-b pt-5 transition-colors",
          focused ? "border-b-2 border-[var(--primary)]" : "border-[var(--text-tertiary)]"
        )}
      >
        <span
          className={cn(
            "pointer-events-none absolute start-0 transition-all",
            floating ? "top-0 text-[12px]" : "top-6 text-[16px]",
            focused ? "text-[var(--primary)]" : "text-[var(--text-secondary)]"
          )}
        >
          {label}
        </span>
        {multiline ? (
          <textarea
            aria-label={label}
            value={value}
            maxLength={maxLength}
            rows={lines}
            disabled={disabled}
            autoFocus={autoFocus}
            placeholder={focused ? hint : undefined}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) => onChange(e.target.value)}
            className={cn(input, "resize-none")}
          />
        ) : (
          <input
            aria-label={label}
            value={value}
            maxLength={maxLength}
            disabled={disabled}
            autoFocus={autoFocus}
            placeholder={focused ? hint : undefined}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) => onChange(e.target.value)}
            className={input}
          />
        )}
      </div>
      <p className="mt-1 text-end text-[12px] text-[var(--text-secondary)]">
        {value.length}/{maxLength}
      </p>
    </div>
  );
}

/** AppBar row: leading back button, optional title, trailing actions. */
export function ScreenAppBar({
  onBack,
  backLabel,
  title,
  actions,
  hideBackWhenWide,
}: {
  onBack: () => void;
  backLabel: string;
  title?: string;
  actions?: ReactNode;
  hideBackWhenWide?: boolean;
}) {
  return (
    <header className="flex h-[56px] shrink-0 items-center gap-1 bg-[var(--bg-primary)] px-1">
      <button
        type="button"
        onClick={onBack}
        aria-label={backLabel}
        className={cn(
          "indoo-pressable flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]",
          hideBackWhenWide && "min-[600px]:invisible"
        )}
      >
        <BackArrow />
      </button>
      <h1 className="min-w-0 flex-1 truncate text-[18px] font-semibold text-[var(--text-primary)]">{title ?? ""}</h1>
      {actions}
    </header>
  );
}

function BackArrow() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" className="rtl:rotate-180" aria-hidden>
      <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" fill="var(--text-primary)" />
    </svg>
  );
}
