"use client";

import { useEffect, useRef, useState } from "react";
import type React from "react";
import { cn } from "@/lib/utils";
import { Loader2, Pause, Play, RotateCw } from "lucide-react";
import { useT } from "@/lib/i18n";

/** voice_audio_player.dart VoicePlayback: only one voice note plays at a time. */
let activeAudio: HTMLAudioElement | null = null;
export const VoicePlayback = {
  pause() {
    activeAudio?.pause();
  },
  activate(audio: HTMLAudioElement) {
    if (activeAudio && activeAudio !== audio) activeAudio.pause();
    activeAudio = audio;
  },
  release(audio: HTMLAudioElement) {
    if (activeAudio === audio) activeAudio = null;
  },
};

const time = (secs: number) => {
  const s = Math.max(0, Math.floor(Number.isFinite(secs) ? secs : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

interface VoiceNotePlayerProps {
  src?: string;
  /** Known length before the audio loads (seconds). */
  durationSecs?: number;
  /** Kept for callers; the phone player shows a seek bar, not the waveform. */
  waveform?: number[];
  isOwn?: boolean;
  /** Accent colour (the phone passes the bubble's text colour, or primary in review). */
  color?: string;
  /** Called once when the source fails to load (e.g. an expired signed URL) so the caller can refresh it. */
  onLoadError?: () => void;
}

/** voice_audio_player.dart VoiceAudioPlayer: play/pause · seek bar + "0:03 / 0:12" · 1× / 1.5× / 2×. */
export function VoiceNotePlayer({ src, durationSecs = 0, isOwn = false, color, onLoadError }: VoiceNotePlayerProps) {
  const t = useT();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const onLoadErrorRef = useRef(onLoadError);
  useEffect(() => {
    onLoadErrorRef.current = onLoadError;
  }, [onLoadError]);
  const wantPlayRef = useRef(false);
  const accent = color ?? (isOwn ? "var(--bubble-out-text)" : "var(--bubble-in-text)");

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => setPosition(audio.currentTime);
    const onMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onEnded = () => {
      setPlaying(false);
      setPosition(0);
    };
    const onFail = () => {
      onLoadErrorRef.current?.();
    };
    const onCanPlay = () => {
      // A refreshed source after a failed play: continue playing.
      if (wantPlayRef.current) {
        wantPlayRef.current = false;
        VoicePlayback.activate(audio);
        void audio.play().then(() => setError(null)).catch(() => undefined);
      }
    };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("durationchange", onMeta);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onFail);
    audio.addEventListener("canplay", onCanPlay);
    return () => {
      audio.removeEventListener("error", onFail);
      audio.removeEventListener("canplay", onCanPlay);
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("durationchange", onMeta);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.pause();
      VoicePlayback.release(audio);
    };
  }, [src]);

  useEffect(() => {
    setPosition(0);
    setDuration(0);
    setError(null);
  }, [src]);

  const toggle = async () => {
    const audio = audioRef.current;
    if (loading || !audio) return;
    if (playing) {
      audio.pause();
      return;
    }
    if (!src) {
      setError(t("web_voice_play_failed", undefined, "Could not play. Tap to retry."));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (error) audio.load();
      VoicePlayback.activate(audio);
      audio.playbackRate = speed;
      await audio.play();
    } catch {
      wantPlayRef.current = true;
      setError(t("web_voice_play_failed", undefined, "Could not play. Tap to retry."));
    } finally {
      setLoading(false);
    }
  };

  const total = duration > 0 ? duration : durationSecs;
  const max = total > 0 ? total : 1;
  const pct = Math.min(1, Math.max(0, position / max));

  const seekTo = (v: number) => {
    setPosition(v);
    if (audioRef.current) audioRef.current.currentTime = v;
  };
  const seekFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    let f = (e.clientX - r.left) / Math.max(1, r.width);
    if (getComputedStyle(e.currentTarget).direction === "rtl") f = 1 - f;
    seekTo(Math.min(1, Math.max(0, f)) * max);
  };

  return (
    <div className="flex w-full min-w-0 sm:min-w-[220px] items-center" style={{ color: accent }}>
      {src && <audio ref={audioRef} src={src} preload="metadata" />}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void toggle();
        }}
        disabled={loading}
        aria-label={
          error
            ? t("web_voice_retry_audio", undefined, "Retry audio")
            : playing
              ? t("web_voice_pause_audio", undefined, "Pause audio")
              : t("web_voice_play_audio", undefined, "Play audio")
        }
        className="indoo-pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:brightness-95"
        style={{ background: `color-mix(in srgb, ${accent} 16%, transparent)` }}
      >
        {loading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : error ? (
          <RotateCw className="h-5 w-5" />
        ) : playing ? (
          <Pause className="h-5 w-5 fill-current" />
        ) : (
          <Play className="ml-0.5 h-5 w-5 fill-current" />
        )}
      </button>
      <div className="ms-1 flex min-w-0 flex-1 flex-col px-2">
        {/* Slider: track 3px, thumb radius 5 (voice_audio_player.dart SliderTheme) */}
        <div
          role="slider"
          aria-label={t("web_a11y_voice_position", undefined, "Voice message position")}
          tabIndex={0}
          aria-valuemin={0}
          aria-valuemax={Math.round(max)}
          aria-valuenow={Math.round(Math.min(position, max))}
          aria-valuetext={time(position)}
          data-no-gesture
          className={cn("relative flex h-6 w-full touch-none items-center", src && total > 0 ? "cursor-pointer" : "")}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (!audioRef.current || total <= 0) return;
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              seekTo(Math.min(max, Math.max(0, position + (e.key === "ArrowRight" ? 5 : -5))));
            }
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (!src || total <= 0) return;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // pointer already released
            }
            seekFromPointer(e);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) seekFromPointer(e);
          }}
        >
          <span className="absolute inset-x-0 h-[3px] rounded-full" style={{ background: `color-mix(in srgb, ${accent} 20%, transparent)` }} />
          <span className="absolute start-0 h-[3px] rounded-full" style={{ width: `${pct * 100}%`, background: accent }} />
          <span
            className="absolute h-[10px] w-[10px] -translate-x-1/2 rounded-full rtl:translate-x-1/2"
            style={{ insetInlineStart: `${pct * 100}%`, background: accent }}
          />
        </div>
        <span className="line-clamp-2 text-[11px] tabular-nums" style={{ color: `color-mix(in srgb, ${accent} 80%, transparent)` }}>
          {error ?? `${time(position)} / ${time(total)}`}
        </span>
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
          setSpeed(next);
          if (audioRef.current) audioRef.current.playbackRate = next;
        }}
        className="flex h-11 min-w-[44px] shrink-0 items-center justify-center rounded-full px-1 text-[14px] font-medium hover:bg-black/5"
      >
        {`${speed === 1 ? "1" : speed === 2 ? "2" : "1.5"}×`}
      </button>
    </div>
  );
}
