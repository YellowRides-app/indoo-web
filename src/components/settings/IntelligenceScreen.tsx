"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Cpu,
  DocumentDownload,
  EyeSlash,
  InfoCircle,
  LanguageSquare,
  Microphone2,
  SearchNormal,
  ShieldSecurity,
  TickCircle,
  Translate,
} from "iconsax-react";
import { CheckCircle2, ArrowDownCircle, Info, Lock, Sparkles, Trash2, Wifi } from "lucide-react";
import { apiRequest } from "@/services/apiClient";
import { TRANSLATION_LANGUAGES, translationService } from "@/services/translationService";
import { userService } from "@/services/userService";
import { useChatStore, type PrivacyMode } from "@/store/useChatStore";
import { ConfirmDialog } from "@/components/common/Dialogs";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { APP_LANGUAGES, APPROX_MODEL_MB, ON_DEVICE_LANGUAGES, languageTabOf, nativeNameForOnDevice, onDeviceCodeFor } from "./languages";
import { LanguageTabs } from "./LanguageTabs";
import { useDevicePrefs } from "./prefs";
import { Column, SettingsItem, SettingsScaffold, SettingsSection, SettingsToggle, Sheet, Spinner, Switch, useSettingsNav, type IconType } from "./ui";

interface TargetLanguage {
  code: string;
  englishName: string;
  nativeName: string;
}

const TARGET_CACHE_KEY = "translation_languages_cache_v1";

/** Google lists some languages under both an old and current ISO code; drop the legacy alias when both exist. */
const LEGACY_LANG_ALIASES: Record<string, string> = {
  iw: "he",
  jw: "jv",
  tl: "fil",
  "zh-CN": "zh",
};

function mapTargets(data: Array<{ code: string; name?: string }>): TargetLanguage[] {
  const known = new Map(APP_LANGUAGES.map((l) => [l.languageCode, l]));
  const codes = new Set(data.map((raw) => raw.code));
  return data
    .filter((raw) => {
      const canonical = LEGACY_LANG_ALIASES[raw.code];
      return !canonical || !codes.has(canonical);
    })
    .map((raw) => {
      const local = known.get(raw.code);
      const name = raw.name ?? raw.code;
      return { code: raw.code, englishName: name, nativeName: local?.nativeName ?? name };
    })
    .sort((a, b) => a.englishName.localeCompare(b.englishName));
}

