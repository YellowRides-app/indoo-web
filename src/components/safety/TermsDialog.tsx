"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { apiRequest } from "@/services/apiClient";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";

/**
 * `tos` WS event → updated Terms dialog (spec §16). Accepting records the
 * agreement with POST /legal/agreements {docType, docVersion, agreed, source}
 * (MetadataRoutes.kt RecordAgreementRequest); "Read" opens the current terms.
 */
export function TermsDialog() {
  const t = useT();
  const tos = useChatStore((s) => s.tosNotice);
  const setTos = useChatStore((s) => s.setTosNotice);
  const appLang = useChatStore((s) => s.appLang);
  const [saving, setSaving] = useState(false);
  const [doc, setDoc] = useState<string | null>(null);

  const close = () => {
    setDoc(null);
    setTos(null);
  };

  const accept = async () => {
    setSaving(true);
    try {
      await apiRequest("/legal/agreements", {
        method: "POST",
        body: { docType: "terms_of_service", docVersion: tos?.version || "latest", agreed: true, source: "web" },
      });
      close();
    } catch {
      useChatStore.getState().showToast(t("profile_could_not_save_check_your"));
    } finally {
      setSaving(false);
    }
  };

  const read = async () => {
    if (doc != null) return setDoc(null);
    const locale = (appLang || "en").split(/[-_]/)[0];
    const res = await apiRequest<{ content?: string }>(`/legal/terms_of_service?locale=${encodeURIComponent(locale)}&countryCode=IN`, {
      method: "GET",
    }).catch(() => null);
    // The server sends HTML; show it as plain text (never inject it).
    const html = res?.content?.replace(/<\/(p|h\d|li|div)>/gi, "$&\n") ?? "";
    const text = html ? (new DOMParser().parseFromString(html, "text/html").body.textContent ?? "").trim() : "";
    setDoc(text || t("web_terms_unavailable", undefined, "The terms could not be loaded. Try again later."));
  };

  return (
    // Must be accepted to continue (spec §16), so outside clicks and Esc do not close it.
    <Dialog.Root open={Boolean(tos)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[130] bg-black/50 backdrop-blur-sm" />
        <Dialog.Content
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          className="fixed left-1/2 top-1/2 z-[130] flex max-h-[85dvh] w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-modal)]"
        >
          <Dialog.Title className="text-[17px] font-semibold">
            {tos?.title || t("web_terms_updated_title", undefined, "Terms of Service updated")}
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-[14px] text-[var(--text-secondary)]">
            {tos?.message ||
              t("web_terms_updated_body", undefined, "We have updated our Terms of Service and Privacy Policy. Review and accept to continue.")}
          </Dialog.Description>
          {doc != null && (
            <div className="mt-3 min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap rounded-[12px] bg-[var(--bg-primary)] p-3 text-[13px] text-[var(--text-secondary)]">
              {doc}
            </div>
          )}
          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void read()}
              className="indoo-pressable rounded-[24px] px-4 py-2.5 text-[14px] font-semibold text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
            >
              {t("onboarding_legal_tos")}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void accept()}
              className="indoo-pressable rounded-[24px] bg-[var(--primary)] px-5 py-2.5 text-[14px] font-semibold text-[var(--on-primary)] disabled:opacity-60"
            >
              {t("onboarding_agree_button")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
