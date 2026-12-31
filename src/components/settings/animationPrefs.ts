"use client";

import { create } from "zustand";

export type SplashStyle = "normal" | "jodi" | "rekha" | "sitara" | "baatcheet" | "bhashayein" | "darwaza";
export type ChatOpenStyle = "normal" | "steadyBar";
export type ReactionStyle = "mix" | "dori" | "moti" | "jhaanki" | "udaan" | "patang" | "normal";
export type VoiceStyle = "normal" | "akshar" | "dori" | "moti" | "lehar" | "taal";
export type OnceStyle =
  | "normal"
  | "patang"
  | "chiththi"
  | "diya"
  | "ret"
  | "parda"
  | "bhaap"
  | "bulbula"
  | "titli"
  | "kamal"
  | "syahi"
  | "tijori"
  | "camera";
export type PhotoStyle = "normal" | "chitra" | "khidki";
export type SoundLevel = "full" | "soft" | "off";

const STORAGE_KEY = "indoochat_animation_prefs_v1";

interface AnimationPrefsState {
  splashStyle: SplashStyle;
  chatOpenStyle: ChatOpenStyle;
  reactionStyle: ReactionStyle;
  reactionSound: SoundLevel;
  voiceStyle: VoiceStyle;
  voiceSound: SoundLevel;
  onceStyle: OnceStyle;
  onceSound: SoundLevel;
  photoStyle: PhotoStyle;
  animatedWallpapers: boolean;
  hydrated: boolean;
  hydrate: () => void;
  setPref: <K extends keyof Omit<AnimationPrefsState, "hydrated" | "hydrate" | "setPref">>(
    key: K,
    val: AnimationPrefsState[K]
  ) => void;
}

const DEFAULTS = {
  splashStyle: "bhashayein" as SplashStyle,
  chatOpenStyle: "normal" as ChatOpenStyle,
  reactionStyle: "udaan" as ReactionStyle,
  reactionSound: "soft" as SoundLevel,
  voiceStyle: "normal" as VoiceStyle,
  voiceSound: "soft" as SoundLevel,
  onceStyle: "normal" as OnceStyle,
  onceSound: "soft" as SoundLevel,
  photoStyle: "chitra" as PhotoStyle,
  animatedWallpapers: true,
};

function readStored(): Partial<typeof DEFAULTS> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Partial<typeof DEFAULTS>) : {};
  } catch {
    return {};
  }
}

export const useAnimationPrefs = create<AnimationPrefsState>((set, get) => ({
  ...DEFAULTS,
  hydrated: false,
  hydrate: () => {
    if (get().hydrated) return;
    set({ ...DEFAULTS, ...readStored(), hydrated: true });
  },
  setPref: (key, val) => {
    set({ [key]: val } as Partial<AnimationPrefsState>);
    if (typeof window !== "undefined") {
      try {
        const s = { ...get(), [key]: val };
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            splashStyle: s.splashStyle,
            chatOpenStyle: s.chatOpenStyle,
            reactionStyle: s.reactionStyle,
            reactionSound: s.reactionSound,
            voiceStyle: s.voiceStyle,
            voiceSound: s.voiceSound,
            onceStyle: s.onceStyle,
            onceSound: s.onceSound,
            photoStyle: s.photoStyle,
            animatedWallpapers: s.animatedWallpapers,
          })
        );
      } catch {
        // ignore storage errors
      }
    }
  },
}));

const HEARTS = new Set(["❤️", "❤", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "🩷", "🩵", "🩶", "💖", "💗", "💓", "💕", "💞", "💘", "💝", "❣", "💔", "😍", "🥰", "😘"]);
const LAUGHS = new Set(["😂", "🤣", "😆", "😄", "😁", "😅", "😹", "🙈", "😜", "😝"]);
const PARTIES = new Set(["🎉", "🔥", "🥳", "🎊", "🏆", "💯", "✨", "🚀", "🎂", "🪁"]);
const HANDS = new Set(["👍", "👎", "👋", "👏", "🙏", "🤝", "✌️", "✌", "🤞", "👌", "🤙", "💪", "🙌", "👊", "✊", "🤟", "🤘", "☝️", "🫶", "🫡", "🤌"]);

export function resolveReactionStyle(chosen: ReactionStyle, emoji: string): Exclude<ReactionStyle, "mix"> {
  if (chosen !== "mix") return chosen;
  const clean = emoji.replace(/\uFE0F/g, "");
  if (HEARTS.has(emoji) || HEARTS.has(clean)) return "dori";
  if (HANDS.has(emoji) || HANDS.has(clean)) return "moti";
  if (LAUGHS.has(emoji) || LAUGHS.has(clean)) return "jhaanki";
  if (PARTIES.has(emoji) || PARTIES.has(clean)) return "patang";
  return "udaan";
}