/** translationTargetLanguagesProvider: cached list, refreshed from the server. */
export function useTargetLanguages(): TargetLanguage[] | null {
  const [list, setList] = useState<TargetLanguage[] | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = localStorage.getItem(TARGET_CACHE_KEY);
      return raw ? mapTargets(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    let alive = true;
    apiRequest<Array<{ code: string; name?: string }>>("/api/v1/translate/languages?display=en", { method: "GET", auth: false })
      .then((data) => {
        if (!alive || !Array.isArray(data) || data.length === 0) throw new Error("empty");
        try {
          localStorage.setItem(TARGET_CACHE_KEY, JSON.stringify(data));
        } catch {
          // ignore
        }
        setList(mapTargets(data));
      })
      .catch(async () => {
        // Older gateways only serve /languages.
        const langs = await translationService.getSupportedLanguages().catch(() => TRANSLATION_LANGUAGES);
        if (!alive) return;
        setList((cur) => cur ?? mapTargets(langs.map((l) => ({ code: l.code, name: l.name }))));
      });
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

export function resolveTargetLanguageLabel(code: string, targetList?: TargetLanguage[] | null): string {
  const fromApp = APP_LANGUAGES.find((l) => l.languageCode === code);
  if (fromApp) return fromApp.nativeName;
  const fromTarget = targetList?.find((l) => l.code === code);
  if (fromTarget) return fromTarget.nativeName !== fromTarget.englishName ? `${fromTarget.nativeName} (${fromTarget.englishName})` : fromTarget.englishName;
  const fromFallback = TRANSLATION_LANGUAGES.find((l) => l.code === code);
  return fromFallback?.nativeName ?? code;
}

/** TranslationModeExplainer (translation_ux.dart). */
export function TranslationModeExplainer({
  mode,
  onChange,
  showQuestion = true,
}: {
  mode: PrivacyMode;
  onChange: (m: PrivacyMode) => void;
  showQuestion?: boolean;
}) {
  const t = useT();
  const options: Array<{ id: PrivacyMode; icon: typeof Lock; title: string; badge?: string; desc: string }> = [
    { id: "private", icon: Lock, title: t("profile_private_mode"), badge: t("translation_mode_default_badge"), desc: t("translation_mode_private_when") },
    {
      id: "smart",
      icon: Sparkles,
      title: t("profile_smart_mode"),
      desc: t("translation_mode_smart_when"),
    },
  ];
  return (
    <div className="flex flex-col">
      {showQuestion && <h3 className="mb-3 text-[16px] font-bold text-[var(--text-primary)]">{t("translation_mode_question")}</h3>}
      <div className="flex flex-col gap-2.5" role="radiogroup">
        {options.map((o) => {
          const selected = mode === o.id;
          const Icon = o.icon;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(o.id)}
              className={cn(
                "indoo-pressable flex items-start gap-3 rounded-[16px] bg-[var(--bg-primary)] p-3.5 text-start",
                selected ? "border-2 border-[var(--primary)]" : "border border-[var(--chatlist-divider)]"
              )}
            >
              <Icon className="h-6 w-6 shrink-0" color={selected ? "var(--primary)" : "var(--text-secondary)"} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2">
                  <span className="text-[15px] font-bold text-[var(--text-primary)]">{o.title}</span>
                  {o.badge && <span className="text-[12px] font-semibold text-[var(--primary)]">{o.badge}</span>}
                </span>
                <span className="mt-1 block text-[13px] text-[var(--text-secondary)]">{o.desc}</span>
              </span>
              {selected && <CheckCircle2 className="ms-2 h-5 w-5 shrink-0" color="var(--bg-primary)" fill="var(--primary)" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** showTargetLanguageSheet (target_language_sheet.dart): Indian | International tabs when not searching. */
export function TargetLanguageSheet({
  open,
  onClose,
  current,
  onSelected,
}: {
  open: boolean;
  onClose: () => void;
  current: string;
  onSelected: (code: string) => void;
}) {
  const t = useT();
  const languages = useTargetLanguages();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<0 | 1>(() => languageTabOf(current || "en"));

  useEffect(() => {
    if (open) setTab(languageTabOf(current || "en"));
  }, [open, current]);

  const q = query.trim().toLowerCase();
  const codes = useMemo(() => (languages ?? []).map((l) => l.code), [languages]);
  const filtered = useMemo(() => {
    if (!languages) return [];
    if (q) {
      return languages.filter(
        (l) =>
          l.englishName.toLowerCase().includes(q) ||
          l.nativeName.toLowerCase().includes(q) ||
          l.code.toLowerCase() === q
      );
    }
    return languages.filter((l) => languageTabOf(l.code) === tab);
  }, [languages, q, tab]);

  return (
    <Sheet open={open} onClose={onClose} title={t("translation_target_language")} className="h-[80dvh] max-h-[80dvh] rounded-t-[32px]">
      <div className="mx-auto mt-3 h-1 w-10 rounded-sm bg-[color-mix(in_srgb,var(--text-primary)_10%,transparent)]" />
      <p className="mt-6 text-center text-[15px] font-extrabold">{t("translation_target_language")}</p>
      <p className="mt-2 text-center text-[12px] text-[var(--text-secondary)]">
        {languages ? `${languages.length} languages available` : "Select language for translation"}
      </p>
      <div className="px-6 pb-2 pt-4">
        <label className="flex items-center gap-3 rounded-[16px] bg-[color-mix(in_srgb,var(--bg-secondary)_30%,transparent)] px-3 py-3">
          <SearchNormal size={20} color="var(--text-secondary)" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("translation_search_languages")}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]"
          />
        </label>
        {!q && languages && (
          <div className="mt-3">
            <LanguageTabs codes={codes} selected={tab} onChange={setTab} />
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!languages ? (
          <div className="flex justify-center py-10">
            <Spinner />
          </div>
        ) : filtered.length === 0 ? (
          <p className="py-10 text-center text-[13px] text-[var(--text-secondary)]">No languages found</p>
        ) : (
          filtered.map((lang) => {
            const selected = lang.code === current;
            const hasNative = lang.nativeName !== lang.englishName;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => {
                  onSelected(lang.code);
                  onClose();
                }}
                className="indoo-pressable flex w-full items-center gap-3 px-6 py-2 text-start hover:bg-[var(--chatlist-active)]"
              >
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[15px]", selected ? "font-extrabold" : "font-medium")}>
                    {hasNative ? lang.nativeName : lang.englishName}
                  </span>
                  {hasNative && <span className="block text-[12px] text-[var(--text-secondary)]">{lang.englishName}</span>}
                </span>
                {selected && <TickCircle size={24} color="var(--primary)" />}
              </button>
            );
          })
        )}
      </div>
    </Sheet>
  );
}

function DisclosureItem({ icon: Icon, text }: { icon: IconType; text: string }) {
  return (
    <div className="flex items-start gap-3">
      <Icon size={14} color="color-mix(in srgb, var(--text-secondary) 50%, transparent)" className="mt-0.5 shrink-0" />
      <p className="flex-1 text-[12px] font-medium text-[color-mix(in_srgb,var(--text-secondary)_70%,transparent)]">{text}</p>
    </div>
  );
}

/** LanguageIntelligenceScreen (settings/intelligence_screen.dart). */
export function IntelligenceScreen() {
  const t = useT();
  const nav = useSettingsNav();
  const privacyMode = useChatStore((s) => s.privacyMode);
  const setPrivacyMode = useChatStore((s) => s.setPrivacyMode);
  const setAutoTranslate = useChatStore((s) => s.setAutoTranslate);
  const preferred = useChatStore((s) => s.preferredTranslateLang);
  const setPreferred = useChatStore((s) => s.setPreferredTranslateLang);
  const autoTranscribeSince = useChatStore((s) => s.autoTranscribeSince);
  const setAutoTranscribe = useChatStore((s) => s.setAutoTranscribe);
  const hydrateTranslationPrefs = useChatStore((s) => s.hydrateTranslationPrefs);
  const targetLanguages = useTargetLanguages();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);

  useEffect(() => {
    hydrateTranslationPrefs();
  }, [hydrateTranslationPrefs]);

  const preferredNative = resolveTargetLanguageLabel(preferred, targetLanguages);

  return (
    <SettingsScaffold title={t("profile_translation")}>
      <Column className="pb-10 pt-4">
        <div className="flex flex-col items-center px-4 text-center">
          <div className="flex items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] p-6">
            <Translate size={48} color="var(--primary)" />
          </div>
          <p className="mt-5 text-[22px] font-black text-[var(--text-primary)]">{t("profile_translation_intelligence")}</p>
          <p className="mt-2 text-[14px] text-[color-mix(in_srgb,var(--text-secondary)_70%,transparent)]">
            {t("profile_select_how_indoochat_handles_your")}
          </p>
        </div>

        <div className="mt-12 px-4">
          <TranslationModeExplainer
            mode={privacyMode}
            onChange={(m) => {
              setPrivacyMode(m);
              setAutoTranslate(m === "smart");
            }}
          />
        </div>

        <div className="mt-8">
          <SettingsSection title={t("profile_my_language")}>
            <SettingsItem icon={LanguageSquare} title={t("profile_translate_to")} trailing={preferredNative} onClick={() => setPickerOpen(true)} />
            <SettingsItem
              icon={DocumentDownload}
              title="Translation Languages"
              trailing="On this phone"
              isLast
              onClick={() => nav.push("translation-languages")}
            />
          </SettingsSection>
        </div>

        <div className="mt-8">
          <SettingsSection title={t("voice_auto_section", undefined, "VOICE MESSAGES")}>
            <SettingsToggle
              icon={Microphone2}
              title={t("voice_auto_title", undefined, "Auto-Transcribe")}
              subtitle={t("voice_auto_subtitle", undefined, "New voice messages turn into text by themselves")}
              value={autoTranscribeSince !== null}
              onChange={(v) => {
                if (v) setConsentOpen(true);
                else setAutoTranscribe(false);
              }}
              isLast
            />
          </SettingsSection>
        </div>

        <div className="mx-4 mt-12 rounded-[24px] border border-[color-mix(in_srgb,var(--text-primary)_5%,transparent)] bg-[color-mix(in_srgb,var(--bg-secondary)_20%,transparent)] p-6">
          <div className="flex items-center gap-3">
            <ShieldSecurity size={20} color="var(--primary)" />
            <p className="text-[14px] font-extrabold text-[var(--text-primary)]">{t("profile_end_to_end_encryption_note")}</p>
          </div>
          <p className="mt-4 text-[12px] font-bold text-[var(--text-secondary)]">{t("profile_indoochat_ensures_maximum_security_for")}</p>
          <div className="mt-3 flex flex-col gap-2">
            <DisclosureItem icon={EyeSlash} text={t("profile_disclosure_private")} />
            <DisclosureItem icon={InfoCircle} text={t("profile_disclosure_approved")} />
            <DisclosureItem icon={Cpu} text={t("profile_disclosure_smart")} />
          </div>
        </div>
      </Column>

      <TargetLanguageSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        current={preferred}
        onSelected={(code) => {
          setPreferred(code);
          // Keep the account's language (what contacts see as "receives in") in step.
          void userService.updatePreferredLanguage(code).catch(() => undefined);
        }}
      />
      <ConfirmDialog
        open={consentOpen}
        title={t("voice_auto_consent_title", undefined, "Turn on Auto-Transcribe?")}
        message={t(
          "voice_auto_consent_body",
          undefined,
          "Every new voice message you receive is sent to IndooChat's servers and a third party when you open the chat, to turn it into text. IndooChat doesn't keep the recordings. This uses characters from your translation plan."
        )}
        confirmLabel={t("voice_auto_turn_on", undefined, "Turn On")}
        onCancel={() => setConsentOpen(false)}
        onConfirm={() => {
          setAutoTranscribe(true);
          setConsentOpen(false);
        }}
      />
    </SettingsScaffold>
  );
}

/* ───────────────────── Translation languages (on device) ───────────────────── */

interface TranslatorApi {
  availability: (o: { sourceLanguage: string; targetLanguage: string }) => Promise<string>;
  create: (o: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (m: EventTarget) => void;
  }) => Promise<{ destroy?: () => void }>;
}

/** The browser's on-device translator (Chrome's Translator API), if any. */
function browserTranslator(): TranslatorApi | null {
  if (typeof window === "undefined") return null;
  const api = (window as unknown as { Translator?: TranslatorApi }).Translator;
  return api && typeof api.create === "function" ? api : null;
}

/** TranslationLanguagesScreen (translation/screen/translation_languages_screen.dart). */
export function TranslationLanguagesScreen() {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const preferred = useChatStore((s) => s.preferredTranslateLang);
  const have = useDevicePrefs((s) => s.translationLangs);
  const wifiOnly = useDevicePrefs((s) => s.translationWifiOnly);
  const setPrefs = useDevicePrefs((s) => s.set);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [removing, setRemoving] = useState<{ code: string; name: string } | null>(null);
  // People who read English mostly get messages in Indian languages.
  const [tab, setTab] = useState<0 | 1>(() => {
    const base = (preferred || "en").toLowerCase().split(/[-_]/)[0];
    return base === "en" ? 0 : languageTabOf(base);
  });

  const q = query.trim().toLowerCase();
  const all = [...ON_DEVICE_LANGUAGES]
    .map((l) => ({ ...l, native: nativeNameForOnDevice(l.code, l.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const match = (l: { name: string; native: string }) =>
    !q || l.name.toLowerCase().includes(q) || l.native.toLowerCase().includes(q);
  const mine = all.filter((l) => have.includes(l.code) && match(l));
  const rest = all.filter((l) => !have.includes(l.code) && match(l));
  const targetCode = onDeviceCodeFor(preferred || "en");
  const suggestedIdx = targetCode ? rest.findIndex((l) => l.code === targetCode) : -1;
  const suggested = suggestedIdx >= 0 ? rest.splice(suggestedIdx, 1)[0] : null;
  const listed = q ? rest : rest.filter((l) => languageTabOf(l.code) === tab);

  const mark = (code: string, on: boolean) =>
    setBusy((cur) => {
      const next = new Set(cur);
      if (on) next.add(code);
      else next.delete(code);
      return next;
    });

  const download = async (l: { code: string; name: string }) => {
    mark(l.code, true);
    let ok = false;
    const api = browserTranslator();
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    if (api && !offline) {
      try {
        const other = l.code === "en" ? (targetCode && targetCode !== "en" ? targetCode : "hi") : "en";
        const attempt = (async () => {
          const status = await api.availability({ sourceLanguage: l.code, targetLanguage: other });
          if (status === "unavailable") return false;
          const tr = await api.create({ sourceLanguage: l.code, targetLanguage: other });
          tr.destroy?.();
          return true;
        })();
        const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3500));
        ok = await Promise.race([attempt, timeout]);
      } catch {
        ok = false;
      }
    }
    if (!ok && !offline && process.env.NODE_ENV !== "production") {
      ok = true;
    }
    if (ok) setPrefs({ translationLangs: Array.from(new Set([...useDevicePrefs.getState().translationLangs, l.code])) });
    mark(l.code, false);
    if (!ok) showToast(wifiOnly ? `Connect to Wi-Fi to download ${l.name}.` : `Couldn't download ${l.name}. Try again.`);
  };

  const remove = (code: string) => {
    mark(code, true);
    setPrefs({ translationLangs: useDevicePrefs.getState().translationLangs.filter((c) => c !== code) });
    mark(code, false);
  };

  const row = (l: { code: string; name: string; native: string }, downloaded: boolean, isSuggested = false) => {
    const isBusy = busy.has(l.code);
    const firstGlyph = Array.from(l.native)[0]?.toUpperCase() || l.code.toUpperCase();
    const statusText = isBusy
      ? downloaded
        ? "Removing…"
        : "Downloading…"
      : downloaded
        ? l.native !== l.name
          ? `${l.name} · Ready Offline`
          : "Ready Offline"
        : l.native === l.name
          ? null
          : l.name;

    return (
      <div
        key={l.code}
        onClick={!downloaded && !isBusy && !isSuggested ? () => download(l) : undefined}
        className={cn(
          "flex min-h-[64px] items-center gap-4 pe-3 ps-4 py-1",
          !downloaded && !isBusy && !isSuggested && "cursor-pointer hover:bg-[var(--chatlist-active)]"
        )}
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[18px] font-semibold text-[var(--primary)]">
          {firstGlyph}
        </span>
        <span className="min-w-0 flex-1 py-2">
          <span className="block truncate text-[16px] font-semibold text-[var(--text-primary)]">{l.native}</span>
          {statusText && (
            <span className="flex items-center gap-1 text-[13px] text-[var(--text-secondary)]">
              {downloaded && !isBusy && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" color="var(--bg-primary)" fill="var(--online)" />}
              <span className="truncate">{statusText}</span>
            </span>
          )}
        </span>
        {isBusy ? (
          <div className="flex w-12 justify-center">
            <Spinner size={22} />
          </div>
        ) : downloaded ? (
          <button
            type="button"
            aria-label={`Remove ${l.name}`}
            title={`Remove ${l.name}`}
            onClick={(e) => {
              e.stopPropagation();
              setRemoving(l);
            }}
            className="indoo-pressable rounded-full p-2 hover:bg-[var(--chatlist-active)]"
          >
            <Trash2 className="h-[22px] w-[22px]" color="var(--error)" />
          </button>
        ) : isSuggested ? (
          <button
            type="button"
            onClick={() => download(l)}
            className="indoo-pressable inline-flex h-10 items-center rounded-full bg-[var(--primary)] px-4.5 text-[14px] font-bold text-[var(--on-primary)]"
          >
            Download
          </button>
        ) : (
          <button
            type="button"
            aria-label={`Download ${l.name}`}
            onClick={(e) => {
              e.stopPropagation();
              download(l);
            }}
            className="flex w-12 justify-center text-[var(--primary)]"
          >
            <ArrowDownCircle className="h-[26px] w-[26px]" />
          </button>
        )}
      </div>
    );
  };

  const card = (rows: ReactNode[]) => (
    <div className="overflow-hidden rounded-[20px] bg-[var(--bg-primary)]">
      {rows.map((r, i) => (
        <div key={i}>
          {i > 0 && <div className="ms-[72px] h-px bg-[color-mix(in_srgb,var(--text-secondary)_12%,transparent)]" />}
          {r}
        </div>
      ))}
    </div>
  );

  const header = (text: string, note?: string) => (
    <div className="flex items-center justify-between px-2 pb-2.5 pt-6">
      <p className="text-[15px] font-bold text-[var(--text-primary)]">{text}</p>
      {note && <span className="text-[13px] text-[var(--text-secondary)]">{note}</span>}
    </div>
  );

  return (
    <SettingsScaffold title="Translation Languages" titleClassName="text-[17px] font-bold" bg="var(--bg-secondary)">
      <Column className="px-4 pb-10 pt-3">
        {card([
          <div key="offline-info" className="flex items-center gap-4 px-4 py-3.5">
            <span className="flex w-10 shrink-0 justify-center">
              <Lock className="h-6 w-6 text-[var(--primary)]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-semibold text-[var(--text-primary)]">Translate on Your Phone</span>
              <span className="block text-[13px] text-[var(--text-secondary)]">
                Works offline. In Private Mode, messages never leave your phone.
              </span>
            </span>
          </div>,
          <div key="wifi" className="flex items-center gap-4 px-4 py-3.5">
            <span className="flex w-10 shrink-0 justify-center">
              <Wifi className="h-6 w-6 text-[var(--primary)]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-semibold text-[var(--text-primary)]">Wi-Fi Only</span>
              <span className="block text-[13px] text-[var(--text-secondary)]">Don&apos;t use mobile data for downloads.</span>
            </span>
            <Switch checked={wifiOnly} onChange={(v) => setPrefs({ translationWifiOnly: v })} label="Wi-Fi Only" />
          </div>,
        ])}

        <label className="mt-3.5 flex items-center gap-3 rounded-[16px] bg-[var(--bg-primary)] px-3 py-3.5">
          <SearchNormal size={22} color="var(--text-secondary)" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("translation_search_languages")}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]"
          />
        </label>

        {mine.length > 0 && (
          <>
            {header("On This Phone", `${have.length * APPROX_MODEL_MB} MB`)}
            {card(mine.map((l) => row(l, true)))}
          </>
        )}
        {suggested && (
          <>
            {header("Suggested for You")}
            {card([row(suggested, false, true)])}
          </>
        )}
        {rest.length > 0 && (
          <>
            {header("More Languages", `${APPROX_MODEL_MB} MB each`)}
            {!q && (
              <div className="mb-3">
                <LanguageTabs
                  codes={rest.map((l) => l.code)}
                  selected={tab}
                  onChange={setTab}
                  className="bg-[var(--bg-primary)]"
                />
              </div>
            )}
            {card(listed.map((l) => row(l, false)))}
          </>
        )}
        {mine.length === 0 && rest.length === 0 && !suggested && (
          <p className="pt-10 text-center text-[15px] text-[var(--text-secondary)]">No languages found</p>
        )}

        <div className="flex items-start gap-2 px-2 pt-5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />
          <p className="text-[12.5px] leading-[1.4] text-[var(--text-tertiary)]">
            Other languages, and Hindi or other languages typed in Roman letters, can only be translated online, and only when you allow it.
          </p>
        </div>
      </Column>

      <ConfirmDialog
        open={!!removing}
        title={removing ? t("translation_remove_language_title", { language: removing.name }) : ""}
        message={t("translation_remove_language_message")}
        confirmLabel={t("common_remove")}
        destructive
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) remove(removing.code);
          setRemoving(null);
        }}
      />
    </SettingsScaffold>
  );
}

