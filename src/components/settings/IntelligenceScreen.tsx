"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Cpu,
  DocumentDownload,
  EyeSlash,
  InfoCircle,
  LanguageSquare,
  SearchNormal,
  ShieldSecurity,
  TickCircle,
  Translate,
} from "iconsax-react";
import { CheckCircle2, Download, Info, Lock, Sparkles, Trash2, Wifi } from "lucide-react";
import { apiRequest } from "@/services/apiClient";
import { TRANSLATION_LANGUAGES, translationService } from "@/services/translationService";
import { userService } from "@/services/userService";
import { useChatStore, type PrivacyMode } from "@/store/useChatStore";
import { ConfirmDialog } from "@/components/common/Dialogs";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { APP_LANGUAGES, APPROX_MODEL_MB, ON_DEVICE_LANGUAGES, onDeviceCodeFor } from "./languages";
import { useDevicePrefs } from "./prefs";
import { Column, SettingsItem, SettingsScaffold, SettingsSection, Sheet, Spinner, Switch, useSettingsNav, type IconType } from "./ui";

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
function useTargetLanguages(): TargetLanguage[] | null {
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
    apiRequest<Array<{ code: string; name?: string }>>("/api/v1/translate/languages?display=en", { method: "GET" })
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

/** showTargetLanguageSheet (target_language_sheet.dart). */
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
  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      !languages
        ? []
        : !q
          ? languages
          : languages.filter((l) => l.englishName.toLowerCase().includes(q) || l.nativeName.toLowerCase().includes(q) || l.code.toLowerCase() === q),
    [languages, q]
  );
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
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!languages ? (
          <div className="flex justify-center py-10">
            <Spinner />
          </div>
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
  const hydrateTranslationPrefs = useChatStore((s) => s.hydrateTranslationPrefs);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    hydrateTranslationPrefs();
  }, [hydrateTranslationPrefs]);

  const preferredNative =
    APP_LANGUAGES.find((l) => l.languageCode === preferred)?.nativeName ??
    TRANSLATION_LANGUAGES.find((l) => l.code === preferred)?.nativeName ??
    preferred;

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

  const q = query.trim().toLowerCase();
  const all = [...ON_DEVICE_LANGUAGES].sort((a, b) => a.name.localeCompare(b.name));
  const match = (l: { name: string }) => !q || l.name.toLowerCase().includes(q);
  const mine = all.filter((l) => have.includes(l.code) && match(l));
  const rest = all.filter((l) => !have.includes(l.code) && match(l));
  const targetCode = onDeviceCodeFor(preferred || "en");
  const suggestedIdx = targetCode ? rest.findIndex((l) => l.code === targetCode) : -1;
  const suggested = suggestedIdx >= 0 ? rest.splice(suggestedIdx, 1)[0] : null;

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

  const row = (l: { code: string; name: string }, downloaded: boolean) => {
    const isBusy = busy.has(l.code);
    return (
      <div key={l.code} className="flex items-center gap-4 py-1 pe-3 ps-4">
        <span
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] text-[13px] font-extrabold",
            downloaded
              ? "bg-[color-mix(in_srgb,var(--online)_12%,transparent)] text-[var(--online)]"
              : "bg-[color-mix(in_srgb,var(--primary)_8%,transparent)] text-[var(--primary)]"
          )}
        >
          {l.code.toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 py-2">
          <span className="block text-[16px] font-semibold text-[var(--text-primary)]">{l.name}</span>
          <span className="flex items-center gap-1 text-[13px] text-[var(--text-secondary)]">
            {downloaded && <CheckCircle2 className="h-3.5 w-3.5" color="var(--bg-primary)" fill="var(--online)" />}
            {isBusy ? (downloaded ? "Removing…" : "Downloading…") : downloaded ? "Ready Offline" : `${APPROX_MODEL_MB} MB`}
          </span>
        </span>
        {isBusy ? (
          <Spinner size={22} />
        ) : downloaded ? (
          <button
            type="button"
            aria-label={`Remove ${l.name}`}
            title={`Remove ${l.name}`}
            onClick={() => setRemoving(l)}
            className="indoo-pressable rounded-full p-2 hover:bg-[var(--chatlist-active)]"
          >
            <Trash2 className="h-5 w-5" color="var(--error)" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => download(l)}
            className="indoo-pressable inline-flex h-9 items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] px-3.5 text-[14px] font-bold text-[var(--primary)]"
          >
            <Download className="h-[18px] w-[18px]" />
            Get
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

  const header = (text: string) => (
    <p className="px-2 pb-2.5 pt-6 text-[12px] font-bold uppercase tracking-[0.8px] text-[var(--text-secondary)]">{text}</p>
  );

  return (
    <SettingsScaffold title="Translation Languages" titleClassName="text-[17px] font-bold" bg="var(--bg-secondary)">
      <Column className="px-4 pb-10 pt-1">
        <div
          className="rounded-[24px] p-5 shadow-[0_10px_24px_color-mix(in_srgb,var(--primary)_25%,transparent)]"
          style={{ background: "linear-gradient(135deg, var(--primary), color-mix(in srgb, var(--primary) 75%, transparent))" }}
        >
          <div className="flex items-center">
            <span className="rounded-[14px] bg-white/20 p-2.5">
              <Lock className="h-[22px] w-[22px] text-white" />
            </span>
            <span className="ms-auto rounded-[20px] bg-white/20 px-3 py-1.5 text-[12.5px] font-semibold text-white">
              {`${have.length} on phone · ~${have.length * APPROX_MODEL_MB} MB`}
            </span>
          </div>
          <p className="mt-4 text-[20px] font-bold text-white">Translate on Your Phone</p>
          <p className="mt-1.5 text-[13.5px] leading-[1.4] text-white/90">
            {`Messages never leave your phone and stay end-to-end encrypted. Each language is about ${APPROX_MODEL_MB} MB.`}
          </p>
        </div>

        <div className="mt-4">
          {card([
            <div key="wifi" className="flex items-center gap-4 px-4 py-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)]">
                <Wifi className="h-[22px] w-[22px] text-[var(--primary)]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-[var(--text-primary)]">Download on Wi-Fi Only</span>
                <span className="block text-[13px] text-[var(--text-secondary)]">Save mobile data</span>
              </span>
              <Switch checked={wifiOnly} onChange={(v) => setPrefs({ translationWifiOnly: v })} label="Download on Wi-Fi Only" />
            </div>,
          ])}
        </div>

        <label className="mt-4 flex items-center gap-3 rounded-[16px] bg-[var(--bg-primary)] px-3 py-3.5">
          <SearchNormal size={22} color="var(--text-secondary)" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("translation_search_languages")}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]"
          />
        </label>

        {suggested && (
          <>
            {header("Suggested for You")}
            {card([row(suggested, false)])}
          </>
        )}
        {mine.length > 0 && (
          <>
            {header(`On this phone · ${mine.length}`)}
            {card(mine.map((l) => row(l, true)))}
          </>
        )}
        {rest.length > 0 && (
          <>
            {header("Available to Download")}
            {card(rest.map((l) => row(l, false)))}
          </>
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

