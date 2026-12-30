import { apiRequest, GATEWAY_BASE_URL } from "@/services/apiClient";
import APP_EN_STRINGS from "@/lib/strings_en.json";
// Web-only keys (no phone equivalent); regenerate from the t("web_…", …, fallback) calls.
import WEB_EN_STRINGS from "@/lib/strings_web_en.json";

export interface AppLocaleItem {
  code: string;
  name: string;
  nativeName: string;
  isRtl?: boolean;
}

export const RTL_LOCALES = new Set(["ar", "he", "ur"]);

export const APP_LOCALES: AppLocaleItem[] = [
  { code: "en", name: "English", nativeName: "English" },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी" },
  { code: "ur", name: "Urdu", nativeName: "اردو", isRtl: true },
  { code: "ar", name: "Arabic", nativeName: "العربية", isRtl: true },
  { code: "he", name: "Hebrew", nativeName: "עברית", isRtl: true },
  { code: "ta", name: "Tamil", nativeName: "தமிழ்" },
  { code: "te", name: "Telugu", nativeName: "తెలుగు" },
  { code: "bn", name: "Bengali", nativeName: "বাংলা" },
  { code: "mr", name: "Marathi", nativeName: "मराठी" },
  { code: "gu", name: "Gujarati", nativeName: "ગુજરાતી" },
  { code: "kn", name: "Kannada", nativeName: "ಕನ್ನಡ" },
  { code: "ml", name: "Malayalam", nativeName: "മലയാളം" },
  { code: "pa", name: "Punjabi", nativeName: "ਪੰਜਾਬੀ" },
  { code: "or", name: "Odia", nativeName: "ଓଡ଼ିଆ" },
  { code: "as", name: "Assamese", nativeName: "অসমীয়া" },
  { code: "es", name: "Spanish", nativeName: "Español" },
  { code: "fr", name: "French", nativeName: "Français" },
  { code: "de", name: "German", nativeName: "Deutsch" },
  { code: "pt", name: "Portuguese", nativeName: "Português" },
  { code: "ru", name: "Russian", nativeName: "Русский" },
  { code: "ja", name: "Japanese", nativeName: "日本語" },
  { code: "ko", name: "Korean", nativeName: "한국어" },
  { code: "zh-Hans", name: "Chinese (Simplified)", nativeName: "简体中文" },
  { code: "zh-Hant", name: "Chinese (Traditional)", nativeName: "繁體中文" },
  { code: "id", name: "Indonesian", nativeName: "Bahasa Indonesia" },
  { code: "ms", name: "Malay", nativeName: "Bahasa Melayu" },
  { code: "th", name: "Thai", nativeName: "ไทย" },
  { code: "vi", name: "Vietnamese", nativeName: "Tiếng Việt" },
  { code: "tr", name: "Turkish", nativeName: "Türkçe" },
  { code: "it", name: "Italian", nativeName: "Italiano" },
  { code: "nl", name: "Dutch", nativeName: "Nederlands" },
  { code: "pl", name: "Polish", nativeName: "Polski" },
  { code: "uk", name: "Ukrainian", nativeName: "Українська" },
  { code: "cs", name: "Czech", nativeName: "Čeština" },
  { code: "el", name: "Greek", nativeName: "Ελληνικά" },
  { code: "hu", name: "Hungarian", nativeName: "Magyar" },
  { code: "ro", name: "Romanian", nativeName: "Română" },
  { code: "fil", name: "Filipino", nativeName: "Filipino" },
  { code: "sw", name: "Swahili", nativeName: "Kiswahili" },
  { code: "af", name: "Afrikaans", nativeName: "Afrikaans" },
  { code: "zu", name: "Zulu", nativeName: "isiZulu" },
];

// Web-only fallbacks; the phone app's app_en.arb (986 keys) wins when a key exists in both.
const WEB_FALLBACK_STRINGS: Record<string, string> = {
  home_chats: "Chats",
  updates_screen_title: "Updates",
  community_tab_title: "Communities",
  calls_screen_title: "Calls",
  common_you: "You",
  chat_list_title: "Conversations",
  chat_search_placeholder: "Search conversations…",
  chat_select_conversation: "Select a conversation",
  chat_select_conversation_sub: "Choose from your chats on the left",
  chat_action_reply: "Reply",
  chat_action_forward: "Forward",
  chat_action_copy: "Copy",
  chat_action_star: "Star",
  chat_action_unstar: "Unstar",
  chat_action_delete: "Delete",
  chat_action_info: "Info",
  chat_action_report: "Report",
  chat_action_pin: "Pin",
  chat_action_select: "Select",
  translation_pill_from: "Translated from",
  translation_see_original: "See original",
  translation_show_original: "Show original",
  translation_show_translation: "Show translation",
  translation_mode_private_desc: "Stays on your phone. Tap a message to translate it.",
  translation_mode_smart_desc: "New messages are translated automatically.",
  translation_consent_title: "Translate this message online?",
  translation_smart_cloud_disclaimer: "In Smart Mode, messages are processed by IndooChat's servers and may be sent to a third party. They stay encrypted in transit.",
  invite_share_message:
    "Let's chat on IndooChat! I write in my language, you read in yours, translated automatically. Download it free: {url}",
};

