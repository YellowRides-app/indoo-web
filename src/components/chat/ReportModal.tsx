"use client";

import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  Ban,
  ChevronRight,
  Flag,
  HeartCrack,
  HelpCircle,
  ImageOff,
  Loader2,
  MessageSquareWarning,
  ShieldAlert,
  ShieldBan,
  Skull,
} from "lucide-react";
import { chatService } from "@/services/chatService";
import { userService } from "@/services/userService";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";

// report_sheet.dart: same ids & order the backend's moderation queue expects.
const REPORT_REASONS: Array<{
  id: string;
  key: string;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "spam", key: "safety_reason_spam", label: "Spam", Icon: MessageSquareWarning },
  { id: "scam", key: "safety_reason_scam", label: "Scam or fraud", Icon: AlertTriangle },
  { id: "adult_content", key: "safety_reason_adult", label: "Sexual or adult content", Icon: ImageOff },
  { id: "child_safety", key: "safety_reason_child_safety", label: "Child safety", Icon: ShieldBan },
  { id: "intimate_image_abuse", key: "safety_reason_intimate_image", label: "Intimate image abuse", Icon: HeartCrack },
  { id: "threats", key: "safety_reason_threats", label: "Threats or blackmail", Icon: ShieldAlert },
  { id: "violence", key: "safety_reason_violence", label: "Violence", Icon: Skull },
  { id: "harassment", key: "safety_reason_harassment", label: "Harassment", Icon: Ban },
  { id: "hate", key: "safety_reason_hate", label: "Hate speech", Icon: Flag },
  { id: "illegal_activity", key: "safety_reason_illegal", label: "Illegal activity", Icon: ShieldAlert },
  { id: "misinformation", key: "safety_reason_misinformation", label: "False or misleading information", Icon: AlertTriangle },
  { id: "other", key: "safety_reason_other", label: "Something else", Icon: HelpCircle },
];

export type ReportTarget =
  | { scope: "user"; userId: string; title: string }
  | {
      scope: "message";
      conversationId: string;
      messageId: string;
      title: string;
      /** Sender of the reported message, so "Also block this person" works. */
      senderId?: string;
      /** Plain text shared only when the reporter ticks the consent box. */
      evidenceText?: string;
      /** Decrypted/resolved thumbnail or media URL preview for shared photo evidence. */
      evidencePreviewUrl?: string;
      evidenceMediaId?: string;
    }
  | { scope: "group"; groupId: string; title: string };

async function captureEvidenceJpeg(src: string): Promise<string | undefined> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = src;
    });
    const scale = Math.min(1, 640 / Math.max(img.width || 1, img.height || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
    const idx = dataUrl.indexOf(",");
    return idx >= 0 ? dataUrl.slice(idx + 1) : undefined;
  } catch {
    return undefined;
  }
}

