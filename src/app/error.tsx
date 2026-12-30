"use client";

import { useEffect } from "react";

const CHUNK_RELOAD_KEY = "indoochat-chunk-reloaded-at";

function isChunkLoadError(error: Error): boolean {
  const msg = `${error?.name || ""} ${error?.message || ""}`;
  return /ChunkLoadError|Loading chunk .* failed|Failed to fetch dynamically imported module/i.test(msg);
}

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (!isChunkLoadError(error) || typeof window === "undefined") return;
    try {
      const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || "0");
      if (Date.now() - last > 10_000) {
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  }, [error]);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[var(--bg-primary)] px-6 text-center text-[var(--text-primary)]">
      <h2 className="text-[18px] font-semibold">Something went wrong loading this view</h2>
      <p className="max-w-md text-[13px] text-[var(--text-secondary)]">
        {isChunkLoadError(error)
          ? "Refreshing the updated app bundle..."
          : error.message || "Unexpected error."}
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-full bg-[var(--primary)] px-5 py-2 text-[14px] font-semibold text-[var(--on-primary)]"
        >
          Reload
        </button>
        <button
          type="button"
          onClick={reset}
          className="rounded-full border border-[var(--appbar-border)] px-5 py-2 text-[14px] font-medium text-[var(--text-primary)]"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
