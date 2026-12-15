import { apiRequest } from "@/services/apiClient";
import {
  LanguageOptionSchema,
  TranslationResponseSchema,
  type LanguageOption,
  type TranslationResponse,
} from "@/types/api";
import { z } from "zod";

export const TRANSLATION_LANGUAGES: LanguageOption[] = [
  { code: "en", name: "English", nativeName: "English" },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी" },
  { code: "es", name: "Spanish", nativeName: "Español" },
  { code: "fr", name: "French", nativeName: "Français" },
  { code: "de", name: "German", nativeName: "Deutsch" },
  { code: "ar", name: "Arabic", nativeName: "العربية" },
  { code: "ta", name: "Tamil", nativeName: "தமிழ்" },
  { code: "te", name: "Telugu", nativeName: "తెలుగు" },
  { code: "bn", name: "Bengali", nativeName: "বাংলা" },
  { code: "mr", name: "Marathi", nativeName: "मराठी" },
  { code: "gu", name: "Gujarati", nativeName: "ગુજરાતી" },
  { code: "pa", name: "Punjabi", nativeName: "ਪੰਜਾਬੀ" },
  { code: "ur", name: "Urdu", nativeName: "اردو" },
  { code: "kn", name: "Kannada", nativeName: "ಕನ್ನಡ" },
  { code: "ml", name: "Malayalam", nativeName: "മലയാളം" },
  { code: "ja", name: "Japanese", nativeName: "日本語" },
  { code: "pt", name: "Portuguese", nativeName: "Português" },
];

export const translationService = {
  async translate(
    text: string,
    fromLang: string,
    toLang: string,
    messageId?: string
  ): Promise<TranslationResponse> {
    return apiRequest(
      "/translate",
      {
        method: "POST",
        body: {
          text,
          fromLang,
          toLang,
          sourceLang: fromLang,
          targetLang: toLang,
          messageId,
        },
      },
      TranslationResponseSchema
    );
  },

  async translateBatch(
    items: Array<{ text: string; fromLang: string; toLang: string; messageId?: string }>
  ): Promise<TranslationResponse[]> {
    return apiRequest(
      "/api/v1/translate/batch",
      {
        method: "POST",
        body: items,
      },
      z.array(TranslationResponseSchema)
    );
  },

  async getSupportedLanguages(): Promise<LanguageOption[]> {
    try {
      const langs = await apiRequest(
        "/languages",
        { method: "GET" },
        z.array(LanguageOptionSchema)
      );
      return langs.length > 0 ? langs : TRANSLATION_LANGUAGES;
    } catch {
      return TRANSLATION_LANGUAGES;
    }
  },

  async submitFeedback(original: string, translated: string, feedback: string) {
    return apiRequest("/translate/improve", {
      method: "POST",
      body: { original, translated, feedback },
    });
  },
};

