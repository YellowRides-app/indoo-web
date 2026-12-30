/** App UI languages: defaultLanguages in core/localization/locale_provider.dart. */
export interface AppLanguage {
  nativeName: string;
  englishName: string;
  languageCode: string;
  countryCode?: string;
  flag: string;
  isRTL?: boolean;
}

export const APP_LANGUAGES: AppLanguage[] = [
  // Indian languages
  { nativeName: "हिन्दी", englishName: "Hindi", languageCode: "hi", countryCode: "IN", flag: "🇮🇳" },
  { nativeName: "বাংলা", englishName: "Bengali", languageCode: "bn", countryCode: "IN", flag: "🇮🇳" },
  { nativeName: "ਪੰਜਾਬੀ", englishName: "Punjabi", languageCode: "pa", countryCode: "IN", flag: "🇮🇳" },
  { nativeName: "ગુજરાતી", englishName: "Gujarati", languageCode: "gu", countryCode: "IN", flag: "🇮🇳" },
  { nativeName: "मराठी", englishName: "Marathi", languageCode: "mr", countryCode: "IN", flag: "🇮🇳" },
  { nativeName: "தமிழ்", englishName: "Tamil", languageCode: "ta", countryCode: "IN", flag: "🇮🇳" },
  { nativeName: "తెలుగు", englishName: "Telugu", languageCode: "te", countryCode: "IN", flag: "🇮🇳" },
  { nativeName: "ಕನ್ನಡ", englishName: "Kannada", languageCode: "kn", countryCode: "IN", flag: "🇮🇳" },
  { nativeName: "മലയാളം", englishName: "Malayalam", languageCode: "ml", countryCode: "IN", flag: "🇮🇳" },
  { nativeName: "ଓଡ଼ିଆ", englishName: "Odia", languageCode: "or", countryCode: "IN", flag: "🇮🇳" },
  { nativeName: "অসমীয়া", englishName: "Assamese", languageCode: "as", countryCode: "IN", flag: "🇮🇳" },
  // Global languages
  { nativeName: "English", englishName: "English", languageCode: "en", countryCode: "US", flag: "🇺🇸" },
  { nativeName: "Español", englishName: "Spanish", languageCode: "es", countryCode: "ES", flag: "🇪🇸" },
  { nativeName: "Português (Brasil)", englishName: "Portuguese (Brazil)", languageCode: "pt", countryCode: "BR", flag: "🇧🇷" },
  { nativeName: "Português (Portugal)", englishName: "Portuguese (Portugal)", languageCode: "pt", countryCode: "PT", flag: "🇵🇹" },
  { nativeName: "Français", englishName: "French", languageCode: "fr", countryCode: "FR", flag: "🇫🇷" },
  { nativeName: "Deutsch", englishName: "German", languageCode: "de", countryCode: "DE", flag: "🇩🇪" },
  { nativeName: "Italiano", englishName: "Italian", languageCode: "it", countryCode: "IT", flag: "🇮🇹" },
  { nativeName: "Nederlands", englishName: "Dutch", languageCode: "nl", countryCode: "NL", flag: "🇳🇱" },
  { nativeName: "Türkçe", englishName: "Turkish", languageCode: "tr", countryCode: "TR", flag: "🇹🇷" },
  { nativeName: "Русский", englishName: "Russian", languageCode: "ru", countryCode: "RU", flag: "🇷🇺" },
  { nativeName: "العربية", englishName: "Arabic", languageCode: "ar", countryCode: "SA", flag: "🇸🇦", isRTL: true },
  { nativeName: "Bahasa Indonesia", englishName: "Indonesian", languageCode: "id", countryCode: "ID", flag: "🇮🇩" },
  // Asian languages
  { nativeName: "اردو", englishName: "Urdu", languageCode: "ur", countryCode: "PK", flag: "🇵🇰", isRTL: true },
  { nativeName: "ภาษาไทย", englishName: "Thai", languageCode: "th", countryCode: "TH", flag: "🇹🇭" },
  { nativeName: "Tiếng Việt", englishName: "Vietnamese", languageCode: "vi", countryCode: "VN", flag: "🇻🇳" },
  { nativeName: "Bahasa Melayu", englishName: "Malay", languageCode: "ms", countryCode: "MY", flag: "🇲🇾" },
  { nativeName: "Filipino (Tagalog)", englishName: "Filipino", languageCode: "fil", countryCode: "PH", flag: "🇵🇭" },
  { nativeName: "中文 (简体)", englishName: "Chinese Simplified", languageCode: "zh", countryCode: "CN", flag: "🇨🇳" },
  { nativeName: "中文 (繁體)", englishName: "Chinese Traditional", languageCode: "zh", countryCode: "TW", flag: "🇹🇼" },
  { nativeName: "日本語", englishName: "Japanese", languageCode: "ja", countryCode: "JP", flag: "🇯🇵" },
  { nativeName: "한국어", englishName: "Korean", languageCode: "ko", countryCode: "KR", flag: "🇰🇷" },
  // African languages
  { nativeName: "Kiswahili", englishName: "Swahili", languageCode: "sw", countryCode: "KE", flag: "🇰🇪" },
  { nativeName: "Afrikaans", englishName: "Afrikaans", languageCode: "af", countryCode: "ZA", flag: "🇿🇦" },
  { nativeName: "Zulu", englishName: "Zulu", languageCode: "zu", countryCode: "ZA", flag: "🇿🇦" },
  // Other regional languages
  { nativeName: "Polski", englishName: "Polish", languageCode: "pl", countryCode: "PL", flag: "🇵🇱" },
  { nativeName: "Română", englishName: "Romanian", languageCode: "ro", countryCode: "RO", flag: "🇷🇴" },
  { nativeName: "Čeština", englishName: "Czech", languageCode: "cs", countryCode: "CZ", flag: "🇨🇿" },
  { nativeName: "Magyar", englishName: "Hungarian", languageCode: "hu", countryCode: "HU", flag: "🇭🇺" },
  { nativeName: "Ελληνικά", englishName: "Greek", languageCode: "el", countryCode: "GR", flag: "🇬🇷" },
  { nativeName: "עברית", englishName: "Hebrew", languageCode: "he", countryCode: "IL", flag: "🇮🇱", isRTL: true },
  { nativeName: "Українська", englishName: "Ukrainian", languageCode: "uk", countryCode: "UA", flag: "🇺🇦" },
];

