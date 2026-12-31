"use client";
/* eslint-disable @next/next/no-img-element -- blob: and gateway media URLs, not optimisable by next/image */

import { useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, Pause, Play } from "lucide-react";
import { Music, MusicLibrary2, SearchNormal } from "iconsax-react";
import { useT } from "@/lib/i18n";
import { isDevLocalSession } from "@/services/apiClient";
import { cn } from "@/lib/utils";
import {
  MAX_PHOTO_MUSIC_MS,
  MIN_MUSIC_MS,
  STATUS_MUSIC_EXTENSIONS,
  guessFromFilename,
  statusApi,
  type MusicTrack,
  type SelectedMusic,
} from "./statusApi";

const fmt = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * "Add music" → "Choose a part" (phone: music_picker_screen.dart). Resolves
 * with the chosen clip through `onPicked`, or `onClose` when backed out.
 */
export function MusicPicker({
  maxClipMs,
  onPicked,
  onClose,
}: {
  maxClipMs: number;
  onPicked: (m: SelectedMusic) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [trimming, setTrimming] = useState<SelectedMusic | null>(null);
  const [catalogEnabled, setCatalogEnabled] = useState(false);
  const [catalogSource, setCatalogSource] = useState("CATALOG");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<MusicTrack[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    statusApi
      .searchMusic("")
      .then((r) => {
        setCatalogEnabled(r.enabled);
        setCatalogSource(r.source);
        if (r.tracks.length > 0) setResults(r.tracks);
      })
      .catch(() => setCatalogEnabled(false));
  }, []);

  useEffect(() => {
    if (!catalogEnabled) return;
    const q = query.trim();
    const id = window.setTimeout(async () => {
      if (!q && !isDevLocalSession()) {
        setResults([]);
        return;
      }
      setSearching(true);
      try {
        const r = await statusApi.searchMusic(q);
        setCatalogSource(r.source);
        setResults(r.tracks);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, q ? 250 : 0);
    return () => window.clearTimeout(id);
  }, [query, catalogEnabled]);

  return (
    <Dialog.Root open onOpenChange={(o) => !o && (trimming ? setTrimming(null) : onClose())}>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[65] flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] outline-none"
        >
          {trimming ? (
            <TrimStep
              music={trimming}
              maxClipMs={maxClipMs}
              onBack={() => setTrimming(null)}
              onDone={(m) => onPicked(m)}
            />
          ) : (
            <>
              <header className="flex h-[56px] shrink-0 items-center gap-2 px-2 pr-14">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t("common_back", undefined, "Back")}
                  className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
                >
                  <ArrowLeft className="h-6 w-6" />
                </button>
                <Dialog.Title className="text-[20px] font-semibold">{t("status_music_add")}</Dialog.Title>
              </header>
              <div className="flex-1 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-[var(--chatlist-active)]"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--badge-primary-bg)]">
                    <MusicLibrary2 size={22} color="var(--primary)" />
                  </span>
                  <span>
                    <span className="block text-[16px]">{t("status_music_from_device")}</span>
                    <span className="block text-[13px] text-[var(--text-secondary)]">
                      {t("status_music_from_device_hint")}
                    </span>
                  </span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept={STATUS_MUSIC_EXTENSIONS.join(",")}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    const guess = guessFromFilename(file.name);
                    setTrimming({
                      file,
                      source: "DEVICE",
                      title: guess.title,
                      artist: guess.artist,
                      startMs: 0,
                      durationMs: maxClipMs,
                    });
                  }}
                />
                {catalogEnabled && (
                  <>
                    <div className="px-4 py-2">
                      <div className="flex h-11 items-center gap-2 rounded-[12px] bg-[var(--input-field-bg)] px-3">
                        <SearchNormal size={20} color="var(--text-secondary)" />
                        <input
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder={t("status_music_search_hint")}
                          className="min-w-0 flex-1 bg-transparent text-[15px] outline-none"
                        />
                      </div>
                    </div>
                    {searching && <div className="h-1 w-full animate-pulse bg-[var(--primary)]/60" />}
                    {results.map((track) => (
                      <button
                        key={track.trackId || track.audioUrl}
                        type="button"
                        onClick={() =>
                          setTrimming({
                            remoteUrl: track.audioUrl,
                            source: catalogSource,
                            trackId: track.trackId,
                            title: track.title,
                            artist: track.artist,
                            artworkUrl: track.artworkUrl,
                            isExplicit: track.isExplicit,
                            startMs: 0,
                            durationMs: maxClipMs,
                          })
                        }
                        className="flex w-full items-center gap-4 px-4 py-2 text-left hover:bg-[var(--chatlist-active)]"
                      >
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded bg-[var(--bg-secondary)]">
                          {track.artworkUrl ? (
                            <img src={track.artworkUrl} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <Music size={22} color="var(--text-secondary)" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px]">{track.title}</span>
                          <span className="block truncate text-[13px] text-[var(--text-secondary)]">{track.artist ?? ""}</span>
                        </span>
                        {track.isExplicit && (
                          <span className="rounded bg-[var(--text-secondary)] px-1 text-[11px] font-bold text-[var(--bg-primary)]">
                            E
                          </span>
                        )}
                      </button>
                    ))}
                  </>
                )}
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function TrimStep({
  music,
  maxClipMs,
  onBack,
  onDone,
}: {
  music: SelectedMusic;
  maxClipMs: number;
  onBack: () => void;
  onDone: (m: SelectedMusic) => void;
}) {
  const t = useT();
  const [title, setTitle] = useState(music.title);
  const [artist, setArtist] = useState(music.artist ?? "");
  const [songMs, setSongMs] = useState(0);
  const [startMs, setStartMs] = useState(0);
  const [clipMs, setClipMs] = useState(maxClipMs);
  const [positionMs, setPositionMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const range = useRef({ start: 0, clip: maxClipMs });
  range.current = { start: startMs, clip: clipMs };

  const [src, setSrc] = useState("");
  useEffect(() => {
    if (!music.file) {
      setSrc(music.remoteUrl ?? "");
      return;
    }
    const obj = URL.createObjectURL(music.file);
    setSrc(obj);
    return () => {
      URL.revokeObjectURL(obj);
    };
  }, [music.file, music.remoteUrl]);

  const play = (from = range.current.start) => {
    const a = audioRef.current;
    if (!a) return;
    a.currentTime = from / 1000;
    a.play()
      .then(() => setPlaying(true))
      .catch(() => undefined);
  };

  useEffect(() => {
    if (!src) return;
    const a = new Audio(src);
    audioRef.current = a;
    a.addEventListener("loadedmetadata", () => {
      const ms = Math.round((a.duration || 0) * 1000);
      if (!ms || ms < MIN_MUSIC_MS) {
        setFailed(true);
        return;
      }
      setSongMs(ms);
      setClipMs(Math.min(Math.max(maxClipMs, MIN_MUSIC_MS), ms));
      a.currentTime = 0;
      a.play()
        .then(() => setPlaying(true))
        .catch(() => undefined);
    });
    a.addEventListener("error", () => setFailed(true));
    a.addEventListener("timeupdate", () => {
      const ms = a.currentTime * 1000;
      // Loop the selected slice, like the WhatsApp trimmer.
      if (ms >= range.current.start + range.current.clip) a.currentTime = range.current.start / 1000;
      setPositionMs(ms);
    });
    return () => {
      a.pause();
      a.removeAttribute("src");
    };
  }, [src, maxClipMs]);

  const lengths = useMemo(() => {
    const options = maxClipMs > MAX_PHOTO_MUSIC_MS ? [15000, 30000, 45000, 60000] : [5000, 10000, 15000];
    const capped = options.filter((ms) => songMs === 0 || ms <= songMs);
    return capped.length ? capped : [songMs];
  }, [maxClipMs, songMs]);

  const maxStart = Math.max(0, songMs - clipMs);
  const ready = songMs > 0;

  const done = () => {
    if (!title.trim()) return;
    audioRef.current?.pause();
    onDone({ ...music, title: title.trim(), artist: artist.trim(), startMs, durationMs: clipMs });
  };

  const x = (ms: number) => (songMs ? (ms / songMs) * 100 : 0);

  return (
    <>
      <header className="flex h-[56px] shrink-0 items-center gap-2 px-2 pr-14">
        <button
          type="button"
          onClick={() => {
            audioRef.current?.pause();
            onBack();
          }}
          aria-label={t("common_back", undefined, "Back")}
          className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
        >
          <ArrowLeft className="h-6 w-6" />
        </button>
        <Dialog.Title className="flex-1 text-[20px] font-semibold">{t("status_music_trim")}</Dialog.Title>
        <button
          type="button"
          disabled={!ready}
          onClick={done}
          className={cn(
            "rounded-full px-3 py-2 text-[15px] font-semibold",
            ready ? "text-[var(--primary)]" : "text-[var(--text-secondary)]"
          )}
        >
          {t("status_music_done")}
        </button>
      </header>
      <div className="flex-1 overflow-y-auto">
        {failed ? (
          <p className="p-6 text-center text-[15px] text-[var(--text-secondary)]">{t("status_music_unplayable")}</p>
        ) : !ready ? (
          <div className="flex justify-center p-10">
            <span className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--primary)]/30 border-t-[var(--primary)]" />
          </div>
        ) : (
          <div className="mx-auto max-w-[560px] p-4">
            <Field label={t("status_music_title")} value={title} onChange={setTitle} />
            <Field label={t("status_music_artist")} value={artist} onChange={setArtist} />
            <div className="relative mt-4 h-12 rounded-[8px] bg-[var(--bg-secondary)]">
              <div
                className="absolute inset-y-0 rounded-[8px] border-2 border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_35%,transparent)]"
                style={{ left: `${x(startMs)}%`, width: `max(4px, ${x(clipMs)}%)` }}
              />
              <div
                className="absolute inset-y-1 w-[2px] bg-[var(--text-primary)]"
                style={{ left: `min(calc(100% - 2px), ${x(positionMs)}%)` }}
              />
            </div>
            <input
              type="range"
              aria-label={t("web_a11y_clip_start", undefined, "Clip start")}
              min={0}
              max={maxStart <= 0 ? 1 : maxStart}
              value={Math.min(startMs, maxStart)}
              disabled={maxStart <= 0}
              onChange={(e) => setStartMs(Number(e.target.value))}
              onPointerUp={() => play()}
              onKeyUp={() => play()}
              className="mt-3 w-full accent-[var(--primary)]"
            />
            <div className="flex justify-between text-[15px]">
              <span>
                {fmt(startMs)} – {fmt(startMs + clipMs)}
              </span>
              <span className="text-[var(--text-secondary)]">{fmt(songMs)}</span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {lengths.map((ms) => (
                <button
                  key={ms}
                  type="button"
                  onClick={() => {
                    setClipMs(ms);
                    const nextStart = Math.min(startMs, Math.max(0, songMs - ms));
                    setStartMs(nextStart);
                    range.current = { start: nextStart, clip: ms };
                    play(nextStart);
                  }}
                  className={cn(
                    "rounded-[8px] border px-3 py-1.5 text-[14px]",
                    clipMs === ms
                      ? "border-transparent bg-[var(--badge-primary-bg)] text-[var(--primary)]"
                      : "border-[var(--appbar-border)]"
                  )}
                >
                  {Math.floor(ms / 1000)}s
                </button>
              ))}
            </div>
            <div className="mt-6 flex items-center justify-center gap-4">
              <button
                type="button"
                aria-label={playing ? t("web_a11y_pause", undefined, "Pause") : t("web_a11y_play", undefined, "Play")}
                onClick={() => {
                  if (playing) {
                    audioRef.current?.pause();
                    setPlaying(false);
                  } else play();
                }}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)]"
              >
                {playing ? <Pause className="h-7 w-7" /> : <Play className="h-7 w-7" />}
              </button>
              <button
                type="button"
                disabled={!ready}
                onClick={done}
                className="rounded-full bg-[var(--primary)] px-6 py-3 text-[15px] font-semibold text-white shadow-md hover:opacity-95 disabled:opacity-40"
              >
                {t("status_music_done")}
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="mb-3 block">
      <span className="text-[12px] text-[var(--text-secondary)]">{label}</span>
      <input
        value={value}
        maxLength={200}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 h-11 w-full border-b-2 border-[var(--appbar-border)] bg-transparent text-[16px] outline-none focus:border-[var(--primary)]"
      />
      <span className="block text-right text-[11px] text-[var(--text-tertiary)]">{value.length}/200</span>
    </label>
  );
}