/** report_sheet.dart showSafetyReport / 2-step reason + details sheet. */
export function ReportModal({
  target,
  onClose,
}: {
  target: ReportTarget | null;
  onClose: () => void;
}) {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [selectedReason, setSelectedReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [consent, setConsent] = useState(false);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target) {
      setSelectedReason(null);
      setDetails("");
      setConsent(false);
      setAlsoBlock(false);
      setBusy(false);
    }
  }, [target]);

  const blockId = target?.scope === "user" ? target.userId : target?.scope === "message" ? target.senderId : undefined;
  const activeReason = REPORT_REASONS.find((r) => r.id === selectedReason) ?? null;

  const handleSubmit = async () => {
    if (!target || !activeReason) return;
    setBusy(true);
    try {
      let evidenceImage: string | undefined;
      if (target.scope === "message" && consent && target.evidencePreviewUrl) {
        evidenceImage = await captureEvidenceJpeg(target.evidencePreviewUrl);
      }
      const evidence =
        target.scope === "message" && consent && (target.evidenceText || target.evidenceMediaId || evidenceImage)
          ? {
              ...(target.evidenceText ? { evidenceText: target.evidenceText.slice(0, 16000) } : {}),
              evidenceConsent: true as const,
              ...(target.evidenceMediaId ? { evidenceMediaId: target.evidenceMediaId } : {}),
              ...(evidenceImage ? { evidenceImage } : {}),
            }
          : undefined;
      await chatService.reportTarget(target, activeReason.id, details.trim() || undefined, evidence);
      if (alsoBlock && blockId) {
        try {
          await userService.blockUser(blockId);
        } catch {
          showToast(t("safety_report_block_failed"));
          onClose();
          return;
        }
      }
      showToast(t("safety_report_submitted_for_review"));
    } catch {
      showToast(t("safety_could_not_submit_report_please"));
    } finally {
      setBusy(false);
    }
    onClose();
  };

  return (
    <Dialog.Root open={Boolean(target)} onOpenChange={(o) => !o && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[62] bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[63] flex max-h-[90dvh] w-[92vw] max-w-[440px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[28px] bg-[var(--bg-secondary)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none"
        >
          <Dialog.Title className="text-[20px] font-semibold text-[var(--text-primary)]">
            {activeReason ? t("chat_action_report") : t("safety_report_why")}
          </Dialog.Title>

          {!activeReason ? (
            <>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                {t("safety_report_notice")}
              </p>
              <div className="mt-3 min-h-0 flex-1 overflow-y-auto rounded-[18px] border border-[var(--appbar-border)] bg-[var(--bg-primary)]">
                {REPORT_REASONS.map((r, idx) => {
                  const Icon = r.Icon;
                  return (
                    <div key={r.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedReason(r.id)}
                        className="indoo-pressable flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-[var(--chatlist-active)]"
                      >
                        <Icon className="h-[18px] w-[18px] shrink-0 text-[var(--text-secondary)]" />
                        <span className="min-w-0 flex-1 text-[14.5px] font-medium text-[var(--text-primary)]">
                          {t(r.key, undefined, r.label)}
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-tertiary)] rtl:rotate-180" />
                      </button>
                      {idx < REPORT_REASONS.length - 1 && (
                        <div className="ms-11 h-px bg-[var(--appbar-border)]" />
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[38px] rounded-full px-4 text-[14px] font-medium text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)]"
                >
                  {t("backup_cancel")}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="mt-3 min-h-0 flex-1 space-y-3.5 overflow-y-auto pr-0.5">
                <div className="flex items-center justify-between gap-2 rounded-[14px] border border-[var(--primary)]/30 bg-[var(--badge-primary-bg)] px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <activeReason.Icon className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                    <span className="truncate text-[14px] font-semibold text-[var(--primary)]">
                      {t(activeReason.key, undefined, activeReason.label)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedReason(null)}
                    className="shrink-0 text-[12.5px] font-semibold text-[var(--primary)] hover:underline"
                  >
                    {t("safety_report_change")}
                  </button>
                </div>

                <div>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    placeholder={t("safety_report_details_hint")}
                    className="w-full resize-none rounded-[14px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--primary)]"
                  />
                  <p className="mt-1 text-end text-[11px] text-[var(--text-tertiary)]">
                    {details.length}/500
                  </p>
                </div>

                {target?.scope === "message" && (
                  <div className="rounded-[14px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] p-3">
                    <label className="flex cursor-pointer items-start gap-3">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-medium text-[var(--text-primary)]">
                          {t("safety_share_this_message_with_the")}
                        </span>
                        <span className="mt-0.5 block text-[12px] text-[var(--text-secondary)]">
                          {t("safety_report_share_detail")}
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                        className="mt-1 h-[18px] w-[18px] shrink-0 accent-[var(--primary)]"
                      />
                    </label>
                    {consent && (target.evidenceText || target.evidencePreviewUrl) && (
                      <div className="mt-2.5 flex items-start gap-2.5 rounded-[10px] bg-[var(--bg-secondary)] p-2">
                        {target.evidencePreviewUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={target.evidencePreviewUrl}
                            alt=""
                            className="h-12 w-12 shrink-0 rounded-[8px] object-cover"
                          />
                        )}
                        {target.evidenceText && (
                          <p className="line-clamp-4 text-[12.5px] text-[var(--text-secondary)]">
                            {target.evidenceText}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {blockId && (
                  <label className="flex cursor-pointer items-center gap-3 rounded-[14px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3.5 py-3">
                    <span className="min-w-0 flex-1 text-[14px] font-medium text-[var(--text-primary)]">
                      {t("safety_also_block_this_person")}
                    </span>
                    <input
                      type="checkbox"
                      checked={alsoBlock}
                      onChange={(e) => setAlsoBlock(e.target.checked)}
                      className="h-[18px] w-[18px] shrink-0 accent-[var(--primary)]"
                    />
                  </label>
                )}

                <p className="text-[12px] leading-relaxed text-[var(--text-tertiary)]">
                  {t("safety_report_notice")}
                </p>
              </div>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={busy}
                  className="min-h-[40px] rounded-full px-4 text-[14px] font-medium text-[var(--text-secondary)] hover:bg-[var(--chatlist-active)]"
                >
                  {t("backup_cancel")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSubmit}
                  className="indoo-pressable flex min-h-[40px] items-center gap-2 rounded-full bg-[var(--primary)] px-5 text-[14px] font-medium text-[var(--on-primary)] disabled:opacity-60"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {t("safety_submit_report")}
                </button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
