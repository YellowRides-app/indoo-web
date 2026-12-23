"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { BarChart2, Loader2, Plus, Trash2, X } from "lucide-react";
import { useT } from "@/lib/i18n";

interface PollModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreatePoll: (params: {
    question: string;
    options: string[];
    allowMultipleAnswers: boolean;
    isAnonymous: boolean;
  }) => Promise<void>;
}

export function PollModal({ open, onOpenChange, onCreatePoll }: PollModalProps) {
  const t = useT();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [allowMultipleAnswers, setAllowMultipleAnswers] = useState(false);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOptionChange = (idx: number, val: string) => {
    setOptions((prev) => prev.map((o, i) => (i === idx ? val : o)));
  };

  const handleAddOption = () => {
    if (options.length >= 10) return;
    setOptions((prev) => [...prev, ""]);
  };

  const handleRemoveOption = (idx: number) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async () => {
    const cleanQ = question.trim();
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (!cleanQ) {
      setError(t("web_poll_enter_question", undefined, "Please enter a poll question."));
      return;
    }
    if (cleanOpts.length < 2) {
      setError(t("web_poll_min_options", undefined, "Please provide at least 2 options."));
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onCreatePoll({
        question: cleanQ,
        options: cleanOpts,
        allowMultipleAnswers,
        isAnonymous,
      });
      setQuestion("");
      setOptions(["", ""]);
      setAllowMultipleAnswers(false);
      setIsAnonymous(false);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("web_poll_create_failed", undefined, "Failed to create poll"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[94vw] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-4 sm:p-5 text-[var(--text-primary)] shadow-[var(--shadow-modal)]">
          <div className="flex items-center justify-between border-b border-[var(--appbar-border)] pb-3">
            <div className="flex items-center gap-2">
              <BarChart2 className="h-5 w-5 text-[var(--primary)]" />
              <Dialog.Title className="text-[17px] font-semibold">{t("chat_create_poll")}</Dialog.Title>
            </div>
            <Dialog.Close aria-label={t("common_close", undefined, "Close")} className="pointer-coarse:p-2.5 indoo-pressable rounded-full p-1.5 text-[var(--appbar-icons)] hover:bg-[var(--chatlist-active)]">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div className="mt-4 space-y-4">
            {error && (
              <div className="rounded-[12px] border border-[#FF3B30]/30 bg-[#FF3B30]/10 px-3 py-2 text-[12px] text-[var(--error)]">
                {error}
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-[12px] font-semibold text-[var(--text-secondary)]">
                {t("chat_question")}
              </label>
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={t("chat_ask_a_question")}
                maxLength={255}
                className="w-full rounded-[16px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 py-2.5 text-[14px] outline-none focus:border-2 focus:border-[var(--primary)]"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-[12px] font-semibold text-[var(--text-secondary)]">
                {t("chat_options")}
              </label>
              <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                {options.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => handleOptionChange(idx, e.target.value)}
                      placeholder={t("chat_option_index1", { index1: idx + 1 })}
                      maxLength={100}
                      className="flex-1 rounded-[16px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-3.5 py-2 text-[14px] outline-none focus:border-2 focus:border-[var(--primary)]"
                    />
                    {options.length > 2 && (
                      <button aria-label={t("common_remove", undefined, "Remove")}
                        type="button"
                        onClick={() => handleRemoveOption(idx)}
                        className="rounded-full p-1.5 text-[var(--text-tertiary)] hover:bg-[#FF3B30]/10 hover:text-[var(--error)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {options.length < 10 && (
                <button
                  type="button"
                  onClick={handleAddOption}
                  className="inline-flex items-center gap-1.5 pointer-coarse:py-2 text-[13px] font-semibold text-[var(--primary)] hover:underline"
                >
                  <Plus className="h-4 w-4" />
                  {t("web_poll_add_option", undefined, "Add option")}
                </button>
              )}
            </div>

            <div className="space-y-2 rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] p-3">
              <label className="flex cursor-pointer items-center justify-between text-[13px]">
                <span>{t("chat_allow_multiple_answers")}</span>
                <input
                  type="checkbox"
                  checked={allowMultipleAnswers}
                  onChange={(e) => setAllowMultipleAnswers(e.target.checked)}
                  className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6 accent-[var(--primary)]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between text-[13px]">
                <span>{t("web_poll_anonymous_voting", undefined, "Anonymous voting")}</span>
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  onChange={(e) => setIsAnonymous(e.target.checked)}
                  className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6 accent-[var(--primary)]"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="indoo-pressable flex h-[46px] w-full items-center justify-center gap-2 rounded-[24px] bg-[var(--primary)] text-[14px] font-semibold text-[var(--on-primary)] disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("web_poll_send", undefined, "Send Poll")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

