import type { MusicTrack } from "./statusApi";

interface PresetSongSpec {
  trackId: string;
  title: string;
  artist: string;
  frequencies: number[];
  tempoBpm: number;
  wave: "warm" | "bright" | "piano";
}

const PRESET_SONGS: PresetSongSpec[] = [
  { trackId: "dev-song-lofi", title: "Midnight Lo-Fi", artist: "Indoo Beats", frequencies: [261.63, 329.63, 392.0, 493.88], tempoBpm: 84, wave: "warm" },
  { trackId: "dev-song-sunset", title: "Sunset Acoustic", artist: "Aarav Studio", frequencies: [293.66, 369.99, 440.0, 587.33], tempoBpm: 96, wave: "piano" },
  { trackId: "dev-song-pop", title: "Golden Hour Pop", artist: "Skyline Mix", frequencies: [349.23, 440.0, 523.25, 659.25], tempoBpm: 112, wave: "bright" },
  { trackId: "dev-song-chill", title: "Ocean Breeze", artist: "Chillwave", frequencies: [220.0, 277.18, 329.63, 440.0], tempoBpm: 90, wave: "warm" },
  { trackId: "dev-song-vibe", title: "Morning Espresso", artist: "Studio Vibes", frequencies: [392.0, 493.88, 587.33, 783.99], tempoBpm: 108, wave: "piano" },
  { trackId: "dev-song-party", title: "Neon Lights", artist: "Pulse FM", frequencies: [329.63, 415.3, 493.88, 659.25], tempoBpm: 120, wave: "bright" },
];

const cachedUrls = new Map<string, string>();

/** Synthesize a clean 16s stereo-style WAV clip in memory so built-in status songs always play offline. */
function buildWavUrl(spec: PresetSongSpec): string {
  const existing = cachedUrls.get(spec.trackId);
  if (existing) return existing;

  const sampleRate = 8000;
  const durationSec = 16;
  const numSamples = sampleRate * durationSec;
  const bytesPerSample = 2;
  const dataSize = numSamples * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  const beatSec = 60 / spec.tempoBpm;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const step = Math.floor(t / beatSec);
    const localT = t - step * beatSec;
    const env = Math.exp(-localT * (spec.wave === "piano" ? 3.8 : 2.2)) * Math.min(1, localT * 35);
    const f1 = spec.frequencies[step % spec.frequencies.length];
    const f2 = spec.frequencies[(step + 2) % spec.frequencies.length] * 0.5;
    let sample = 0.55 * Math.sin(2 * Math.PI * f1 * t) + 0.35 * Math.sin(2 * Math.PI * f2 * t);
    if (spec.wave === "bright") sample += 0.15 * Math.sin(4 * Math.PI * f1 * t);
    const clamped = Math.max(-1, Math.min(1, sample * env * 0.45));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  const blob = new Blob([buf], { type: "audio/wav" });
  const url = URL.createObjectURL(blob);
  cachedUrls.set(spec.trackId, url);
  return url;
}

export function getBuiltInMusicTracks(query: string): MusicTrack[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? PRESET_SONGS.filter(
        (s) => s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q)
      )
    : PRESET_SONGS;

  return filtered.map((spec) => ({
    trackId: spec.trackId,
    title: spec.title,
    artist: spec.artist,
    artworkUrl: null,
    audioUrl: typeof window !== "undefined" ? buildWavUrl(spec) : "",
    durationMs: 16000,
    isExplicit: false,
  }));
}
