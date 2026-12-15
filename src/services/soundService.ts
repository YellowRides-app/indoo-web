export type IndooSoundName =
  | "message_sent"
  | "message_received"
  | "notification"
  | "reaction"
  | "record_start"
  | "record_stop"
  | "ringtone"
  | "ringback"
  | "call_end"
  | "splash";

const SOUND_URLS: Record<IndooSoundName, string> = {
  message_sent: "/sounds/message_sent.wav",
  message_received: "/sounds/message_received.wav",
  notification: "/sounds/notification.wav",
  reaction: "/sounds/reaction.wav",
  record_start: "/sounds/record_start.wav",
  record_stop: "/sounds/record_stop.wav",
  ringtone: "/sounds/ringtone.wav",
  ringback: "/sounds/ringback.wav",
  call_end: "/sounds/call_end.wav",
  splash: "/sounds/splash.wav",
};

class SoundService {
  private activeLoops = new Map<IndooSoundName, HTMLAudioElement>();

  isEnabled(): boolean {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem("indoochat-inapp-sounds") !== "0";
    } catch {
      return true;
    }
  }

  play(name: IndooSoundName, volume = 0.65) {
    if (typeof window === "undefined" || !this.isEnabled()) return;
    try {
      const audio = new Audio(SOUND_URLS[name]);
      audio.volume = volume;
      audio.play().catch(() => undefined);
    } catch {
      // Ignore autoplay restrictions
    }
  }

  startLoop(name: "ringtone" | "ringback", volume = 0.55) {
    if (typeof window === "undefined" || !this.isEnabled()) return;
    this.stopLoop(name);
    try {
      const audio = new Audio(SOUND_URLS[name]);
      audio.loop = true;
      audio.volume = volume;
      this.activeLoops.set(name, audio);
      audio.play().catch(() => undefined);
    } catch {
      // Ignore autoplay restrictions
    }
  }

  stopLoop(name: "ringtone" | "ringback") {
    const existing = this.activeLoops.get(name);
    if (existing) {
      existing.pause();
      existing.currentTime = 0;
      this.activeLoops.delete(name);
    }
  }

  stopAllLoops() {
    this.stopLoop("ringtone");
    this.stopLoop("ringback");
  }
}

export const soundService = new SoundService();

