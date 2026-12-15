/**
 * LiveKit settings shared by 1:1 (CallModal) and group calls, matching the
 * phone's LiveKitService: H.264 video (hardware-encoded on phones; VP8 is
 * software on iOS and gets blurry), simulcast, DTX + RED voice.
 */
import { Track, VideoPresets, type TrackPublishOptions } from "livekit-client";

export type CallQuality = "auto" | "hd" | "fullHd";

/**
 * LiveKit publish options, same as the phone's LiveKitService.publishOptionsFor:
 * H.264 (hardware on phones), simulcast, bitrate per quality.
 */
export function lkVideoOptions(q: CallQuality = "auto"): TrackPublishOptions {
  const base: TrackPublishOptions = { source: Track.Source.Camera, videoCodec: "h264", simulcast: true };
  if (q === "fullHd") {
    return {
      ...base,
      videoEncoding: { maxBitrate: 4_500_000, maxFramerate: 30 },
      videoSimulcastLayers: [VideoPresets.h360, VideoPresets.h720],
      degradationPreference: "maintain-resolution",
    };
  }
  return {
    ...base,
    videoEncoding: { maxBitrate: q === "hd" ? 3_000_000 : 2_500_000, maxFramerate: 30 },
    videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
    degradationPreference: "balanced",
  };
}

/** Phone: voicePublish (DTX + RED, 32 kbps). */
export const LK_AUDIO_OPTIONS: TrackPublishOptions = {
  source: Track.Source.Microphone,
  dtx: true,
  red: true,
  audioPreset: { maxBitrate: 32_000 },
};

export const VOICE_CONSTRAINTS: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

/** Room options for every call (H.264 publish defaults). */
export const LK_ROOM_OPTIONS = {
  adaptiveStream: true,
  dynacast: true,
  publishDefaults: { videoCodec: "h264" as const, simulcast: true, dtx: true, red: true },
  audioCaptureDefaults: VOICE_CONSTRAINTS,
};
