"use client";

import { useEffect, useState } from "react";
import { CloseCircle, Code1, DocumentText, InfoCircle, Lock, MessageQuestion, SmsTracking, StatusUp } from "iconsax-react";
import { apiRequest } from "@/services/apiClient";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { Column, SettingsHeader, SettingsItem, SettingsScaffold, SettingsSection, Sheet, Spinner } from "./ui";

/** _formatLegalContent (legal_bottom_sheet.dart). */
function formatLegalContent(input: string): string {
  let text = input.trim();
  text = text.replace(/^\s*<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>\s*/i, "");
  text = text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>|<\/h[1-6]>/gi, "\n\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<\/li>/gi, "\n");
  text = text.replace(/<[^>]+>/g, "");
  text = text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

/** LegalBottomSheet.show (onboarding/presentation/widgets/legal_bottom_sheet.dart). */
export function LegalSheet({ type, onClose }: { type: "tos" | "privacy" | null; onClose: () => void }) {
  const t = useT();
  const appLang = useChatStore((s) => s.appLang);
  const [state, setState] = useState<{ content: string; version: string } | "loading" | "error">("loading");

  useEffect(() => {
    if (!type) return;
    setState("loading");
    const endpoint = type === "tos" ? "terms_of_service" : "privacy_policy";
    const locale = (appLang || "en").split(/[-_]/)[0];
    apiRequest<{ content?: string; version?: string }>(`/legal/${endpoint}?locale=${encodeURIComponent(locale)}&countryCode=IN`, { method: "GET" })
      .then((d) => {
        if (!d || typeof d.content !== "string") throw new Error("empty");
        setState({ content: d.content, version: d.version ?? "1.0" });
      })
      .catch(() => setState("error"));
  }, [type, appLang]);

  const title = type === "tos" ? t("onboarding_legal_tos") : t("onboarding_legal_privacy");
  const e2e = (
    <div className="flex items-start gap-3 rounded-[16px] border border-[color-mix(in_srgb,var(--primary)_20%,transparent)] bg-[color-mix(in_srgb,var(--primary)_5%,transparent)] p-4">
      <Lock size={22} color="var(--primary)" />
      <p className="flex-1 text-[13px] font-medium leading-[1.5] text-[var(--text-primary)]">{t("onboarding_privacy_e2e_notice")}</p>
    </div>
  );

  return (
    <Sheet open={!!type} onClose={onClose} title={title} className="h-[84dvh] max-h-[calc(100dvh-16px)] min-h-[380px] bg-[var(--bg-secondary)]">
      <div className="mx-auto mt-2 h-1 w-[38px] rounded-sm bg-[var(--chatlist-divider)]" />
      <div className="mt-1 flex items-center justify-between border-b border-[var(--appbar-border)] px-4 py-3">
        <p className="text-[17px] font-semibold text-[var(--text-primary)]">{title}</p>
        <button type="button" onClick={onClose} aria-label={t("legal_close")} className="indoo-pressable rounded-full p-2 hover:bg-[var(--chatlist-active)]">
          <CloseCircle size={24} color="var(--text-secondary)" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        {state === "loading" ? (
          <div className="flex h-full items-center justify-center">
            <Spinner />
          </div>
        ) : state === "error" ? (
          <>
            {type === "privacy" && e2e}
            <div className="mt-4">
              <p className="text-[16px] font-bold text-[var(--text-primary)]">{type === "tos" ? t("legal_tos_title_1") : t("legal_privacy_title_1")}</p>
              <p className="mt-3 whitespace-pre-wrap text-[14px] leading-[1.7] text-[var(--text-secondary)]">
                {type === "tos" ? t("legal_tos_content_1") : t("legal_privacy_content_1")}
              </p>
              <p className="mt-6 text-[16px] font-bold text-[var(--text-primary)]">{type === "tos" ? t("legal_tos_title_2") : t("legal_privacy_title_2")}</p>
              <p className="mt-3 whitespace-pre-wrap text-[14px] leading-[1.7] text-[var(--text-secondary)]">
                {type === "tos" ? t("legal_tos_content_2") : t("legal_privacy_content_2")}
              </p>
            </div>
            <p className="mt-4 text-[11px] text-[color-mix(in_srgb,var(--pro-gold)_70%,transparent)]">{t("onboarding_offline_mode_using_local_fallback")}</p>
          </>
        ) : (
          <>
            {type === "privacy" && e2e}
            <p className="mt-4 whitespace-pre-wrap text-[14px] leading-[1.7] text-[var(--text-secondary)]">{formatLegalContent(state.content)}</p>
            <p className="mt-2 text-[11px] text-[color-mix(in_srgb,var(--text-secondary)_50%,transparent)]">
              {t("onboarding_version_version", { version: state.version })}
            </p>
          </>
        )}
      </div>
      <div className="p-4">
        <button type="button" onClick={onClose} className="indoo-pressable h-[52px] w-full rounded-[26px] bg-[var(--primary)] text-[15px] font-semibold text-[var(--on-primary)]">
          {t("legal_close")}
        </button>
      </div>
    </Sheet>
  );
}

/** SupportKnowledgeScreen (settings/support_knowledge_screen.dart). */
export function SupportScreen() {
  const t = useT();
  const [legal, setLegal] = useState<"tos" | "privacy" | null>(null);


  return (
    <SettingsScaffold title={t("profile_help")}>
      <Column className="pb-10 pt-4">
        <SettingsHeader icon={MessageQuestion} color="var(--primary)" title={t("profile_we_re_here_for_you")} subtitle={t("profile_our_expert_team_and_extensive")} />
        <div className="mt-8">
          <SettingsSection title={t("profile_help_resources")}>
            <SettingsItem icon={MessageQuestion} title={t("profile_help_center")} trailing="Visit" onClick={() => window.open("https://www.indoochat.com", "_blank", "noopener")} />
            <SettingsItem icon={InfoCircle} title={t("profile_indoochat_faq")} trailing="Open" onClick={() => window.open("https://www.indoochat.com", "_blank", "noopener")} />
            <SettingsItem icon={SmsTracking} title={t("profile_contact_support")} trailing="Write" isLast />
          </SettingsSection>
        </div>
        <div className="mt-6">
          <SettingsSection title={t("profile_legal_policy")}>
            <SettingsItem icon={DocumentText} title={t("onboarding_legal_tos")} trailing="Read" onClick={() => setLegal("tos")} />
            <SettingsItem icon={Lock} title={t("onboarding_legal_privacy")} trailing="Read" onClick={() => setLegal("privacy")} />
            <SettingsItem icon={Code1} title={t("profile_open_source_licenses")} trailing="View" isLast />
          </SettingsSection>
        </div>
        <div className="mt-12 flex flex-col items-center">
          <span className="rounded-full bg-[color-mix(in_srgb,var(--primary)_5%,transparent)] p-3">
            <StatusUp size={28} color="color-mix(in srgb, var(--primary) 40%, transparent)" />
          </span>
          <p className="mt-3 text-[14px] font-bold text-[color-mix(in_srgb,var(--text-secondary)_40%,transparent)]">{t("profile_indoochat_messenger")}</p>
          <p className="text-[12px] text-[color-mix(in_srgb,var(--text-tertiary)_50%,transparent)]">IndooChat Web</p>
        </div>
      </Column>
      <LegalSheet type={legal} onClose={() => setLegal(null)} />
    </SettingsScaffold>
  );
}
