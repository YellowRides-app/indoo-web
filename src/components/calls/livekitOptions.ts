/**
 * LiveKit settings shared by 1:1 (CallModal) and group calls, matching the
 * phone's LiveKitService: H.264 video (hardware-encoded on phones; VP8 is
 * software on iOS and gets blurry), simulcast, DTX + RED voice.
 */
import { Track, VideoPresets, VideoQuality, type TrackPublishOptions } from "livekit-client";

export type CallQuality = "auto" | "hd" | "fullHd";

/** Capture constraints per selected video quality tier. */
export function qualityConstraints(q: CallQuality): MediaTrackConstraints {
  if (q === "fullHd") {
    return { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
  }
  if (q === "hd") {
    return { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
  }
  return { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24, max: 30 } };
}

export function qualityMaxBitrate(q: CallQuality): number {
  if (q === "fullHd") return 4_500_000;
  if (q === "hd") return 2_800_000;
  return 1_500_000;
}

export function livekitVideoQuality(q: CallQuality): VideoQuality {
  return q === "auto" ? VideoQuality.MEDIUM : VideoQuality.HIGH;
}

/** Update outgoing WebRTC video sender bitrate/degradation without dropping the call. */
export async function applySenderVideoQuality(
  sender: RTCRtpSender | null | undefined,
  q: CallQuality
): Promise<void> {
  if (!sender || sender.track?.kind !== "video") return;
  try {
    const params = sender.getParameters();
    const maxBitrate = qualityMaxBitrate(q);
    if (params.encodings && params.encodings.length > 0) {
      params.encodings[0].maxBitrate = maxBitrate;
    } else {
      params.encodings = [{ maxBitrate }];
    }
    params.degradationPreference = q === "fullHd" ? "maintain-resolution" : "balanced";
    await sender.setParameters(params);
  } catch {
    // Some browsers/tracks disallow live setParameters updates.
  }
}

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
