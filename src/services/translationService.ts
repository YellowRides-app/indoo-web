import { apiRequest } from "@/services/apiClient";
import { useAuthStore } from "@/store/useAuthStore";
import {
  LanguageOptionSchema,
  TranslationResponseSchema,
  type LanguageOption,
  type TranslationResponse,
} from "@/types/api";
import { z } from "zod";

const LEGACY_LANG_ALIASES: Record<string, string> = {
  iw: "he",
  jw: "jv",
  tl: "fil",
  "zh-CN": "zh",
};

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
    const isDevLocal =
      process.env.NODE_ENV !== "production" &&
      useAuthStore.getState().accessToken === "dev-mahi-token";

    if (!isDevLocal) {
      try {
        return await apiRequest(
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
      } catch (err) {
        if (process.env.NODE_ENV === "production") throw err;
      }
    }

    const res = await fetch("/api/dev-translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, fromLang, toLang }),
    });
    if (!res.ok) {
      throw new Error(`Translation failed (${res.status})`);
    }
    const json = await res.json();
    return TranslationResponseSchema.parse(json);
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
      if (langs.length === 0) return TRANSLATION_LANGUAGES;
      const codes = new Set(langs.map((l) => l.code));
      return langs.filter((l) => {
        const canonical = LEGACY_LANG_ALIASES[l.code];
        return !canonical || !codes.has(canonical);
      });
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

  /** POST /transcribe — voice-note speech-to-text (gateway TranscribeRoutes.kt). */
  async transcribeVoice(audioBase64: string, language?: string): Promise<{ text: string; language?: string }> {
    const isDevLocal =
      process.env.NODE_ENV !== "production" &&
      useAuthStore.getState().accessToken === "dev-mahi-token";
    if (isDevLocal) {
      return {
        text: "Namaste! Sample transcribed voice message.",
        language: language || "en",
      };
    }
    const res = await apiRequest<{ text?: string; language?: string }>("/transcribe", {
      method: "POST",
      body: {
        audio: audioBase64,
        ...(language ? { language } : {}),
      },
    });
    return {
      text: typeof res.text === "string" ? res.text.trim() : "",
      language: typeof res.language === "string" ? res.language : undefined,
    };
  },
};

