"use client";

import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Loader2 } from "lucide-react";
import { chatService } from "@/services/chatService";
import { userService } from "@/services/userService";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";

// report_sheet.dart: same ids the backend's moderation queue expects.
const REPORT_REASONS: Array<{ id: string; key: string; label: string }> = [
  { id: "spam", key: "safety_reason_spam", label: "Spam" },
  { id: "scam", key: "safety_reason_scam", label: "Scam or fraud" },
  { id: "adult_content", key: "safety_reason_adult", label: "Sexual or adult content" },
  { id: "child_safety", key: "safety_reason_child_safety", label: "Child safety" },
  { id: "intimate_image_abuse", key: "safety_reason_intimate_image", label: "Intimate image abuse" },
  { id: "threats", key: "safety_reason_threats", label: "Threats or blackmail" },
  { id: "violence", key: "safety_reason_violence", label: "Violence" },
  { id: "harassment", key: "safety_reason_harassment", label: "Harassment" },
  { id: "hate", key: "safety_reason_hate", label: "Hate speech" },
  { id: "illegal_activity", key: "safety_reason_illegal", label: "Illegal activity" },
  { id: "misinformation", key: "safety_reason_misinformation", label: "False or misleading information" },
  { id: "other", key: "safety_reason_other", label: "Something else" },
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
    }
  | { scope: "group"; groupId: string; title: string };

/** report_sheet.dart showSafetyReport / _ReportDialog. */
export function ReportModal({
  target,
  onClose,
}: {
  target: ReportTarget | null;
  onClose: () => void;
}) {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [reason, setReason] = useState("spam");
  const [consent, setConsent] = useState(false);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target) {
      setReason("spam");
      setConsent(false);
      setAlsoBlock(false);
      setBusy(false);
    }
  }, [target]);

  const blockId = target?.scope === "user" ? target.userId : target?.scope === "message" ? target.senderId : undefined;

  const handleSubmit = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const evidence =
        target.scope === "message" && consent && target.evidenceText
          ? { evidenceText: target.evidenceText.slice(0, 16000), evidenceConsent: true as const }
          : undefined;
      await chatService.reportTarget(target, reason, undefined, evidence);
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
          className="fixed left-1/2 top-1/2 z-[63] flex max-h-[90dvh] w-[92vw] max-w-[400px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[28px] bg-[var(--bg-secondary)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-modal)] outline-none"
        >
          <Dialog.Title className="text-[22px] font-normal text-[var(--text-primary)]">{t("chat_action_report")}</Dialog.Title>
          <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
            <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">{t("safety_report_notice")}</p>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="mt-4 w-full border-b border-[var(--text-tertiary)] bg-[var(--bg-secondary)] py-3 text-[15px] text-[var(--text-primary)] outline-none focus:border-b-2 focus:border-[var(--primary)]"
            >
              {REPORT_REASONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {t(r.key, undefined, r.label)}
                </option>
              ))}
            </select>

            {target?.scope === "message" && (
              <div className="mt-3">
                <label className="flex cursor-pointer items-start gap-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] text-[var(--text-primary)]">{t("safety_share_this_message_with_the")}</span>
                    <span className="mt-0.5 block text-[13px] text-[var(--text-secondary)]">{t("safety_report_consent_detail")}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-1 h-[18px] w-[18px] shrink-0 accent-[var(--primary)]"
                  />
                </label>
                {consent && target.evidenceText && (
                  <p className="line-clamp-5 p-2 text-[14px] text-[var(--text-secondary)]">{target.evidenceText}</p>
                )}
              </div>
            )}

            {blockId && (
              <label className="flex cursor-pointer items-center gap-3 py-2">
                <span className="min-w-0 flex-1 text-[15px] text-[var(--text-primary)]">{t("safety_also_block_this_person")}</span>
                <input
                  type="checkbox"
                  checked={alsoBlock}
                  onChange={(e) => setAlsoBlock(e.target.checked)}
                  className="h-[18px] w-[18px] shrink-0 accent-[var(--primary)]"
                />
              </label>
            )}
          </div>
          <div className="mt-6 flex justify-end gap-2">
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
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