export const DEFAULT_EN_STRINGS: Record<string, string> = {
  ...WEB_FALLBACK_STRINGS,
  ...(WEB_EN_STRINGS as Record<string, string>),
  ...(APP_EN_STRINGS as Record<string, string>),
};

/** Bundle file for a locale: zh follows the App Language country (TW → Traditional). */
function localBundleName(lang: string): string | null {
  const [base, region] = lang.replace("_", "-").split("-");
  const code = (base || "").toLowerCase();
  if (!code || code === "en") return null;
  if (code === "zh") {
    let country: string | null = region ?? null;
    if (!country && typeof window !== "undefined") {
      try {
        country = (JSON.parse(localStorage.getItem("indoochat-device-prefs") || "{}") as { appLangCountry?: string | null }).appLangCountry ?? null;
      } catch {
        country = null;
      }
    }
    return country && /^(TW|HK|MO|Hant)$/i.test(country) ? "zh-Hant" : "zh-Hans";
  }
  return code;
}

async function loadLocalBundle(lang: string): Promise<Record<string, string>> {
  const name = localBundleName(lang);
  if (!name) return {};
  try {
    const mod = (await import(`@/components/settings/l10n/${name}.json`)) as { default?: Record<string, string> };
    return mod.default ?? {};
  } catch {
    return {};
  }
}

// v2: only the gateway's own strings are cached (v1 held a full English-merged bundle).
const I18N_STORAGE_KEY = "indoochat-i18n-cache-v2";

export const i18nService = {
  isRtlLanguage(code: string): boolean {
    const base = code.split("-")[0].toLowerCase();
    return RTL_LOCALES.has(base);
  },

  applyDocumentDirection(code: string) {
    if (typeof document === "undefined") return;
    const isRtl = this.isRtlLanguage(code);
    document.documentElement.dir = isRtl ? "rtl" : "ltr";
    document.documentElement.lang = code || "en";
  },

  async fetchLanguages(): Promise<AppLocaleItem[]> {
    try {
      const list = await apiRequest<AppLocaleItem[]>("/languages", { method: "GET", auth: false });
      return Array.isArray(list) && list.length > 0 ? list : APP_LOCALES;
    } catch {
      return APP_LOCALES;
    }
  },

  async loadQuickBundle(lang: string): Promise<Record<string, string>> {
    this.applyDocumentDirection(lang);
    const local = await loadLocalBundle(lang);
    if (typeof window !== "undefined") {
      try {
        const cached = localStorage.getItem(`${I18N_STORAGE_KEY}:${lang}`);
        if (cached) {
          return { ...DEFAULT_EN_STRINGS, ...local, ...JSON.parse(cached) };
        }
      } catch {
        // ignore cache parse failures
      }
    }
    return { ...DEFAULT_EN_STRINGS, ...local };
  },

  async fetchRemoteOverrides(lang: string): Promise<Record<string, string> | null> {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
    try {
      const res = await fetch(`${GATEWAY_BASE_URL}/i18n?lang=${encodeURIComponent(lang)}`, {
        signal: controller?.signal,
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { version?: number; data?: Record<string, string> };
      const data = json.data ?? {};
      if (typeof window !== "undefined") {
        localStorage.setItem(`${I18N_STORAGE_KEY}:${lang}`, JSON.stringify(data));
      }
      const local = await loadLocalBundle(lang);
      return { ...DEFAULT_EN_STRINGS, ...local, ...data };
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  },

  async loadBundle(lang: string): Promise<Record<string, string>> {
    const quick = await this.loadQuickBundle(lang);
    const remote = await this.fetchRemoteOverrides(lang);
    return remote ?? quick;
  },

  async preloadAll(): Promise<Record<string, Record<string, string>>> {
    try {
      const res = await fetch(`${GATEWAY_BASE_URL}/i18n/preload`);
      if (res.ok) {
        return (await res.json()) as Record<string, Record<string, string>>;
      }
    } catch {
      // ignore
    }
    return {};
  },
};

