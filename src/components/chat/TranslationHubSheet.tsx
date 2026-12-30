"use client";

import { useState } from "react";
import { ChevronRight, Globe, Info, Languages, Settings2, X } from "lucide-react";
import { TRANSLATION_LANGUAGES, translationService } from "@/services/translationService";
import { useChatStore } from "@/store/useChatStore";
import { resolveTargetLanguageLabel, TargetLanguageSheet, TranslationModeExplainer, useTargetLanguages } from "@/components/settings/IntelligenceScreen";
import { AppDialog, DialogActions, DialogButton } from "@/components/common/Dialogs";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Quick Translation Hub + Interactive 3-Step Guide (translation_hub.dart & translation_guide_screen.dart). */
export function TranslationHubSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const preferredLang = useChatStore((s) => s.preferredTranslateLang);
  const setPreferredTranslateLang = useChatStore((s) => s.setPreferredTranslateLang);
  const privacyMode = useChatStore((s) => s.privacyMode);
  const setPrivacyMode = useChatStore((s) => s.setPrivacyMode);
  const openSettingsDrawer = useChatStore((s) => s.openSettingsDrawer);

  const [langPickerOpen, setLangPickerOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideStep, setGuideStep] = useState<1 | 2 | 3>(1);
  const [sampleTranslated, setSampleTranslated] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [translatingSample, setTranslatingSample] = useState(false);
  const targetLanguages = useTargetLanguages();

  const currentLangLabel = resolveTargetLanguageLabel(preferredLang, targetLanguages) || preferredLang.toUpperCase();

  const trySampleTranslate = async () => {
    if (translatingSample) return;
    setTranslatingSample(true);
    try {
      const target = preferredLang === "es" ? "en" : preferredLang;
      const res = await translationService.translate("¿Cómo estás?", "es", target);
      setSampleTranslated(res.translatedText || "How are you?");
    } catch {
      setSampleTranslated("How are you?");
    } finally {
      setTranslatingSample(false);
      setShowOriginal(false);
      setGuideStep(2);
    }
  };

  return (
    <>
      <AppDialog open={open} onOpenChange={(o) => !o && onClose()} title={t("translation_hub_title")}>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{t("translation_hub_subtitle")}</p>
        <div className="mt-4 space-y-4">
          <button
            type="button"
            onClick={() => setLangPickerOpen(true)}
            className="flex w-full items-center gap-3 rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3.5 py-3 text-start hover:bg-[var(--chatlist-active)]"
          >
            <Languages className="h-5 w-5 text-[var(--primary)]" />
            <span className="flex-1 text-[14.5px] font-semibold text-[var(--text-primary)]">{t("profile_translate_to")}</span>
            <span className="text-[13px] font-bold text-[var(--primary)]">{currentLangLabel}</span>
            <ChevronRight className="h-4 w-4 text-[var(--text-tertiary)]" />
          </button>

          <div>
            <p className="mb-2 text-[12px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              {t("translation_mode_question")}
            </p>
            <TranslationModeExplainer mode={privacyMode} onChange={setPrivacyMode} showQuestion={false} />
          </div>

          <div className="overflow-hidden rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-primary)]">
            <button
              type="button"
              onClick={() => {
                setGuideStep(1);
                setSampleTranslated(null);
                setShowOriginal(false);
                setGuideOpen(true);
              }}
              className="flex w-full items-center gap-3 px-3.5 py-3 text-start hover:bg-[var(--chatlist-active)]"
            >
              <Info className="h-4 w-4 text-[var(--primary)]" />
              <span className="flex-1 text-[14px] font-medium">{t("translation_how_it_works")}</span>
              <ChevronRight className="h-4 w-4 text-[var(--text-tertiary)]" />
            </button>
            <div className="ms-10 h-px bg-[var(--appbar-border)]" />
            <button
              type="button"
              onClick={() => {
                onClose();
                openSettingsDrawer("intelligence");
              }}
              className="flex w-full items-center gap-3 px-3.5 py-3 text-start hover:bg-[var(--chatlist-active)]"
            >
              <Settings2 className="h-4 w-4 text-[var(--text-secondary)]" />
              <span className="flex-1 text-[14px] font-medium">{t("profile_translation_settings")}</span>
              <ChevronRight className="h-4 w-4 text-[var(--text-tertiary)]" />
            </button>
          </div>
        </div>
        <DialogActions>
          <DialogButton variant="primary" onClick={onClose}>
            {t("translation_guide_done")}
          </DialogButton>
        </DialogActions>
      </AppDialog>

      <TargetLanguageSheet
        open={langPickerOpen}
        onClose={() => setLangPickerOpen(false)}
        current={preferredLang}
        onSelected={setPreferredTranslateLang}
      />

      {/* Interactive 3-Step Translation Guide (translation_guide_screen.dart) */}
      <AppDialog
        open={guideOpen}
        onOpenChange={(o) => !o && setGuideOpen(false)}
        title={t("translation_how_it_works")}
      >
        <div className="mt-2 flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
          <span>{t("translation_guide_step", { current: String(guideStep), total: "3" })}</span>
          <button type="button" onClick={() => setGuideOpen(false)} className="text-[var(--primary)] hover:underline">
            {t("translation_guide_skip")}
          </button>
        </div>

        <div className="mt-3 rounded-[18px] bg-[var(--bg-primary)] p-4">
          {guideStep === 1 && (
            <div className="space-y-3">
              <p className="text-[16px] font-bold text-[var(--text-primary)]">{t("translation_guide_intro_title")}</p>
              <p className="text-[13px] text-[var(--text-secondary)]">{t("translation_guide_intro_body")}</p>
              <div className="bubble in max-w-[260px] text-[14px]">
                <p>¿Cómo estás?</p>
              </div>
              <button
                type="button"
                disabled={translatingSample}
                onClick={() => void trySampleTranslate()}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border border-[var(--pill-border)] bg-[var(--pill-bg)] px-3.5 py-1.5 text-[12.5px] font-bold text-[var(--pill-text)]"
                )}
              >
                <Globe className="h-3.5 w-3.5" />
                {translatingSample ? t("common_loading") : t("chat_translate")}
              </button>
            </div>
          )}

          {guideStep === 2 && (
            <div className="space-y-3">
              <p className="text-[16px] font-bold text-[var(--text-primary)]">{t("translation_guide_tap_title")}</p>
              <p className="text-[13px] text-[var(--text-secondary)]">{t("translation_guide_tap_body")}</p>
              <div className="bubble in max-w-[260px] text-[14px]">
                <p>{showOriginal ? "¿Cómo estás?" : sampleTranslated || "How are you?"}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowOriginal((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--appbar-border)] px-3 py-1 text-[12px] font-semibold text-[var(--text-link)]"
              >
                <X className="hidden h-3 w-3" />
                {showOriginal
                  ? t("translation_pill_show_translation", undefined, "Show Translation")
                  : t("translation_pill_show_original", undefined, "Show Original")}
              </button>
            </div>
          )}

          {guideStep === 3 && (
            <div className="space-y-3">
              <p className="text-[16px] font-bold text-[var(--text-primary)]">{t("translation_guide_setup_title")}</p>
              <p className="text-[13px] text-[var(--text-secondary)]">{t("translation_guide_setup_body")}</p>
              <button
                type="button"
                onClick={() => setLangPickerOpen(true)}
                className="flex w-full items-center justify-between rounded-[14px] border border-[var(--appbar-border)] px-3.5 py-2.5 text-[14px] font-semibold"
              >
                <span>{t("profile_translate_to")}</span>
                <span className="text-[var(--primary)]">{currentLangLabel}</span>
              </button>
            </div>
          )}
        </div>

        <DialogActions>
          {guideStep > 1 && (
            <DialogButton onClick={() => setGuideStep((s) => (s === 3 ? 2 : 1))}>{t("common_back", undefined, "Back")}</DialogButton>
          )}
          <DialogButton
            variant="primary"
            onClick={() => {
              if (guideStep === 1) void trySampleTranslate();
              else if (guideStep === 2) setGuideStep(3);
              else setGuideOpen(false);
            }}
          >
            {guideStep === 3 ? t("translation_guide_done") : t("translation_guide_next")}
          </DialogButton>
        </DialogActions>
      </AppDialog>
    </>
  );
}
