"use client";

import { useCallback, useEffect, useState } from "react";
import { CloseCircle, Code1, DocumentText, InfoCircle, Lock, MessageQuestion, SmsTracking, StatusUp } from "iconsax-react";
import { ChevronDown } from "lucide-react";
import { apiRequest } from "@/services/apiClient";
import { useChatStore, type SettingsTab } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Column, SettingsHeader, SettingsItem, SettingsScaffold, SettingsSection, Sheet, Spinner, type SubScreen, useSettingsNav } from "./ui";

const SUPPORT_EMAIL = "indoochat@gmail.com";
const PRIVACY_URL = "https://www.indoochat.com/privacy";
const TERMS_URL = "https://www.indoochat.com/terms";

const FALLBACK_PRIVACY_HTML = `<h1>Privacy Policy</h1><p>Last updated: 19 December 2026</p><p>This policy explains what information the IndooChat app and service ("IndooChat", "we", "us") collect, how we use it, who we share it with, and the choices you have. IndooChat is operated by Global Indoo Technologies (OPC) Private Limited, Gurugram, Haryana, India. By using IndooChat you agree to this policy.</p><h2>1. Information we collect</h2><p><strong>Account information.</strong> Your mobile phone number (used to create and verify your account), and the profile name, profile photo and "about" text you choose to add.</p><p><strong>Messages and calls.</strong> Personal and group messages, photos, videos, voice notes and documents you send in chats are end-to-end encrypted. Our servers only relay and temporarily hold encrypted content until delivered; we cannot read it.</p><p><strong>Status updates, profile photos and group photos.</strong> These are not end-to-end encrypted and are automatically checked for unsafe content before being shown.</p><p><strong>Translation.</strong> By default messages are translated privately or on demand. Online or "Smart" translation sends the message text to our translation servers; results may be kept encrypted in temporary cache for up to 7 days.</p><h2>2. Data retention &amp; deletion</h2><ul><li>Encrypted undelivered messages expire after 30 days.</li><li>After you delete your account, your profile is removed immediately and remaining records are deleted within 30 days.</li></ul><h2>3. Contact us</h2><p>Global Indoo Technologies (OPC) Private Limited<br>H.No. 103FF, GH-4, Sector-31, Gurugram, Haryana 122001, India<br>Email: ${SUPPORT_EMAIL}</p>`;

