"use client";

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Loader2, Search } from "lucide-react";
import { ApiError, apiRequest, isDevLocalSession } from "@/services/apiClient";
import { getDevGifs } from "@/services/devLocalData";
import { useT } from "@/lib/i18n";

export interface GifResult {
  id: string;
  url: string;
  previewUrl: string;
  title?: string;
}

const TRENDING_CACHE_KEY = "indoo_gif_trending_v1";
const TRENDING_TTL_MS = 15 * 60_000;
let trendingMemoryCache: { gifs: GifResult[]; at: number } | null = null;

function readTrendingCache(): { gifs: GifResult[]; at: number } | null {
  if (trendingMemoryCache) return trendingMemoryCache;
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(TRENDING_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { gifs?: GifResult[]; at?: number };
    if (!Array.isArray(parsed?.gifs) || typeof parsed?.at !== "number") return null;
    trendingMemoryCache = { gifs: parsed.gifs, at: parsed.at };
    return trendingMemoryCache;
  } catch {
    return null;
  }
}

function writeTrendingCache(gifs: GifResult[]) {
  trendingMemoryCache = { gifs, at: Date.now() };
  try {
    localStorage.setItem(TRENDING_CACHE_KEY, JSON.stringify(trendingMemoryCache));
  } catch {
    // ignore quota errors
  }
}

/**
 * gif_picker_sheet.dart + gif_catalog.dart: 70%-high sheet with trending cache,
 * search field, a 3-column grid (GET /gifs/trending, /gifs/search?q=&limit=24)
 * and "Powered by GIPHY".
 */
export function GifPickerSheet({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (gif: GifResult) => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [gifs, setGifs] = useState<GifResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    const my = ++seq.current;
    if (!q && !isDevLocalSession()) {
      const cached = readTrendingCache();
      if (cached && cached.gifs.length > 0) {
        setGifs(cached.gifs);
        setLoading(false);
        if (Date.now() - cached.at < TRENDING_TTL_MS) return;
      }
    }
    const hadCached = Boolean(!q && !isDevLocalSession() && readTrendingCache()?.gifs.length);
    const timer = setTimeout(
      async () => {
        if (!hadCached) setLoading(true);
        setError(null);
        try {
          if (isDevLocalSession()) {
            setGifs(getDevGifs(q));
            return;
          }
          const path = q
            ? `/gifs/search?q=${encodeURIComponent(q)}&limit=24`
            : "/gifs/trending?limit=24";
          const data = await apiRequest<{ gifs?: Array<Record<string, unknown>> }>(path, { method: "GET" });
          if (my !== seq.current) return;
          const list = Array.isArray(data?.gifs) ? data.gifs : [];
          const mapped = list.map((m) => ({
            id: String(m.id ?? ""),
            url: String(m.url ?? ""),
            previewUrl: String(m.previewUrl ?? m.url ?? ""),
            title: typeof m.title === "string" ? m.title : undefined,
          }));
          setGifs(mapped);
          if (!q && mapped.length > 0) writeTrendingCache(mapped);
        } catch (e) {
          if (my !== seq.current) return;
          setError(
            e instanceof ApiError
              ? e.status === 503
                ? t("chat_gif_not_configured")
                : t("chat_gif_load_failed_connection")
              : t("chat_gif_load_failed")
          );
        } finally {
          if (my === seq.current) setLoading(false);
        }
      },
      q ? 350 : 0
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open]);

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[74] bg-black/45" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-[75] mx-auto flex h-[70dvh] w-full max-w-[560px] flex-col rounded-t-[20px] bg-[var(--bg-primary)] text-[var(--text-primary)] outline-none"
        >
          <Dialog.Title className="sr-only">{t("chat_gif")}</Dialog.Title>
          <div className="mx-auto mt-3 h-1 w-9 rounded-[2px] bg-[color-mix(in_srgb,var(--text-secondary)_30%,transparent)]" />
          <div className="px-4 pb-2 pt-3">
            <div className="flex items-center gap-2 rounded-[12px] bg-[var(--input-field-bg)] px-3">
              <Search className="h-5 w-5 text-[var(--text-secondary)]" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("chat_search_gifs")}
                className="h-10 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--input-placeholder)]"
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3">
            {loading ? (
              <div className="flex h-full items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />
              </div>
            ) : error ? (
              <p className="flex h-full items-center justify-center p-6 text-center text-[14px]">{error}</p>
            ) : gifs.length === 0 ? (
              <p className="flex h-full items-center justify-center text-[14px]">{t("chat_no_gifs_found")}</p>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {gifs.map((g) => (
                  <button aria-label={g.title || "GIF"}
                    key={g.id || g.url}
                    type="button"
                    onClick={() => {
                      onPick(g);
                      onClose();
                    }}
                    className="aspect-square overflow-hidden rounded-[8px] bg-[color-mix(in_srgb,var(--text-secondary)_8%,transparent)]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={g.previewUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                  </button>
                ))}
              </div>
            )}
          </div>
          <p className="pb-3 pt-1 text-center text-[11px] text-[var(--text-secondary)]">{t("chat_powered_by_giphy")}</p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
