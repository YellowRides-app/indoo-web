import { NextRequest, NextResponse } from "next/server";

const DEV_PHRASE_MAP: Record<string, Record<string, string>> = {
  "hello mahi! how are you doing today? let's test live chat translation.": {
    hi: "नमस्ते माही! आज आप कैसे हैं? आइए लाइव चैट अनुवाद का परीक्षण करें।",
    es: "¡Hola Mahi! ¿Cómo estás hoy? Probemos la traducción del chat en vivo.",
    fr: "Bonjour Mahi ! Comment vas-tu aujourd'hui ? Testons la traduction du chat en direct.",
  },
  "नमस्ते माही! आज मौसम बहुत अच्छा है।": {
    en: "Hello Mahi! The weather is very nice today.",
    es: "¡Hola Mahi! Hoy hace muy buen tiempo.",
    fr: "Bonjour Mahi ! Le temps est très agréable aujourd'hui.",
  },
};

function normalizeLang(raw?: string, fallback = "auto"): string {
  const clean = (raw || fallback).trim().toLowerCase().split(/[-_]/)[0];
  return clean || fallback;
}

async function tryGoogleTranslate(text: string, fromLang: string, toLang: string): Promise<{ text: string; detected: string } | null> {
  const sl = fromLang === toLang ? "auto" : fromLang;
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(toLang)}&dt=t&q=${encodeURIComponent(text)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown[];
    const segments = Array.isArray(data[0]) ? (data[0] as unknown[][]) : [];
    const translatedText = segments
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === "string" ? seg[0] : ""))
      .join("")
      .trim();
    if (!translatedText) return null;
    return { text: translatedText, detected: typeof data[2] === "string" ? data[2] : sl };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function tryMyMemoryTranslate(text: string, fromLang: string, toLang: string): Promise<{ text: string; detected: string } | null> {
  const guessedSource = /[\u0900-\u097F]/.test(text) ? "hi" : "en";
  const sl = fromLang === "auto" || fromLang === toLang ? guessedSource : fromLang;
  if (sl === toLang) return null;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(`${sl}|${toLang}`)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as { responseStatus?: number; responseData?: { translatedText?: string } };
    const translated = json?.responseData?.translatedText?.trim();
    if (!translated || json.responseStatus === 403 || json.responseStatus === 429) return null;
    return { text: translated, detected: sl };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function localDevFallbackTranslate(text: string, toLang: string): { text: string; detected: string } {
  const normalized = text.trim().toLowerCase();
  const isHindiInput = /[\u0900-\u097F]/.test(text);
  const detected = isHindiInput ? "hi" : "en";
  const mapped = DEV_PHRASE_MAP[normalized]?.[toLang];
  if (mapped) return { text: mapped, detected };

  const wordMapEnHi: Record<string, string> = {
    hello: "नमस्ते",
    hi: "नमस्ते",
    test: "परीक्षण",
    audit: "ऑडिट",
    message: "संदेश",
    chat: "चैट",
    today: "आज",
    good: "अच्छा",
    thanks: "धन्यवाद",
  };
  if (toLang === "hi" && !isHindiInput) {
    const replaced = text
      .split(/\b/)
      .map((tok) => wordMapEnHi[tok.toLowerCase()] ?? tok)
      .join("");
    return { text: replaced !== text ? replaced : `[हिन्दी] ${text}`, detected };
  }
  return { text: `[${toLang.toUpperCase()}] ${text}`, detected };
}

export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not available in production" }, { status: 404 });
  }

  try {
    const body = (await req.json()) as {
      text?: string;
      fromLang?: string;
      toLang?: string;
      sourceLang?: string;
      targetLang?: string;
    };

    const text = (body.text ?? "").trim();
    const fromLang = normalizeLang(body.fromLang || body.sourceLang, "auto");
    const toLang = normalizeLang(body.toLang || body.targetLang, "en");

    if (!text) {
      return NextResponse.json({ error: "Missing text" }, { status: 400 });
    }

    const hit =
      (await tryGoogleTranslate(text, fromLang, toLang)) ||
      (await tryMyMemoryTranslate(text, fromLang, toLang)) ||
      localDevFallbackTranslate(text, toLang);

    return NextResponse.json({
      originalText: text,
      translatedText: hit.text,
      fromLang: hit.detected,
      toLang,
      provider: "dev-translate",
      requestId: null,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Translation failed" },
      { status: 500 }
    );
  }
}