const FALLBACK_TOS_HTML = `<h1>Terms of Service</h1><p>These terms outline the rules and regulations for using IndooChat. By using our platform, you agree to these terms.</p><h2>1. Account Creation &amp; Verification</h2><p>You must register using a valid telephone number and keep your OTPs and account credentials private. Users must meet the minimum age required in their country (at least 13 years old).</p><h2>2. Acceptable Use Policy</h2><ul><li>Do not engage in illegal activities or promote harm.</li><li>Do not distribute spam, unsolicited broadcasts, or bot messages.</li><li>Do not impersonate public figures or other users, or transmit malware.</li></ul><h2>3. Translation &amp; Uptime</h2><p>Real-time translations rely on active network connectivity and machine translation models. Translations should be verified for official business communications.</p><h2>4. Contact</h2><p>Questions about our Terms? Write to us at ${SUPPORT_EMAIL}.</p>`;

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
  const [state, setState] = useState<{ content: string; version: string; fallback?: boolean } | "loading">("loading");

  const load = useCallback(() => {
    if (!type) return;
    setState("loading");
    const endpoint = type === "tos" ? "terms_of_service" : "privacy_policy";
    const locale = (appLang || "en").split(/[-_]/)[0];
    apiRequest<{ content?: string; version?: string }>(`/legal/${endpoint}?locale=${encodeURIComponent(locale)}&countryCode=IN`, { method: "GET" })
      .then((d) => {
        if (!d || typeof d.content !== "string" || !d.content.trim()) throw new Error("empty");
        setState({ content: d.content, version: d.version ?? "1.0" });
      })
      .catch(() =>
        setState({
          content: type === "tos" ? FALLBACK_TOS_HTML : FALLBACK_PRIVACY_HTML,
          version: type === "privacy" ? "2026-12" : "1.0",
          fallback: true,
        })
      );
  }, [type, appLang]);

  useEffect(() => {
    load();
  }, [load]);

  const title = type === "tos" ? t("onboarding_legal_tos") : t("onboarding_legal_privacy");
  const webUrl = type === "tos" ? TERMS_URL : PRIVACY_URL;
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
        ) : (
          <>
            {type === "privacy" && e2e}
            <p className="mt-4 whitespace-pre-wrap text-[14px] leading-[1.7] text-[var(--text-secondary)]">{formatLegalContent(state.content)}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3 text-[12px]">
              <span className="text-[color-mix(in_srgb,var(--text-secondary)_60%,transparent)]">
                {t("onboarding_version_version", { version: state.version })}
              </span>
              <a
                href={webUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[var(--primary)] hover:underline"
              >
                {t("legal_read_on_website", undefined, "Read it on our website")}
              </a>
              {state.fallback && (
                <button type="button" onClick={load} className="font-semibold text-[var(--primary)] hover:underline">
                  {t("legal_try_again", undefined, "Try Again")}
                </button>
              )}
            </div>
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

interface HelpTopic {
  question: string;
  answer: string;
  tab?: SettingsTab;
  sub?: SubScreen;
}

/** In-app Help Center & FAQ (help_center_screen.dart), scoped to Web features. */
export function HelpCenterScreen({ faqOnly = false }: { faqOnly?: boolean }) {
  const t = useT();
  const nav = useSettingsNav();
  const openSettingsDrawer = useChatStore((s) => s.openSettingsDrawer);
  const [openKey, setOpenKey] = useState<string | null>(null);

  const howTo: HelpTopic[] = [
    {
      question: t("help_q_translation"),
      answer: t("help_a_translation_modes"),
      tab: "intelligence",
    },
    {
      question: t("help_q_app_language"),
      answer: t("help_a_app_language"),
      tab: "language",
    },
    {
      question: t("help_q_privacy"),
      answer: t("help_a_privacy"),
      tab: "security",
    },
    {
      question: t("help_q_block"),
      answer: t("help_a_block"),
      tab: "security",
      sub: "blocked",
    },
    {
      question: t("help_q_delete"),
      answer: t("help_a_delete"),
      tab: "security",
      sub: "delete-account",
    },
  ];

  const faq: HelpTopic[] = [
    {
      question: t("faq_q_read"),
      answer: t("faq_a_read"),
      tab: "intelligence",
    },
    {
      question: t("faq_q_offline"),
      answer: t("faq_a_offline"),
    },
  ];

  const openTopicTarget = (topic: HelpTopic) => {
    if (topic.sub && topic.sub === "blocked") {
      openSettingsDrawer("security");
      window.setTimeout(() => nav.push("blocked"), 0);
      return;
    }
    if (topic.sub === "delete-account") {
      openSettingsDrawer("security");
      window.setTimeout(() => nav.push("delete-account"), 0);
      return;
    }
    if (topic.tab) openSettingsDrawer(topic.tab);
  };

  const renderSection = (title: string, topics: HelpTopic[], prefix: string) => (
    <div>
      <p className="mb-2 ps-6 text-[11px] font-black uppercase tracking-[0.06em] text-[color-mix(in_srgb,var(--text-secondary)_60%,transparent)]">
        {title}
      </p>
      <div className="mx-4 overflow-hidden rounded-[24px] bg-[color-mix(in_srgb,var(--bg-secondary)_35%,transparent)]">
        {topics.map((topic, idx) => {
          const key = `${prefix}-${idx}`;
          const expanded = openKey === key;
          return (
            <div key={key}>
              {idx > 0 && <div className="ms-4 h-px bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]" />}
              <button
                type="button"
                onClick={() => setOpenKey(expanded ? null : key)}
                className="indoo-pressable flex w-full items-center gap-3 p-4 text-start hover:bg-[var(--chatlist-active)]"
              >
                <span className="flex-1 text-[14.5px] font-semibold text-[var(--text-primary)]">{topic.question}</span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-[var(--text-tertiary)] transition-transform duration-200",
                    expanded && "rotate-180"
                  )}
                />
              </button>
              {expanded && (
                <div className="px-4 pb-3">
                  <p className="text-[13px] leading-[1.55] text-[var(--text-secondary)]">{topic.answer}</p>
                  {topic.tab && (
                    <button
                      type="button"
                      onClick={() => openTopicTarget(topic)}
                      className="mt-2 inline-flex min-h-[36px] items-center text-[13px] font-bold text-[var(--primary)] hover:underline"
                    >
                      {t("help_open")}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <SettingsScaffold title={faqOnly ? t("profile_indoochat_faq") : t("profile_help_center")}>
      <Column className="space-y-6 pb-10 pt-4">
        {!faqOnly && renderSection(t("help_section_how_to"), howTo, "howto")}
        {renderSection(t("help_section_questions"), faq, "faq")}
      </Column>
    </SettingsScaffold>
  );
}

/** SupportKnowledgeScreen (settings/support_knowledge_screen.dart). */
export function SupportScreen() {
  const t = useT();
  const nav = useSettingsNav();
  const showToast = useChatStore((s) => s.showToast);
  const [legal, setLegal] = useState<"tos" | "privacy" | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);
  const [licensesOpen, setLicensesOpen] = useState(false);
  const [supportMsg, setSupportMsg] = useState("");

  const copySupportEmail = async () => {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      showToast?.(t("help_email_copied", { email: SUPPORT_EMAIL }));
    } catch {
      showToast?.(SUPPORT_EMAIL);
    }
  };

  return (
    <SettingsScaffold title={t("profile_help")}>
      <Column className="pb-10 pt-4">
        <SettingsHeader icon={MessageQuestion} color="var(--primary)" title={t("profile_we_re_here_for_you")} subtitle={t("profile_our_expert_team_and_extensive")} />
        <div className="mt-8">
          <SettingsSection title={t("profile_help_resources")}>
            <SettingsItem icon={MessageQuestion} title={t("profile_help_center")} trailing={t("help_open")} onClick={() => nav.push("help-center")} />
            <SettingsItem icon={InfoCircle} title={t("profile_indoochat_faq")} trailing={t("help_open")} onClick={() => nav.push("faq")} />
            <SettingsItem icon={SmsTracking} title={t("profile_contact_support")} trailing={t("help_write")} onClick={() => setSupportOpen(true)} isLast />
          </SettingsSection>
        </div>
        <div className="mt-6">
          <SettingsSection title={t("profile_legal_policy")}>
            <SettingsItem icon={DocumentText} title={t("onboarding_legal_tos")} trailing={t("help_read")} onClick={() => setLegal("tos")} />
            <SettingsItem icon={Lock} title={t("onboarding_legal_privacy")} trailing={t("help_read")} onClick={() => setLegal("privacy")} />
            <SettingsItem icon={Code1} title={t("profile_open_source_licenses")} trailing={t("help_view")} onClick={() => setLicensesOpen(true)} isLast />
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

      <Sheet open={supportOpen} onClose={() => setSupportOpen(false)} title={t("profile_contact_support")} className="max-h-[82dvh] bg-[var(--bg-secondary)]">
        <div className="mx-auto mt-2 h-1 w-[38px] rounded-sm bg-[var(--chatlist-divider)]" />
        <div className="mt-1 flex items-center justify-between border-b border-[var(--appbar-border)] px-4 py-3">
          <p className="text-[17px] font-semibold text-[var(--text-primary)]">{t("profile_contact_support")}</p>
          <button type="button" onClick={() => setSupportOpen(false)} className="indoo-pressable rounded-full p-2 hover:bg-[var(--chatlist-active)]">
            <CloseCircle size={22} color="var(--text-secondary)" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          <p className="text-[13.5px] leading-[1.5] text-[var(--text-secondary)]">
            Write your issue or question below to email <strong className="text-[var(--text-primary)]">{SUPPORT_EMAIL}</strong>.
          </p>
          <textarea
            rows={4}
            value={supportMsg}
            onChange={(e) => setSupportMsg(e.target.value)}
            placeholder="Describe what you need help with..."
            className="w-full rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] p-3 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--primary)]"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                const body = encodeURIComponent(supportMsg.trim());
                window.open(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("IndooChat Web Support")}&body=${body}`, "_blank", "noopener");
                setSupportOpen(false);
              }}
              className="indoo-pressable h-11 flex-1 rounded-full bg-[var(--primary)] px-4 text-[14px] font-semibold text-[var(--on-primary)]"
            >
              Open Email App
            </button>
            <button
              type="button"
              onClick={() => void copySupportEmail()}
              className="indoo-pressable h-11 rounded-full border border-[var(--appbar-border)] px-4 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
            >
              Copy Email
            </button>
          </div>
        </div>
      </Sheet>

      <Sheet open={licensesOpen} onClose={() => setLicensesOpen(false)} title={t("profile_open_source_licenses")} className="max-h-[82dvh] bg-[var(--bg-secondary)]">
        <div className="mx-auto mt-2 h-1 w-[38px] rounded-sm bg-[var(--chatlist-divider)]" />
        <div className="mt-1 flex items-center justify-between border-b border-[var(--appbar-border)] px-4 py-3">
          <p className="text-[17px] font-semibold text-[var(--text-primary)]">{t("profile_open_source_licenses")}</p>
          <button type="button" onClick={() => setLicensesOpen(false)} className="indoo-pressable rounded-full p-2 hover:bg-[var(--chatlist-active)]">
            <CloseCircle size={22} color="var(--text-secondary)" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-5 text-[13.5px]">
          {[
            ["Next.js & React", "MIT License"],
            ["LiveKit Client SDK", "Apache-2.0 License"],
            ["Dexie.js", "Apache-2.0 License"],
            ["Radix UI Primitives", "MIT License"],
            ["Tailwind CSS", "MIT License"],
            ["Lucide & Iconsax Icons", "ISC / MIT License"],
            ["Zustand & Zod", "MIT License"],
          ].map(([pkg, lic]) => (
            <div key={pkg} className="flex items-center justify-between rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3.5 py-2.5">
              <span className="font-semibold text-[var(--text-primary)]">{pkg}</span>
              <span className="text-[12px] text-[var(--text-secondary)]">{lic}</span>
            </div>
          ))}
        </div>
      </Sheet>
    </SettingsScaffold>
  );
}
