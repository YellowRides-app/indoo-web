"use client";

import { useEffect, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Dialog shell from Part B §6.12: bg-secondary, radius 24, modal shadow. */
export function AppDialog({
  open,
  onOpenChange,
  title,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
        <Dialog.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-[61] max-h-[90dvh] w-[92vw] max-w-[400px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[24px] bg-[var(--bg-secondary)] p-5 text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none",
            className
          )}
        >
          <Dialog.Title className="text-[17px] font-semibold">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex justify-end gap-2">{children}</div>;
}

export function DialogButton({
  children,
  onClick,
  variant = "text",
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "text" | "primary" | "danger";
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "indoo-pressable min-h-[40px] rounded-[24px] px-4 text-[14px] font-semibold disabled:opacity-50",
        variant === "primary" && "bg-[var(--primary)] text-[var(--on-primary)]",
        variant === "danger" && "text-[var(--error)] hover:bg-[color-mix(in_srgb,var(--error)_10%,transparent)]",
        variant === "text" && "text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
      )}
    >
      {children}
    </button>
  );
}

/** showNativeAlert equivalent: title, message, cancel + confirm. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <AppDialog open={open} onOpenChange={(o) => !o && onCancel()} title={title}>
      {message && <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-secondary)]">{message}</p>}
      <DialogActions>
        <DialogButton onClick={onCancel}>{cancelLabel ?? t("common_cancel")}</DialogButton>
        <DialogButton variant={destructive ? "danger" : "primary"} onClick={onConfirm}>
          {confirmLabel}
        </DialogButton>
      </DialogActions>
    </AppDialog>
  );
}

/** showNativePrompt equivalent: one text field. Resolves with trimmed text. */
export function PromptDialog({
  open,
  title,
  placeholder,
  okLabel,
  initialValue = "",
  maxLength,
  onSubmit,
  onCancel,
}: {
  open: boolean;
  title: string;
  placeholder?: string;
  okLabel: string;
  initialValue?: string;
  maxLength?: number;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [value, setValue] = useState(initialValue);
  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);
  return (
    <AppDialog open={open} onOpenChange={(o) => !o && onCancel()} title={title}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onSubmit(value.trim());
        }}
      >
        <input
          autoFocus
          value={value}
          maxLength={maxLength}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          className="mt-4 w-full rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 py-3 text-[15px] text-[var(--text-primary)] outline-none placeholder:text-[var(--input-placeholder)] focus:border-2 focus:border-[var(--primary)]"
        />
        <DialogActions>
          <DialogButton onClick={onCancel}>{t("common_cancel")}</DialogButton>
          <button
            type="submit"
            disabled={!value.trim()}
            className="indoo-pressable min-h-[40px] rounded-[24px] bg-[var(--primary)] px-4 text-[14px] font-semibold text-[var(--on-primary)] disabled:opacity-50"
          >
            {okLabel}
          </button>
        </DialogActions>
      </form>
    </AppDialog>
  );
}
