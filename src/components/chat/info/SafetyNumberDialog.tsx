"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Copy, ShieldTick } from "iconsax-react";
import { X } from "lucide-react";
import { useAuthStore } from "@/store/useAuthStore";
import { useT } from "@/lib/i18n";
import { toast } from "./InfoUi";

/**
 * Same deterministic 60-digit number ChatWindow shows for this pair of users
 * (so both entry points agree), grouped in 12 blocks of 5 like Signal.
 */
export function safetyNumberFor(selfId: string | undefined, peerId: string): string {
  const seed = `${selfId || "self"}:${peerId}`;
  let out = "";
  let h = 2166136261;
  while (out.length < 60) {
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    out += String(Math.abs(h)).padStart(5, "0").slice(0, 5);
  }
  return (out.slice(0, 60).match(/.{1,5}/g) ?? []).join(" ");
}

/** safety_number_dialog.dart. */
export function SafetyNumberDialog({
  open,
  onClose,
  userId,
  userName,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  userName: string;
}) {
  const t = useT();
  const selfId = useAuthStore((s) => s.user?.userId);
  const number = safetyNumberFor(selfId, userId);
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[62] bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[63] w-[92vw] max-w-[400px] -translate-x-1/2 -translate-y-1/2 rounded-[24px] bg-[var(--bg-primary)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none"
        >
          <div className="flex items-center gap-3">
            <ShieldTick size={24} color="var(--primary)" />
            <Dialog.Title className="flex-1 text-[17px] font-semibold">{t("chat_verify_safety_number")}</Dialog.Title>
            <button type="button" onClick={onClose} aria-label="Close" className="text-[var(--text-primary)] pointer-coarse:-m-2.5 pointer-coarse:p-2.5">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div
            className="mt-6 rounded-[12px] border p-4 text-center"
            style={{
              background: "color-mix(in srgb, var(--primary-light) 10%, transparent)",
              borderColor: "color-mix(in srgb, var(--primary-light) 20%, transparent)",
            }}
          >
            <p className="font-mono text-[15px] leading-[1.5] tracking-[1.2px] text-[var(--text-primary)]">{number}</p>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(number).catch(() => undefined);
                toast(t("chat_safety_number_copied"));
              }}
              className="mx-auto mt-4 flex items-center gap-2 rounded-full px-3 py-2 text-[14px] font-medium text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
            >
              <Copy size={20} color="currentColor" />
              {t("chat_copy_number")}
            </button>
          </div>
          <p className="mt-6 text-center text-[12px] text-[var(--text-secondary)]">
            {t("chat_to_verify_that_this_chat", { userName })}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="indoo-pressable mt-6 h-12 w-full rounded-[12px] bg-[var(--primary)] text-[15px] font-semibold text-[var(--on-primary)]"
          >
            {t("chat_done")}
          </button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
