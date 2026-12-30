"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type {
  ChatOpenStyle,
  OnceStyle,
  ReactionStyle,
  SoundLevel,
  SplashStyle,
  VoiceStyle,
} from "./animationPrefs";
import { OncePreviewCanvas } from "./OnceCanvas";
import { ReactionPreviewCanvas } from "./ReactionCanvas";
import { SplashCanvas } from "./SplashCanvas";
import { VoicePreviewCanvas } from "./VoiceCanvas";

export type AnimPreviewKind = "splash" | "chatOpen" | "reactions" | "voice" | "once";

const SAMPLE_CONTACTS = [
  { name: "Ananya", msg: "See you at 5!", color: "#0B6E69" },
  { name: "Aarav", msg: "Sent photo", color: "#073B4C" },
  { name: "Kabir", msg: "Sounds good", color: "#158078" },
  { name: "Meera", msg: "On my way", color: "#B4690E" },
];

const REACTION_SAMPLE_EMOJIS: Record<Exclude<ReactionStyle, "mix">, string> = {
  normal: "❤️",
  dori: "❤️",
  moti: "👍",
  jhaanki: "😂",
  udaan: "😮",
  patang: "🎉",
};

function SplashPreview({ splashStyle, playKey }: { splashStyle: SplashStyle; playKey: number }) {
  return (
    <div className="relative h-[198px] w-[144px] overflow-hidden rounded-[22px] border-2 border-black/15 bg-[var(--bg-secondary)] shadow-[0_10px_28px_rgba(7,59,76,0.22)]">
      {/* Sample Chat List behind splash */}
      <div className="flex h-full flex-col bg-[var(--bg-secondary)]">
        <div className="flex h-7 items-center bg-[#0B6E69] px-2.5 text-[10px] font-bold text-white">
          indoo chat
        </div>
        <div className="flex-1 space-y-1.5 p-2">
          {SAMPLE_CONTACTS.map((c) => (
            <div key={c.name} className="flex items-center gap-1.5">
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                style={{ background: c.color }}
              >
                {c.name[0]}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[9px] font-semibold text-[var(--text-primary)]">{c.name}</p>
                <p className="truncate text-[8px] text-[var(--text-tertiary)]">{c.msg}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* True 60fps Canvas Splash */}
      <div className="pointer-events-none absolute inset-0">
        <SplashCanvas style={splashStyle} playKey={playKey} showWordmark loopHoldMs={900} />
      </div>
    </div>
  );
}

function ChatOpenPreview({ chatOpenStyle, playKey }: { chatOpenStyle: ChatOpenStyle; playKey: number }) {
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    setOpened(false);
    const openTimer = window.setTimeout(() => setOpened(true), 320);
    const closeTimer = window.setTimeout(() => setOpened(false), 1450);
    const loopTimer = window.setInterval(() => {
      setOpened(true);
      window.setTimeout(() => setOpened(false), 1100);
    }, 1850);
    return () => {
      window.clearTimeout(openTimer);
      window.clearTimeout(closeTimer);
      window.clearInterval(loopTimer);
    };
  }, [playKey, chatOpenStyle]);

  return (
    <div className="relative h-[198px] w-[144px] overflow-hidden rounded-[22px] border-2 border-black/15 bg-[var(--bg-secondary)] shadow-[0_10px_28px_rgba(7,59,76,0.22)]">
      {chatOpenStyle === "steadyBar" ? (
        <div className="flex h-full flex-col">
          {/* Top Bar stays 100% steady */}
          <div className="flex h-8 shrink-0 items-center gap-1.5 bg-[#0B6E69] px-2.5 text-white">
            {opened && <ArrowLeft className="h-3 w-3 shrink-0" />}
            <span className="truncate text-[10px] font-bold">{opened ? "Ananya" : "Chats"}</span>
          </div>
          <div className="relative flex-1 overflow-hidden">
            <div
              className={cn(
                "absolute inset-0 space-y-1.5 p-2 transition-opacity duration-200",
                opened ? "pointer-events-none opacity-0" : "opacity-100"
              )}
            >
              {SAMPLE_CONTACTS.map((c, idx) => (
                <div
                  key={c.name}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg p-1",
                    idx === 0 && "bg-[#0B6E69]/12 ring-1 ring-[#0B6E69]/30"
                  )}
                >
                  <span
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                    style={{ background: c.color }}
                  >
                    {c.name[0]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[9px] font-semibold text-[var(--text-primary)]">{c.name}</p>
                    <p className="truncate text-[8px] text-[var(--text-tertiary)]">{c.msg}</p>
                  </div>
                </div>
              ))}
            </div>

            <div
              className={cn(
                "absolute inset-0 flex flex-col justify-end gap-1.5 bg-[var(--chat-canvas-bg,#E8EEF0)] p-2 transition-all duration-200 ease-out",
                opened ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
              )}
            >
              <div className="self-start rounded-lg rounded-tl-sm bg-white px-2 py-1 text-[8px] text-[#0E161A] shadow-xs">
                Hey! Ready?
              </div>
              <div className="self-end rounded-lg rounded-tr-sm bg-[#0B6E69] px-2 py-1 text-[8px] text-white shadow-xs">
                See you soon!
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="relative h-full w-full">
          {/* Chat list underneath */}
          <div className="flex h-full flex-col">
            <div className="flex h-8 shrink-0 items-center bg-[#0B6E69] px-2.5 text-[10px] font-bold text-white">
              Chats
            </div>
            <div className="space-y-1.5 p-2">
              {SAMPLE_CONTACTS.map((c, idx) => (
                <div
                  key={c.name}
                  className={cn("flex items-center gap-1.5 rounded-lg p-1", idx === 0 && "bg-[#0B6E69]/12")}
                >
                  <span
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                    style={{ background: c.color }}
                  >
                    {c.name[0]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[9px] font-semibold text-[var(--text-primary)]">{c.name}</p>
                    <p className="truncate text-[8px] text-[var(--text-tertiary)]">{c.msg}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Whole conversation page slides in & back out fast */}
          <div
            className={cn(
              "absolute inset-0 flex flex-col bg-[var(--chat-canvas-bg,#E8EEF0)] transition-transform duration-240 ease-out",
              opened ? "translate-x-0" : "translate-x-full"
            )}
          >
            <div className="flex h-8 shrink-0 items-center gap-1.5 bg-[#0B6E69] px-2.5 text-white">
              <ArrowLeft className="h-3 w-3 shrink-0" />
              <span className="truncate text-[10px] font-bold">Ananya</span>
            </div>
            <div className="flex flex-1 flex-col justify-end gap-1.5 p-2">
              <div className="self-start rounded-lg rounded-tl-sm bg-white px-2 py-1 text-[8px] text-[#0E161A] shadow-xs">
                Hey! Ready?
              </div>
              <div className="self-end rounded-lg rounded-tr-sm bg-[#0B6E69] px-2 py-1 text-[8px] text-white shadow-xs">
                See you soon!
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Interactive 60fps Canvas preview stage inside every Animations & Sounds picker.
 */
export function AnimationStylePreview({
  kind,
  splashStyle,
  chatOpenStyle,
  reactionStyle,
  reactionSound,
  voiceStyle,
  voiceSound,
  onceStyle,
  onceSound,
  mixEmoji,
  styleLabel,
  playKey,
  onReplay,
}: {
  kind: AnimPreviewKind;
  splashStyle: SplashStyle;
  chatOpenStyle: ChatOpenStyle;
  reactionStyle: ReactionStyle;
  reactionSound: SoundLevel;
  voiceStyle: VoiceStyle;
  voiceSound: SoundLevel;
  onceStyle: OnceStyle;
  onceSound: SoundLevel;
  mixEmoji: string;
  styleLabel: string;
  playKey: number;
  onReplay: () => void;
}) {
  const t = useT();
  const activeSound =
    kind === "reactions"
      ? reactionSound
      : kind === "voice"
        ? voiceSound
        : kind === "once"
          ? onceSound
          : null;
  const rxEmoji =
    reactionStyle === "mix" ? mixEmoji : REACTION_SAMPLE_EMOJIS[reactionStyle];

  return (
    <div className="relative mb-3 overflow-hidden rounded-[18px] border border-[var(--appbar-border)] bg-[color-mix(in_srgb,var(--primary)_7%,var(--bg-primary))]">
      <div
        role="button"
        tabIndex={0}
        onClick={onReplay}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onReplay();
          }
        }}
        className="flex h-[222px] w-full cursor-pointer items-center justify-center px-3 py-3 select-none"
      >
        {kind === "splash" && <SplashPreview splashStyle={splashStyle} playKey={playKey} />}
        {kind === "chatOpen" && <ChatOpenPreview chatOpenStyle={chatOpenStyle} playKey={playKey} />}
        {kind === "reactions" && (
          <ReactionPreviewCanvas
            reactionStyle={reactionStyle}
            emoji={rxEmoji}
            sampleText={t("reaction_style_sample", undefined, "See you tomorrow?")}
            playKey={playKey}
          />
        )}
        {kind === "voice" && <VoicePreviewCanvas voiceStyle={voiceStyle} playKey={playKey} />}
        {kind === "once" && <OncePreviewCanvas onceStyle={onceStyle} playKey={playKey} />}
      </div>

      <div className="flex items-center justify-between border-t border-[var(--appbar-border)] bg-[var(--bg-secondary)]/85 px-3 py-2 text-[11px]">
        <span className="flex items-center gap-1.5 font-semibold text-[var(--primary)]">
          <span className="h-2 w-2 rounded-full bg-[var(--primary)]" />
          {styleLabel}
        </span>

        <div className="flex items-center gap-2 text-[var(--text-secondary)]">
          {activeSound && (
            <span className="inline-flex items-center gap-1">
              {activeSound === "off" ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              <span className="capitalize">{activeSound}</span>
            </span>
          )}
          <button
            type="button"
            onClick={onReplay}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
          >
            <RotateCcw className="h-3 w-3" />
            {t("common_replay", undefined, "Replay")}
          </button>
        </div>
      </div>
    </div>
  );
}