/**
 * On-device translation languages (google_mlkit_translation TranslateLanguage
 * values; displayName = enum name capitalised).
 */
export const ON_DEVICE_LANGUAGES: Array<{ code: string; name: string }> = [
  ["af", "Afrikaans"], ["sq", "Albanian"], ["ar", "Arabic"], ["be", "Belarusian"], ["bn", "Bengali"],
  ["bg", "Bulgarian"], ["ca", "Catalan"], ["zh", "Chinese"], ["hr", "Croatian"], ["cs", "Czech"],
  ["da", "Danish"], ["nl", "Dutch"], ["en", "English"], ["eo", "Esperanto"], ["et", "Estonian"],
  ["fi", "Finnish"], ["fr", "French"], ["gl", "Galician"], ["ka", "Georgian"], ["de", "German"],
  ["el", "Greek"], ["gu", "Gujarati"], ["ht", "Haitian"], ["he", "Hebrew"], ["hi", "Hindi"],
  ["hu", "Hungarian"], ["is", "Icelandic"], ["id", "Indonesian"], ["ga", "Irish"], ["it", "Italian"],
  ["ja", "Japanese"], ["kn", "Kannada"], ["ko", "Korean"], ["lv", "Latvian"], ["lt", "Lithuanian"],
  ["mk", "Macedonian"], ["ms", "Malay"], ["mt", "Maltese"], ["mr", "Marathi"], ["no", "Norwegian"],
  ["fa", "Persian"], ["pl", "Polish"], ["pt", "Portuguese"], ["ro", "Romanian"], ["ru", "Russian"],
  ["sk", "Slovak"], ["sl", "Slovenian"], ["es", "Spanish"], ["sw", "Swahili"], ["sv", "Swedish"],
  ["tl", "Tagalog"], ["ta", "Tamil"], ["te", "Telugu"], ["th", "Thai"], ["tr", "Turkish"],
  ["uk", "Ukrainian"], ["ur", "Urdu"], ["vi", "Vietnamese"], ["cy", "Welsh"],
].map(([code, name]) => ({ code, name }));

export const APPROX_MODEL_MB = 30;

/** OnDeviceTranslation.languageFor: app code -> on-device code, or null. */
export function onDeviceCodeFor(code: string): string | null {
  const base = code.toLowerCase().split(/[-_]/)[0];
  const normalized = base === "iw" ? "he" : base === "fil" ? "tl" : base === "nb" || base === "nn" ? "no" : base;
  return ON_DEVICE_LANGUAGES.some((l) => l.code === normalized) ? normalized : null;
}

/** Languages of India: scheduled + Google-supported Indian languages (shared/widgets/language_tabs.dart). */
const INDIAN_LANG_CODES = new Set([
  "as", "awa", "bho", "bn", "brx", "doi", "gom", "gon", "gu", "hi", "hne",
  "hoc", "kha", "kn", "kok", "kru", "ks", "lus", "mag", "mai", "ml", "mni",
  "mr", "mwr", "ne", "or", "pa", "sa", "sat", "sd", "ta", "tcy", "te",
  "trp", "unr", "ur",
]);

/** Tab index matching app's languageTabOf: 0 = Indian, 1 = International. */
export function languageTabOf(code: string): 0 | 1 {
  const parts = code.toLowerCase().split(/[-_]/);
  // Punjabi in Arabic script is Pakistan's.
  if (parts[0] === "pa" && parts.includes("arab")) return 1;
  return INDIAN_LANG_CODES.has(parts[0]) ? 0 : 1;
}

/** Native script display name for an on-device translation language code (_nativeName in translation_languages_screen.dart). */
export function nativeNameForOnDevice(code: string, fallbackName: string): string {
  const match = APP_LANGUAGES.find((a) => onDeviceCodeFor(a.languageCode) === code);
  if (!match) return fallbackName;
  return match.nativeName.replace(/\s*\(.*\)$/, "");
}
