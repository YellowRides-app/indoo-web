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

  playUrl(url: string, volume = 0.5) {
    if (typeof window === "undefined" || !this.isEnabled() || volume <= 0) return;
    try {
      const audio = new Audio(url);
      audio.volume = Math.min(1, Math.max(0, volume));
      audio.play().catch(() => undefined);
    } catch {
      // Ignore autoplay restrictions
    }
  }

  playReaction(style: string, level: "full" | "soft" | "off", emoji?: string) {
    if (level === "off") return;
    if (style === "normal") {
      this.play("reaction", level === "full" ? 0.6 : 0.28);
      return;
    }
    const soft = level === "soft" ? "_soft" : "";
    const resolved =
      style === "mix"
        ? emoji && /❤️|💖|😍|🥰|🔥|🎉/.test(emoji)
          ? emoji === "🔥" || emoji === "🎉"
            ? "patang"
            : "dori"
          : "udaan"
        : style;
    this.playUrl(`/sounds/reaction_${resolved}${soft}.wav`, level === "full" ? 0.65 : 0.35);
  }

  playVoice(style: string, level: "full" | "soft" | "off", moment: "start" | "send" | "cancel") {
    if (level === "off") return;
    const vol = level === "full" ? 0.65 : 0.32;
    if (style === "normal") {
      if (moment === "start") this.play("record_start", vol);
      else if (moment === "send") this.play("record_stop", vol);
      return;
    }
    this.playUrl(`/sounds/voice_${style}_${moment}.wav`, vol);
  }

  playOnce(style: string, level: "full" | "soft" | "off", moment: "open" | "wipe" | "close") {
    if (style === "normal" || level === "off") return;
    const vol = level === "full" ? 0.7 : 0.28;
    this.playUrl(`/sounds/once_${style}_${moment}.wav`, vol);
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

