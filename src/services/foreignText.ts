const SCRIPT_DETECTORS: Array<{ lang: string; re: RegExp }> = [
  { lang: "hi", re: /[\u0900-\u097F]/ },
  { lang: "bn", re: /[\u0980-\u09FF]/ },
  { lang: "pa", re: /[\u0A00-\u0A7F]/ },
  { lang: "gu", re: /[\u0A80-\u0AFF]/ },
  { lang: "or", re: /[\u0B00-\u0B7F]/ },
  { lang: "ta", re: /[\u0B80-\u0BFF]/ },
  { lang: "te", re: /[\u0C00-\u0C7F]/ },
  { lang: "kn", re: /[\u0C80-\u0CFF]/ },
  { lang: "ml", re: /[\u0D00-\u0D7F]/ },
  { lang: "ar", re: /[\u0600-\u06FF]/ },
  { lang: "he", re: /[\u0590-\u05FF]/ },
  { lang: "ru", re: /[\u0400-\u04FF]/ },
  { lang: "el", re: /[\u0370-\u03FF]/ },
  { lang: "th", re: /[\u0E00-\u0E7F]/ },
  { lang: "ko", re: /[\uAC00-\uD7AF\u1100-\u11FF]/ },
  { lang: "ja", re: /[\u3040-\u30FF]/ },
  { lang: "zh", re: /[\u4E00-\u9FFF]/ },
];

const NON_ENGLISH_LATIN_HINTS =
  /\b(?:hola|gracias|buenos|cómo|estás|bonjour|merci|salut|comment|allez|danke|hallo|guten|wie|geht|obrigado|tudo|ciao|prego|namaste|kaise|kya|haal|bhai|yaar|acha|theek|shukriya|dhanyavaad|kal|milte)\b|[¿¡ñçßäöüáéíóúàèìòù]/i;

const LATIN_ONLY_RE = /^[A-Za-z0-9\s.,?!'"()\-:;/@#$%&*+=\[\]{}]+$/;

/**
 * Lightweight browser port of foreign_text.dart `looksForeign`:
 * checks if incoming text appears to be in a different script/language from `targetLang`
 * so an inline one-tap "Translate" pill can be offered.
 */
export function looksForeign(text: string, targetLang: string): boolean {
  const clean = text.trim();
  if (clean.length < 3 || /^https?:\/\//i.test(clean) || /^[\d\s+\-().]+$/.test(clean)) {
    return false;
  }
  const target = (targetLang || "en").toLowerCase().split(/[-_]/)[0];

  for (const { lang, re } of SCRIPT_DETECTORS) {
    if (re.test(clean)) {
      if (lang === target) return false;
      // Shared scripts where a 1-2 word overlap is ambiguous
      if ((lang === "hi" && target === "mr") || (lang === "mr" && target === "hi")) return false;
      if ((lang === "ar" && target === "ur") || (lang === "ur" && target === "ar")) return false;
      if ((lang === "zh" && target === "ja") || (lang === "ja" && target === "zh")) return false;
      return true;
    }
  }

  // Pure ASCII / Latin text
  if (LATIN_ONLY_RE.test(clean) || /[A-Za-z\u00C0-\u024F]/.test(clean)) {
    if (NON_ENGLISH_LATIN_HINTS.test(clean)) {
      return target !== "hinglish" || !/\b(?:namaste|kaise|kya|haal|bhai|yaar|acha|theek)\b/i.test(clean);
    }
    return target !== "en";
  }

  return false;
}
