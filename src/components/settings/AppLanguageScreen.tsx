"use client";

import { useEffect, useState } from "react";
import { SearchNormal1 } from "iconsax-react";
import { Check } from "lucide-react";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { APP_LANGUAGES, languageTabOf } from "./languages";
import { LanguageTabs } from "./LanguageTabs";
import { useDevicePrefs } from "./prefs";
import { SettingsScaffold } from "./ui";

/** LanguageSettingsScreen (profile/screen/language_settings_screen.dart). */
export function AppLanguageScreen() {
  const t = useT();
  const appLang = useChatStore((s) => s.appLang);
  const setAppLang = useChatStore((s) => s.setAppLang);
  const country = useDevicePrefs((s) => s.appLangCountry);
  const setPrefs = useDevicePrefs((s) => s.set);
  const hydrate = useDevicePrefs((s) => s.hydrate);
  const [query, setQuery] = useState("");
  const code = (appLang || "en").split(/[-_]/)[0];
  const [tab, setTab] = useState<0 | 1>(() => languageTabOf(code));

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const q = query.trim().toLowerCase();
  const filtered = APP_LANGUAGES.filter((l) =>
    q
      ? l.englishName.toLowerCase().includes(q) || l.nativeName.toLowerCase().includes(q) || l.languageCode.toLowerCase().includes(q)
      : languageTabOf(l.languageCode) === tab
  );
  // Same language listed for two countries (pt, zh): the saved country decides.
  const isSelected = (l: (typeof APP_LANGUAGES)[number]) => {
    if (l.languageCode !== code) return false;
    const siblings = APP_LANGUAGES.filter((x) => x.languageCode === code);
    if (siblings.length === 1) return true;
    return (country ?? siblings[0].countryCode) === l.countryCode;
  };

  return (
    <SettingsScaffold title={t("onboarding_app_language")} centerTitle={false} titleClassName="text-[18px] font-bold">
      <div className="mx-auto flex w-full max-w-[720px] flex-col">
        <div className="px-4 py-2">
          <label className="flex h-10 items-center gap-3 rounded-[12px] bg-[var(--input-field-bg)] px-4">
            <SearchNormal1 size={20} color="var(--text-secondary)" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("onboarding_search_languages_hint")}
              className="min-w-0 flex-1 bg-transparent text-[16px] text-[var(--text-primary)] outline-none placeholder:text-[var(--input-placeholder,var(--text-tertiary))]"
            />
          </label>
        </div>
        {!q && (
          <div className="px-4 py-1">
            <LanguageTabs codes={APP_LANGUAGES.map((l) => l.languageCode)} selected={tab} onChange={setTab} />
          </div>
        )}
        <div className="py-2">
          {filtered.map((lang, i) => {
            const selected = isSelected(lang);
            return (
              <div key={`${lang.languageCode}-${lang.countryCode}`}>
                {i > 0 && <div className="ms-16 h-px bg-[color-mix(in_srgb,var(--chatlist-divider)_30%,transparent)]" />}
                <button
                  type="button"
                  onClick={async () => {
                    setPrefs({ appLangCountry: lang.countryCode ?? null });
                    await setAppLang(lang.languageCode);
                  }}
                  className={cn(
                    "indoo-pressable flex w-full items-center gap-4 px-4 py-4 text-start hover:bg-[var(--chatlist-active)]",
                    selected && "bg-[color-mix(in_srgb,var(--primary)_5%,transparent)]"
                  )}
                >
                  <span
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[22px]",
                      selected ? "bg-[color-mix(in_srgb,var(--primary)_10%,transparent)]" : "bg-[var(--bg-secondary)]"
                    )}
                  >
                    {lang.flag}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-[15px]", selected ? "font-bold text-[var(--primary)]" : "font-semibold text-[var(--text-primary)]")}>
                      {lang.nativeName}
                    </span>
                    <span className="mt-0.5 block text-[12px] font-medium tracking-[0.5px] text-[color-mix(in_srgb,var(--text-secondary)_60%,transparent)]">
                      {lang.englishName.toUpperCase()}
                    </span>
                  </span>
                  {selected && (
                    <span className="rounded-full bg-[var(--primary)] p-1">
                      <Check className="h-3.5 w-3.5 text-white" strokeWidth={3} />
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </SettingsScaffold>
  );
}
